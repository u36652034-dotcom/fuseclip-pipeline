// fuseclip-core.mjs — shared core for the FuseClip CLI / MCP / Web UI wrapper.
// Node.js stdlib only.
//
// ARCHITECTURE (2026-11-26 rework): the wrapper is a UI + MCP/CLI + driver
// for the REAL FuseClip app (see app-driver.mjs, which drives the app over
// CDP). The app itself does the rendering (WebCodecs canvas burn), face
// tracking, canvas caption styles, and LLM viral discovery (Manus /
// OpenAI-compatible). This file keeps only what the wrapper can honestly
// do on its own: probe/trim/edit/export with the bundled ffmpeg, transcribe
// with the bundled whisper-cli (the app's own transcription engine), and
// caption FILE export (SRT/VTT/JSON/TXT). It does NOT burn captions in,
// does NOT render, and does NOT do viral discovery — viralClips() is a
// clearly-labelled DRAFT scorer only. It does NOT modify the installed
// FuseClip app and does NOT call its IPC.
//
// Robustness contract (v2, for Anum as primary driver):
// - Every operation validates ALL inputs UP FRONT and fails fast with a
//   structured error {code, message, fix} — never a raw stack trace.
// - Exit-code mapping (CLI): 0 success, 2 validation/usage, 1 runtime.
// - Every result is an envelope: {ok, job_id, command, elapsed_ms,
//   commands:[{cmd,args,elapsed_ms}], input, output, verification, ...}.
// - Outputs are written atomically (temp file + rename) and verified
//   (ffprobe for video, size/format check for text) before success.
// - Default outputs are unique; explicit outputs are never overwritten
//   unless opts.force is set.
// - --dry-run prints the exact commands that WOULD run, and runs nothing.
// - Long jobs use generous, duration-scaled timeouts.
import { spawn } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const HOME = os.homedir();
export const FUSECLIP_HOME = path.join(HOME, '.local', 'opt', 'fuseclip');
export const FUSECLIP_BIN = path.join(HOME, '.local', 'bin', 'fuseclip');
export const FUSECLIP_LAUNCHER = path.join(FUSECLIP_HOME, 'fuseclip');
export const BUNDLED_FFMPEG = path.join(FUSECLIP_HOME, 'resources', 'ffmpeg', 'ffmpeg');
export const BUNDLED_WHISPER = path.join(FUSECLIP_HOME, 'resources', 'bin', 'linux-x64', 'whisper-cli');
export const FACE_MODELS_DIR = path.join(FUSECLIP_HOME, 'resources', 'models');
export const SETTINGS_PATH = path.join(HOME, '.config', 'fuseclip', 'settings.json');
export const FUSECLIP_PROJECTS_DIR = path.join(HOME, '.config', 'fuseclip', 'projects');
export const MCP_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PROJECTS_DIR = path.join(MCP_DIR, 'projects');
export const OUTPUTS_DIR = path.join(MCP_DIR, 'outputs');
export const JOBS_DIR = path.join(MCP_DIR, 'state', 'jobs');
export const WHISPER_CACHE = path.join(HOME, '.cache', 'fuseclip-whisper');

export const WHISPER_MODELS = {
  'tiny': 'ggml-tiny.bin',
  'tiny.en': 'ggml-tiny.en.bin',
  'base': 'ggml-base.bin',
  'base.en': 'ggml-base.en.bin',
  'small': 'ggml-small.bin',
  'small.en': 'ggml-small.en.bin',
  'turbo': 'ggml-large-v3-turbo.bin',
};
export const WHISPER_BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/';
export const DEFAULT_MODEL = 'turbo';

// Local ffmpeg export sizes (NOT caption presets — the real caption
// presets live in real-presets.json and are rendered by the app itself).
export const EXPORT_PRESETS = {
  '9:16': { name: '9:16 vertical', width: 1080, height: 1920 },
  '1:1': { name: '1:1 square', width: 1080, height: 1080 },
  '16:9': { name: '16:9 landscape', width: 1920, height: 1080 },
  '4:5': { name: '4:5 portrait', width: 1080, height: 1350 },
};
export const PRESETS = EXPORT_PRESETS; // backwards-compat alias

// ---------- structured errors ----------
export class FuseClipError extends Error {
  constructor(code, message, fix = '', exitCode = 1) {
    super(message);
    this.name = 'FuseClipError';
    this.code = code;
    this.fix = fix;
    this.exitCode = exitCode;
  }
  toJSON() { return { code: this.code, message: this.message, fix: this.fix }; }
}
export class ValidationError extends FuseClipError {
  constructor(code, message, fix = '') { super(code, message, fix, 2); this.name = 'ValidationError'; }
}
export class RuntimeError extends FuseClipError {
  constructor(code, message, fix = '') { super(code, message, fix, 1); this.name = 'RuntimeError'; }
}
const valErr = (code, message, fix) => new ValidationError(code, message, fix);
const runErr = (code, message, fix) => new RuntimeError(code, message, fix);

export function ffmpegPath() {
  if (fs.existsSync(BUNDLED_FFMPEG)) return BUNDLED_FFMPEG;
  return 'ffmpeg'; // system fallback
}
export function ffprobePath() {
  if (fs.existsSync('/usr/bin/ffprobe')) return '/usr/bin/ffprobe';
  return 'ffprobe';
}
export function whisperPath() { return BUNDLED_WHISPER; }
export function ensureDir(dir) { fs.mkdirSync(dir, { recursive: true }); }

// ---------- jobs ----------
export function newJobId() {
  const d = new Date();
  const ts = d.toISOString().replace(/[-:T.]/g, '').slice(0, 14);
  return `${ts}-${crypto.randomBytes(3).toString('hex')}`;
}
export function jobLogPath(jobId) { ensureDir(JOBS_DIR); return path.join(JOBS_DIR, `${jobId}.json`); }
export function recordJob(record) {
  // record: {job_id, command, args, started_at, finished_at, elapsed_ms, ok, result?, error?}
  ensureDir(JOBS_DIR);
  const dest = jobLogPath(record.job_id);
  writeTextAtomic(dest, JSON.stringify(record, null, 2));
  return dest;
}
export function beginJob(command, args = {}) {
  return { job_id: newJobId(), command, args, started_at: new Date().toISOString(), _t0: Date.now() };
}
export function finishJob(job, ok, resultOrError) {
  const elapsed_ms = Date.now() - job._t0;
  const record = {
    job_id: job.job_id, command: job.command, args: job.args,
    started_at: job.started_at, finished_at: new Date().toISOString(),
    elapsed_ms, ok,
    ...(ok ? { result: resultOrError } : { error: resultOrError instanceof FuseClipError ? resultOrError.toJSON() : { code: 'RUNTIME_ERROR', message: String(resultOrError?.message || resultOrError), fix: '' } }),
  };
  const logPath = recordJob(record);
  return { ...record, job_log: logPath };
}

// ---------- subprocess ----------
export function run(cmd, args, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 600_000;
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    let heartbeat = null;
    if (opts.onProgress) {
      heartbeat = setInterval(() => opts.onProgress(Date.now() - started), 30_000);
      heartbeat.unref?.();
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      if (heartbeat) clearInterval(heartbeat);
      reject(runErr('RUNTIME_TIMEOUT', `Timed out after ${Math.round(timeoutMs / 1000)}s: ${cmd} ${args.join(' ')}`, 'The input may be very long; retry — timeouts scale with input duration. If it keeps timing out, split the input first.'));
    }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (e) => {
      clearTimeout(timer); if (heartbeat) clearInterval(heartbeat);
      reject(runErr('RUNTIME_COMMAND_FAILED', `Failed to run ${cmd}: ${e.message}`, `Check that ${cmd} exists and is executable (run: fuseclip-cli doctor).`));
    });
    child.on('close', (code) => {
      clearTimeout(timer); if (heartbeat) clearInterval(heartbeat);
      const elapsed_ms = Date.now() - started;
      if (code === 0) resolve({ code, stdout, stderr, elapsed_ms });
      else reject(runErr('RUNTIME_COMMAND_FAILED', `${cmd} exited with code ${code}: ${(stderr.trim() || stdout.trim()).slice(-2000)}`, 'See the command output above; check the input file is valid media.'));
    });
  });
}
// Run a command and append {cmd, args, elapsed_ms} to trace.
export async function runT(cmd, args, opts = {}, trace = []) {
  const r = await run(cmd, args, opts);
  trace.push({ cmd, args, elapsed_ms: r.elapsed_ms });
  return r;
}
export function displayCommand(cmd, args) {
  const q = (s) => (/\s|["'$`\\]/.test(s) ? `'${String(s).replace(/'/g, `'\\''`)}'` : String(s));
  return [cmd, ...args.map(q)].join(' ');
}

// ---------- validation helpers ----------
export function requireFile(p, label = 'Input file') {
  if (p === undefined || p === null || String(p).trim() === '') {
    throw valErr('VALIDATION_MISSING_VALUE', `${label} is required but was not given.`, `Pass the ${label.toLowerCase()} as an argument, e.g. fuseclip-cli probe /path/to/video.mp4`);
  }
  const abs = path.resolve(String(p));
  let st;
  try { st = fs.statSync(abs); } catch {
    throw valErr('VALIDATION_MISSING_FILE', `${label} not found: ${p}`, 'Check the path (absolute or relative to the current directory) and that the file exists.');
  }
  if (!st.isFile()) throw valErr('VALIDATION_NOT_A_FILE', `${label} is not a file: ${p}`, 'Pass a file path, not a directory.');
  try { fs.accessSync(abs, fs.constants.R_OK); } catch {
    throw valErr('VALIDATION_NOT_READABLE', `${label} is not readable: ${p}`, 'Check file permissions (chmod +r) and ownership.');
  }
  return abs;
}
export function requireNumber(value, label, { min = null, max = null, integer = false } = {}) {
  if (value === undefined || value === null || value === '') {
    throw valErr('VALIDATION_MISSING_VALUE', `${label} is required but was not given.`, `Pass ${label}, e.g. --${label.toLowerCase().replace(/ /g, '-')} <value>`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw valErr('VALIDATION_BAD_VALUE', `${label} must be a number, got "${value}".`, `Pass a number for ${label}.`);
  if (integer && !Number.isInteger(n)) throw valErr('VALIDATION_BAD_VALUE', `${label} must be a whole number, got "${value}".`, `Pass a whole number for ${label}.`);
  if (min !== null && n < min) throw valErr('VALIDATION_OUT_OF_RANGE', `${label} must be >= ${min}, got ${n}.`, `Use a value of ${min} or more.`);
  if (max !== null && n > max) throw valErr('VALIDATION_OUT_OF_RANGE', `${label} must be <= ${max}, got ${n}.`, `Use a value of ${max} or less.`);
  return n;
}
export function requireEnum(value, label, allowed) {
  if (value === undefined || value === null || value === '') {
    throw valErr('VALIDATION_MISSING_VALUE', `${label} is required but was not given.`, `Pass one of: ${allowed.join(', ')}`);
  }
  if (!allowed.includes(String(value))) {
    throw valErr('VALIDATION_BAD_VALUE', `${label} must be one of ${allowed.join(', ')}, got "${value}".`, `Use one of: ${allowed.join(', ')}`);
  }
  return String(value);
}
export function parseCrop(value, frame) {
  const m = String(value).match(/^(\d+):(\d+):(\d+):(\d+)$/);
  if (!m) throw valErr('VALIDATION_BAD_VALUE', `Bad --crop "${value}". Expected W:H:X:Y, e.g. 1080:1920:0:0`, 'Use the format W:H:X:Y with whole numbers.');
  const [, w, h, x, y] = m.map(Number);
  if (w <= 0 || h <= 0) throw valErr('VALIDATION_BAD_VALUE', `--crop width and height must be > 0, got ${w}:${h}.`, 'Use a positive width and height.');
  if (frame && (x + w > frame.width || y + h > frame.height)) {
    throw valErr('VALIDATION_CROP_OUT_OF_FRAME', `Crop ${w}x${h} at ${x},${y} exceeds the frame ${frame.width}x${frame.height} (right edge ${x + w}, bottom edge ${y + h}).`, `Keep X+W <= ${frame.width} and Y+H <= ${frame.height}.`);
  }
  return { w, h, x, y, filter: `crop=${w}:${h}:${x}:${y}` };
}
export function parseResize(value) {
  const m = String(value).match(/^(\d+)x(\d+)$/);
  if (!m) throw valErr('VALIDATION_BAD_VALUE', `Bad --resize "${value}". Expected WxH, e.g. 1080x1920`, 'Use the format WxH with whole numbers.');
  const w = Number(m[1]), h = Number(m[2]);
  if (w <= 0 || h <= 0 || w > 7680 || h > 7680) throw valErr('VALIDATION_OUT_OF_RANGE', `--resize dimensions must be 1-7680, got ${w}x${h}.`, 'Use dimensions between 1 and 7680.');
  return { w, h, filter: `scale=${w}:${h}` };
}
export function parseRegion(value, frame) {
  const m = String(value).match(/^(\d+):(\d+):(\d+):(\d+)$/);
  if (!m) throw valErr('VALIDATION_BAD_VALUE', `Bad --region "${value}". Expected X:Y:W:H, e.g. 400:300:200:200`, 'Use the format X:Y:W:H with whole numbers.');
  const [, x, y, w, h] = m.map(Number);
  if (w <= 0 || h <= 0) throw valErr('VALIDATION_BAD_VALUE', `--region width and height must be > 0, got ${w}:${h}.`, 'Use a positive width and height.');
  if (frame && (x + w > frame.width || y + h > frame.height)) {
    throw valErr('VALIDATION_REGION_OUT_OF_FRAME', `Region ${w}x${h} at ${x},${y} exceeds the frame ${frame.width}x${frame.height}.`, `Keep X+W <= ${frame.width} and Y+H <= ${frame.height}.`);
  }
  return { x, y, w, h };
}

// ---------- output handling (atomic, unique, verified) ----------
export function ensureOutputWritable(dir) {
  ensureDir(dir);
  try { fs.accessSync(dir, fs.constants.W_OK); } catch {
    throw valErr('VALIDATION_OUTPUT_NOT_WRITABLE', `Output directory is not writable: ${dir}`, 'Choose a different --output directory or fix permissions.');
  }
}
export function resolveOutput(input, suffix, ext, opts = {}) {
  const dir = opts.output ? path.dirname(path.resolve(opts.output)) : OUTPUTS_DIR;
  ensureOutputWritable(dir);
  if (opts.output) {
    const dest = path.resolve(opts.output);
    if (fs.existsSync(dest) && !opts.force) {
      throw valErr('VALIDATION_OUTPUT_EXISTS', `Output already exists: ${dest}`, 'Pass --force to overwrite it, or choose a different --output path.');
    }
    return dest;
  }
  const base = path.basename(input, path.extname(input)).replace(/[^A-Za-z0-9._-]+/g, '_') || 'output';
  const stamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
  const rand = crypto.randomBytes(2).toString('hex');
  return path.join(OUTPUTS_DIR, `${base}-${suffix}-${stamp}-${rand}.${ext}`);
}
export function tmpPathFor(dest, jobId) {
  // Temp file in the same directory, WITH the same extension, so ffmpeg
  // can still guess the output format (a bare ".tmp-<id>" suffix breaks it).
  const ext = path.extname(dest);
  const base = dest.slice(0, dest.length - ext.length);
  return `${base}.tmp-${jobId}${ext}`;
}
export function writeTextAtomic(dest, content) {
  const tmp = tmpPathFor(dest, `${process.pid}-${Date.now()}`);
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, dest);
}
export async function verifyVideoOutput(file, label = 'Output video') {
  let info;
  try { info = await probe(file); } catch {
    throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `${label} failed verification: ffprobe could not read ${file}`, 'The render likely failed part-way; check the input file and retry. The partial output was removed.');
  }
  if (!info.has_video) throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `${label} failed verification: no video stream in ${file}`, 'The render produced a file with no video; retry, or run fuseclip-cli doctor.');
  if (!info.duration || info.duration <= 0) throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `${label} failed verification: zero duration in ${file}`, 'The render produced an empty video; retry.');
  if (!info.size || info.size < 1024) throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `${label} failed verification: file too small (${info.size} bytes) in ${file}`, 'The render produced a near-empty file; retry.');
  return { verified: true, method: 'ffprobe', duration: info.duration, size: info.size, width: info.video.width, height: info.video.height, codec: info.video.codec };
}
export function verifyTextOutput(file, format, { allowEmpty = false } = {}) {
  let st;
  try { st = fs.statSync(file); } catch {
    throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `Output file was not created: ${file}`, 'The step produced no output; retry.');
  }
  if (st.size === 0 && !allowEmpty) {
    throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `Output file is empty: ${file}`, 'The step produced an empty file; if the input genuinely has no content, that may be expected — otherwise retry.');
  }
  const content = fs.readFileSync(file, 'utf8');
  if (format === 'srt' && st.size > 0 && !content.includes('-->')) {
    throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `Output SRT is malformed (no timestamps): ${file}`, 'Regenerate the captions; the transcript may be empty.');
  }
  if (format === 'vtt' && st.size > 0 && !content.startsWith('WEBVTT')) {
    throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `Output VTT is malformed (missing WEBVTT header): ${file}`, 'Regenerate the captions.');
  }
  if (format === 'json' && st.size > 0) {
    try { JSON.parse(content); } catch {
      throw runErr('RUNTIME_OUTPUT_VERIFICATION_FAILED', `Output JSON is malformed: ${file}`, 'Regenerate the output.');
    }
  }
  return { verified: true, method: 'size+format', size: st.size, format, segments_or_lines: content.split('\n').length };
}
export async function finalizeVideo(tmp, dest, jobId) {
  const verification = await verifyVideoOutput(tmp);
  try { fs.renameSync(tmp, dest); } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw runErr('RUNTIME_OUTPUT_FINALIZE_FAILED', `Could not move finished render into place (${dest}): ${e.message}`, 'Check the output directory is writable and has free space.');
  }
  return verification;
}
export function finalizeText(tmp, dest, format, opts = {}) {
  const verification = verifyTextOutput(tmp, format, opts);
  fs.renameSync(tmp, dest);
  return verification;
}

// ---------- probe ----------
export async function probe(input) {
  const abs = requireFile(input, 'Video file');
  let stdout;
  try {
    ({ stdout } = await run(ffprobePath(), ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', abs], { timeoutMs: 120_000 }));
  } catch (e) {
    throw valErr('VALIDATION_NOT_MEDIA', `ffprobe could not read "${input}" as media.`, 'Pass a valid video or audio file (mp4, mov, mkv, mp3, wav, …).');
  }
  let data;
  try { data = JSON.parse(stdout); } catch {
    throw valErr('VALIDATION_NOT_MEDIA', `ffprobe returned unparsable output for "${input}".`, 'Pass a valid video or audio file.');
  }
  if (!data.streams || !data.streams.length) {
    throw valErr('VALIDATION_NOT_MEDIA', `"${input}" has no media streams.`, 'Pass a valid video or audio file.');
  }
  const video = (data.streams || []).find((s) => s.codec_type === 'video');
  const audio = (data.streams || []).find((s) => s.codec_type === 'audio');
  return {
    file: abs,
    format: data.format?.format_name ?? null,
    duration: data.format?.duration ? Number(data.format.duration) : null,
    size: data.format?.size ? Number(data.format.size) : null,
    bitrate: data.format?.bit_rate ? Number(data.format.bit_rate) : null,
    video: video ? { codec: video.codec_name, width: video.width, height: video.height, fps: video.r_frame_rate, pix_fmt: video.pix_fmt } : null,
    audio: audio ? { codec: audio.codec_name, sample_rate: audio.sample_rate, channels: audio.channels } : null,
    streams: (data.streams || []).map((s) => ({ type: s.codec_type, codec: s.codec_name })),
    has_audio: !!audio,
    has_video: !!video,
  };
}
export async function requireMedia(input, label = 'Video file') {
  const info = await probe(input);
  if (!info.has_video) throw valErr('VALIDATION_NO_VIDEO', `"${input}" has no video stream.`, 'Pass a video file for this operation.');
  return info;
}
export async function requireAudio(input, label = 'Input file') {
  const info = await probe(input);
  if (!info.has_audio) {
    throw valErr('VALIDATION_NO_AUDIO', `"${input}" has no audio track, so it cannot be transcribed and music cannot be mixed with it in the usual way.`, 'Use a file with an audio track, or extract audio first. (For music on a silent video, the wrapper still works — this error is only raised for transcription.)');
  }
  return info;
}

// ---------- whisper models ----------
export function listModels() {
  ensureDir(WHISPER_CACHE);
  return Object.entries(WHISPER_MODELS).map(([name, file]) => {
    const p = path.join(WHISPER_CACHE, file);
    const exists = fs.existsSync(p);
    return { name, file, url: WHISPER_BASE_URL + file, downloaded: exists, size: exists ? fs.statSync(p).size : null, path: exists ? p : null, is_default: name === DEFAULT_MODEL };
  });
}
export function modelDownloadCommand(name) {
  const file = WHISPER_MODELS[name];
  return `curl -fL -o ${path.join(WHISPER_CACHE, file)} ${WHISPER_BASE_URL}${file}`;
}
export async function downloadModel(name) {
  const file = WHISPER_MODELS[name];
  if (!file) throw valErr('VALIDATION_BAD_VALUE', `Unknown model "${name}".`, `Use one of: ${Object.keys(WHISPER_MODELS).join(', ')} (default: ${DEFAULT_MODEL})`);
  ensureDir(WHISPER_CACHE);
  const dest = path.join(WHISPER_CACHE, file);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1_000_000) return { name, file, path: dest, already_downloaded: true, size: fs.statSync(dest).size };
  const url = WHISPER_BASE_URL + file;
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const tmp = `${dest}.part`;
      await run('curl', ['-fL', '--retry', '1', '--connect-timeout', '30', '-o', tmp, url], { timeoutMs: 900_000 });
      if (fs.existsSync(tmp) && fs.statSync(tmp).size > 1_000_000) { fs.renameSync(tmp, dest); return { name, file, path: dest, already_downloaded: false, size: fs.statSync(dest).size }; }
      try { fs.unlinkSync(tmp); } catch {}
      throw new Error(`Downloaded file too small (${fs.existsSync(tmp) ? fs.statSync(tmp).size : 0} bytes)`);
    } catch (e) { lastErr = e; }
  }
  throw runErr('RUNTIME_MODEL_DOWNLOAD_FAILED', `Model download failed for "${name}" (${url}): ${lastErr?.message}.`, `Download it manually with: ${modelDownloadCommand(name)} — or run: fuseclip-cli models download ${name}`);
}
export async function ensureModel(name) {
  const file = WHISPER_MODELS[name];
  if (!file) throw valErr('VALIDATION_BAD_VALUE', `Unknown model "${name}".`, `Use one of: ${Object.keys(WHISPER_MODELS).join(', ')} (default: ${DEFAULT_MODEL})`);
  const p = path.join(WHISPER_CACHE, file);
  if (fs.existsSync(p) && fs.statSync(p).size > 1_000_000) return p;
  const dl = await downloadModel(name);
  return dl.path;
}

// ---------- transcript helpers ----------
export function srtTime(sec) {
  const ms = Math.round(sec * 1000);
  const h = String(Math.floor(ms / 3_600_000)).padStart(2, '0');
  const m = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, '0');
  const s = String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0');
  const r = String(ms % 1000).padStart(3, '0');
  return `${h}:${m}:${s},${r}`;
}
export function vttTime(sec) { return srtTime(sec).replace(',', '.'); }
export function segmentsToSrt(segments) {
  return segments.map((seg, i) => `${i + 1}\n${srtTime(seg.start)} --> ${srtTime(seg.end)}\n${seg.text.trim()}\n`).join('\n');
}
export function segmentsToVtt(segments) {
  return 'WEBVTT\n\n' + segments.map((seg) => `${vttTime(seg.start)} --> ${vttTime(seg.end)}\n${seg.text.trim()}\n`).join('\n');
}
export function segmentsToTxt(segments) { return segments.map((s) => s.text.trim()).join(' '); }
export function parseWhisperJson(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = raw.transcription || raw.segments || [];
  // Whisper timestamps may be strings ("00:00:03,000") or ms numbers.
  const tsToSec = (v) => {
    if (typeof v === 'number') return v / 1000;
    if (typeof v === 'string') {
      const m = v.trim().match(/^(?:(\d+):)?(\d+):([\d.,]+)$/);
      if (m) return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3].replace(',', '.'));
    }
    return 0;
  };
  return list.map((t) => {
    if (t.offsets) return { start: tsToSec(t.offsets.from), end: tsToSec(t.offsets.to), text: (t.text || '').trim() };
    if (t.timestamps) return { start: tsToSec(t.timestamps.from), end: tsToSec(t.timestamps.to), text: (t.text || '').trim() };
    return { start: Number(t.start ?? t.offsets?.from ?? 0) / (t.start > 1000 ? 1000 : 1) || 0, end: Number(t.end ?? t.offsets?.to ?? 0) / (t.end > 1000 ? 1000 : 1) || 0, text: (t.text || '').trim() };
  }).filter((s) => s.text);
}
export function parseSrtFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  const blocks = text.split(/\n\s*\n/).filter(Boolean);
  const segs = [];
  const toSec = (t) => { const m = t.trim().match(/(\d+):(\d+):([\d.,]+)/); if (!m) return 0; return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3].replace(',', '.')); };
  for (const b of blocks) {
    const lines = b.trim().split('\n');
    const arrow = lines.findIndex((l) => l.includes('-->'));
    if (arrow < 0) continue;
    const [a, c] = lines[arrow].split('-->');
    segs.push({ start: toSec(a), end: toSec(c), text: lines.slice(arrow + 1).join(' ').trim() });
  }
  return segs.filter((s) => s.text);
}
export function loadTranscript(input) {
  const abs = requireFile(input, 'Transcript file');
  const ext = path.extname(abs).toLowerCase();
  if (ext === '.json') {
    let raw;
    try { raw = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch {
      throw valErr('VALIDATION_BAD_VALUE', `Transcript JSON is malformed: ${input}`, 'Pass a valid JSON transcript (whisper output or {"segments":[...]}).');
    }
    if (Array.isArray(raw)) return raw;
    if (raw.segments) return raw.segments.map((s) => ({ start: Number(s.start), end: Number(s.end), text: String(s.text || '') }));
    if (raw.transcription) return parseWhisperJson(abs);
    return [];
  }
  if (ext === '.srt' || ext === '.vtt') return parseSrtFile(abs);
  throw valErr('VALIDATION_BAD_VALUE', `Unsupported transcript format "${ext}" — use .json, .srt or .vtt`, 'Convert the transcript to .json, .srt or .vtt first.');
}

// ---------- transcribe ----------
export async function transcribe(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Video/audio file');
  const model = opts.model || DEFAULT_MODEL;
  if (!WHISPER_MODELS[model]) throw valErr('VALIDATION_BAD_VALUE', `Unknown model "${model}".`, `Use one of: ${Object.keys(WHISPER_MODELS).join(', ')} (default: ${DEFAULT_MODEL})`);
  const language = requireEnum(opts.language || 'en', 'Language', ['en', 'auto', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'ja', 'zh', 'ar', 'hi', 'ur']);
  const format = requireEnum(opts.format || 'srt', 'Format', ['srt', 'vtt', 'json', 'txt']);
  if (!fs.existsSync(BUNDLED_WHISPER)) throw runErr('RUNTIME_NOT_FOUND', `Bundled whisper-cli not found at ${BUNDLED_WHISPER}`, 'Re-run the FuseClip installer, or run fuseclip-cli doctor.');
  const media = await probe(abs);
  if (!media.has_audio) {
    throw valErr('VALIDATION_NO_AUDIO', `"${input}" has no audio track, so there is nothing to transcribe.`, 'Use a file with an audio track.');
  }
  const modelFile = WHISPER_MODELS[model];
  const expectedModelPath = path.join(WHISPER_CACHE, modelFile);
  const modelPath = opts.dryRun
    ? expectedModelPath // dry run must not download anything
    : await ensureModel(model);
  const dest = resolveOutput(abs, `transcript-${model}`, format, opts);
  const tmpDest = tmpPathFor(dest, jobId);
  const ffmpegTimeout = Math.max(900_000, Math.min(7_200_000, Math.ceil((media.duration || 60) * 15_000)));
  const whisperTimeout = Math.max(1_800_000, Math.min(7_200_000, Math.ceil((media.duration || 60) * 60_000)));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuseclip-transcribe-'));
  try {
    const wav = path.join(tmp, 'audio.wav');
    const extractArgs = ['-y', '-v', 'error', '-i', abs, '-vn', '-ac', '1', '-ar', '16000', '-f', 'wav', wav];
    const base = path.join(tmp, 'out');
    const flag = { srt: '--output-srt', vtt: '--output-vtt', json: '--output-json', txt: '--output-txt' }[format];
    const whisperArgs = ['-m', modelPath, '-f', wav, '-l', language, flag, '--output-json-full', '--output-file', base, '--no-prints'];
    if (opts.dryRun) {
      return { ok: true, job_id: jobId, command: 'transcribe', elapsed_ms: Date.now() - t0, dry_run: true, input: abs, output: dest, model, language, format, model_downloaded: fs.existsSync(expectedModelPath), model_download_command: fs.existsSync(expectedModelPath) ? null : modelDownloadCommand(model), commands: [{ cmd: ffmpegPath(), args: extractArgs, display: displayCommand(ffmpegPath(), extractArgs) }, { cmd: BUNDLED_WHISPER, args: whisperArgs, display: displayCommand(BUNDLED_WHISPER, whisperArgs) }], verification: null, note: 'Dry run — nothing was executed and no output was written.' };
    }
    await runT(ffmpegPath(), extractArgs, { timeoutMs: ffmpegTimeout, onProgress: opts.onProgress }, trace);
    await runT(BUNDLED_WHISPER, whisperArgs, { timeoutMs: whisperTimeout, onProgress: opts.onProgress }, trace);
    let outPath = `${base}.${format}`;
    if (!fs.existsSync(outPath)) {
      const jsonPath = `${base}.json`;
      if (!fs.existsSync(jsonPath)) throw runErr('RUNTIME_COMMAND_FAILED', 'whisper-cli produced no output file.', 'Retry the transcription; if it keeps failing, try a different model (e.g. tiny).');
      const segs = parseWhisperJson(jsonPath);
      const content = format === 'srt' ? segmentsToSrt(segs) : format === 'vtt' ? segmentsToVtt(segs) : format === 'txt' ? segmentsToTxt(segs) : JSON.stringify({ segments: segs }, null, 2);
      fs.writeFileSync(outPath, content);
    }
    const segments = fs.existsSync(`${base}.json`) ? parseWhisperJson(`${base}.json`) : [];
    fs.copyFileSync(outPath, tmpDest);
    const verification = verifyTextOutput(tmpDest, format, { allowEmpty: segments.length === 0 });
    fs.renameSync(tmpDest, dest);
    const sidecar = dest.replace(/\.[^.]+$/, '.segments.json');
    writeTextAtomic(sidecar, JSON.stringify({ input: abs, model, language, segments }, null, 2));
    return { ok: true, job_id: jobId, command: 'transcribe', elapsed_ms: Date.now() - t0, input: abs, output: dest, output_size: verification.size, model, language, format, segments: segments.length, segments_file: sidecar, segments_preview: segments.slice(0, 5), note: segments.length === 0 ? 'No speech detected — empty transcript is a successful result, not an error.' : undefined, commands: trace, verification };
  } catch (e) {
    try { fs.unlinkSync(tmpDest); } catch {}
    throw e;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------- captions ----------
// The REAL caption presets are the app's own 18 (REAL-PRESETS.md, extracted
// read-only from the app bundle). The wrapper never renders them — it only
// selects one, and the app renders it. The old ASS burn-in renderer
// (assStyle / segmentsToAss / the ffmpeg `ass=` filter branch) is deleted:
// it was a local fake of the app's WebCodecs canvas burn. See real-presets.json.
import { createRequire } from 'node:module';
const requireJson = createRequire(import.meta.url);
export const REAL_CAPTION_PRESETS = requireJson('./real-presets.json');
export const REAL_CAPTION_PRESET_IDS = REAL_CAPTION_PRESETS.map((p) => p.id);

export async function captions(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Input file');
  const ext = path.extname(abs).toLowerCase();
  const format = requireEnum(opts.format || 'srt', 'Format', ['srt', 'vtt', 'json', 'txt']);
  let segments;
  let video = null;
  let innerTrace = [];
  if (['.json', '.srt', '.vtt'].includes(ext)) {
    segments = loadTranscript(abs);
  } else {
    const media = await probe(abs);
    if (!media.has_audio) throw valErr('VALIDATION_NO_AUDIO', `"${input}" has no audio track, so there is nothing to caption.`, 'Use a file with an audio track, or pass a transcript file instead.');
    const tr = await transcribe(abs, { model: opts.model || DEFAULT_MODEL, language: opts.language || 'en', format: 'json', jobId, dryRun: opts.dryRun, onProgress: opts.onProgress });
    if (opts.dryRun) {
      return { ...tr, command: 'captions', dry_run: true, note: 'Dry run — transcription commands shown; caption step runs nothing extra.' };
    }
    innerTrace = tr.commands || [];
    segments = loadTranscript(tr.segments_file);
    video = abs;
  }
  if (!segments.length) {
    return { ok: true, job_id: jobId, command: 'captions', elapsed_ms: Date.now() - t0, input: abs, output: null, segments: 0, note: 'No speech segments found — nothing to caption. This is a successful result, not an error.', commands: innerTrace, verification: null };
  }
  if (opts.burnIn) {
    throw valErr('VALIDATION_UNSUPPORTED', 'Burn-in is NOT done by the wrapper any more: captions are rendered by the FuseClip app itself (WebCodecs canvas burn with the real caption presets).', 'Render in the app via the driver: fuseclip-cli app open <video>, then select a preset and render there — or use the web wizard Step 4, which hands the project to the app. Caption files (SRT/VTT/JSON/TXT) are still exported by this command without --burn-in.');
  }
  const content = format === 'srt' ? segmentsToSrt(segments) : format === 'vtt' ? segmentsToVtt(segments) : format === 'txt' ? segmentsToTxt(segments) : JSON.stringify({ segments }, null, 2);
  const dest = resolveOutput(video || abs, 'captions', format === 'json' ? 'json' : format, opts);
  const tmpDest = tmpPathFor(dest, jobId);
  if (opts.dryRun) {
    return { ok: true, job_id: jobId, command: 'captions', elapsed_ms: Date.now() - t0, dry_run: true, input: abs, output: dest, format, segments: segments.length, commands: innerTrace, verification: null, note: 'Dry run — the caption file would be written from the transcript; no command runs for transcript-to-caption conversion.' };
  }
  fs.writeFileSync(tmpDest, content);
  const verification = finalizeText(tmpDest, dest, format, {});
  return { ok: true, job_id: jobId, command: 'captions', elapsed_ms: Date.now() - t0, input: abs, format, segments: segments.length, output: dest, output_size: verification.size, commands: innerTrace, verification };
}

// ---------- video filters ----------
export function buildVideoFilter(opts = {}, frame = null) {
  const filters = [];
  if (opts.crop) filters.push(parseCrop(opts.crop, frame).filter);
  if (opts.rotate) {
    const r = String(opts.rotate);
    if (r === '90') filters.push('transpose=1');
    else if (r === '180') filters.push('transpose=1,transpose=1');
    else if (r === '270') filters.push('transpose=2');
    else throw valErr('VALIDATION_BAD_VALUE', `Bad --rotate "${r}".`, 'Use 90, 180 or 270.');
  }
  if (opts.flip) {
    if (opts.flip === 'h') filters.push('hflip');
    else if (opts.flip === 'v') filters.push('vflip');
    else throw valErr('VALIDATION_BAD_VALUE', `Bad --flip "${opts.flip}".`, 'Use h or v.');
  }
  if (opts.resize) filters.push(parseResize(opts.resize).filter);
  if (opts.fps != null) {
    const n = requireNumber(opts.fps, 'FPS', { min: 1, max: 120 });
    filters.push(`fps=${n}`);
  }
  if (opts.crf != null) requireNumber(opts.crf, 'CRF', { min: 0, max: 51, integer: true });
  return filters;
}
function audioArgs(hasAudio) { return hasAudio ? ['-c:a', 'aac'] : ['-an']; }
function videoTimeoutFor(duration) { return Math.max(900_000, Math.min(7_200_000, Math.ceil((duration || 60) * 15_000))); }

export async function trim(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Input video');
  const media = await requireMedia(abs, 'Input video');
  const start = requireNumber(opts.start ?? 0, 'Start', { min: 0 });
  let end = null;
  if (opts.duration != null) {
    const d = requireNumber(opts.duration, 'Duration', { min: 0.01 });
    end = start + d;
  } else if (opts.end != null) {
    end = requireNumber(opts.end, 'End', { min: 0 });
  } else {
    throw valErr('VALIDATION_MISSING_VALUE', 'trim needs --end or --duration.', 'Pass --end <seconds> or --duration <seconds>, e.g. fuseclip-cli trim video.mp4 --start 2 --end 12');
  }
  if (end <= start) throw valErr('VALIDATION_BAD_VALUE', `--end (${end}) must be after --start (${start}).`, 'Use an end time greater than the start time.');
  if (media.duration && end > media.duration + 0.5) {
    throw valErr('VALIDATION_OUT_OF_RANGE', `--end (${end}s) is beyond the video duration (${media.duration}s).`, `Use an end time <= ${media.duration}s.`);
  }
  const dest = resolveOutput(abs, `trim-${start}-${end}`, 'mp4', opts);
  const tmpDest = tmpPathFor(dest, jobId);
  const ffArgs = ['-y', '-v', 'error', '-ss', String(start), '-to', String(end), '-i', abs, '-c:v', 'libx264', '-crf', '20', '-preset', 'fast', '-pix_fmt', 'yuv420p', ...audioArgs(media.has_audio), tmpDest];
  if (opts.dryRun) {
    return { ok: true, job_id: jobId, command: 'trim', elapsed_ms: Date.now() - t0, dry_run: true, input: abs, output: dest, start, end, duration: end - start, commands: [{ cmd: ffmpegPath(), args: ffArgs, display: displayCommand(ffmpegPath(), ffArgs) }], verification: null, note: 'Dry run — nothing was executed and no output was written.' };
  }
  try {
    await runT(ffmpegPath(), ffArgs, { timeoutMs: videoTimeoutFor(end - start), onProgress: opts.onProgress }, trace);
    const verification = await finalizeVideo(tmpDest, dest, jobId);
    return { ok: true, job_id: jobId, command: 'trim', elapsed_ms: Date.now() - t0, input: abs, start, end, duration: end - start, output: dest, output_size: verification.size, output_duration: verification.duration, commands: trace, verification };
  } catch (e) { try { fs.unlinkSync(tmpDest); } catch {} throw e; }
}

export async function edit(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Input video');
  const media = await requireMedia(abs, 'Input video');
  const frame = media.video ? { width: media.video.width, height: media.video.height } : null;
  const filters = buildVideoFilter(opts, frame);
  let start = null, end = null;
  if (opts.start != null) start = requireNumber(opts.start, 'Start', { min: 0 });
  if (opts.end != null) end = requireNumber(opts.end, 'End', { min: 0 });
  if (start !== null && end !== null && end <= start) throw valErr('VALIDATION_BAD_VALUE', `--end (${end}) must be after --start (${start}).`, 'Use an end time greater than the start time.');
  if (end !== null && media.duration && end > media.duration + 0.5) throw valErr('VALIDATION_OUT_OF_RANGE', `--end (${end}s) is beyond the video duration (${media.duration}s).`, `Use an end time <= ${media.duration}s.`);
  if (!filters.length && start === null && end === null) {
    throw valErr('VALIDATION_MISSING_VALUE', 'edit needs at least one change.', 'Pass at least one of --crop, --resize, --rotate, --flip, --fps, --start/--end.');
  }
  const dest = resolveOutput(abs, 'edited', 'mp4', opts);
  const tmpDest = tmpPathFor(dest, jobId);
  const args = ['-y', '-v', 'error'];
  if (start !== null) args.push('-ss', String(start));
  if (end !== null) args.push('-to', String(end));
  args.push('-i', abs);
  if (filters.length) args.push('-vf', filters.join(','));
  args.push('-c:v', 'libx264', '-crf', String(opts.crf ?? 20), '-preset', 'fast', '-pix_fmt', 'yuv420p', ...audioArgs(media.has_audio), tmpDest);
  if (opts.dryRun) {
    return { ok: true, job_id: jobId, command: 'edit', elapsed_ms: Date.now() - t0, dry_run: true, input: abs, output: dest, filters: filters.join(',') || '(none)', start, end, commands: [{ cmd: ffmpegPath(), args, display: displayCommand(ffmpegPath(), args) }], verification: null, note: 'Dry run — nothing was executed and no output was written.' };
  }
  try {
    await runT(ffmpegPath(), args, { timeoutMs: videoTimeoutFor(media.duration), onProgress: opts.onProgress }, trace);
    const verification = await finalizeVideo(tmpDest, dest, jobId);
    return { ok: true, job_id: jobId, command: 'edit', elapsed_ms: Date.now() - t0, input: abs, filters: filters.join(',') || '(none)', start, end, output: dest, output_size: verification.size, output_duration: verification.duration, commands: trace, verification };
  } catch (e) { try { fs.unlinkSync(tmpDest); } catch {} throw e; }
}

export async function exportVideo(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Input video');
  const media = await requireMedia(abs, 'Input video');
  const presetId = opts.preset || '9:16';
  const preset = EXPORT_PRESETS[presetId];
  if (!preset) throw valErr('VALIDATION_BAD_VALUE', `Unknown preset "${presetId}".`, `Use one of: ${Object.keys(EXPORT_PRESETS).join(', ')}`);
  const crf = opts.crf != null ? requireNumber(opts.crf, 'CRF', { min: 0, max: 51, integer: true }) : 20;
  let fps = null;
  if (opts.fps != null) fps = requireNumber(opts.fps, 'FPS', { min: 1, max: 120 });
  const dest = resolveOutput(abs, `export-${presetId}`.replace(':', 'x'), 'mp4', opts);
  const tmpDest = tmpPathFor(dest, jobId);
  const filters = [`scale=${preset.width}:${preset.height}:force_original_aspect_ratio=increase`, `crop=${preset.width}:${preset.height}`];
  if (fps) filters.push(`fps=${fps}`);
  const ffArgs = ['-y', '-v', 'error', '-i', abs, '-vf', filters.join(','), '-c:v', 'libx264', '-crf', String(crf), '-preset', 'fast', '-pix_fmt', 'yuv420p', ...audioArgs(media.has_audio), '-movflags', '+faststart', tmpDest];
  if (opts.dryRun) {
    return { ok: true, job_id: jobId, command: 'export', elapsed_ms: Date.now() - t0, dry_run: true, input: abs, output: dest, preset: presetId, width: preset.width, height: preset.height, crf, fps, commands: [{ cmd: ffmpegPath(), args: ffArgs, display: displayCommand(ffmpegPath(), ffArgs) }], verification: null, note: 'Dry run — nothing was executed and no output was written.' };
  }
  try {
    await runT(ffmpegPath(), ffArgs, { timeoutMs: videoTimeoutFor(media.duration), onProgress: opts.onProgress }, trace);
    const verification = await finalizeVideo(tmpDest, dest, jobId);
    return { ok: true, job_id: jobId, command: 'export', elapsed_ms: Date.now() - t0, input: abs, preset: presetId, width: preset.width, height: preset.height, crf, fps, output: dest, output_size: verification.size, output_duration: verification.duration, commands: trace, verification };
  } catch (e) { try { fs.unlinkSync(tmpDest); } catch {} throw e; }
}

// ---------- viral clips ----------
const HOOK_WORDS = ['what', 'why', 'how', 'secret', 'mistake', 'never', 'always', 'stop', 'nobody', 'everyone', 'truth', 'lie', 'free', 'exactly', 'warning', 'shocking', 'insane', 'crazy', 'best', 'worst', 'first', 'last'];
const PAYOFF_WORDS = ['because', 'so', 'finally', 'result', 'actually', 'turns out', 'realized', 'learned', 'changed', 'worked', 'proved', 'answer'];
export function scoreViralClips(segments, opts = {}) {
  const min = Number(opts.min ?? 15), max = Number(opts.max ?? 60), target = Number(opts.target ?? 30), count = Number(opts.count ?? 5);
  if (!segments.length) return [];
  const cands = [];
  for (let i = 0; i < segments.length; i++) {
    let text = '', start = segments[i].start, end = segments[i].end, j = i;
    while (j < segments.length && (segments[j].end - start) <= max) {
      text += ' ' + segments[j].text;
      end = segments[j].end;
      const dur = end - start;
      if (dur >= min) {
        const lower = text.toLowerCase();
        let score = 50;
        const reasons = [];
        const hookHits = HOOK_WORDS.filter((w) => lower.includes(w));
        if (hookHits.length) { score += Math.min(20, hookHits.length * 5); reasons.push(`hook words: ${hookHits.slice(0, 3).join(', ')}`); }
        if (text.includes('?')) { score += 10; reasons.push('contains a question'); }
        if (/\d/.test(text)) { score += 5; reasons.push('contains a number'); }
        const payoffHits = PAYOFF_WORDS.filter((w) => lower.includes(w));
        if (payoffHits.length) { score += Math.min(10, payoffHits.length * 5); reasons.push(`payoff words: ${payoffHits.slice(0, 2).join(', ')}`); }
        score -= Math.abs(dur - target) * 0.5;
        cands.push({ start, end, duration: Math.round(dur * 10) / 10, score: Math.round(score), text: text.trim(), reasons });
      }
      j++;
    }
  }
  cands.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= count) break;
    if (picked.some((p) => c.start < p.end && p.start < c.end)) continue;
    picked.push(c);
  }
  return picked.sort((a, b) => a.start - b.start);
}

export async function viralClips(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Input file');
  const count = requireNumber(opts.count ?? 5, 'Count', { min: 1, max: 50, integer: true });
  const min = requireNumber(opts.min ?? 15, 'Min duration', { min: 1 });
  const max = requireNumber(opts.max ?? 60, 'Max duration', { min: 1 });
  const target = requireNumber(opts.target ?? 30, 'Target duration', { min: 1 });
  if (max <= min) throw valErr('VALIDATION_BAD_VALUE', `--max (${max}) must be greater than --min (${min}).`, 'Use a max longer than the min.');
  if (target < min || target > max) throw valErr('VALIDATION_OUT_OF_RANGE', `--target (${target}) must be between --min (${min}) and --max (${max}).`, `Use a target between ${min} and ${max}.`);
  const ext = path.extname(abs).toLowerCase();
  let segments;
  if (['.json', '.srt', '.vtt'].includes(ext)) {
    segments = loadTranscript(abs);
  } else {
    const tr = await transcribe(abs, { model: opts.model || DEFAULT_MODEL, language: opts.language || 'en', format: 'json', jobId, dryRun: opts.dryRun, onProgress: opts.onProgress });
    if (opts.dryRun) return { ...tr, command: 'viral-clips', dry_run: true, note: 'Dry run — transcription commands shown; scoring runs nothing.' };
    trace.push(...(tr.commands || []));
    segments = loadTranscript(tr.segments_file);
  }
  const clips = scoreViralClips(segments, { count, min, max, target });
  const result = { ok: true, job_id: jobId, command: 'viral-clips', elapsed_ms: Date.now() - t0, input: abs, segments: segments.length, count_requested: count, clips, scoring: 'DRAFT — deterministic keyword scoring, NOT FuseClip viral discovery', scoring_detail: 'Deterministic, no LLM: base 50 + hook words (up to +20) + question (+10) + number (+5) + payoff words (up to +10), minus 0.5 per second away from target duration. Overlapping windows are de-duplicated, highest score kept.', note: "FuseClip's own discovery needs a configured AI provider; run it in the app via the driver.", commands: trace, verification: null, ...(segments.length === 0 ? { note2: 'No speech segments — no clips can be found. This is a successful result, not an error.' } : {}) };
  if (opts.output) {
    const dest = resolveOutput(abs, 'viral-clips', 'json', opts);
    const tmpDest = tmpPathFor(dest, jobId);
    if (opts.dryRun) { result.dry_run = true; result.output = dest; result.note = 'Dry run — nothing was executed and no output was written.'; return result; }
    fs.writeFileSync(tmpDest, JSON.stringify(result, null, 2));
    const verification = finalizeText(tmpDest, dest, 'json', {});
    result.output = dest;
    result.output_size = verification.size;
    result.verification = verification;
  }
  return result;
}

// ---------- music / watermark / face-blur ----------
export async function addMusic(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Input video');
  const media = await requireMedia(abs, 'Input video');
  const music = requireFile(opts.music, 'Music file');
  const musicInfo = await probe(music);
  if (!musicInfo.has_audio) throw valErr('VALIDATION_NO_AUDIO', `Music file "${opts.music}" has no audio track.`, 'Pass an audio file (mp3, wav, m4a, …).');
  const volume = requireNumber(opts.volume ?? 0.3, 'Volume', { min: 0, max: 1 });
  const dest = resolveOutput(abs, 'music', 'mp4', opts);
  const tmpDest = tmpPathFor(dest, jobId);
  let ffArgs;
  if (media.has_audio) {
    ffArgs = ['-y', '-v', 'error', '-i', abs, '-i', music, '-filter_complex', `[0:a]volume=1[a0];[1:a]volume=${volume}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=0[a]`, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', tmpDest];
  } else {
    // Silent video: music becomes the only audio track (stated clearly, not a cryptic failure).
    ffArgs = ['-y', '-v', 'error', '-i', abs, '-i', music, '-filter_complex', `[1:a]volume=${volume}[a]`, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', tmpDest];
  }
  if (opts.dryRun) {
    return { ok: true, job_id: jobId, command: 'music', elapsed_ms: Date.now() - t0, dry_run: true, input: abs, music, volume, output: dest, note: media.has_audio ? 'Dry run — nothing was executed.' : 'Dry run — input video has no audio; music would become its only audio track.', commands: [{ cmd: ffmpegPath(), args: ffArgs, display: displayCommand(ffmpegPath(), ffArgs) }], verification: null };
  }
  try {
    await runT(ffmpegPath(), ffArgs, { timeoutMs: videoTimeoutFor(media.duration), onProgress: opts.onProgress }, trace);
    const verification = await finalizeVideo(tmpDest, dest, jobId);
    return { ok: true, job_id: jobId, command: 'music', elapsed_ms: Date.now() - t0, input: abs, music, volume, output: dest, output_size: verification.size, output_duration: verification.duration, note: media.has_audio ? undefined : 'Input video had no audio; music is now its only audio track.', commands: trace, verification };
  } catch (e) { try { fs.unlinkSync(tmpDest); } catch {} throw e; }
}

const WATERMARK_POSITIONS = {
  'top-left': '10:10', 'top-right': 'W-w-10:10', 'bottom-left': '10:H-h-10', 'bottom-right': 'W-w-10:H-h-10', 'center': '(W-w)/2:(H-h)/2',
};
export async function watermark(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Input video');
  const media = await requireMedia(abs, 'Input video');
  const image = requireFile(opts.image, 'Watermark image');
  const imageInfo = await probe(image);
  if (!imageInfo.has_video && !/\.(png|jpg|jpeg|webp)$/i.test(image)) {
    throw valErr('VALIDATION_NOT_MEDIA', `Watermark file "${opts.image}" is not an image.`, 'Pass a PNG/JPG/WebP image.');
  }
  const pos = WATERMARK_POSITIONS[opts.position || 'bottom-right'];
  if (!pos) throw valErr('VALIDATION_BAD_VALUE', `Bad --position "${opts.position}".`, `Use one of: ${Object.keys(WATERMARK_POSITIONS).join(', ')}`);
  const opacity = requireNumber(opts.opacity ?? 0.7, 'Opacity', { min: 0, max: 1 });
  const dest = resolveOutput(abs, 'watermarked', 'mp4', opts);
  const tmpDest = tmpPathFor(dest, jobId);
  const ffArgs = ['-y', '-v', 'error', '-i', abs, '-i', image, '-filter_complex', `[1:v]format=rgba,colorchannelmixer=aa=${opacity}[wm];[0:v][wm]overlay=${pos}`, ...audioArgs(media.has_audio), '-c:v', 'libx264', '-crf', '20', '-preset', 'fast', '-pix_fmt', 'yuv420p', tmpDest];
  if (opts.dryRun) {
    return { ok: true, job_id: jobId, command: 'watermark', elapsed_ms: Date.now() - t0, dry_run: true, input: abs, image, position: opts.position || 'bottom-right', opacity, output: dest, commands: [{ cmd: ffmpegPath(), args: ffArgs, display: displayCommand(ffmpegPath(), ffArgs) }], verification: null, note: 'Dry run — nothing was executed and no output was written.' };
  }
  try {
    await runT(ffmpegPath(), ffArgs, { timeoutMs: videoTimeoutFor(media.duration), onProgress: opts.onProgress }, trace);
    const verification = await finalizeVideo(tmpDest, dest, jobId);
    return { ok: true, job_id: jobId, command: 'watermark', elapsed_ms: Date.now() - t0, input: abs, image, position: opts.position || 'bottom-right', opacity, output: dest, output_size: verification.size, output_duration: verification.duration, commands: trace, verification };
  } catch (e) { try { fs.unlinkSync(tmpDest); } catch {} throw e; }
}

export async function faceBlur(input, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const trace = [];
  const abs = requireFile(input, 'Input video');
  const media = await requireMedia(abs, 'Input video');
  if (opts.auto) throw valErr('VALIDATION_UNSUPPORTED', 'Auto face detection (--auto) is NOT available headless: it needs the FuseClip GUI face-tracking.', 'Use --region X:Y:W:H to blur a fixed region, or open the clip in the FuseClip GUI.');
  if (!opts.region) throw valErr('VALIDATION_MISSING_VALUE', 'face-blur needs --region X:Y:W:H (e.g. 400:300:200:200).', 'Pass --region X:Y:W:H, or use the FuseClip GUI for automatic face detection.');
  const frame = media.video ? { width: media.video.width, height: media.video.height } : null;
  const region = parseRegion(opts.region, frame);
  let start = null, end = null;
  if (opts.start != null) start = requireNumber(opts.start, 'Start', { min: 0 });
  if (opts.end != null) end = requireNumber(opts.end, 'End', { min: 0 });
  if (start !== null && end !== null && end <= start) throw valErr('VALIDATION_BAD_VALUE', `--end (${end}) must be after --start (${start}).`, 'Use an end time greater than the start time.');
  const dest = resolveOutput(abs, 'faceblur', 'mp4', opts);
  const tmpDest = tmpPathFor(dest, jobId);
  const filter = `[0:v]crop=${region.w}:${region.h}:${region.x}:${region.y},boxblur=12:2[blur];[0:v][blur]overlay=${region.x}:${region.y}`;
  const args = ['-y', '-v', 'error'];
  if (start !== null) args.push('-ss', String(start));
  if (end !== null) args.push('-to', String(end));
  args.push('-i', abs, '-filter_complex', filter, ...audioArgs(media.has_audio), '-c:v', 'libx264', '-crf', '20', '-preset', 'fast', '-pix_fmt', 'yuv420p', tmpDest);
  if (opts.dryRun) {
    return { ok: true, job_id: jobId, command: 'face-blur', elapsed_ms: Date.now() - t0, dry_run: true, input: abs, output: dest, region, start, end, commands: [{ cmd: ffmpegPath(), args, display: displayCommand(ffmpegPath(), args) }], verification: null, note: 'Dry run — nothing was executed and no output was written.' };
  }
  try {
    await runT(ffmpegPath(), args, { timeoutMs: videoTimeoutFor(media.duration), onProgress: opts.onProgress }, trace);
    const verification = await finalizeVideo(tmpDest, dest, jobId);
    return { ok: true, job_id: jobId, command: 'face-blur', elapsed_ms: Date.now() - t0, input: abs, region, start, end, note: 'Fixed-region blur only. Automatic face detection is GUI-only.', output: dest, output_size: verification.size, output_duration: verification.duration, commands: trace, verification };
  } catch (e) { try { fs.unlinkSync(tmpDest); } catch {} throw e; }
}

// ---------- status / settings / presets / fonts / projects ----------
export function status() {
  const t0 = Date.now();
  return {
    ok: true, job_id: newJobId(), command: 'status', elapsed_ms: Date.now() - t0,
    app: 'FuseClip', version: '0.75.1', electron: '43.4.1',
    installed_at: FUSECLIP_HOME, command_binary: 'fuseclip',
    ffmpeg: ffmpegPath(), ffmpeg_exists: fs.existsSync(BUNDLED_FFMPEG),
    whisper_cli: BUNDLED_WHISPER, whisper_exists: fs.existsSync(BUNDLED_WHISPER),
    ffprobe: ffprobePath(),
    face_models: fs.existsSync(FACE_MODELS_DIR) ? fs.readdirSync(FACE_MODELS_DIR) : [],
    models_cache: WHISPER_CACHE,
    models_downloaded: listModels().filter((m) => m.downloaded).map((m) => m.name),
    settings_exists: fs.existsSync(SETTINGS_PATH),
    display: process.env.DISPLAY || null,
    wrapper: 'fuseclip-mcp (CLI + MCP + Web UI + app driver)',
    app_driver: path.join(MCP_DIR, 'app-driver.mjs'),
    app_driver_exists: fs.existsSync(path.join(MCP_DIR, 'app-driver.mjs')),
    cdp_port: 9222,
    provider: appProviderStatus(),
    real_caption_presets: REAL_CAPTION_PRESETS.length,
    commands: [], verification: null, input: null, output: null,
  };
}

const REDACT = /key|token|password|secret|api/i;
export function settingsShow() {
  const t0 = Date.now();
  if (!fs.existsSync(SETTINGS_PATH)) return { ok: true, job_id: newJobId(), command: 'settings', elapsed_ms: Date.now() - t0, settings_path: SETTINGS_PATH, exists: false, settings: {}, commands: [], verification: null, input: null, output: null };
  const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
  const redacted = {};
  for (const [k, v] of Object.entries(raw)) {
    redacted[k] = REDACT.test(k) ? (v ? '***REDACTED***' : v) : (typeof v === 'string' && v.length > 500 ? v.slice(0, 500) + '… [truncated]' : v);
  }
  return { ok: true, job_id: newJobId(), command: 'settings', elapsed_ms: Date.now() - t0, settings_path: SETTINGS_PATH, exists: true, settings: redacted, commands: [], verification: null, input: null, output: null };
}
export function listPresets() {
  const t0 = Date.now();
  return { ok: true, job_id: newJobId(), command: 'presets', elapsed_ms: Date.now() - t0, presets: REAL_CAPTION_PRESETS, count: REAL_CAPTION_PRESETS.length, note: 'Rendered by FuseClip itself — the wrapper only selects it.', source: 'REAL-PRESETS.md (read-only bundle extraction); ids verified against the app bundle.', commands: [], verification: null, input: null, output: null };
}
export function listExportPresets() {
  const t0 = Date.now();
  return { ok: true, job_id: newJobId(), command: 'export-presets', elapsed_ms: Date.now() - t0, presets: Object.entries(EXPORT_PRESETS).map(([id, p]) => ({ id, ...p })), note: 'Local ffmpeg export sizes — not caption presets.', commands: [], verification: null, input: null, output: null };
}
export async function listFonts() {
  const t0 = Date.now();
  try {
    const { stdout } = await run('fc-list', [':', 'family', 'style'], { timeoutMs: 30_000 });
    const names = [...new Set(stdout.split('\n').map((l) => l.split(':')[1]?.trim()).filter(Boolean))].sort();
    return { ok: true, job_id: newJobId(), command: 'fonts', elapsed_ms: Date.now() - t0, count: names.length, fonts: names.slice(0, 200), note: names.length > 200 ? 'First 200 shown' : undefined, commands: [], verification: null, input: null, output: null };
  } catch {
    return { ok: true, job_id: newJobId(), command: 'fonts', elapsed_ms: Date.now() - t0, count: 0, fonts: ['DejaVu Sans', 'DejaVu Serif', 'DejaVu Sans Mono'], note: 'fc-list unavailable; showing known system fonts only', commands: [], verification: null, input: null, output: null };
  }
}
export function openApp(target) {
  const t0 = Date.now();
  const launcher = fs.existsSync(FUSECLIP_BIN) ? FUSECLIP_BIN : FUSECLIP_LAUNCHER;
  if (!fs.existsSync(launcher)) throw runErr('RUNTIME_NOT_FOUND', `FuseClip launcher not found at ${launcher}`, 'Re-run the FuseClip installer, or run fuseclip-cli doctor.');
  const resolved = target ? requireFile(target, 'File to open') : null;
  const args = resolved ? [resolved] : [];
  const useXvfb = !process.env.DISPLAY;
  const cmd = useXvfb ? 'xvfb-run' : launcher;
  const cmdArgs = useXvfb ? ['-a', launcher, ...args] : args;
  const child = spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' });
  child.unref();
  return { ok: true, job_id: newJobId(), command: 'open', elapsed_ms: Date.now() - t0, launcher, pid: child.pid, target: resolved, xvfb: useXvfb, note: useXvfb ? 'No DISPLAY — launched under xvfb-run (virtual display). The GUI is not visible here.' : 'Launched with the current display.', commands: [{ cmd, args: cmdArgs, display: displayCommand(cmd, cmdArgs) }], verification: null, input: resolved, output: null };
}

// ---------- wrapper projects ----------
export function listWrapperProjects() {
  ensureDir(PROJECTS_DIR);
  const files = fs.readdirSync(PROJECTS_DIR).filter((f) => f.endsWith('.json'));
  return files.map((f) => { try { return JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, f), 'utf8')); } catch { return { id: f, error: 'unparsable' }; } });
}
// --- Real FuseClip app projects (~/.config/fuseclip/projects/) ---
// These are the files the APP reads and writes (see REAL-PRESETS.md §(b):
// filename = sanitised id + .json, atomic tmp+rename write, no validation
// on read). They are SEPARATE from the wrapper's own handoff projects in
// ~/workspace/fuseclip-mcp/projects/ (createProject/listWrapperProjects),
// which the app never reads — those are only the wrapper's own bookkeeping.
export function sanitizeAppProjectId(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, '_') || 'project';
}
export function appProjectPath(id) {
  return path.join(FUSECLIP_PROJECTS_DIR, `${sanitizeAppProjectId(id)}.json`);
}
export function listFuseClipProjects() {
  if (!fs.existsSync(FUSECLIP_PROJECTS_DIR)) return [];
  return fs.readdirSync(FUSECLIP_PROJECTS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const file = path.join(FUSECLIP_PROJECTS_DIR, f);
      try {
        const p = JSON.parse(fs.readFileSync(file, 'utf8'));
        return { id: p.id || f.replace(/\.json$/, ''), title: p.title ?? null, filePath: p.filePath ?? null, step: p.step ?? null, workflowMode: p.workflowMode ?? null, duration: p.duration ?? null, selectedPresetId: p.selectedPresetId ?? null, viralClips: Array.isArray(p.viralClips) ? p.viralClips.length : 0, savedClipPaths: p.savedClipPaths || {}, savedPath: p.savedPath ?? null, updatedAt: p.updatedAt ?? null, file };
      } catch { return { id: f.replace(/\.json$/, ''), error: 'unparsable', file }; }
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
export function readAppProject(id) {
  if (!id) throw valErr('VALIDATION_MISSING_VALUE', 'readAppProject needs an id.', 'Pass the app project id (e.g. proj_1795700169394).');
  const file = appProjectPath(id);
  if (!fs.existsSync(file)) throw valErr('VALIDATION_MISSING_FILE', `FuseClip app project not found: ${id}`, 'List app projects with: fuseclip-cli projects app-list');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
export function writeAppProject(id, project) {
  // Atomic tmp+rename, same scheme as the app's own store. `project` may
  // be a full project object or a patch merged over the existing file.
  if (!id) throw valErr('VALIDATION_MISSING_VALUE', 'writeAppProject needs an id.', 'Pass the app project id.');
  if (!project || typeof project !== 'object') throw valErr('VALIDATION_BAD_VALUE', 'writeAppProject needs a project object or patch.', 'Pass an object with the fields to write.');
  const dest = appProjectPath(id);
  const existing = fs.existsSync(dest) ? JSON.parse(fs.readFileSync(dest, 'utf8')) : null;
  const defaults = { id, title: '001', filePath: null, videoName: null, videoUrl: null, thumbnail: null, duration: 0, aspectRatio: '9:16', framingMode: 'face-tracking', quality: '1080p', clipLength: '30s', clipsCount: 'auto', trimRange: { start: 0, end: 0 }, cues: [], viralClips: [], savedClipPaths: {}, savedPath: null, selectedClipId: null, selectedPresetId: 'golden-script', branding: { musicVolume: 0.15, overlay: { enabled: false, color: '#000000', opacity: 0.3 }, watermarkOpacity: 0.7, watermarkSize: 0.2, watermarkPosition: 'top-right', watermarkPaddingX: 0.03, watermarkPaddingY: 0.03 }, request: { size: 'base', language: '', task: 'transcribe', granularity: 'sentences', scriptMode: 'native' }, transcriptionMeta: null, preparedTranscript: null, pendingClipReview: null, step: 'transcribe', workflowMode: 'viral-clips', includeCaptions: true, createdAt: Date.now(), updatedAt: Date.now() };
  const merged = { ...(existing || defaults), ...project, id, updatedAt: Date.now() };
  if (!existing) merged.createdAt = Date.now();
  fs.mkdirSync(FUSECLIP_PROJECTS_DIR, { recursive: true });
  writeTextAtomic(dest, JSON.stringify(merged));
  return { ok: true, job_id: newJobId(), command: 'app-project-write', id, file: dest, project: merged };
}
export function appProviderStatus() {
  // Reads settings.json only (no CDP). Never returns an API key value.
  try {
    const s = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
    const configured = s.aiProvider === 'openai-compatible' ? Boolean(s.openaiCompatibleBaseUrl && s.openaiCompatibleModel) : s.aiProvider === 'manus' ? null : false;
    return { aiProvider: s.aiProvider || null, baseUrlConfigured: Boolean(s.openaiCompatibleBaseUrl), modelConfigured: Boolean(s.openaiCompatibleModel), apiKeyConfigured: Boolean(s.openaiCompatibleApiKey), configured, hasCompletedOnboarding: s.hasCompletedOnboarding ?? null, note: configured === false ? 'AI Provider Required — configure the selected AI provider in Settings to find viral clips.' : undefined };
  } catch { return { aiProvider: null, baseUrlConfigured: false, modelConfigured: false, apiKeyConfigured: false, configured: false, hasCompletedOnboarding: null }; }
}
export function createProject(name, opts = {}) {
  const t0 = Date.now();
  if (!name || !String(name).trim()) throw valErr('VALIDATION_MISSING_VALUE', 'projects create needs a name.', 'Pass a name, e.g. fuseclip-cli projects create "My clip"');
  ensureDir(PROJECTS_DIR);
  const id = `${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'}-${Date.now()}`;
  const proj = { id, name: String(name), input: opts.input ? requireFile(opts.input, 'Project input file') : null, created: new Date().toISOString(), notes: opts.notes || '', operations: [] };
  writeTextAtomic(path.join(PROJECTS_DIR, `${id}.json`), JSON.stringify(proj, null, 2));
  return { ok: true, job_id: newJobId(), command: 'projects-create', elapsed_ms: Date.now() - t0, ...proj, commands: [], verification: null, output: path.join(PROJECTS_DIR, `${id}.json`) };
}
export function showProject(id) {
  const t0 = Date.now();
  if (!id) throw valErr('VALIDATION_MISSING_VALUE', 'projects show needs an id.', 'Pass the project id from projects list.');
  ensureDir(PROJECTS_DIR);
  const file = path.join(PROJECTS_DIR, `${id}.json`);
  if (!fs.existsSync(file)) throw valErr('VALIDATION_MISSING_FILE', `Project not found: ${id}`, 'List projects with: fuseclip-cli projects list');
  const proj = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { ok: true, job_id: newJobId(), command: 'projects-show', elapsed_ms: Date.now() - t0, ...proj, commands: [], verification: null, input: null, output: null };
}
export function deleteProject(id) {
  const t0 = Date.now();
  if (!id) throw valErr('VALIDATION_MISSING_VALUE', 'projects delete needs an id.', 'Pass the project id from projects list.');
  ensureDir(PROJECTS_DIR);
  const file = path.join(PROJECTS_DIR, `${id}.json`);
  if (!fs.existsSync(file)) throw valErr('VALIDATION_MISSING_FILE', `Project not found: ${id}`, 'List projects with: fuseclip-cli projects list');
  fs.unlinkSync(file);
  return { ok: true, job_id: newJobId(), command: 'projects-delete', elapsed_ms: Date.now() - t0, deleted: id, commands: [], verification: null, input: null, output: null };
}
export function listOutputs() {
  ensureDir(OUTPUTS_DIR);
  return fs.readdirSync(OUTPUTS_DIR).map((f) => { const p = path.join(OUTPUTS_DIR, f); const s = fs.statSync(p); return { name: f, size: s.size, modified: s.mtime.toISOString(), url: `/outputs/${encodeURIComponent(f)}` }; }).sort((a, b) => b.modified.localeCompare(a.modified));
}

// ---------- doctor ----------
export function doctor() {
  const t0 = Date.now();
  const checks = [];
  const check = (name, pass, detail, fix = '') => checks.push({ name, status: pass ? 'PASS' : 'FAIL', detail, fix: pass ? '' : fix });
  check('ffmpeg (bundled)', fs.existsSync(BUNDLED_FFMPEG), fs.existsSync(BUNDLED_FFMPEG) ? BUNDLED_FFMPEG : 'missing', `Re-run the FuseClip installer (~/workspace/fuseclip/install.sh).`);
  check('ffprobe', fs.existsSync('/usr/bin/ffprobe'), fs.existsSync('/usr/bin/ffprobe') ? '/usr/bin/ffprobe' : 'missing', 'Install ffmpeg: sudo apt install ffmpeg');
  check('whisper-cli (bundled)', fs.existsSync(BUNDLED_WHISPER), fs.existsSync(BUNDLED_WHISPER) ? BUNDLED_WHISPER : 'missing', 'Re-run the FuseClip installer.');
  check('FuseClip GUI binary', fs.existsSync(FUSECLIP_LAUNCHER) || fs.existsSync(FUSECLIP_BIN), fs.existsSync(FUSECLIP_BIN) ? FUSECLIP_BIN : FUSECLIP_LAUNCHER, 'Re-run the FuseClip installer.');
  check('app driver present', fs.existsSync(path.join(MCP_DIR, 'app-driver.mjs')), path.join(MCP_DIR, 'app-driver.mjs'), 'The driver file is missing — re-create app-driver.mjs.');
  check('real caption presets (18)', REAL_CAPTION_PRESETS.length === 18, `${REAL_CAPTION_PRESETS.length} presets loaded from real-presets.json`, 'Re-extract real-presets.json from REAL-PRESETS.md.');
  check('app projects dir readable', fs.existsSync(FUSECLIP_PROJECTS_DIR), FUSECLIP_PROJECTS_DIR, 'Launch the app once so it creates ~/.config/fuseclip/projects/.');
  check('xvfb-run', fs.existsSync('/usr/bin/xvfb-run'), fs.existsSync('/usr/bin/xvfb-run') ? '/usr/bin/xvfb-run' : 'missing', 'Install xvfb: sudo apt install xvfb');
  const models = listModels();
  const downloaded = models.filter((m) => m.downloaded);
  check('whisper models downloaded', downloaded.length > 0, downloaded.length ? `downloaded: ${downloaded.map((m) => m.name).join(', ')}` : 'none downloaded', `Run: fuseclip-cli models download tiny (or turbo)`);
  check('face models present', fs.existsSync(path.join(FACE_MODELS_DIR, 'face_detection_yunet_2023mar.onnx')), fs.existsSync(FACE_MODELS_DIR) ? fs.readdirSync(FACE_MODELS_DIR).join(', ') : 'missing', 'Re-run the FuseClip installer.');
  let diskFreeGB = null, diskOk = false;
  try {
    const { stdout } = awaitSyncDf();
    diskFreeGB = stdout;
    diskOk = stdout >= 1;
  } catch { diskFreeGB = null; }
  check('disk space (>=1 GB free in home)', diskOk, diskFreeGB === null ? 'could not determine' : `${diskFreeGB} GB free`, 'Free disk space before rendering.');
  let outputsWritable = false;
  try { ensureOutputWritable(OUTPUTS_DIR); outputsWritable = true; } catch {}
  check('outputs directory writable', outputsWritable, OUTPUTS_DIR, 'Fix permissions on ~/workspace/fuseclip-mcp/outputs/');
  let cacheWritable = false;
  try { ensureOutputWritable(WHISPER_CACHE); cacheWritable = true; } catch {}
  check('whisper model cache writable', cacheWritable, WHISPER_CACHE, 'Fix permissions on ~/.cache/fuseclip-whisper/');
  const failed = checks.filter((c) => c.status === 'FAIL');
  return { ok: failed.length === 0, job_id: newJobId(), command: 'doctor', elapsed_ms: Date.now() - t0, overall: failed.length === 0 ? 'PASS' : 'FAIL', failed: failed.length, checks, commands: [], verification: null, input: null, output: null };
}
function awaitSyncDf() {
  // Synchronous disk-space check via `df`.
  const r = spawnSync('df', ['-k', '--output=avail', HOME], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('df failed');
  const lines = r.stdout.trim().split('\n');
  const kb = Number(lines[lines.length - 1].trim());
  if (!Number.isFinite(kb)) throw new Error('df unparsable');
  return { stdout: Math.round(kb / 1024 / 1024 * 10) / 10 };
}

// ---------- plan / run ----------
export const PLAN_OPS = {
  'status': (args, opts) => status(),
  'probe': (args, opts) => probe(args.input),
  'open': (args, opts) => openApp(args.target || null),
  'transcribe': (args, opts) => transcribe(args.input, { ...args, ...opts }),
  'captions': (args, opts) => captions(args.input, { ...args, burnIn: args.burn_in ?? args.burnIn, ...opts }),
  'trim': (args, opts) => trim(args.input, { ...args, ...opts }),
  'edit': (args, opts) => edit(args.input, { ...args, ...opts }),
  'export': (args, opts) => exportVideo(args.input, { ...args, ...opts }),
  'viral-clips': (args, opts) => viralClips(args.input, { ...args, ...opts }),
  'music': (args, opts) => addMusic(args.input, { ...args, ...opts }),
  'watermark': (args, opts) => watermark(args.input, { ...args, ...opts }),
  'face-blur': (args, opts) => faceBlur(args.input, { ...args, ...opts }),
  'presets': (args, opts) => listPresets(),
  'fonts': (args, opts) => listFonts(),
  'settings': (args, opts) => settingsShow(),
  'doctor': (args, opts) => doctor(),
  'models': async (args, opts) => {
    if (args.action === 'download') return downloadModel(args.name);
    if (args.action === 'list' || !args.action) return { ok: true, job_id: newJobId(), command: 'models', models: listModels(), commands: [], verification: null, input: null, output: null };
    throw valErr('VALIDATION_BAD_VALUE', `Unknown models action "${args.action}".`, 'Use action list or download.');
  },
  'projects': async (args, opts) => {
    if (args.action === 'create') return createProject(args.name, args);
    if (args.action === 'list') return { ok: true, job_id: newJobId(), command: 'projects', wrapper_projects: listWrapperProjects(), fuseclip_projects: listFuseClipProjects(), commands: [], verification: null, input: null, output: null };
    if (args.action === 'show') return showProject(args.id);
    if (args.action === 'delete') return deleteProject(args.id);
    if (args.action === 'app-list') return { ok: true, job_id: newJobId(), command: 'projects-app-list', app_projects: listFuseClipProjects(), note: 'Real FuseClip app projects in ~/.config/fuseclip/projects/ — the files the app reads.', commands: [], verification: null, input: null, output: null };
    if (args.action === 'app-show') return { ok: true, job_id: newJobId(), command: 'projects-app-show', project: readAppProject(args.id), commands: [], verification: null, input: null, output: null };
    if (args.action === 'app-write') return writeAppProject(args.id, args.project || {});
    throw valErr('VALIDATION_BAD_VALUE', `Unknown projects action "${args.action}".`, 'Use action create|list|show|delete|app-list|app-show|app-write.');
  },
};

export function loadPlanFile(planPath) {
  const abs = requireFile(planPath, 'Plan file');
  let plan;
  try { plan = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch {
    throw valErr('VALIDATION_BAD_VALUE', `Plan file is not valid JSON: ${planPath}`, 'Fix the JSON syntax (check commas and quotes).');
  }
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.steps)) {
    throw valErr('VALIDATION_BAD_VALUE', 'Plan must be a JSON object with a "steps" array: {"steps":[{"op":"trim","args":{...}}]}', 'Add a "steps" array with at least one step.');
  }
  if (!plan.steps.length) throw valErr('VALIDATION_BAD_VALUE', 'Plan has an empty "steps" array.', 'Add at least one step.');
  return { plan, abs };
}
function resolvePlaceholders(value, results, prev) {
  if (typeof value === 'string') {
    if (value === '$prev.output') {
      if (!prev || prev.output == null) throw valErr('VALIDATION_BAD_VALUE', 'Placeholder "$prev.output" used but the previous step produced no output.', 'Make sure the previous step is a video/transcript step that writes an output file.');
      return prev.output;
    }
    const m = value.match(/^\$steps\.([A-Za-z0-9_-]+)\.output$/);
    if (m) {
      const r = results[m[1]];
      if (!r || r.output == null) throw valErr('VALIDATION_BAD_VALUE', `Placeholder "${value}" refers to a step that produced no output.`, 'Check the step id and that it writes an output file.');
      return r.output;
    }
    if (value === '$prev.input') {
      if (!prev || prev.input == null) throw valErr('VALIDATION_BAD_VALUE', 'Placeholder "$prev.input" used but the previous step has no input.', 'Use a literal path instead.');
      return prev.input;
    }
  }
  if (Array.isArray(value)) return value.map((v) => resolvePlaceholders(v, results, prev));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolvePlaceholders(v, results, prev);
    return out;
  }
  return value;
}
export function validatePlan(planPath) {
  const t0 = Date.now();
  const { plan, abs } = loadPlanFile(planPath);
  const steps = [];
  const seenIds = new Set();
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    const id = step.id || `step-${i + 1}`;
    if (seenIds.has(id)) { steps.push({ id, op: step.op || null, ok: false, error: { code: 'VALIDATION_BAD_VALUE', message: `Duplicate step id "${id}".`, fix: 'Give every step a unique "id".' } }); continue; }
    seenIds.add(id);
    if (!step.op || !PLAN_OPS[step.op]) {
      steps.push({ id, op: step.op || null, ok: false, error: { code: 'VALIDATION_BAD_VALUE', message: `Unknown op "${step.op}".`, fix: `Use one of: ${Object.keys(PLAN_OPS).join(', ')}` } });
      continue;
    }
    if (step.args !== undefined && (typeof step.args !== 'object' || step.args === null || Array.isArray(step.args))) {
      steps.push({ id, op: step.op, ok: false, error: { code: 'VALIDATION_BAD_VALUE', message: 'Step "args" must be an object.', fix: 'Use "args": {...} with named arguments.' } });
      continue;
    }
    // Literal input files must exist now; placeholders are checked at run time.
    const args = step.args || {};
    let bad = null;
    for (const key of ['input', 'music', 'image', 'video']) {
      const v = args[key];
      if (typeof v === 'string' && !v.startsWith('$') && !fs.existsSync(path.resolve(v))) {
        bad = { code: 'VALIDATION_MISSING_FILE', message: `Step "${id}": ${key} file not found: ${v}`, fix: 'Check the path in the plan file.' };
        break;
      }
    }
    steps.push({ id, op: step.op, ok: !bad, ...(bad ? { error: bad } : {}) });
  }
  const failed = steps.filter((s) => !s.ok);
  return { ok: failed.length === 0, job_id: newJobId(), command: 'plan-validate', elapsed_ms: Date.now() - t0, plan: abs, name: plan.name || null, steps, failed: failed.length, commands: [], verification: null, input: abs, output: null };
}
export async function runPlan(planPath, opts = {}) {
  const t0 = Date.now();
  const jobId = opts.jobId || newJobId();
  const { plan, abs } = loadPlanFile(planPath);
  const validation = validatePlan(planPath);
  const report = { ok: true, job_id: jobId, command: 'run-plan', elapsed_ms: 0, plan: abs, name: plan.name || null, status: 'running', steps: [], failed_step: null };
  if (!validation.ok) {
    report.ok = false; report.status = 'failed'; report.steps = validation.steps.map((s) => ({ ...s, status: s.ok ? 'skipped' : 'failed' }));
    report.failed_step = validation.steps.find((s) => !s.ok)?.id || null;
    report.error = { code: 'VALIDATION_BAD_VALUE', message: 'Plan validation failed — see steps.', fix: 'Fix the plan file and run again. Validate first with: fuseclip-cli plan <file>' };
    report.elapsed_ms = Date.now() - t0;
    return report;
  }
  const results = {};
  let prev = null;
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    const id = step.id || `step-${i + 1}`;
    const stepT0 = Date.now();
    try {
      const args = resolvePlaceholders(step.args || {}, results, prev);
      const fn = PLAN_OPS[step.op];
      const result = await fn(args, { jobId, force: opts.force, dryRun: opts.dryRun, onProgress: opts.onProgress });
      const rec = { id, op: step.op, status: 'ok', elapsed_ms: Date.now() - stepT0, output: result?.output ?? null, result };
      report.steps.push(rec);
      results[id] = result;
      prev = result;
    } catch (e) {
      const err = e instanceof FuseClipError ? e.toJSON() : { code: 'RUNTIME_ERROR', message: String(e?.message || e), fix: '' };
      report.steps.push({ id, op: step.op, status: 'failed', elapsed_ms: Date.now() - stepT0, output: null, error: err });
      report.ok = false; report.status = 'failed'; report.failed_step = id; report.error = err;
      break; // stop on first failure
    }
  }
  if (report.status === 'running') report.status = 'ok';
  report.elapsed_ms = Date.now() - t0;
  if (opts.report) {
    const dest = path.resolve(opts.report);
    ensureOutputWritable(path.dirname(dest));
    writeTextAtomic(dest, JSON.stringify(report, null, 2));
    report.report_file = dest;
  }
  return report;
}

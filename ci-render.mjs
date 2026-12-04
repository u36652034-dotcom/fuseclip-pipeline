// ci-render.mjs — drive the real FuseClip app end to end on a headless
// runner (GitHub Actions). Node stdlib only. No wrapper state is faked:
// the app itself transcribes, finds the clips and renders them.
//
// Flow (the same one proven here on 2026-11-27):
//   web server -> wizard step1/step2 (creates the app project) ->
//   provider (Sensenova) + set fields -> start-clipping -> poll state
//   until clips found -> stop app, apply the Uchhaal pink style object
//   (uchhaal-pink-style.json, copied from the proven Mansplain project)
//   -> relaunch, click the project card -> Approve all -> Continue ->
//   Next -> Next (render starts on its own) -> poll until outputs exist
//   -> copy the rendered mp4s to ./outputs/ -> write the batch manifest
//   (<batch-id>.txt and <batch-id>.json: FuseClip title, caption style,
//   score and reason for each clip, from the app's own project file)
//
// Env: SENSENOVA_API_KEY (required), SENSENOVA_BASE_URL,
// SENSENOVA_MODEL, BATCH_ID (default: auto-generated),
// CLIPS (default 5), PRESET (default pop-up), CLIP_LENGTH (default 30).
// Usage: node ci-render.mjs <video.mp4>
//
// First-run note: the exact transcription time on a 2-vCPU runner is
// untested — a 52-min episode took ~22 min here on 1.5 shared CPUs, so
// discovery polls for up to 3 h. If a run times out, split the video
// into ~4 min chunks and run one job per chunk.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const execFileP = promisify(execFile);
const ROOT = path.dirname(new URL(import.meta.url).pathname);
const API = 'http://127.0.0.1:8901';
const CONFIG_DIR = path.join(os.homedir(), '.config', 'fuseclip', 'projects');
const VIDEOS_DIR = path.join(os.homedir(), 'Videos', 'FuseClip');

const VIDEO = process.argv[2];
const KEY = process.env.SENSENOVA_API_KEY;
const BASE_URL = process.env.SENSENOVA_BASE_URL || 'https://token.sensenova.ai/v1';
const MODEL = process.env.SENSENOVA_MODEL || 'sensenova-6.8-flash-lite';
const BATCH_ID = process.env.BATCH_ID
  || new Date().toISOString().slice(0, 16).replace(/[-T:]/g, '') + '-' + Math.floor(Math.random() * 900 + 100);
const CLIPS = Number(process.env.CLIPS || 5);
const PRESET = process.env.PRESET || 'pop-up';
const CLIP_LENGTH = Number(process.env.CLIP_LENGTH || 30);
if (!VIDEO) { console.error('usage: node ci-render.mjs <video.mp4>'); process.exit(2); }
if (!KEY) { console.error('SENSENOVA_API_KEY is required'); process.exit(2); }
if (!fs.existsSync(VIDEO)) { console.error('video not found:', VIDEO); process.exit(2); }

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Transcription WAVs go to the OS tmpdir. On this VM that is a 512 MB
// tmpfs — a 2 h video needs ~236 MB for the WAV alone, and stale WAVs
// from earlier runs accumulate there until the next extraction dies with
// "No space left on device" mid-file (the app then sits at transcribe
// forever with no whisper running). Point the tmpdir at a disk-backed
// directory and delete stale transcription WAVs before starting, so the
// failure cannot recur. Child processes (web server, app, ffmpeg,
// whisper) inherit TMPDIR from here.
const SYS_TMP = os.tmpdir();
const DISK_TMP = path.join(ROOT, '.tmp');
fs.mkdirSync(DISK_TMP, { recursive: true });
process.env.TMPDIR = DISK_TMP;
for (const f of fs.readdirSync(SYS_TMP)) {
  if (f.startsWith('fuseclip-transcribe-') && f.endsWith('.wav')) {
    try { fs.unlinkSync(path.join(SYS_TMP, f)); log('removed stale transcription wav:', f); } catch {}
  }
}
log('tmpdir set to disk-backed:', DISK_TMP);

async function run(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await execFileP(cmd, args, { cwd: ROOT, ...opts });
    if (stderr) process.stderr.write(stderr);
    return stdout;
  } catch (e) {
    // execFileP swallows the child's stderr in its message, so a failed
    // driver call used to report only "Command failed: node app-driver.mjs
    // state" with no cause. Attach the child's stderr/stdout so the real
    // reason (e.g. CDP down, app not running) is in the log.
    // NEVER log secrets: the provider call passes --api-key on the command
    // line, so redact it (and any sk-... token) from everything included.
    const redact = (s) => String(s || '')
      .replace(/--api-key\s+\S+/g, '--api-key <redacted>')
      .replace(/sk-[A-Za-z0-9_-]{10,}/g, '<redacted>');
    const detail = (e.stderr || '').trim() || (e.stdout || '').trim();
    throw new Error(`command failed: ${redact(cmd + ' ' + args.join(' '))}${detail ? ` — ${redact(detail).slice(0, 500)}` : ''} (exit ${e.code ?? '?'})`);
  }
}
async function driver(...args) {
  const out = await run('node', ['app-driver.mjs', ...args]);
  return JSON.parse(out);
}
async function click(text) {
  const out = await run('node', ['dev-click.mjs', text]);
  // dev-click.mjs prints a human-readable 'CLICK <label> {...}' line
  // before the JSON result, and the result itself may be an object or a
  // plain string — parse the last line that is valid JSON, not all of stdout.
  const lines = out.trim().split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    try { return JSON.parse(lines[i]); } catch { /* not JSON, keep looking */ }
  }
  throw new Error(`dev-click.mjs returned no JSON for ${JSON.stringify(text)}: ${out.slice(0, 200)}`);
}

// AI structured-response failure: the app shows
// "The AI provider returned an invalid structured response. Please try again."
// with a "Rerun" button, and the clips it lists are malformed (no valid
// scores), so "Continue" never becomes clickable. Waiting the full 20 min
// for "Continue" wastes the run. Detect the error, click "Rerun" (bounded),
// and fail fast if it keeps failing.
const AI_ERROR_TEXT = 'The AI provider returned an invalid structured response';
const MAX_AI_RERUNS = 3;
let aiReruns = 0;

const hasAiError = (st) => (st.wizardStepText || '').includes(AI_ERROR_TEXT);

// Click "Rerun" once and wait until the AI error clears (up to ~5 min).
// The caller invokes this whenever it sees the error; the shared counter
// bounds the total reruns per run. Throws a fail-fast error once the
// budget is spent, or if the "Rerun" button cannot be clicked.
async function rerunAi(context) {
  if (aiReruns >= MAX_AI_RERUNS) {
    throw new Error(`AI provider (Sensenova) returned an invalid structured response ${MAX_AI_RERUNS} times (${context}) — stopping instead of waiting for "Continue". Check the provider/model and retry the batch.`);
  }
  aiReruns++;
  log(`AI error detected (${context}) — clicking "Rerun" (${aiReruns}/${MAX_AI_RERUNS})`);
  const out = await run('node', ['dev-click.mjs', 'Rerun']);
  if (!out.includes('CLICK Rerun {"ok":true}')) {
    throw new Error(`could not click "Rerun" after AI structured-response failure (${context}): ${out.slice(0, 300)}`);
  }
  // Wait until the error clears (the app re-runs the AI call) — up to ~5 min.
  const t0 = Date.now();
  for (;;) {
    const st = await driver('state');
    if (!hasAiError(st)) { log('AI error cleared after Rerun'); return; }
    if (Date.now() - t0 > 5 * 60 * 1000) {
      if (aiReruns >= MAX_AI_RERUNS) {
        throw new Error(`AI provider (Sensenova) returned an invalid structured response ${MAX_AI_RERUNS} times (${context}) — stopping instead of waiting for "Continue". Check the provider/model and retry the batch.`);
      }
      log('AI error still present 5 min after Rerun — will retry');
      return;
    }
    await sleep(30000);
  }
}
async function api(p, body) {
  const r = await fetch(API + p, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`POST ${p} -> ${r.status}: ${await r.text()}`);
  return r.json();
}
async function waitPort(port, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { await fetch(`http://127.0.0.1:${port}/`); return; } catch { await sleep(1000); }
  }
  throw new Error(`port ${port} did not come up in ${timeoutMs}ms`);
}

// On a fresh machine the app has never been launched: no settings.json,
// onboarding not complete, and the app shows the onboarding screen, where
// the driver's provider setup cannot run (no Settings button). The app
// also refuses to open a video (provider gate) until a provider is set.
// Seed settings.json directly from the env credentials before launch:
// the app adopts it (provider configured, onboarding skipped), which is
// what unblocks step2. Existing settings are preserved; only the provider
// keys and the onboarding flag are set. The API key is never logged.
const SETTINGS_PATH = path.join(os.homedir(), '.config', 'fuseclip', 'settings.json');
function seedAppSettings() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')); } catch { /* fresh install: start empty */ }
  s.aiProvider = 'openai-compatible';
  s.openaiCompatibleBaseUrl = BASE_URL;
  s.openaiCompatibleModel = MODEL;
  s.openaiCompatibleApiKey = KEY;
  s.hasCompletedOnboarding = true;
  fs.mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true });
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(s, null, 2));
  log('seeded app provider settings (base:', BASE_URL, 'model:', MODEL, ')');
}
let server = null;
let appProjectId = null;
let appTitle = null;
const RUN_START = Date.now();
try {
  // 0. Seed the app's provider settings first (fresh runners need it).
  seedAppSettings();
  // 0b. Fail fast if the whisper tiny model is missing: without it the app
  // starts transcription and sits at 0/3 forever (that is what killed runs
  // 46173100594 and 46183802953). The app reads models ONLY from its own
  // models dir (~/.config/fuseclip/models), never from the whisper cache —
  // the workflow downloads it there before step 9.
  const tinyModel = path.join(os.homedir(), '.config', 'fuseclip', 'models', 'ggml-tiny.bin');
  if (!fs.existsSync(tinyModel) || fs.statSync(tinyModel).size < 70000000) {
    throw new Error(`whisper tiny model missing or too small at ${tinyModel} — the workflow must download ggml-tiny.bin before the render step`);
  }
  // 1. Web server (wizard API) + app
  log('starting web server');
  server = spawn('node', ['web/server.mjs'], { cwd: ROOT, stdio: 'ignore', detached: true });
  await waitPort(8901);
  log('launching FuseClip app');
  await driver('launch');

  const absVideo = path.resolve(VIDEO);
  // A previous run for this same video may have left an app project behind
  // (e.g. a run killed mid-discovery). The app reuses the existing project
  // for the file instead of creating a fresh one, and "Start clipping" is
  // then disabled because that project is already mid-discovery (step =
  // transcribe). Remove any stale project for this video so step2 creates
  // a fresh one. Only this video's projects are removed.
  if (fs.existsSync(CONFIG_DIR)) {
    for (const f of fs.readdirSync(CONFIG_DIR).filter((x) => x.startsWith('proj_') && x.endsWith('.json'))) {
      try {
        const p = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, f), 'utf8'));
        if (p.filePath === absVideo) {
          fs.unlinkSync(path.join(CONFIG_DIR, f));
          log('removed stale app project for this video:', f);
        }
      } catch { /* unreadable project file — leave it */ }
    }
  }

  // 2. Project via the wizard API (proven: step1 + step2 creates the app project)
  const name = path.basename(absVideo, path.extname(absVideo));
  const s1 = await api('/api/wizard/step1', { video: absVideo, name });
  const wrapperId = s1.project?.id || s1.id;
  log('wrapper project:', wrapperId);
  const s2 = await api('/api/wizard/step2', {
    id: wrapperId, model: 'tiny', language: 'en', captionsMode: 'burn',
    clipLength: CLIP_LENGTH, count: CLIPS, aspect: '9:16',
    quality: '1080p', subject: 'face-tracking',
    // the server only reads body.settings — top-level fields are ignored
    settings: { model: 'tiny', language: 'en', captionsMode: 'burn',
    clipLength: CLIP_LENGTH, count: CLIPS, aspect: '9:16',
    quality: '1080p', subject: 'face-tracking' },
  });
  // the app project is the newest one in ~/.config/fuseclip/projects
  const files = fs.readdirSync(CONFIG_DIR)
    .filter((f) => f.startsWith('proj_') && f.endsWith('.json'))
    .map((f) => ({ f, m: fs.statSync(path.join(CONFIG_DIR, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m);
  if (!files.length) throw new Error('no app project file after step2' + (s2?.providerGate ? ' (provider gate: the app refused to open the video, provider setup did not take)' : ''));
  appProjectId = files[0].f.replace('.json', '');
  const projFile = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, files[0].f), 'utf8'));
  appTitle = projFile.title;
  // The app must have created a FRESH project for this video. If step2
  // silently failed (e.g. the app was unresponsive), the newest file is a
  // stale project from another video — proceeding with it produces
  // confusing downstream errors. Fail here with a clear message instead.
  if (projFile.filePath !== absVideo || files[0].m < RUN_START) {
    throw new Error(`no fresh app project for this video after step2 (newest file ${files[0].f} is for ${projFile.filePath || 'unknown'} at step=${projFile.step || '?'}) — step2 did not create a project; the app may have been unresponsive`);
  }
  log('app project:', appProjectId, 'title:', appTitle);

  // 3. Provider + settings, then start clipping
  await driver('provider', '--base-url', BASE_URL,
    '--model', MODEL, '--api-key', KEY);
  await driver('set', 'model', 'tiny');
  await driver('set', 'language', 'english');
  await driver('set', 'clips', String(CLIPS));
  await driver('set', 'clipLength', String(CLIP_LENGTH));
  const st0 = await driver('state');
  if (!st0.startClippingEnabled) throw new Error(`Start clipping is disabled after provider setup (project step=${st0.step}, provider=${JSON.stringify(st0.provider)}) — the app project may be a reused/stale one for this video (already mid-discovery)`);
  log('starting clipping');
  await driver('start-clipping');

  // 4. Poll until the clips are found (transcription is the slow part)
  const t0 = Date.now();
  let lastProgress = '';
  let stalledSince = Date.now();
  for (;;) {
    const st = await driver('state');
    const n = (st.clips || []).length;
    const pct = st.transcribePercent ?? st.progress ?? '';
    log(`discovery: step=${st.step} clips=${n}/${CLIPS} ${pct !== '' ? pct + '%' : ''}`);
    // ps with cputime: whisper's total CPU time only advances while it is
    // actually transcribing. The driver never returns transcribePercent, so
    // without this the progress signal is frozen at "transcribe:0:" for the
    // whole transcription and the 60-min stall fires on any video whose
    // transcription takes longer than an hour — a false stall.
    // Match the whisper process precisely: the first arg must be the
    // whisper-cli binary itself. A plain substring match also catches this
    // script's own monitoring shells (their command lines contain the
    // string "whisper-cli"), which report 0 CPU time and freeze the
    // progress signal the same way.
    const ps = await run('ps', ['-eo', 'etime,cputime,pcpu,rss,args']);
    const whisperLine = ps.split('\n').find((l) => {
      const parts = l.trim().split(/\s+/);
      return (parts[4] || '').endsWith('/whisper-cli');
    }) || '';
    const whisperCpu = whisperLine.trim().split(/\s+/)[1] || '';
    log('  model:', st.model, '| screen:', st.wizardStepText);
    log('  whisper:', whisperLine || 'not running');
    // The error text overrides the "clips found" break: a non-empty list
    // together with the invalid-response error means malformed suggestions,
    // not valid clips. Rerun (bounded) and keep polling.
    if (hasAiError(st)) {
      await rerunAi('discovery');
      stalledSince = Date.now();
      continue;
    }
    if (n >= CLIPS) break;
    const progress = `${st.step}:${n}:${pct}:${whisperCpu}`;
    if (progress !== lastProgress) { lastProgress = progress; stalledSince = Date.now(); }
    // Fail fast on a stall: transcription that makes no progress for 15 min
    // is stuck (e.g. missing whisper model), not slow. The old 3h timeout
    // alone let run 46173100594 burn 87 minutes at 0/3 before it was cancelled.
    if (Date.now() - stalledSince > 60 * 60 * 1000) throw new Error(`transcription stalled: no progress in 60 min (step=${st.step} clips=${n}/${CLIPS}${pct !== '' ? ' ' + pct + '%' : ''}) — check the whisper model is present`);
    if (Date.now() - t0 > 3 * 3600 * 1000) throw new Error('discovery timed out after 3h');
    await sleep(60000);
  }
  log('clips found');

  // 5. Pink style: the app caches projects in memory and overwrites
  // project-file edits, so stop the app, edit the file, relaunch.
  if (PRESET === 'pop-up') {
    await driver('stop');
    const styleFile = JSON.parse(fs.readFileSync(path.join(ROOT, 'uchhaal-pink-style.json'), 'utf8'));
    const projPath = path.join(CONFIG_DIR, appProjectId + '.json');
    const proj = JSON.parse(fs.readFileSync(projPath, 'utf8'));
    proj.style = styleFile.style;
    proj.selectedPresetId = styleFile.selectedPresetId;
    fs.writeFileSync(projPath, JSON.stringify(proj, null, 2));
    log('applied Uchhaal pink style (highlight #ff2e93)');
    await driver('launch');
    await sleep(5000);
    await run('node', ['dev-click-card.mjs', appTitle]);
    await sleep(5000);
  } else {
    await driver('preset', PRESET);
  }

    // 6. Approve all -> Continue -> Next -> Next. Wait for each button and
  //    retry until the click really lands (titles can take longer than 90 s).
  const clickWhenReady = async (label) => {
    const t0 = Date.now();
    for (;;) {
      const st = await driver('state');
      // The clips are malformed — the button will never become clickable.
      // Rerun the AI call (bounded) instead of burning the 20-min wait.
      if (hasAiError(st)) {
        await rerunAi(`waiting for "${label}"`);
        continue;
      }
      const out = await run('node', ['dev-click.mjs', label]);
      if (out.includes(`CLICK ${label} {"ok":true}`)) { log('clicked:', label); return; }
      log(`waiting for "${label}" | screen:`, st.wizardStepText);
      if (Date.now() - t0 > 20 * 60 * 1000) throw new Error(`button "${label}" not clickable after 20 min`);
      await sleep(30000);
    }
  };
  await clickWhenReady('Approve all');
  await clickWhenReady('Continue');
  await clickWhenReady('Next');
  await clickWhenReady('Next');
  log('render started');

  // 7. Poll until every clip has a saved output
  const t1 = Date.now();
  for (;;) {
    const out = await driver('wait-outputs', '--timeout-ms', '60000').catch(() => null);
    const st = await driver('state');
    const done = Object.keys(st.savedClipPaths || {}).length;
    log(`render: ${done}/${CLIPS} clips saved`);
    log('  screen:', st.wizardStepText);  
    if (done >= CLIPS) break;
    if (Date.now() - t1 > 2 * 3600 * 1000) throw new Error('render timed out after 2h');
    await sleep(60000);
  }

  // 8. Collect outputs
  const outDir = path.resolve('outputs');
  fs.mkdirSync(outDir, { recursive: true });
  const st = await driver('state');
  const saved = Object.values(st.savedClipPaths || {});
  for (const p of saved) {
    const dest = path.join(outDir, path.basename(p));
    fs.copyFileSync(p, dest);
    log('collected:', dest, fs.statSync(dest).size, 'bytes');
  }
  const got = fs.readdirSync(outDir).filter((f) => f.endsWith('.mp4'));
  if (got.length < CLIPS) throw new Error(`only ${got.length}/${CLIPS} outputs collected`);
  log(`done: ${got.length} clips in ./outputs/`);

    // 9. Batch manifest: FuseClip's own titles, hashtags, scores and reasons.
  // savedClipPaths is keyed by clip id, so match each file to its clip.
  const projNow = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, appProjectId + '.json'), 'utf8'));
  const viral = projNow.viralClips || [];
  const entries = got.map((file) => {
    const id = Object.keys(st.savedClipPaths).find((k) => path.basename(st.savedClipPaths[k]) === file);
    const v = viral.find((c) => c.id === id) || {};
    return {
      file,
      title: v.title || v.publishingTitle || v.name || path.basename(file, '.mp4'),
      hashtags: v.hashtags || [],
      score: typeof v.score === 'number' ? v.score : null,
      reason: v.reason || v.text || '',
      duration_s: (typeof v.end === 'number' && typeof v.start === 'number')
        ? Math.round((v.end - v.start) * 100) / 100 : null,
      size_bytes: fs.statSync(path.join(outDir, file)).size,
    };
  });
  const manifest = {
    batch_id: BATCH_ID,
    source: path.basename(absVideo),
    caption_style: PRESET,
    created_at: new Date().toISOString(),
    clips: entries,
  };
  fs.writeFileSync(path.join(outDir, `${BATCH_ID}.json`), JSON.stringify(manifest, null, 2));
  const txt = [
    `Batch: ${BATCH_ID}`,
    `Source: ${manifest.source}`,
    `Caption style: ${PRESET}`,
    `Created: ${manifest.created_at}`,
    '',
    ...entries.map((e, i) => [
      `${i + 1}. ${e.file}`,
      `   Final video: ${e.file.replace(/\.mp4$/, '.finished.mp4')}`,
      `   Title: ${e.title}`,
      `   Hashtags: ${e.hashtags.join(' ') || 'n/a'}`,
      `   Score: ${e.score === null ? 'n/a' : e.score}`,
      `   Reason: ${e.reason || 'n/a'}`,
      e.duration_s === null ? '' : `   Duration: ${e.duration_s}s`,
    ].filter(Boolean).join('\n')),
    '',
    '"Final video" is the ClipFinish name, for clips you send to ClipFinish.',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, `${BATCH_ID}.txt`), txt);
  log(`manifest written: outputs/${BATCH_ID}.txt and outputs/${BATCH_ID}.json`);
} catch (e) {
  console.error('CI RENDER FAILED:', e.message);
  try { await run('node', ['app-driver.mjs', 'screenshot', 'ci-failure.png']); } catch {}
  // NOTE: process.exit() here would skip the finally cleanup below and
  // leave the app + server running (that is how a failed run 1 polluted
  // run 2). Set the exit code and let finally run instead.
  process.exitCode = 1;
} finally {
  try { await driver('stop'); } catch {}
  if (server) { try { process.kill(-server.pid); } catch {} }
}

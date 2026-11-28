#!/usr/bin/env node
// fuseclip-cli — command-line wrapper for FuseClip 0.75.1 (Node stdlib only).
// Robustness contract (v2): structured errors, exit 0/2/1, --json envelopes
// with job_id + elapsed_ms + verification, --force, --dry-run, plan/run,
// doctor. No interactive prompts, no stack traces.
import * as core from './fuseclip-core.mjs';
import * as driver from './app-driver.mjs';
import fs from 'node:fs';

const HELP = `fuseclip-cli — FuseClip 0.75.1 wrapper (CLI + MCP + Web UI + app driver)

The wrapper drives the REAL FuseClip app (app-driver.mjs, CDP on port 9222)
for rendering, caption styles and viral discovery. Local ffmpeg/whisper
ops (probe, trim, edit, export, transcribe, caption FILE export) still run
here. Burn-in, rendering and viral discovery do NOT run here any more.

Usage: fuseclip-cli <command> [args] [options] [--json] [--force] [--dry-run]

Global options:
  --json            Machine-readable output (stable envelope: ok, job_id,
                    elapsed_ms, input, output, verification, commands)
  --force           Allow overwriting an existing explicit --output file
  --dry-run         Validate and print the exact ffmpeg/whisper commands
                    that WOULD run, without running anything
  --job-id ID       Use this job id instead of an auto-generated one
                    (job log: ~/workspace/fuseclip-mcp/state/jobs/<id>.json)

Commands:
  doctor                                Check ffmpeg/ffprobe/whisper/GUI/models/disk
  status                                Show install / binary status
  probe <video>                         Media info (ffprobe)
  open [video|project]                  Launch the FuseClip GUI (xvfb if no DISPLAY)
  transcribe <video> [--model NAME] [--language en] [--format srt|vtt|json|txt] [--output FILE]
  captions <video|transcript> [--format srt|vtt|json|txt] [--output FILE]
      (caption FILE export only — --burn-in is NOT supported here any more;
       burn-in/rendering happens in the FuseClip app via 'app' below)
  trim <video> --start S --end E | --duration D [--output FILE]
  edit <video> [--crop W:H:X:Y] [--resize WxH] [--rotate 90|180|270] [--flip h|v] [--fps N] [--crf N] [--output FILE]
  export <video> [--preset 9:16|1:1|16:9|4:5] [--crf N] [--fps N] [--output FILE]
  viral-clips <video|transcript> [--count N] [--min 15 --max 60 --target 30] [--output FILE]
      (DRAFT candidates only — deterministic keyword scoring, NOT the app's
       LLM viral discovery; that needs a configured AI provider in the app)
  app status | launch | open <video> | state | stop
  app set <field> <value>             (model|language|clipLength|clips|aspect|framing|quality|captions)
  app preset <preset-id>              (select one of the 18 real caption presets in the app)
  app provider --base-url <url> --model <id> [--api-key <key>]
                                      (configure the app's OpenAI-compatible provider; values supplied only)
  app start-clipping                  (clicks Start clipping ONLY if enabled; else AI_PROVIDER_REQUIRED)
  app screenshot [path]
  music <video> --music <audio> [--volume 0.3] [--output FILE]
  watermark <video> --image <png> [--position bottom-right] [--opacity 0.7] [--output FILE]
  face-blur <video> --region X:Y:W:H [--start S] [--end E] [--output FILE]
      (--auto is NOT available headless; use the FuseClip GUI for auto face detection)
  plan <plan.json>                      Validate a multi-step plan (no execution)
  run <plan.json> [--report FILE]       Run a multi-step plan, stop on first failure
  projects create <name> [--input FILE] | list | show <id> | delete <id>
  projects app-list | app-show <id>   (real FuseClip app projects in ~/.config/fuseclip/projects/)
  presets list                        (the app's 18 real caption presets — rendered by the app itself)
  export-presets list                 (local ffmpeg export sizes: 9:16, 1:1, 16:9, 4:5)
  fonts list
  settings show
  models list | download <name>

Exit codes: 0 success, 2 validation/usage error, 1 runtime failure.
Whisper models: ${Object.keys(core.WHISPER_MODELS).join(', ')} (default: turbo)
Outputs default to ~/workspace/fuseclip-mcp/outputs/ with unique names.
Job logs: ~/workspace/fuseclip-mcp/state/jobs/<job-id>.json
`;

function parseArgs(argv) {
  const pos = []; const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json' || a === '--force' || a === '--dry-run') { opts[a.slice(2)] = true; continue; }
    if (a === '--help' || a === '-h') { opts.help = true; continue; }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const eq = key.indexOf('=');
      if (eq >= 0) { opts[key.slice(0, eq)] = key.slice(eq + 1); continue; }
      if (['burn-in', 'auto'].includes(key)) { opts[key] = true; continue; }
      if (i + 1 >= argv.length) throw new core.ValidationError('VALIDATION_MISSING_VALUE', `Option --${key} needs a value.`, `Pass --${key} <value>.`);
      opts[key] = argv[++i];
      continue;
    }
    pos.push(a);
  }
  return { pos, opts };
}

function printJson(obj) { console.log(JSON.stringify(obj, null, 2)); }

function fail(err, opts, job, extra = {}) {
  const e = err instanceof core.FuseClipError
    ? err
    : new core.RuntimeError('RUNTIME_ERROR', String(err?.message || err), 'See the job log for details.');
  const elapsed_ms = job ? Date.now() - job._t0 : 0;
  if (job) {
    try { core.finishJob(job, false, e); } catch {}
  }
  const payload = { ok: false, job_id: job?.job_id || null, job_log: job ? core.jobLogPath(job.job_id) : null, elapsed_ms, error: e.toJSON(), ...extra };
  if (opts.json) printJson(payload);
  else console.error(`Error [${e.code}]: ${e.message}\nFix: ${e.fix || '(none given)'}`);
  process.exit(e.exitCode || 1);
}

function succeed(result, opts, job, human) {
  const elapsed_ms = Date.now() - job._t0;
  const payload = { ok: true, job_id: job.job_id, job_log: core.jobLogPath(job.job_id), elapsed_ms, ...result };
  // Core already stamps its own job_id/elapsed_ms — the CLI job is authoritative.
  payload.job_id = job.job_id;
  payload.elapsed_ms = elapsed_ms;
  try { core.finishJob(job, true, payload); } catch {}
  if (opts.json) { printJson(payload); return; }
  if (typeof human === 'function') human(payload);
  else console.log(JSON.stringify(payload, null, 2));
  console.error(`Job ${job.job_id} — ${elapsed_ms} ms — log: ${core.jobLogPath(job.job_id)}`);
}

function needArg(pos, i, what, opts, job) {
  if (!pos[i]) fail(new core.ValidationError('VALIDATION_MISSING_VALUE', `${what} is required.`, `Run: fuseclip-cli --help`), opts, job);
  return pos[i];
}

async function main() {
  const [, , cmd, ...rest] = process.argv;
  let parsed;
  try { parsed = parseArgs(rest); } catch (e) { fail(e, { json: rest.includes('--json') }, null); }
  const { pos, opts } = parsed;
  if (!cmd || opts.help || cmd === 'help' || cmd === '--help') { console.log(HELP); return; }

  const job = core.beginJob(cmd, { pos, opts: { ...opts, 'job-id': undefined } });
  if (opts['job-id']) job.job_id = String(opts['job-id']);
  const onProgress = (ms) => { if (!opts.json) process.stderr.write(`… still running (${Math.round(ms / 1000)}s elapsed)\n`); };
  const base = { jobId: job.job_id, force: !!opts.force, dryRun: !!opts['dry-run'], onProgress };

  try {
    switch (cmd) {
      case 'doctor': {
        const r = core.doctor();
        const printChecks = (x) => {
          x.checks.forEach((c) => console.log(`${c.status} ${c.name} — ${c.detail}${c.fix ? ` (Fix: ${c.fix})` : ''}`));
        };
        succeed(r, opts, job, printChecks);
        break;
      }
      case 'status': {
        succeed(core.status(), opts, job, (x) => { console.log(`FuseClip ${x.version} (Electron ${x.electron})`); console.log(`Installed: ${x.installed_at}`); console.log(`ffmpeg: ${x.ffmpeg} (${x.ffmpeg_exists ? 'ok' : 'MISSING'})`); console.log(`whisper-cli: ${x.whisper_cli} (${x.whisper_exists ? 'ok' : 'MISSING'})`); console.log(`Models downloaded: ${x.models_downloaded.join(', ') || 'none'}`); });
        break;
      }
      case 'probe': {
        const file = needArg(pos, 0, 'A video file', opts, job);
        const info = await core.probe(file);
        succeed({ command: 'probe', input: info.file, output: null, verification: { verified: true, method: 'ffprobe', duration: info.duration, size: info.size }, commands: [], ...info }, opts, job, (x) => { console.log(`${x.file}`); console.log(`Duration: ${x.duration}s  Size: ${x.size} bytes  Format: ${x.format}`); if (x.video) console.log(`Video: ${x.video.codec} ${x.video.width}x${x.video.height} @ ${x.video.fps}`); if (x.audio) console.log(`Audio: ${x.audio.codec} ${x.audio.sample_rate}Hz ${x.audio.channels}ch`); else console.log('Audio: none'); });
        break;
      }
      case 'open': {
        const r = core.openApp(pos[0] || null);
        succeed(r, opts, job, (x) => console.log(`FuseClip launched (PID ${x.pid})${x.xvfb ? ' under xvfb-run — no DISPLAY here' : ''}`));
        break;
      }
      case 'transcribe': {
        const file = needArg(pos, 0, 'A video/audio file', opts, job);
        const r = await core.transcribe(file, { model: opts.model, language: opts.language, format: opts.format, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { if (x.dry_run) { x.commands.forEach((c) => console.log(`would run: ${c.display}`)); return; } console.log(`Transcript: ${x.output}`); console.log(`Segments: ${x.segments} (model ${x.model}, ${x.language})`); if (x.note) console.log(x.note); });
        break;
      }
      case 'captions': {
        const file = needArg(pos, 0, 'A video or transcript file', opts, job);
        const r = await core.captions(file, { format: opts.format, burnIn: opts['burn-in'], video: opts.video, style: opts.style, model: opts.model, language: opts.language, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { if (x.dry_run) { x.commands.forEach((c) => console.log(`would run: ${c.display}`)); if (x.note) console.log(x.note); return; } if (x.output) console.log(`Captions: ${x.output} (${x.segments} segments${x.burn_in ? ', burned in' : ''})`); else console.log(x.note || 'No captions produced'); });
        break;
      }
      case 'trim': {
        const file = needArg(pos, 0, 'A video file', opts, job);
        const r = await core.trim(file, { start: opts.start, end: opts.end, duration: opts.duration, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { if (x.dry_run) { x.commands.forEach((c) => console.log(`would run: ${c.display}`)); return; } console.log(`Trimmed ${x.start}s-${x.end}s -> ${x.output}`); });
        break;
      }
      case 'edit': {
        const file = needArg(pos, 0, 'A video file', opts, job);
        const r = await core.edit(file, { crop: opts.crop, resize: opts.resize, rotate: opts.rotate, flip: opts.flip, fps: opts.fps, crf: opts.crf, start: opts.start, end: opts.end, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { if (x.dry_run) { x.commands.forEach((c) => console.log(`would run: ${c.display}`)); return; } console.log(`Edited (${x.filters}) -> ${x.output}`); });
        break;
      }
      case 'export': {
        const file = needArg(pos, 0, 'A video file', opts, job);
        const r = await core.exportVideo(file, { preset: opts.preset, crf: opts.crf, fps: opts.fps, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { if (x.dry_run) { x.commands.forEach((c) => console.log(`would run: ${c.display}`)); return; } console.log(`Exported ${x.preset} ${x.width}x${x.height} -> ${x.output}`); });
        break;
      }
      case 'viral-clips': {
        const file = needArg(pos, 0, 'A video or transcript file', opts, job);
        const r = await core.viralClips(file, { count: opts.count, min: opts.min, max: opts.max, target: opts.target, model: opts.model, language: opts.language, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { console.log(`DRAFT — ${x.clips.length} candidate(s) from ${x.segments} segment(s) (deterministic scoring, NOT the app's viral discovery)`); x.clips.forEach((c, i) => console.log(`  ${i + 1}. ${c.start.toFixed(1)}-${c.end.toFixed(1)}s (${c.duration}s, score ${c.score}) — ${c.text.slice(0, 100)}`)); });
        break;
      }
      case 'music': {
        const file = needArg(pos, 0, 'A video file', opts, job);
        const r = await core.addMusic(file, { music: opts.music, volume: opts.volume, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { if (x.dry_run) { x.commands.forEach((c) => console.log(`would run: ${c.display}`)); return; } console.log(`Music mixed (volume ${x.volume}) -> ${x.output}`); if (x.note) console.log(x.note); });
        break;
      }
      case 'watermark': {
        const file = needArg(pos, 0, 'A video file', opts, job);
        const r = await core.watermark(file, { image: opts.image, position: opts.position, opacity: opts.opacity, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { if (x.dry_run) { x.commands.forEach((c) => console.log(`would run: ${c.display}`)); return; } console.log(`Watermarked (${x.position}, opacity ${x.opacity}) -> ${x.output}`); });
        break;
      }
      case 'face-blur': {
        const file = needArg(pos, 0, 'A video file', opts, job);
        if (opts.auto) fail(new core.ValidationError('VALIDATION_UNSUPPORTED', 'Auto face detection (--auto) is NOT available headless: it needs the FuseClip GUI face-tracking.', 'Use --region X:Y:W:H to blur a fixed region, or open the clip in the FuseClip GUI.'), opts, job);
        const r = await core.faceBlur(file, { region: opts.region, start: opts.start, end: opts.end, output: opts.output, ...base });
        succeed(r, opts, job, (x) => { if (x.dry_run) { x.commands.forEach((c) => console.log(`would run: ${c.display}`)); return; } console.log(`Face-blur (${x.region.x}:${x.region.y}:${x.region.w}:${x.region.h}) -> ${x.output}`); console.log(`Note: ${x.note}`); });
        break;
      }
      case 'plan': {
        const file = needArg(pos, 0, 'A plan JSON file', opts, job);
        const r = core.validatePlan(file);
        if (!r.ok) fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Plan validation failed: ${r.steps.filter((s) => !s.ok).map((s) => `${s.id}: ${s.error.message}`).join('; ')}`, 'Fix the plan file and validate again with: fuseclip-cli plan <file>'), opts, job);
        succeed(r, opts, job, (x) => { console.log(`Plan OK: ${x.steps.length} step(s)`); x.steps.forEach((s) => console.log(`  ${s.id}: ${s.op}`)); });
        break;
      }
      case 'run': {
        const file = needArg(pos, 0, 'A plan JSON file', opts, job);
        const r = await core.runPlan(file, { jobId: job.job_id, force: !!opts.force, dryRun: !!opts['dry-run'], report: opts.report, onProgress });
        if (!r.ok) {
          const code = r.error?.code || 'RUNTIME_ERROR';
          const err = code.startsWith('VALIDATION')
            ? new core.ValidationError(code, `Plan failed at step "${r.failed_step}": ${r.error?.message || 'unknown error'}`, r.error?.fix || 'Fix the failing step and run the plan again.')
            : new core.RuntimeError(code, `Plan failed at step "${r.failed_step}": ${r.error?.message || 'unknown error'}`, r.error?.fix || 'Fix the failing step and run the plan again.');
          fail(err, opts, job, { report: r });
        }
        succeed(r, opts, job, (x) => { console.log(`Plan ${x.status}: ${x.steps.length} step(s)`); x.steps.forEach((s) => console.log(`  ${s.status} ${s.id}: ${s.op}${s.output ? ` -> ${s.output}` : ''}`)); });
        break;
      }
      case 'app': {
        const sub = pos[0];
        const appOut = async (fn) => { const r = await fn(); succeed({ command: `app-${sub}`, input: null, output: null, verification: null, commands: [], ...r }, opts, job, (x) => console.log(JSON.stringify(x, null, 2))); };
        if (sub === 'status') await appOut(() => driver.status());
        else if (sub === 'launch') await appOut(() => driver.launch());
        else if (sub === 'open') { const v = needArg(pos, 1, 'A video file', opts, job); await appOut(() => driver.openVideo(v)); }
        else if (sub === 'state') await appOut(() => driver.getState());
        else if (sub === 'stop') await appOut(() => driver.stop());
        else if (sub === 'set') { const f = needArg(pos, 1, 'A field name', opts, job); const v = needArg(pos, 2, 'A value', opts, job); await appOut(() => driver.setField(f, v)); }
        else if (sub === 'preset') { const p = needArg(pos, 1, 'A preset id', opts, job); if (!core.REAL_CAPTION_PRESET_IDS.includes(p)) fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown preset "${p}".`, `Use one of: ${core.REAL_CAPTION_PRESET_IDS.join(', ')}`), opts, job); await appOut(() => driver.selectPreset(p)); }
        else if (sub === 'provider') { await appOut(() => driver.configureProvider({ baseUrl: opts['base-url'], apiKey: opts['api-key'], model: opts.model })); }
        else if (sub === 'start-clipping') {
          const r = await driver.startClipping();
          if (!r.ok) fail(new core.ValidationError('VALIDATION_UNSUPPORTED', `Start clipping is disabled: ${r.reason}. ${r.note || ''}`, 'Configure an AI provider first: fuseclip-cli app provider --base-url <url> --model <id> — or sign into Manus in the app.'), opts, job, { reason: r.reason });
          await appOut(() => Promise.resolve(r));
        }
        else if (sub === 'screenshot') await appOut(() => driver.screenshot(pos[1] || undefined));
        else fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown app subcommand "${sub}".`, 'Use: app status|launch|open|state|stop|set|preset|provider|start-clipping|screenshot'), opts, job);
        break;
      }
      case 'projects': {
        const sub = pos[0];
        if (sub === 'create') {
          const name = needArg(pos, 1, 'A project name', opts, job);
          const r = core.createProject(name, { input: opts.input, notes: opts.notes });
          succeed(r, opts, job, (x) => console.log(`Project created: ${x.id}`));
        } else if (sub === 'list') {
          const r = { command: 'projects-list', input: null, output: null, verification: null, commands: [], wrapper_projects: core.listWrapperProjects(), fuseclip_projects: core.listFuseClipProjects() };
          succeed(r, opts, job, (x) => { console.log('Wrapper projects (~/workspace/fuseclip-mcp/projects/ — app never reads these):'); x.wrapper_projects.forEach((p) => console.log(`  ${p.id} — ${p.name}`)); console.log('FuseClip app projects (~/.config/fuseclip/projects/ — the files the app reads):'); x.fuseclip_projects.forEach((p) => console.log(`  ${p.id} — ${p.title || ''} ${p.filePath || ''} (step ${p.step || '?'})`)); });
        } else if (sub === 'app-list') {
          const r = { command: 'projects-app-list', input: null, output: null, verification: null, commands: [], app_projects: core.listFuseClipProjects() };
          succeed(r, opts, job, (x) => x.app_projects.forEach((p) => console.log(`${p.id} — ${p.title || ''} ${p.filePath || ''} (step ${p.step || '?'})`)));
        } else if (sub === 'app-show') {
          const id = needArg(pos, 1, 'An app project id', opts, job);
          succeed({ command: 'projects-app-show', input: null, output: null, verification: null, commands: [], project: core.readAppProject(id) }, opts, job);
        } else if (sub === 'show') {
          const id = needArg(pos, 1, 'A project id', opts, job);
          succeed(core.showProject(id), opts, job);
        } else if (sub === 'delete') {
          const id = needArg(pos, 1, 'A project id', opts, job);
          const r = core.deleteProject(id);
          succeed(r, opts, job, (x) => console.log(`Deleted ${x.deleted}`));
        } else {
          fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown projects subcommand "${sub}".`, 'Use: projects create|list|show|delete|app-list|app-show'), opts, job);
        }
        break;
      }
      case 'presets': {
        if (pos[0] !== 'list') fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown presets subcommand "${pos[0]}".`, 'Use: presets list'), opts, job);
        const r = core.listPresets();
        succeed(r, opts, job, (x) => { console.log(`${x.count} real caption presets (rendered by the FuseClip app itself — the wrapper only selects):`); x.presets.forEach((p) => console.log(`  ${p.id} — ${p.label}: ${p.description}`)); });
        break;
      }
      case 'export-presets': {
        if (pos[0] !== 'list') fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown export-presets subcommand "${pos[0]}".`, 'Use: export-presets list'), opts, job);
        const r = core.listExportPresets();
        succeed(r, opts, job, (x) => x.presets.forEach((p) => console.log(`${p.id} — ${p.name} ${p.width}x${p.height}`)));
        break;
      }
      case 'fonts': {
        if (pos[0] !== 'list') fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown fonts subcommand "${pos[0]}".`, 'Use: fonts list'), opts, job);
        const r = await core.listFonts();
        succeed(r, opts, job, (x) => { console.log(`${x.count} fonts`); x.fonts.slice(0, 30).forEach((f) => console.log(`  ${f}`)); });
        break;
      }
      case 'settings': {
        if (pos[0] !== 'show') fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown settings subcommand "${pos[0]}".`, 'Use: settings show'), opts, job);
        const r = core.settingsShow();
        succeed(r, opts, job, (x) => { console.log(`Settings: ${x.settings_path}`); Object.entries(x.settings).forEach(([k, v]) => { if (typeof v === 'string' && v.length < 200) console.log(`  ${k}: ${v}`); else console.log(`  ${k}: <${typeof v}>`); }); });
        break;
      }
      case 'models': {
        if (pos[0] === 'list') {
          const r = { command: 'models-list', input: null, output: null, verification: null, commands: [], models: core.listModels() };
          succeed(r, opts, job, (x) => x.models.forEach((m) => console.log(`${m.name} — ${m.file} ${m.downloaded ? `(downloaded, ${m.size} bytes)` : '(not downloaded)'}${m.is_default ? ' [default]' : ''}`)));
        } else if (pos[0] === 'download') {
          const name = needArg(pos, 1, 'A model name', opts, job);
          const r = await core.downloadModel(name);
          succeed({ command: 'models-download', input: null, output: r.path, verification: { verified: true, method: 'size', size: r.size }, commands: [], ...r }, opts, job, (x) => console.log(`Model ${x.name} ${x.already_downloaded ? 'already downloaded' : 'downloaded'}: ${x.path} (${x.size} bytes)`));
        } else {
          fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown models subcommand "${pos[0]}".`, 'Use: models list | models download <name>'), opts, job);
        }
        break;
      }
      default:
        fail(new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown command "${cmd}".`, 'Run: fuseclip-cli --help'), opts, job);
    }
  } catch (e) {
    fail(e, opts, job);
  }
}
main();

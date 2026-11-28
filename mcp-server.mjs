#!/usr/bin/env node
// fuseclip-mcp — MCP server over stdio (JSON-RPC 2.0, protocol 2024-11-05, no SDK).
// Tools mirror the fuseclip-cli commands and use the SAME core functions,
// so validation, envelopes, job ids and output verification are identical.
// Node stdlib only.
import * as core from './fuseclip-core.mjs';
import readline from 'node:readline';

const TOOLS = [
  { name: 'fuseclip_status', description: 'Show FuseClip install / binary status', inputSchema: { type: 'object', properties: {} } },
  { name: 'fuseclip_doctor', description: 'Check ffmpeg/ffprobe/whisper-cli/GUI/models/disk — PASS/FAIL per check', inputSchema: { type: 'object', properties: {} } },
  { name: 'fuseclip_probe', description: 'Probe a video file (duration, resolution, codecs)', inputSchema: { type: 'object', properties: { input: { type: 'string' } }, required: ['input'] } },
  { name: 'fuseclip_open', description: 'Launch the FuseClip GUI, optionally with a video/project file (uses xvfb-run when no DISPLAY)', inputSchema: { type: 'object', properties: { target: { type: 'string' } } } },
  { name: 'fuseclip_transcribe', description: 'Transcribe a video/audio file with the bundled whisper-cli. Models: tiny, tiny.en, base, base.en, small, small.en, turbo (default).', inputSchema: { type: 'object', properties: { input: { type: 'string' }, model: { type: 'string' }, language: { type: 'string' }, format: { type: 'string' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input'] } },
  { name: 'fuseclip_captions', description: 'Export captions (SRT/VTT/JSON/TXT) from a video (transcribes first) or a transcript. Burn-in is NOT done here — captions are rendered by the FuseClip app itself; use fuseclip_app to render in the app. Passing burn_in returns a structured error.', inputSchema: { type: 'object', properties: { input: { type: 'string' }, format: { type: 'string' }, burn_in: { type: 'boolean' }, video: { type: 'string' }, style: { type: 'string' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input'] } },
  { name: 'fuseclip_trim', description: 'Trim a video to start/end or start+duration', inputSchema: { type: 'object', properties: { input: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' }, duration: { type: 'number' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input'] } },
  { name: 'fuseclip_edit', description: 'Edit a video: crop, resize, rotate, flip, fps, crf', inputSchema: { type: 'object', properties: { input: { type: 'string' }, crop: { type: 'string' }, resize: { type: 'string' }, rotate: { type: 'string' }, flip: { type: 'string' }, fps: { type: 'number' }, crf: { type: 'number' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input'] } },
  { name: 'fuseclip_export', description: 'Export a video to a preset aspect ratio (9:16, 1:1, 16:9, 4:5)', inputSchema: { type: 'object', properties: { input: { type: 'string' }, preset: { type: 'string' }, crf: { type: 'number' }, fps: { type: 'number' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input'] } },
  { name: 'fuseclip_viral_clips', description: 'DRAFT viral-clip candidates from a video (transcribes first) or a transcript JSON/SRT. Deterministic keyword scoring, NOT FuseClip viral discovery — the app\'s own discovery needs a configured AI provider; run it in the app via fuseclip_app.', inputSchema: { type: 'object', properties: { input: { type: 'string' }, count: { type: 'number' }, min: { type: 'number' }, max: { type: 'number' }, target: { type: 'number' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input'] } },
  { name: 'fuseclip_music', description: 'Mix background music into a video', inputSchema: { type: 'object', properties: { input: { type: 'string' }, music: { type: 'string' }, volume: { type: 'number' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input', 'music'] } },
  { name: 'fuseclip_watermark', description: 'Overlay a watermark image on a video', inputSchema: { type: 'object', properties: { input: { type: 'string' }, image: { type: 'string' }, position: { type: 'string' }, opacity: { type: 'number' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input', 'image'] } },
  { name: 'fuseclip_face_blur', description: 'Blur a fixed region of a video. Auto face detection is NOT available headless — GUI-only.', inputSchema: { type: 'object', properties: { input: { type: 'string' }, region: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' }, output: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['input'] } },
  { name: 'fuseclip_plan', description: 'Validate a multi-step plan JSON file without executing it', inputSchema: { type: 'object', properties: { plan: { type: 'string' } }, required: ['plan'] } },
  { name: 'fuseclip_run_plan', description: 'Run a multi-step plan JSON file in order, stopping on first failure; returns a job report', inputSchema: { type: 'object', properties: { plan: { type: 'string' }, report: { type: 'string' }, force: { type: 'boolean' }, dry_run: { type: 'boolean' } }, required: ['plan'] } },
  { name: 'fuseclip_projects', description: 'Manage projects: wrapper actions create|list|show|delete, plus app-list|app-show for the real FuseClip app projects in ~/.config/fuseclip/projects/', inputSchema: { type: 'object', properties: { action: { type: 'string' }, name: { type: 'string' }, id: { type: 'string' }, input: { type: 'string' } }, required: ['action'] } },
  { name: 'fuseclip_presets', description: 'List the app\'s 18 real caption presets (id, label, description). Rendered by FuseClip itself — the wrapper only selects one.', inputSchema: { type: 'object', properties: {} } },
  { name: 'fuseclip_app', description: 'Drive the real FuseClip app over CDP: action status|launch|open|state|stop|set|preset|provider|start-clipping|screenshot. start-clipping returns AI_PROVIDER_REQUIRED while no AI provider is configured — it never fakes a discovery run. provider needs base_url + model supplied by the caller (never invented).', inputSchema: { type: 'object', properties: { action: { type: 'string' }, input: { type: 'string' }, field: { type: 'string' }, value: { type: 'string' }, preset: { type: 'string' }, base_url: { type: 'string' }, api_key: { type: 'string' }, model: { type: 'string' }, output: { type: 'string' } }, required: ['action'] } },
  { name: 'fuseclip_fonts', description: 'List available fonts', inputSchema: { type: 'object', properties: {} } },
  { name: 'fuseclip_settings', description: 'Show FuseClip settings (keys/tokens redacted)', inputSchema: { type: 'object', properties: {} } },
  { name: 'fuseclip_models', description: 'List or download whisper models: action list|download, name for download', inputSchema: { type: 'object', properties: { action: { type: 'string' }, name: { type: 'string' } }, required: ['action'] } },
];

function textResult(data) { return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }; }
function errorResult(payload) { return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError: true }; }
function need(args, field) {
  if (args[field] === undefined || args[field] === null || args[field] === '') {
    throw new core.ValidationError('VALIDATION_MISSING_VALUE', `"${field}" is required.`, `Pass "${field}" in the tool arguments.`);
  }
  return args[field];
}
function opOpts(args, jobId) {
  return { jobId, force: !!args.force, dryRun: !!(args.dry_run ?? args.dryRun) };
}

async function callTool(name, args = {}) {
  const job = core.beginJob(name, args);
  const t0 = Date.now();
  try {
    let result;
    switch (name) {
      case 'fuseclip_status': result = core.status(); break;
      case 'fuseclip_doctor': result = core.doctor(); break;
      case 'fuseclip_probe': result = { command: 'probe', input: need(args, 'input'), ...(await core.probe(args.input)), verification: null }; result.verification = { verified: true, method: 'ffprobe', duration: result.duration, size: result.size }; break;
      case 'fuseclip_open': result = core.openApp(args.target || null); break;
      case 'fuseclip_transcribe': result = await core.transcribe(need(args, 'input'), { ...args, ...opOpts(args, job.job_id) }); break;
      case 'fuseclip_captions': result = await core.captions(need(args, 'input'), { ...args, burnIn: args.burn_in ?? args.burnIn, ...opOpts(args, job.job_id) }); break;
      case 'fuseclip_trim': result = await core.trim(need(args, 'input'), { ...args, ...opOpts(args, job.job_id) }); break;
      case 'fuseclip_edit': result = await core.edit(need(args, 'input'), { ...args, ...opOpts(args, job.job_id) }); break;
      case 'fuseclip_export': result = await core.exportVideo(need(args, 'input'), { ...args, ...opOpts(args, job.job_id) }); break;
      case 'fuseclip_viral_clips': result = await core.viralClips(need(args, 'input'), { ...args, ...opOpts(args, job.job_id) }); break;
      case 'fuseclip_music': result = await core.addMusic(need(args, 'input'), { ...args, ...opOpts(args, job.job_id) }); break;
      case 'fuseclip_watermark': result = await core.watermark(need(args, 'input'), { ...args, ...opOpts(args, job.job_id) }); break;
      case 'fuseclip_face_blur':
        if (args.auto) throw new core.ValidationError('VALIDATION_UNSUPPORTED', 'Auto face detection is NOT available headless — GUI-only. Use region X:Y:W:H.', 'Pass "region": "X:Y:W:H", or open the clip in the FuseClip GUI.');
        result = await core.faceBlur(need(args, 'input'), { ...args, ...opOpts(args, job.job_id) });
        break;
      case 'fuseclip_plan': result = core.validatePlan(need(args, 'plan')); break;
      case 'fuseclip_run_plan': result = await core.runPlan(need(args, 'plan'), { jobId: job.job_id, force: !!args.force, dryRun: !!(args.dry_run ?? args.dryRun), report: args.report }); break;
      case 'fuseclip_projects': {
        if (args.action === 'create') { if (!args.name) throw new core.ValidationError('VALIDATION_MISSING_VALUE', '"name" is required for projects create.', 'Pass "name".'); result = core.createProject(args.name, args); }
        else if (args.action === 'list') result = { command: 'projects-list', wrapper_projects: core.listWrapperProjects(), fuseclip_projects: core.listFuseClipProjects() };
        else if (args.action === 'show') result = core.showProject(need(args, 'id'));
        else if (args.action === 'delete') result = core.deleteProject(need(args, 'id'));
        else if (args.action === 'app-list') result = { command: 'projects-app-list', app_projects: core.listFuseClipProjects() };
        else if (args.action === 'app-show') result = { command: 'projects-app-show', project: core.readAppProject(need(args, 'id')) };
        else throw new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown projects action "${args.action}".`, 'Use action create|list|show|delete|app-list|app-show.');
        break;
      }
      case 'fuseclip_presets': result = core.listPresets(); break;
      case 'fuseclip_app': {
        const driver = await import('./app-driver.mjs');
        if (args.action === 'status') result = await driver.status();
        else if (args.action === 'launch') result = await driver.launch();
        else if (args.action === 'open') result = await driver.openVideo(need(args, 'input'));
        else if (args.action === 'state') result = await driver.getState();
        else if (args.action === 'stop') result = await driver.stop();
        else if (args.action === 'set') result = await driver.setField(need(args, 'field'), need(args, 'value'));
        else if (args.action === 'preset') result = await driver.selectPreset(need(args, 'preset'));
        else if (args.action === 'provider') result = await driver.configureProvider({ baseUrl: args.base_url, apiKey: args.api_key, model: args.model });
        else if (args.action === 'start-clipping') {
          result = await driver.startClipping();
          if (!result.ok) throw new core.ValidationError('VALIDATION_UNSUPPORTED', `Start clipping is disabled: ${result.reason}. ${result.note || ''}`, 'Configure an AI provider first (fuseclip_app provider with base_url + model), or sign into Manus in the app.');
        }
        else if (args.action === 'screenshot') result = await driver.screenshot(args.output);
        else throw new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown app action "${args.action}".`, 'Use action status|launch|open|state|stop|set|preset|provider|start-clipping|screenshot.');
        break;
      }
      case 'fuseclip_fonts': result = await core.listFonts(); break;
      case 'fuseclip_settings': result = core.settingsShow(); break;
      case 'fuseclip_models': {
        if (args.action === 'list') result = { command: 'models-list', models: core.listModels() };
        else if (args.action === 'download') result = await core.downloadModel(need(args, 'name'));
        else throw new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown models action "${args.action}".`, 'Use action list|download.');
        break;
      }
      default: throw new core.ValidationError('VALIDATION_BAD_VALUE', `Unknown tool: ${name}`, 'List tools with tools/list.');
    }
    const payload = { ok: true, job_id: job.job_id, job_log: core.jobLogPath(job.job_id), elapsed_ms: Date.now() - t0, ...result };
    payload.job_id = job.job_id; // MCP job is authoritative
    payload.elapsed_ms = Date.now() - t0;
    core.finishJob(job, true, payload);
    return textResult(payload);
  } catch (e) {
    const err = e instanceof core.FuseClipError ? e : new core.RuntimeError('RUNTIME_ERROR', String(e?.message || e), '');
    const payload = { ok: false, job_id: job.job_id, job_log: core.jobLogPath(job.job_id), elapsed_ms: Date.now() - t0, error: err.toJSON() };
    try { core.finishJob(job, false, err); } catch {}
    return errorResult(payload);
  }
}

function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }

async function handle(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.method && msg.method.startsWith('notifications/')) return; // no reply
  const id = msg.id;
  try {
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fuseclip-mcp', version: '0.75.1' } } });
    } else if (msg.method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
    } else if (msg.method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    } else if (msg.method === 'tools/call') {
      const { name, arguments: args } = msg.params || {};
      const result = await callTool(name, args || {});
      send({ jsonrpc: '2.0', id, result });
    } else if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${msg.method}` } });
    }
  } catch (e) {
    if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32603, message: e.message || String(e) } });
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', (line) => { if (!line.trim()) return; let msg; try { msg = JSON.parse(line); } catch { return; } handle(msg); });

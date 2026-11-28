// web/server.mjs — local Web UI for the FuseClip wrapper (Node stdlib only).
// Serves web/index.html on port 8901 (env FUSECLIP_MCP_PORT) and runs the
// same core functions server-side. No external assets, no VNC.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as core from '../fuseclip-core.mjs';

// Run the app driver (app-driver.mjs) and parse its JSON output.
// The driver is the only path into the real FuseClip app.
const DRIVER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app-driver.mjs');
function runDriver(args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    execFile('node', [DRIVER_PATH, ...args], { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err && !stdout) return reject(new Error(`app-driver ${args[0]} failed: ${stderr || err.message}`));
      try { resolve(JSON.parse(stdout)); }
      catch { reject(new Error(`app-driver ${args[0]} returned unparsable output: ${String(stdout).slice(0, 300)}`)); }
    });
  });
}

const LIVE_HTML = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FuseClip — Live backend</title><style>body{font-family:system-ui,sans-serif;margin:0;background:#111827;color:#f3f4f6}main{max-width:960px;margin:0 auto;padding:20px}h1{font-size:20px}h2{font-size:16px;margin-top:24px}.card{background:#1f2937;border-radius:10px;padding:16px;margin-bottom:12px}pre{background:#0f172a;padding:12px;border-radius:8px;overflow:auto;font-size:13px;white-space:pre-wrap}.live{color:#4ade80}.muted{color:#9ca3af;font-size:13px}a{color:#93c5fd}</style></head><body><main><h1>FuseClip — Live backend</h1><p class="muted">Auto-refreshes every 3 seconds. Shows exactly what is running right now, not just finished outputs. <a href="/">Back to wrapper UI</a></p><div id="live">Loading…</div><script>async function load(){try{const r=await fetch('/api/live');const d=await r.json();const el=document.getElementById('live');let h='';h+='<div class="card"><h2>Now running</h2>';if(d.running.length===0){h+='<p>No backend job is running right now.</p>';}else{d.running.forEach(p=>{h+='<p><span class="live">● RUNNING</span> <b>'+p.cmd+'</b><br><span class="muted">pid '+p.pid+' · elapsed '+p.elapsed+' · cpu time '+p.time+' · '+p.cpu+'% cpu</span></p>';});}h+='<p class="muted">Updated: '+d.updated_at+' · Current step: '+d.current_step+'</p></div>';h+='<div class="card"><h2>Recent jobs</h2><pre>'+d.recent_jobs.map(j=>j.job_id+'  '+j.command+'  '+(j.ok===true?'OK':j.ok===false?'FAILED':'running')+'  '+j.started_at).join('\\n')+'</pre></div>';h+='<div class="card"><h2>Latest outputs</h2><pre>'+d.outputs.map(o=>o.name+'  '+o.size+' bytes  '+o.modified).join('\\n')+'</pre></div>';h+='<div class="card"><h2>Recent activity log</h2><pre>'+d.log_tail+'</pre></div>';el.innerHTML=h;}catch(e){document.getElementById('live').textContent='Could not load live status: '+e;}}load();setInterval(load,3000);</script></main></body></html>`;

function liveStatus() {
  let running = [];
  try {
    const out = execSync('ps -eo pid,etime,time,%cpu,args --no-headers', { timeout: 5000 }).toString();
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(\S+)\s+(\S+)\s+([\d.]+)\s+(.*)$/);
      if (!m) continue;
      const cmd = m[5];
      if (/whisper-cli|ffmpeg|fuseclip-cli|fuseclip-mcp|fuseclip-bin|app-driver|transcribe|ffprobe/.test(cmd) && !/ps -eo/.test(cmd) && !/grep/.test(cmd) && !/web\/server\.mjs/.test(cmd)) {
        running.push({ pid: Number(m[1]), elapsed: m[2], time: m[3], cpu: m[4], cmd: cmd.slice(0, 400) });
      }
    }
  } catch { running = []; }
  let recentJobs = [];
  try {
    const dir = path.join(process.cwd(), 'state', 'jobs');
    const jobsDir = fs.existsSync(dir) ? dir : '/home/hatch/workspace/fuseclip-mcp/state/jobs';
    recentJobs = fs.readdirSync(jobsDir).sort().slice(-8).reverse().map((f) => {
      try { const j = JSON.parse(fs.readFileSync(path.join(jobsDir, f), 'utf8')); return { job_id: j.job_id || f, command: j.command || '', ok: j.ok ?? null, started_at: j.started_at || '' }; } catch { return { job_id: f, command: '', ok: null, started_at: '' }; }
    });
  } catch { recentJobs = []; }
  let outputs = [];
  try { outputs = core.listOutputs().slice(0, 10); } catch { outputs = []; }
  let logTail = '';
  try { const log = fs.readFileSync('/home/hatch/workspace/fuseclip-mcp/logs/web-8901.log', 'utf8'); logTail = log.split('\n').slice(-15).join('\n'); } catch { logTail = '(no web log yet)'; }
  const transcribing = running.some((p) => p.cmd.includes('whisper-cli'));
  return { updated_at: new Date().toISOString(), current_step: transcribing ? 'Transcribing with whisper-cli — whisper writes its output file only when it finishes' : (running.length ? 'Working — see running commands above' : 'Idle — no backend job running'), running, recent_jobs: recentJobs, outputs, log_tail: logTail };
}

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.FUSECLIP_MCP_PORT || 8901);
// Wizard project store (server-side, survives page reloads):
// ~/workspace/fuseclip-mcp/state/projects/<id>.json
const WIZ_PROJECTS_DIR = path.join(DIR, '..', 'state', 'projects');
const VIDEO_DIRS = [path.join(os.homedir(), 'workspace', 'downloads'), path.join(DIR, '..', 'outputs')];
import os from 'node:os';

function wizEnsureDir() { fs.mkdirSync(WIZ_PROJECTS_DIR, { recursive: true }); }
function wizProjectPath(id) {
  if (!id || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) throw new Error('Bad project id');
  return path.join(WIZ_PROJECTS_DIR, `${id}.json`);
}
function wizNewId(name) {
  const slug = String(name || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
  return `${slug}-${Date.now()}`;
}
function wizBlankProject(id, name) {
  return {
    id, name: name || 'Untitled project', created: new Date().toISOString(), updated: new Date().toISOString(),
    step: 1, completedSteps: [],
    video: null, // {path, duration, width, height, format, size}
    viral: { settings: { model: 'tiny', language: 'en', captionsMode: 'burn', clipLength: 30, count: 5, aspect: '9:16', quality: '1080p', subject: 'face-tracking' }, transcriptPath: null, segmentsFile: null, segments: [], clips: [] },
    edit: { style: 'golden-script', fontSize: null, marginV: null, align: 'center', watermark: { image: '', opacity: 70, position: 'top-right' }, music: { file: '', volume: 30 }, backdrop: false, captions: {}, selectedClip: 0 },
    render: { status: 'idle', queue: [], error: null },
  };
}
function wizLoad(id) {
  wizEnsureDir();
  if (!id) {
    // No id: return the most recently updated project, if any.
    const files = fs.readdirSync(WIZ_PROJECTS_DIR).filter((f) => f.endsWith('.json'));
    if (!files.length) return null;
    const latest = files.map((f) => ({ f, m: fs.statSync(path.join(WIZ_PROJECTS_DIR, f)).mtimeMs })).sort((a, b) => b.m - a.m)[0].f;
    return JSON.parse(fs.readFileSync(path.join(WIZ_PROJECTS_DIR, latest), 'utf8'));
  }
  const file = wizProjectPath(id);
  if (!fs.existsSync(file)) throw new Error(`Project not found: ${id}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function wizSave(proj) {
  wizEnsureDir();
  proj.updated = new Date().toISOString();
  core.writeTextAtomic(wizProjectPath(proj.id), JSON.stringify(proj, null, 2));
  return proj;
}
function wizMarkStep(proj, step) {
  if (!proj.completedSteps.includes(step)) proj.completedSteps.push(step);
  proj.step = step;
}
// Segments of the full transcript that fall inside a clip, shifted so
// the clip starts at 0. Used for the caption editor and for render.
function wizClipSegments(proj, clipIndex) {
  const clip = proj.viral.clips[clipIndex];
  if (!clip) return [];
  const edited = proj.edit.captions?.[String(clipIndex)];
  if (edited && edited.length) return edited;
  return (proj.viral.segments || [])
    .filter((s) => s.end > clip.start && s.start < clip.end)
    .map((s) => ({ start: Math.max(0, s.start - clip.start), end: Math.min(clip.end, s.end) - clip.start, text: s.text }));
}
function wizFindVideoFile(basename) {
  if (!basename || basename.includes('/') || basename.includes('..') || basename.includes('\0')) return null;
  for (const dir of VIDEO_DIRS) {
    const p = path.join(dir, basename);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  // The real app saves finished clips under ~/Videos/FuseClip/<project>/ —
  // search one level deep so the player can stream them too.
  const appOut = path.join(os.homedir(), 'Videos', 'FuseClip');
  if (fs.existsSync(appOut)) {
    for (const sub of fs.readdirSync(appOut)) {
      const p = path.join(appOut, sub, basename);
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    }
  }
  return null;
}
// Step 4 hands the prepared project to the REAL FuseClip app — there is
// no local render pipeline any more (the old trim → ASS burn-in → export
// → watermark/music chain is deleted). The driver launches the app if
// needed, opens the video, applies the wizard's settings + preset, and
// reports the app's own render outputs (savedClipPaths in the app project
// file) as they appear. If the AI provider is not configured, discovery
// is gated and the queue is marked blocked — never faked.
async function wizHandToApp(projId) {
  const proj = wizLoad(projId);
  if (proj.render.status === 'running') return proj;
  const approved = proj.viral.clips.map((c, i) => ({ ...c, index: i })).filter((c) => c.approved !== false);
  proj.render = {
    status: 'running', error: null, handedToApp: true,
    queue: approved.map((c) => ({ index: c.index, title: c.text.slice(0, 80), start: c.start, end: c.end, status: 'handed-to-app', output: null, error: null })),
  };
  wizSave(proj);
  const settings = proj.viral.settings || {};
  try {
    await runDriver(['launch']);
    const opened = await runDriver(['open', proj.video.path]);
    if (!opened?.ok) throw new Error(opened?.error?.message || 'Driver could not open the video in the app.');
    const appProjectId = opened.projectId;
    // Apply the wizard's settings + preset in the app.
    const sets = [
      ['model', settings.model || 'tiny'],
      ['language', settings.language || 'english'],
      ['clipLength', String(settings.clipLength || 30)],
      ['clips', String(settings.count || 5)],
      ['aspect', settings.aspect || '9:16'],
      ['framing', settings.subject || 'face-tracking'],
      ['quality', settings.quality || '1080p'],
    ];
    for (const [field, value] of sets) {
      try { await runDriver(['set', field, value]); } catch (e) { /* keep going; state is re-read below */ }
    }
    const presetId = proj.edit.style || 'golden-script';
    const preset = await runDriver(['preset', presetId]).catch((e) => ({ ok: false, error: { message: e.message } }));
    if (!preset?.ok) throw new Error(`Could not select preset ${presetId} in the app: ${preset?.error?.message || 'unknown error'}`);
    // Trigger the app's own discovery/render. If the provider is not
    // configured this returns AI_PROVIDER_REQUIRED and nothing is faked.
    const started = await runDriver(['start-clipping']);
    if (!started?.ok) {
      const reason = started?.reason || 'AI_PROVIDER_REQUIRED';
      for (const item of proj.render.queue) { item.status = 'blocked'; item.error = reason; }
      proj.render.status = 'failed';
      proj.render.error = `${reason} — ${started?.note || 'Configure an AI provider in the app Settings first (or sign into Manus), then press Start render again.'}`;
      wizSave(proj);
      return proj;
    }
    // Poll the app's own project file for finished clips (up to 10 min).
    const deadline = Date.now() + 600_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10000));
      const st = await runDriver(['state']).catch(() => null);
      const p = wizLoad(projId);
      const saved = (st?.savedClipPaths) || {};
      let changed = false;
      for (const item of p.render.queue) {
        const clipId = p.viral.clips[item.index]?.id;
        const out = clipId ? saved[clipId] : null;
        if (out && item.status !== 'done') { item.status = 'done'; item.output = out; changed = true; }
      }
      if (changed) wizSave(p);
      const done = p.render.queue.filter((q) => q.status === 'done').length;
      if (done === p.render.queue.length && p.render.queue.length) {
        p.render.status = 'done'; wizSave(p); return p;
      }
      if (st?.step && st.step !== 'transcribe' && !Object.keys(saved).length) {
        // App moved past discovery with no outputs yet — keep polling.
      }
    }
    const p = wizLoad(projId);
    const done = p.render.queue.filter((q) => q.status === 'done').length;
    p.render.status = done ? 'done' : 'failed';
    if (!done) p.render.error = 'No finished clips appeared in the app within 10 minutes of polling. Check the app window: discovery or rendering may still be running, or may have failed there.';
    wizSave(p);
    return p;
  } catch (e) {
    const p = wizLoad(projId);
    p.render.status = 'failed';
    p.render.error = e?.message || String(e);
    wizSave(p);
    return p;
  }
}

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data, null, 2));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1_000_000) req.destroy(); });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(new Error('Invalid JSON body')); } });
    req.on('error', reject);
  });
}

async function runOp(op, args) {
  const base = { force: !!args.force, dryRun: !!(args.dry_run ?? args.dryRun) };
  switch (op) {
    case 'status': return core.status();
    case 'doctor': return core.doctor();
    case 'probe': return core.probe(args.input);
    case 'open': return core.openApp(args.target || null);
    case 'transcribe': return core.transcribe(args.input, { ...args, ...base });
    case 'captions': return core.captions(args.input, { ...args, burnIn: args.burn_in, ...base });
    case 'trim': return core.trim(args.input, { ...args, ...base });
    case 'edit': return core.edit(args.input, { ...args, ...base });
    case 'export': return core.exportVideo(args.input, { ...args, ...base });
    case 'viral-clips': return core.viralClips(args.input, { ...args, ...base });
    case 'music': return core.addMusic(args.input, { ...args, ...base });
    case 'watermark': return core.watermark(args.input, { ...args, ...base });
    case 'face-blur': return core.faceBlur(args.input, { ...args, ...base });
    case 'plan': return core.validatePlan(args.plan);
    case 'run-plan': return core.runPlan(args.plan, { force: !!args.force, dryRun: !!(args.dry_run ?? args.dryRun), report: args.report });
    case 'presets': return core.listPresets();
    case 'export-presets': return core.listExportPresets();
    case 'fonts': return core.listFonts();
    case 'settings': return core.settingsShow();
    case 'models-list': return core.listModels();
    case 'models-download': return core.downloadModel(args.name);
    case 'projects-list': return { wrapper_projects: core.listWrapperProjects(), fuseclip_projects: core.listFuseClipProjects() };
    case 'projects-create': return core.createProject(args.name, { input: args.input });
    case 'outputs': return core.listOutputs();
    default: throw new Error(`Unknown operation: ${op}`);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(fs.readFileSync(path.join(DIR, 'index.html'), 'utf8'));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/live') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(LIVE_HTML);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/live') { json(res, 200, liveStatus()); return; }
    if (req.method === 'GET' && url.pathname === '/api/status') { json(res, 200, core.status()); return; }
    if (req.method === 'GET' && url.pathname === '/api/presets') { json(res, 200, core.listPresets()); return; }
    if (req.method === 'GET' && url.pathname.startsWith('/presets/')) {
      // Animated caption previews, captured from the real app's own style
      // cards (see web/presets/). GIF only, no traversal.
      const name = decodeURIComponent(url.pathname.slice('/presets/'.length));
      if (!/^[a-z0-9-]+\.gif$/i.test(name)) { json(res, 400, { error: 'Bad file name' }); return; }
      const file = path.join(DIR, 'presets', name);
      if (!fs.existsSync(file)) { json(res, 404, { error: 'Not found' }); return; }
      res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'public, max-age=86400' });
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/app/status') { json(res, 200, await runDriver(['status'])); return; }
    if (req.method === 'GET' && url.pathname === '/api/app/state') { json(res, 200, await runDriver(['state'])); return; }
    if (req.method === 'POST' && url.pathname === '/api/app/launch') { json(res, 200, await runDriver(['launch'])); return; }
    if (req.method === 'POST' && url.pathname === '/api/app/open') {
      const body = await readBody(req);
      if (!body.video) { json(res, 400, { ok: false, error: 'video path is required' }); return; }
      json(res, 200, await runDriver(['open', body.video])); return;
    }
    if (req.method === 'POST' && url.pathname === '/api/app/provider') {
      const body = await readBody(req);
      const args = ['provider', '--base-url', String(body.baseUrl || ''), '--model', String(body.model || '')];
      if (body.apiKey) args.push('--api-key', String(body.apiKey));
      json(res, 200, await runDriver(args)); return;
    }
    if (req.method === 'POST' && url.pathname === '/api/app/start-clipping') { json(res, 200, await runDriver(['start-clipping'])); return; }
    if (req.method === 'GET' && url.pathname === '/api/outputs') { json(res, 200, core.listOutputs()); return; }
    if (req.method === 'GET' && url.pathname.startsWith('/outputs/')) {
      const name = decodeURIComponent(url.pathname.slice('/outputs/'.length));
      if (name.includes('/') || name.includes('..')) { json(res, 400, { error: 'Bad file name' }); return; }
      const file = path.join(core.OUTPUTS_DIR, name);
      if (!fs.existsSync(file)) { json(res, 404, { error: 'Not found' }); return; }
      const ext = path.extname(file).toLowerCase();
      const type = { '.mp4': 'video/mp4', '.srt': 'text/plain', '.vtt': 'text/vtt', '.json': 'application/json', '.txt': 'text/plain', '.ass': 'text/plain' }[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Content-Length': fs.statSync(file).size });
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/project') {
      const proj = wizLoad(url.searchParams.get('id') || null);
      json(res, 200, { ok: true, project: proj }); return;
    }
    if (req.method === 'POST' && url.pathname === '/api/project') {
      const body = await readBody(req);
      let proj;
      if (body.id) { proj = wizLoad(body.id); } else { proj = wizBlankProject(wizNewId(body.name), body.name); }
      // Merge top-level fields the wizard sends; deep-merge viral/edit/render.
      for (const key of ['name', 'step']) if (body[key] !== undefined) proj[key] = body[key];
      for (const key of ['video', 'viral', 'edit', 'render']) {
        if (body[key] && typeof body[key] === 'object') {
          proj[key] = { ...(proj[key] || {}), ...body[key] };
          if (key === 'viral' && body.viral.settings) proj.viral.settings = { ...(proj.viral.settings || {}), ...body.viral.settings };
          if (key === 'edit' && body.edit.watermark) proj.edit.watermark = { ...(proj.edit.watermark || {}), ...body.edit.watermark };
          if (key === 'edit' && body.edit.music) proj.edit.music = { ...(proj.edit.music || {}), ...body.edit.music };
          if (key === 'edit' && body.edit.captions) proj.edit.captions = { ...(proj.edit.captions || {}), ...body.edit.captions };
        }
      }
      if (body.completedSteps) proj.completedSteps = body.completedSteps;
      wizSave(proj);
      json(res, 200, { ok: true, project: proj }); return;
    }
    if (req.method === 'GET' && url.pathname === '/api/videos') {
      const seen = new Set(); const list = [];
      for (const dir of VIDEO_DIRS) {
        if (!fs.existsSync(dir)) continue;
        for (const f of fs.readdirSync(dir)) {
          if (!/\.(mp4|mov|mkv|webm|m4v)$/i.test(f) || seen.has(f)) continue;
          seen.add(f);
          const p = path.join(dir, f);
          list.push({ name: f, path: p, size: fs.statSync(p).size, modified: fs.statSync(p).mtime.toISOString(), url: `/videos/${encodeURIComponent(f)}` });
        }
      }
      list.sort((a, b) => b.modified.localeCompare(a.modified));
      json(res, 200, list); return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/videos/')) {
      const name = decodeURIComponent(url.pathname.slice('/videos/'.length));
      const file0 = wizFindVideoFile(name);
      if (!file0) { json(res, 404, { error: 'Not found' }); return; }
      // Serve a -faststart sibling when one exists: a moov-at-front copy plays
      // and seeks instantly in a browser; the original (moov at end) forces the
      // player to fetch the index from the tail first and shows black until then.
      let file = file0;
      const fastName = path.basename(file0, path.extname(file0)) + '-faststart' + path.extname(file0);
      const fastSameDir = path.join(path.dirname(file0), fastName);
      const fastOutputs = path.join(DIR, '..', 'outputs', fastName);
      if (fs.existsSync(fastSameDir)) file = fastSameDir;
      else if (fs.existsSync(fastOutputs)) file = fastOutputs;
      const size = fs.statSync(file).size;
      const range = req.headers.range;
      const ext = path.extname(file).toLowerCase();
      const type = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.m4v': 'video/mp4' }[ext] || 'video/mp4';
      if (range) {
        const m = range.match(/bytes=(\d*)-(\d*)/);
        const start = m && m[1] ? Number(m[1]) : 0;
        const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
        fs.createReadStream(file, { start, end }).pipe(res);
      } else {
        res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size });
        fs.createReadStream(file).pipe(res);
      }
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/wizard/step1') {
      const body = await readBody(req);
      let proj = body.id ? wizLoad(body.id) : wizBlankProject(wizNewId(body.name), body.name);
      const videoPath = body.video;
      if (!videoPath) { json(res, 400, { ok: false, error: { code: 'VALIDATION_MISSING_VALUE', message: 'Pick a source video first.', fix: 'Choose a video from the list or paste its path.' } }); return; }
      const info = await core.probe(videoPath);
      // Only a genuinely NEW video clears downstream results. Re-selecting
      // the same video (e.g. going back to Step 1) must keep the clips,
      // captions and render queue — otherwise one back-click wipes the work.
      const sameVideo = proj.video && proj.video.path === info.file;
      proj.video = { path: info.file, duration: info.duration, width: info.video?.width ?? null, height: info.video?.height ?? null, format: info.format, size: info.size };
      if (!sameVideo) {
        proj.viral = wizBlankProject(proj.id).viral;
        proj.render = { status: 'idle', queue: [], error: null };
      }
      wizMarkStep(proj, 1);
      wizSave(proj);
      json(res, 200, { ok: true, project: proj, probe: info }); return;
    }
    if (req.method === 'POST' && url.pathname === '/api/wizard/step2') {
      const body = await readBody(req);
      const proj = wizLoad(body.id);
      if (!proj.video?.path) { json(res, 400, { ok: false, error: { code: 'VALIDATION_MISSING_VALUE', message: 'No source video on this project yet.', fix: 'Go back to Step 1 and pick a video.' } }); return; }
      const settings = { ...(proj.viral.settings || {}), ...(body.settings || {}) };
      proj.viral.settings = settings;
      // The app's own viral discovery needs a configured AI provider.
      // If none is configured, do NOT fake a discovery run: report the
      // app's own gate and offer the clearly-labelled DRAFT candidates.
      const provider = core.appProviderStatus();
      if (provider.configured === false && !body.useDraft) {
        wizSave(proj);
        json(res, 200, { ok: true, project: proj, clips: [], providerGate: true, providerConfigured: false, provider, note: 'AI Provider Required — Configure the selected AI provider in Settings to find viral clips. Use the draft candidates instead, or configure a provider and press "Find viral clips" again.' });
        return;
      }
      if (provider.configured === true && !body.useDraft) {
        // Discovery runs in the app itself via the driver (transcription
        // + LLM discovery there). Hand the project over and report the
        // app's live state; the UI polls /api/app/state for clips.
        wizSave(proj);
        const opened = await runDriver(['open', proj.video.path]).catch((e) => ({ ok: false, error: { message: e.message } }));
        if (!opened?.ok) { json(res, 200, { ok: false, error: { code: 'RUNTIME_ERROR', message: `Driver could not open the video in the app: ${opened?.error?.message || 'unknown error'}`, fix: 'Check the app is running: fuseclip-cli app status' } }); return; }
        const started = await runDriver(['start-clipping']).catch((e) => ({ ok: false, reason: 'DRIVER_ERROR', note: e.message }));
        if (!started?.ok) {
          json(res, 200, { ok: true, project: proj, clips: [], providerGate: true, providerConfigured: false, reason: started?.reason || 'AI_PROVIDER_REQUIRED', note: started?.note || 'Start clipping is disabled in the app — configure an AI provider first.' });
          return;
        }
        json(res, 200, { ok: true, project: proj, clips: [], discoveryStartedInApp: true, note: 'Viral discovery started in the FuseClip app — poll the app state for found clips.' });
        return;
      }
      const isTranscript = /\.(json|srt|vtt)$/i.test(proj.video.path);
      let segments, transcriptPath, segmentsFile;
      if (isTranscript) {
        segments = core.loadTranscript(proj.video.path);
        transcriptPath = proj.video.path; segmentsFile = proj.video.path;
      } else if (proj.viral.transcriptPath && proj.viral.segmentsFile && fs.existsSync(proj.viral.segmentsFile)) {
        // Reuse the transcript already made for this video — no re-transcribe.
        segments = core.loadTranscript(proj.viral.segmentsFile);
        transcriptPath = proj.viral.transcriptPath; segmentsFile = proj.viral.segmentsFile;
      } else {
        const tr = await core.transcribe(proj.video.path, { model: settings.model || 'tiny', language: settings.language || 'en', format: 'json' });
        transcriptPath = tr.output; segmentsFile = tr.segments_file;
        segments = core.loadTranscript(segmentsFile);
      }
      const found = await core.viralClips(segmentsFile, { count: Number(settings.count || 5), min: 15, max: 60, target: Number(settings.clipLength || 30) });
      proj.viral.transcriptPath = transcriptPath;
      proj.viral.segmentsFile = segmentsFile;
      proj.viral.segments = segments;
      proj.viral.clips = (found.clips || []).map((c) => ({ ...c, approved: true }));
      wizMarkStep(proj, 2);
      wizSave(proj);
      json(res, 200, { ok: true, project: proj, clips: proj.viral.clips, draft: true, scoring: found.scoring, note: found.note }); return;
    }
    if (req.method === 'POST' && url.pathname === '/api/wizard/step3') {
      const body = await readBody(req);
      const proj = wizLoad(body.id);
      if (body.edit) {
        proj.edit = { ...(proj.edit || {}), ...body.edit };
        if (body.edit.watermark) proj.edit.watermark = { ...((proj.edit || {}).watermark || {}), ...body.edit.watermark };
        if (body.edit.music) proj.edit.music = { ...((proj.edit || {}).music || {}), ...body.edit.music };
        if (body.edit.captions) proj.edit.captions = { ...((proj.edit || {}).captions || {}), ...body.edit.captions };
      }
      if (body.approvedClips) {
        proj.viral.clips = proj.viral.clips.map((c, i) => ({ ...c, approved: body.approvedClips.includes(i) }));
      }
      wizMarkStep(proj, 3);
      wizSave(proj);
      json(res, 200, { ok: true, project: proj }); return;
    }
    if (req.method === 'POST' && url.pathname === '/api/wizard/step4') {
      const body = await readBody(req);
      const proj = wizLoad(body.id);
      if (proj.render.status === 'running') { json(res, 200, { ok: true, project: proj, note: 'Render already running.' }); return; }
      wizMarkStep(proj, 4);
      wizSave(proj);
      // Fire-and-forget: the hand-off updates the project file and the
      // UI polls GET /api/project. Errors are recorded on the render object.
      wizHandToApp(proj.id).catch((e) => {
        try { const p = wizLoad(proj.id); p.render.status = 'failed'; p.render.error = e?.message || String(e); wizSave(p); } catch {}
      });
      json(res, 200, { ok: true, project: proj, note: 'Handed to the FuseClip app — poll GET /api/project for queue status. Rendering happens in the app itself.' }); return;
    }
    if (req.method === 'POST' && url.pathname === '/api/run') {
      const body = await readBody(req);
      if (!body.op) { json(res, 400, { ok: false, error: { code: 'VALIDATION_MISSING_VALUE', message: 'op is required.', fix: 'Pass {"op": "<operation>", "args": {...}}' } }); return; }
      const job = core.beginJob(`web:${body.op}`, body.args || {});
      try {
        const result = await runOp(body.op, body.args || {});
        core.finishJob(job, true, result);
        json(res, 200, { ok: true, job_id: job.job_id, job_log: core.jobLogPath(job.job_id), result });
      } catch (e) {
        const err = e instanceof core.FuseClipError ? e.toJSON() : { code: 'RUNTIME_ERROR', message: e.message || String(e), fix: '' };
        core.finishJob(job, false, e);
        json(res, 200, { ok: false, job_id: job.job_id, job_log: core.jobLogPath(job.job_id), error: err });
      }
      return;
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) { json(res, 500, { error: e.message || String(e) }); }
});

server.listen(PORT, '127.0.0.1', () => console.log(`FuseClip Web UI: http://127.0.0.1:${PORT}/`));

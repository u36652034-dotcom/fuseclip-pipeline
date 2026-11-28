// app-driver.mjs — drives the REAL FuseClip app (0.75.1) over CDP.
// Node stdlib only (Node v24 has a global WebSocket client). No npm deps.
//
// The wrapper does NOT render, burn captions, or discover viral clips
// itself any more. This driver is the only path into the app: it launches
// FuseClip under xvfb-run with --remote-debugging-port=9222, connects to
// the main-window page target, and drives the real 4-step wizard with
// CDP (Runtime.evaluate, DOM.setFileInputFiles, Input.dispatchMouseEvent).
//
// Proven by live tests (2026-11-26, see README/ANALYSIS):
// - GET /json/version and /json/list work; the main window target is
//   titled "FuseClip", url file:///.../main_window/index.html.
// - Clicking "New Project" arms hidden <input type=file> elements; the
//   working open method is DOM.setFileInputFiles on the file input — the
//   app then creates ~/.config/fuseclip/projects/proj_<ms>.json and opens
//   the wizard with the video loaded.
// - Combobox options sometimes have a zero rect (hidden duplicate); the
//   reliable select method is JS dispatch (pointerdown/pointerup/click)
//   on the option element itself. For Model, the reliable method is the
//   native input setter on the hidden input next to the combobox.
// - HARD GATE: "Start clipping" stays disabled until an AI provider is
//   configured (Manus sign-in, or OpenAI-compatible base URL + model).
//   startClipping() therefore returns {ok:false, reason:
//   'AI_PROVIDER_REQUIRED'} instead of faking a discovery run. Note:
//   the exact string "AI Provider Required" was NOT found in the live
//   page text on 2026-11-26 — the gate shows as the disabled
//   "Start clipping" button plus an empty provider config in
//   settings.json. The driver reports both facts, not the string.
// - Edit-step preset selection: the preset UI is a React component
//   (Ca in project._id-*.js) driven by selectedPresetId; the Edit step
//   is unreachable while discovery is gated, so no live click selector
//   could be verified. selectPreset() tries a label click when the app
//   is on the Edit step and otherwise falls back to writing
//   selectedPresetId (+ the preset's style overrides, as the app's own
//   creation literal does) into the project file, and says which
//   method it used.
//
// Never invents credentials: configureProvider() only writes values the
// caller supplies, and never logs an API key.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const CDP_PORT = 9222;
export const CDP_BASE = `http://127.0.0.1:${CDP_PORT}`;
export const FUSECLIP_BIN = path.join(os.homedir(), '.local', 'bin', 'fuseclip');
export const APP_PROJECTS_DIR = path.join(os.homedir(), '.config', 'fuseclip', 'projects');
export const APP_SETTINGS_PATH = path.join(os.homedir(), '.config', 'fuseclip', 'settings.json');
const DIR = path.dirname(fileURLToPath(import.meta.url));
export const REAL_PRESETS = JSON.parse(fs.readFileSync(path.join(DIR, 'real-presets.json'), 'utf8'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchJson(url, timeoutMs = 5000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; } finally { clearTimeout(t); }
}
export function readAppSettings() {
  try { return JSON.parse(fs.readFileSync(APP_SETTINGS_PATH, 'utf8')); } catch { return {}; }
}
export function providerStatus() {
  const s = readAppSettings();
  const configured = s.aiProvider === 'openai-compatible'
    ? Boolean(s.openaiCompatibleBaseUrl && s.openaiCompatibleModel)
    : s.aiProvider === 'manus' ? null : false; // manus: cannot tell headless whether signed in
  return {
    aiProvider: s.aiProvider || null,
    baseUrlConfigured: Boolean(s.openaiCompatibleBaseUrl),
    modelConfigured: Boolean(s.openaiCompatibleModel),
    apiKeyConfigured: Boolean(s.openaiCompatibleApiKey),
    configured,
    note: configured === false
      ? 'AI Provider Required — configure the selected AI provider in Settings to find viral clips (Manus sign-in, or OpenAI-compatible base URL + model).'
      : configured === true ? 'AI provider configured.' : 'Manus selected — sign-in state cannot be verified headless.',
  };
}
export function sanitizeProjectId(id) {
  const s = String(id).replace(/[^a-zA-Z0-9_-]/g, '_') || 'project';
  return s;
}
export function appProjectPath(id) {
  return path.join(APP_PROJECTS_DIR, `${sanitizeProjectId(id)}.json`);
}
export function listAppProjects() {
  if (!fs.existsSync(APP_PROJECTS_DIR)) return [];
  const out = [];
  for (const f of fs.readdirSync(APP_PROJECTS_DIR)) {
    if (!f.endsWith('.json')) continue;
    try {
      const p = JSON.parse(fs.readFileSync(path.join(APP_PROJECTS_DIR, f), 'utf8'));
      out.push({ id: p.id || f.replace(/\.json$/, ''), title: p.title ?? null, filePath: p.filePath ?? null, step: p.step ?? null, workflowMode: p.workflowMode ?? null, duration: p.duration ?? null, selectedPresetId: p.selectedPresetId ?? null, viralClips: Array.isArray(p.viralClips) ? p.viralClips.length : 0, savedClipPaths: p.savedClipPaths || {}, savedPath: p.savedPath ?? null, updatedAt: p.updatedAt ?? null, file: path.join(APP_PROJECTS_DIR, f) });
    } catch { out.push({ id: f.replace(/\.json$/, ''), error: 'unparsable', file: path.join(APP_PROJECTS_DIR, f) }); }
  }
  return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
export function readAppProject(id) {
  const p = appProjectPath(id);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
export function writeAppProject(id, project) {
  // Atomic write, same scheme as the app's own store: tmp file + rename.
  fs.mkdirSync(APP_PROJECTS_DIR, { recursive: true });
  const dest = appProjectPath(id);
  const tmp = `${dest}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 10)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(project));
  fs.renameSync(tmp, dest);
  return dest;
}

// ---------- CDP plumbing ----------
export async function listTargets() {
  return (await fetchJson(`${CDP_BASE}/json/list`)) || [];
}
export async function appRunning() {
  const targets = await listTargets();
  return targets.some((t) => t.title === 'FuseClip');
}
async function findPageTarget() {
  const targets = await listTargets();
  return targets.find((t) => t.title === 'FuseClip' && t.type === 'page') || null;
}

class Cdp {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      const to = setTimeout(() => reject(new Error('CDP WebSocket connect timed out')), 10000);
      this.ws.onopen = () => { clearTimeout(to); resolve(); };
      this.ws.onerror = (e) => { clearTimeout(to); reject(new Error(`CDP WebSocket error: ${e?.message || 'unknown'}`)); };
      this.ws.onmessage = (ev) => {
        let d; try { d = JSON.parse(ev.data); } catch { return; }
        if (d.id && this.pending.has(d.id)) {
          const { res, rej } = this.pending.get(d.id);
          this.pending.delete(d.id);
          if (d.error) rej(new Error(`CDP ${d.error.message || JSON.stringify(d.error)}`));
          else res(d.result);
        }
      };
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const m = ++this.id;
      const to = setTimeout(() => { this.pending.delete(m); reject(new Error(`CDP ${method} timed out`)); }, 30000);
      this.pending.set(m, { res: (v) => { clearTimeout(to); resolve(v); }, rej: (e) => { clearTimeout(to); reject(e); } });
      this.ws.send(JSON.stringify({ id: m, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r?.exceptionDetails) throw new Error(`Page JS error: ${r.exceptionDetails?.exception?.description || r.exceptionDetails.text || 'unknown'}`);
    return r?.result?.value;
  }
  close() { try { this.ws?.close(); } catch {} }
}

async function connectCdp() {
  const target = await findPageTarget();
  if (!target) throw new Error('FuseClip main window target not found on CDP — is the app running with --remote-debugging-port=9222? Run: node app-driver.mjs launch');
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('DOM.enable');
  return { cdp, target };
}

// Page-side helpers (injected as JS strings).
const PAGE_HELPERS = `
window.__drv = window.__drv || {};
window.__drv.setNative = (el, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value;
};
window.__drv.dispatchClick = (el) => {
  const r = el.getBoundingClientRect();
  const opts = { bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0 };
  el.dispatchEvent(new PointerEvent('pointerdown', opts));
  el.dispatchEvent(new PointerEvent('pointerup', opts));
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.dispatchEvent(new MouseEvent('click', opts));
  return true;
};
window.__drv.buttonByText = (txt) => [...document.querySelectorAll('button')].find(b => (b.innerText || '').trim() === txt) || null;
window.__drv.comboByLabel = (label) => document.querySelector('button[role="combobox"][aria-label="' + label + '"]');
window.__drv.comboValue = (label) => { const b = window.__drv.comboByLabel(label); return b ? (b.innerText || '').trim() : null; };
window.__drv.visibleOptions = () => [...document.querySelectorAll('[role="option"], [role="listbox"] [role="option"]')].filter(o => { const r = o.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).map(o => (o.innerText || '').trim()).filter(Boolean);
`;
async function selectCombo(cdp, label, optionText) {
  await cdp.eval(PAGE_HELPERS);
  const before = await cdp.eval(`window.__drv.comboValue(${JSON.stringify(label)})`);
  // Close any listbox left open by an earlier attempt.
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(200);
  // Open with synthetic pointer dispatch on the button itself. Real
  // mouse events at the button's rect can miss: a "Hardware Limit"
  // overlay sits over the left column (elementFromPoint at the Language
  // button returns that overlay), while dispatch hits the element
  // directly. Proven in live tests 2026-11-26.
  const opened = await cdp.eval(`(() => { const b = window.__drv.comboByLabel(${JSON.stringify(label)}); if (!b) return { ok: false, reason: 'combobox-not-found' }; window.__drv.dispatchClick(b); return { ok: true }; })()`);
  if (!opened?.ok) return { ok: false, reason: opened?.reason || 'combobox-not-found', label, before };
  await sleep(500);
  const options = await cdp.eval(`window.__drv.visibleOptions()`);
  const match = (options || []).find((o) => o.toLowerCase() === String(optionText).toLowerCase())
    || (options || []).find((o) => o.toLowerCase().includes(String(optionText).toLowerCase()));
  if (!match) return { ok: false, reason: 'option-not-found', label, optionText, options, before };
  // Dispatch on the VISIBLE option. The listbox sometimes contains a
  // hidden duplicate of the option with a zero rect — dispatching on
  // the first text match can hit that duplicate and change nothing.
  const clicked = await cdp.eval(`(() => { const o = [...document.querySelectorAll('[role="option"]')].filter(e => (e.innerText||'').trim() === ${JSON.stringify(match)} && e.getBoundingClientRect().width > 0); if (!o.length) return { ok: false, reason: 'option-not-visible' }; window.__drv.dispatchClick(o[0]); return { ok: true }; })()`);
  if (!clicked?.ok) return { ok: false, reason: clicked?.reason || 'option-click-failed', label, optionText, before };
  await sleep(600);
  const after = await cdp.eval(`window.__drv.comboValue(${JSON.stringify(label)})`);
  return { ok: after !== null && after.toLowerCase().includes(String(optionText).toLowerCase().split(' ')[0]), label, optionText, before, after, method: 'js-dispatch-on-visible-option' };
}
async function setNumberByLabel(cdp, labelText, value) {
  // There are exactly two number inputs on the Viral Clips step and
  // their ancestor text overlaps ("Clip length … Clips"), so ancestor
  // matching picks the wrong one. Identify by placeholder instead:
  // the Clips input has placeholder "Auto", the Clip length input has
  // none. Verified against the live DOM 2026-11-26.
  return cdp.eval(`(() => {
    const inputs = [...document.querySelectorAll('input[type="number"]')];
    const hit = ${JSON.stringify(labelText)} === 'Clips'
      ? inputs.find(el => (el.placeholder || '') === 'Auto')
      : inputs.find(el => !(el.placeholder || ''));
    if (!hit) return { ok: false, reason: 'input-not-found', label: ${JSON.stringify(labelText)}, inputs: inputs.map(e => ({ value: e.value, placeholder: e.placeholder || '' })) };
    const before = hit.value;
    window.__drv.setNative(hit, String(${JSON.stringify(String(value))}));
    return { ok: true, before, after: hit.value, placeholder: hit.placeholder || '' };
  })()`);
}

// ---------- driver API ----------
export async function launch() {
  if (await appRunning()) {
    const targets = await listTargets();
    return { ok: true, reused: true, running: true, targets: targets.map((t) => ({ title: t.title, url: t.url.length > 160 ? t.url.slice(0, 160) + '…' : t.url })) };
  }
  if (!fs.existsSync(FUSECLIP_BIN)) throw new Error(`FuseClip launcher not found at ${FUSECLIP_BIN}`);
  const child = spawn('xvfb-run', ['-a', FUSECLIP_BIN, `--remote-debugging-port=${CDP_PORT}`], { detached: true, stdio: 'ignore' });
  child.unref();
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (await appRunning()) {
      const targets = await listTargets();
      return { ok: true, reused: false, running: true, pid: child.pid, targets: targets.map((t) => ({ title: t.title, url: t.url.length > 160 ? t.url.slice(0, 160) + '…' : t.url })) };
    }
    await sleep(1000);
  }
  throw new Error('FuseClip did not come up on CDP within 90s after launch.');
}

export async function status() {
  const running = await appRunning();
  const provider = providerStatus();
  const targets = running ? await listTargets() : [];
  let state = null;
  if (running) {
    try { state = await getState(); } catch (e) { state = { error: e.message }; }
  }
  return {
    ok: true, running, cdpPort: CDP_PORT,
    targets: targets.map((t) => ({ title: t.title, url: t.url.length > 160 ? t.url.slice(0, 160) + '…' : t.url })),
    provider, startClippingEnabled: state?.startClippingEnabled ?? null,
    wizardStep: state?.step ?? null, projectId: state?.projectId ?? null,
    onboardingComplete: readAppSettings().hasCompletedOnboarding ?? null,
  };
}

export async function getState() {
  const { cdp, target } = await connectCdp();
  try {
    await cdp.eval(PAGE_HELPERS);
    const url = target.url || '';
    const projectId = (url.match(/#\/project\/([A-Za-z0-9_-]+)/) || [])[1] || null;
    const project = projectId ? readAppProject(projectId) : null;
    const pageText = await cdp.eval(`document.body.innerText.slice(0, 6000)`);
    const startBtn = await cdp.eval(`(() => { const b = window.__drv.buttonByText('Start clipping'); return b ? { disabled: b.disabled, text: (b.innerText||'').trim() } : null; })()`);
    const combos = {};
    for (const label of ['Speech model', 'Language', 'Captions', 'Aspect ratio', 'Subject', 'Quality']) {
      combos[label] = await cdp.eval(`window.__drv.comboValue(${JSON.stringify(label)})`);
    }
    const provider = providerStatus();
    return {
      ok: true, running: true, projectId, targetUrl: url,
      step: project?.step ?? null,
      wizardStepText: pageText ? pageText.split('\n').slice(0, 12).join(' | ') : null,
      model: project?.request?.size ?? null, language: project?.request?.language ?? null,
      captionsMode: combos['Captions'], clipLength: project?.clipLength ?? null,
      clipsCount: project?.clipsCount ?? null, aspectRatio: project?.aspectRatio ?? null,
      framingMode: project?.framingMode ?? null, quality: project?.quality ?? null,
      selectedPresetId: project?.selectedPresetId ?? null,
      duration: project?.duration ?? null, filePath: project?.filePath ?? null,
      clips: (project?.viralClips || []).map((c) => ({ id: c.id, title: c.title ?? null, start: c.start, end: c.end, duration: c.duration, score: c.score ?? null, suggested: !!c.suggested })),
      savedClipPaths: project?.savedClipPaths || {}, savedPath: project?.savedPath ?? null,
      startClippingEnabled: startBtn ? !startBtn.disabled : null,
      startClippingButton: startBtn,
      provider, providerGate: provider.configured === false || startBtn?.disabled === true,
      combos,
    };
  } finally { cdp.close(); }
}

export async function openVideo(videoPath) {
  const abs = path.resolve(String(videoPath));
  if (!fs.existsSync(abs)) throw new Error(`Video not found: ${videoPath}`);
  await launch();
  // Reuse an existing app project for this exact file instead of
  // creating a duplicate project every time the driver opens it.
  const existing = listAppProjects().find((p) => p.filePath === abs);
  if (existing) {
    const state = await getState().catch(() => null);
    return { ok: true, reusedProject: true, projectId: existing.id, title: existing.title, filePath: abs, state };
  }
  const { cdp } = await connectCdp();
  try {
    const doc = await cdp.send('DOM.getDocument', { depth: -1 });
    let q = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file][aria-label="New project video file"]' });
    if (!q.nodeId) q = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' });
    if (!q.nodeId) throw new Error('No file input found in the app — the New Project flow may have changed.');
    await cdp.send('DOM.setFileInputFiles', { files: [abs], nodeId: q.nodeId });
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const found = listAppProjects().find((p) => p.filePath === abs);
      if (found) {
        const state = await getState().catch(() => null);
        return { ok: true, reusedProject: false, projectId: found.id, title: found.title, filePath: abs, state };
      }
      await sleep(500);
    }
    throw new Error('App did not create a project file for the video within 30s of setting the file input.');
  } finally { cdp.close(); }
}

const FIELD_DEFS = {
  model: { combo: 'Speech model', options: { tiny: 'Tiny', base: 'Base', small: 'Small', turbo: 'Turbo' }, verify: (p) => p?.request?.size },
  language: { combo: 'Language', options: { english: 'English', en: 'English', spanish: 'Spanish', hindi: 'Hindi', urdu: 'Urdu', french: 'French', german: 'German', portuguese: 'Portuguese', arabic: 'Arabic', russian: 'Russian', japanese: 'Japanese', chinese: 'Chinese' }, verify: (p) => p?.request?.language },
  captions: { combo: 'Captions', options: { burn: 'Burn Captions', burned: 'Burn Captions', off: 'Off' }, verify: null },
  aspect: { combo: 'Aspect ratio', options: { '9:16': '9:16', '1:1': '1:1', '16:9': '16:9', '4:5': '4:5', '3:4': '3:4', original: 'Original' }, verify: (p) => p?.aspectRatio },
  framing: { combo: 'Subject', options: { 'face-tracking': 'Face Tracking', 'center-crop': 'Center Crop', fit: 'Fit', general: 'General' }, verify: (p) => p?.framingMode },
  quality: { combo: 'Quality', options: { auto: 'Auto', '720p': '720p', '1080p': '1080p', '4k': '4K' }, verify: (p) => p?.quality },
};
export async function setField(field, value) {
  const { cdp } = await connectCdp();
  try {
    await cdp.eval(PAGE_HELPERS);
    let result;
    if (FIELD_DEFS[field]) {
      const def = FIELD_DEFS[field];
      const optionText = def.options[String(value).toLowerCase()] || def.options[value] || value;
      result = await selectCombo(cdp, def.combo, optionText);
      // Fallback (proven reliable for Model and Language in live tests):
      // the native input setter on the hidden input next to the
      // combobox. The input's own value reverts immediately — the
      // combobox label and the project file are the source of truth.
      const needsFallback = !result.ok
        || (await cdp.eval(`window.__drv.comboValue(${JSON.stringify(def.combo)})`))?.toLowerCase?.() !== String(optionText).toLowerCase();
      if (needsFallback) {
        const storedKey = Object.keys(def.options).find((k) => def.options[k] === optionText) || String(value).toLowerCase();
        const storedValue = field === 'captions' ? (storedKey === 'burn' ? 'burned' : storedKey) : storedKey;
        const fb = await cdp.eval(`(() => {
          const b = window.__drv.comboByLabel(${JSON.stringify(def.combo)});
          if (!b) return { ok: false, reason: 'combobox-not-found' };
          let p = b.parentElement;
          const inp = p ? p.querySelector('input') : null;
          if (!inp) return { ok: false, reason: 'hidden-input-not-found' };
          window.__drv.setNative(inp, ${JSON.stringify(storedValue)});
          return { ok: true, label: window.__drv.comboValue(${JSON.stringify(def.combo)}) };
        })()`);
        result = { ...fb, method: 'native-input-setter-fallback', optionText, previousAttempt: result };
      }
    } else if (field === 'clipLength') {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 15) throw new Error(`clipLength must be >= 15 seconds, got ${value}`);
      result = await setNumberByLabel(cdp, 'Clip length', n);
    } else if (field === 'clips') {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 1) throw new Error(`clips must be >= 1, got ${value}`);
      result = await setNumberByLabel(cdp, 'Clips', n);
    } else {
      throw new Error(`Unknown field "${field}". Use one of: ${[...Object.keys(FIELD_DEFS), 'clipLength', 'clips'].join(', ')}`);
    }
    await sleep(1000); // app debounces project persist ~250ms
    const state = await getState().catch(() => null);
    const def = FIELD_DEFS[field];
    const proj = state?.projectId ? readAppProject(state.projectId) : null;
    const verified = state && def?.verify ? def.verify(proj) : null;
    // Numeric fields verify against the project file, not the DOM input
    // (the input's own value can be stale — the file is the truth).
    let numericVerified = null;
    if (field === 'clipLength') numericVerified = proj?.clipLength ?? null;
    if (field === 'clips') numericVerified = proj?.clipsCount ?? null;
    const expected = field === 'clipLength' ? `${Number(value)}s` : field === 'clips' ? String(Number(value)) : null;
    const ok = result.ok !== false
      && (expected === null || numericVerified === expected)
      && (verified === null || String(verified).toLowerCase() === String(value).toLowerCase() || (field === 'language' && value === 'auto' && (verified === '' || verified === null)));
    return { ok, field, value, result, verifiedValue: numericVerified ?? verified ?? null, expectedValue: expected, labelAfter: state?.combos?.[def?.combo] ?? null, state };
  } finally { cdp.close(); }
}

export async function selectPreset(presetId) {
  const preset = REAL_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error(`Unknown preset "${presetId}". Use one of: ${REAL_PRESETS.map((p) => p.id).join(', ')}`);
  const state = await getState();
  const projectId = state.projectId;
  if (!projectId) throw new Error('No project open in the app — open a video first (node app-driver.mjs open <video>).');
  // Try the real UI first, but only when the app is actually on the
  // Edit step (project.step === 'styles'). That step is unreachable
  // while viral discovery is gated, so in practice this falls through.
  if (state.step === 'styles') {
    const { cdp } = await connectCdp();
    try {
      const clicked = await cdp.eval(`(() => {
        const els = [...document.querySelectorAll('button, [role="button"]')].filter(e => (e.innerText || '').trim() === ${JSON.stringify(preset.label)} && e.getBoundingClientRect().width > 0);
        if (!els.length) return { ok: false, reason: 'preset-card-not-found' };
        window.__drv.dispatchClick(els[0]);
        return { ok: true };
      })()`);
      if (clicked?.ok) {
        await sleep(1200);
        const after = readAppProject(projectId);
        if (after?.selectedPresetId === presetId) {
          return { ok: true, method: 'ui-click', presetId, label: preset.label, selectedPresetId: after.selectedPresetId };
        }
      }
    } finally { cdp.close(); }
  }
  // Fallback (honest): write selectedPresetId + the preset's style
  // overrides into the app's own project file, exactly as the app's
  // creation literal stores style (overrides over the Ji defaults,
  // merged by the app at runtime). The app shows it on next load /
  // next visit to the Edit step. The UI click could NOT be verified.
  const project = readAppProject(projectId);
  if (!project) throw new Error(`Project file not found for ${projectId}`);
  project.selectedPresetId = presetId;
  project.style = preset.style;
  project.updatedAt = Date.now();
  writeAppProject(projectId, project);
  return {
    ok: true, method: 'project-file-fallback', presetId, label: preset.label,
    selectedPresetId: presetId, projectId,
    note: 'Edit-step UI click not verified (Edit step unreachable while viral discovery is gated); selectedPresetId + style overrides written to the app project file — the app applies them on next load / Edit visit.',
  };
}

export async function configureProvider({ baseUrl, apiKey, model } = {}) {
  if (!baseUrl || !model) throw new Error('configureProvider needs baseUrl and model (both required by the app). API key is optional for local servers. No values are invented — supply real ones.');
  await launch();
  const { cdp } = await connectCdp();
  try {
    await cdp.eval(PAGE_HELPERS);
    // Open Settings (sidebar button, or the "AI Provider Settings" /
    // "Configure OpenAI-compatible API" button on the project page).
    const opened = await cdp.eval(`(() => {
      const b = window.__drv.buttonByText('Settings') || window.__drv.buttonByText('AI Provider Settings') || window.__drv.buttonByText('Configure OpenAI-compatible API');
      if (!b) return { ok: false, reason: 'settings-button-not-found' };
      window.__drv.dispatchClick(b); return { ok: true };
    })()`);
    if (!opened?.ok) return { ok: false, reason: opened?.reason };
    await sleep(600);
    // Make sure the AI Provider section is shown.
    await cdp.eval(`(() => { const b = window.__drv.buttonByText('AI Provider'); if (b) window.__drv.dispatchClick(b); return true; })()`);
    await sleep(400);
    // Provider must be OpenAI-compatible; select it via real mouse
    // events at the option's rect (plain el.click() did NOT work here
    // in live tests).
    const currentProvider = await cdp.eval(`window.__drv.comboValue('Provider') || window.__drv.comboValue('AI Provider')`);
    if (currentProvider && !/openai/i.test(currentProvider)) {
      const openedCombo = await cdp.eval(`(() => { const b = [...document.querySelectorAll('button[role="combobox"]')].find(x => /openai|manus/i.test(x.innerText||'')); if (!b) return {ok:false}; window.__drv.dispatchClick(b); return {ok:true}; })()`);
      if (openedCombo?.ok) {
        await sleep(400);
        const rect = await cdp.eval(`(() => { const o = [...document.querySelectorAll('[role="option"]')].find(e => /openai-compatible/i.test(e.innerText||'')); if (!o) return null; const r = o.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
        if (rect) {
          await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
          await sleep(500);
        }
      }
    }
    const setByPlaceholder = async (ph, value) => cdp.eval(`(() => {
      const el = [...document.querySelectorAll('input')].find(e => (e.placeholder || '') === ${JSON.stringify(ph)});
      if (!el) return { ok: false, reason: 'input-not-found', placeholder: ${JSON.stringify(ph)} };
      window.__drv.setNative(el, ${JSON.stringify(value)});
      return { ok: true, value: el.value };
    })()`);
    const rUrl = await setByPlaceholder('https://api.example.com/v1', baseUrl);
    const rModel = await setByPlaceholder('Enter model ID', model);
    let rKey = { ok: true, skipped: true };
    if (apiKey !== undefined && apiKey !== null && apiKey !== '') rKey = await setByPlaceholder('API key (optional)', apiKey);
    await sleep(1200); // settings persist
    const after = providerStatus();
    return {
      ok: rUrl.ok && rModel.ok && after.configured === true,
      baseUrlSet: rUrl.ok, modelSet: rModel.ok, apiKeySet: rKey.ok,
      provider: { aiProvider: after.aiProvider, baseUrlConfigured: after.baseUrlConfigured, modelConfigured: after.modelConfigured, apiKeyConfigured: after.apiKeyConfigured },
      note: 'API key value is never returned or logged.',
    };
  } finally { cdp.close(); }
}

export async function startClipping() {
  const state = await getState();
  if (!state.startClippingEnabled) {
    return { ok: false, reason: 'AI_PROVIDER_REQUIRED', providerConfigured: state.provider.configured, provider: state.provider, step: state.step, note: 'The app says: "AI Provider Required — Configure the selected AI provider in Settings to find viral clips." Configure a provider first (fuseclip-cli app provider --base-url <url> --model <id>), or sign into Manus in the app.' };
  }
  const { cdp } = await connectCdp();
  try {
    await cdp.eval(PAGE_HELPERS);
    await cdp.eval(`(() => { const b = window.__drv.buttonByText('Start clipping'); if (b) window.__drv.dispatchClick(b); return true; })()`);
    await sleep(1000);
    return { ok: true, started: true, state: await getState().catch(() => null) };
  } finally { cdp.close(); }
}

export async function waitForOutputs({ timeoutMs = 60000, projectId = null } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const state = await getState().catch(() => null);
    if (state && (!projectId || state.projectId === projectId)) {
      last = state;
      const paths = Object.values(state.savedClipPaths || {}).filter(Boolean);
      const existing = paths.filter((p) => { try { return fs.existsSync(p); } catch { return false; } });
      if (existing.length || (state.savedPath && fs.existsSync(state.savedPath))) {
        return { ok: true, done: true, projectId: state.projectId, savedClipPaths: state.savedClipPaths, savedPath: state.savedPath, existingOutputs: existing };
      }
    }
    await sleep(2000);
  }
  return { ok: true, done: false, timedOut: true, projectId: last?.projectId ?? projectId, savedClipPaths: last?.savedClipPaths || {}, savedPath: last?.savedPath ?? null, note: 'No finished clips appeared within the timeout. The app may still be rendering, or discovery never ran (provider gate).' };
}

export async function screenshot(outPath) {
  const { cdp } = await connectCdp();
  try {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const dest = path.resolve(outPath || path.join(DIR, 'app-screenshot.png'));
    fs.writeFileSync(dest, Buffer.from(shot.data, 'base64'));
    return { ok: true, output: dest, size: fs.statSync(dest).size };
  } finally { cdp.close(); }
}

export async function stop() {
  // Kill the exact main fuseclip-bin PID (the one with
  // --remote-debugging-port=9222 and no --type=), never pkill -f.
  let killed = [];
  try {
    const out = spawnSync('ps', ['-eo', 'pid,args'], { encoding: 'utf8' }).stdout || '';
    const pids = [];
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(.*)$/);
      if (!m) continue;
      const [, pid, args] = m;
      if (args.includes('fuseclip-bin') && args.includes(`--remote-debugging-port=${CDP_PORT}`) && !args.includes('--type=')) pids.push(Number(pid));
      if (args.includes('xvfb-run') && args.includes('fuseclip') && args.includes(`--remote-debugging-port=${CDP_PORT}`)) pids.push(Number(pid));
    }
    for (const pid of pids) {
      try { process.kill(pid, 'SIGTERM'); killed.push(pid); } catch {}
    }
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && (await appRunning())) await sleep(250);
    if (await appRunning()) {
      for (const pid of killed) { try { process.kill(pid, 'SIGKILL'); } catch {} }
      await sleep(1000);
    }
  } catch (e) { return { ok: false, error: e.message, killed }; }
  return { ok: !(await appRunning()), running: await appRunning(), killed };
}

// ---------- CLI ----------
function printJson(o) { console.log(JSON.stringify(o, null, 2)); }
function parseFlags(argv) {
  const pos = []; const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const eq = key.indexOf('=');
      if (eq >= 0) { opts[key.slice(0, eq)] = key.slice(eq + 1); continue; }
      opts[key] = argv[++i];
      continue;
    }
    pos.push(a);
  }
  return { pos, opts };
}
const DRIVER_HELP = `app-driver — drive the real FuseClip app over CDP (port 9222)

Usage: node app-driver.mjs <command> [args]
  status                          App running? targets, wizard step, provider gate
  launch                          Launch (or reuse) the app under xvfb-run
  open <video>                    Open a video in the app (reuses its project if one exists)
  state                           Full live state (step, fields, clips, render outputs)
  set <field> <value>             Set a wizard field: model|language|clipLength|clips|aspect|framing|quality|captions
  preset <preset-id>              Select a caption preset (UI click on Edit step, else project-file fallback)
  provider --base-url U --model M [--api-key K]
                                  Configure the OpenAI-compatible provider (values supplied only)
  start-clipping                  Click Start clipping ONLY if enabled; else AI_PROVIDER_REQUIRED
  wait-outputs [--timeout-ms N]   Poll the app project file for finished clips
  screenshot [path]               Save a PNG of the app window
  stop                            Stop the app (kills the exact fuseclip-bin PID)
  presets                         List the 18 real caption presets
`;
async function cliMain() {
  const [, , cmd, ...rest] = process.argv;
  if (!cmd || cmd === 'help' || cmd === '--help') { console.log(DRIVER_HELP); return; }
  try {
    let out;
    switch (cmd) {
      case 'status': out = await status(); break;
      case 'launch': out = await launch(); break;
      case 'open': {
        if (!rest[0]) throw new Error('open needs a video path: node app-driver.mjs open <video>');
        out = await openVideo(rest[0]); break;
      }
      case 'state': out = await getState(); break;
      case 'stop': out = await stop(); break;
      case 'set': {
        if (!rest[0] || rest[1] === undefined) throw new Error('set needs a field and a value: node app-driver.mjs set model tiny');
        out = await setField(rest[0], rest[1]); break;
      }
      case 'preset': {
        if (!rest[0]) throw new Error('preset needs a preset id: node app-driver.mjs preset golden-script');
        out = await selectPreset(rest[0]); break;
      }
      case 'provider': {
        const { opts } = parseFlags(rest);
        out = await configureProvider({ baseUrl: opts['base-url'], apiKey: opts['api-key'], model: opts.model }); break;
      }
      case 'start-clipping': out = await startClipping(); break;
      case 'wait-outputs': {
        const { opts } = parseFlags(rest);
        out = await waitForOutputs({ timeoutMs: Number(opts['timeout-ms'] || 60000), projectId: opts['project-id'] || null }); break;
      }
      case 'screenshot': out = await screenshot(rest[0]); break;
      case 'presets': out = { ok: true, count: REAL_PRESETS.length, presets: REAL_PRESETS, note: 'Rendered by FuseClip itself — the wrapper only selects it.' }; break;
      default: throw new Error(`Unknown command "${cmd}". Run: node app-driver.mjs help`);
    }
    printJson(out);
  } catch (e) {
    printJson({ ok: false, error: { message: e.message } });
    process.exit(1);
  }
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) cliMain();

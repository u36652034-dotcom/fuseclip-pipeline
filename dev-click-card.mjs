// Scratch helper: click any element whose text is exactly the label
// (project cards are divs, not buttons), then print page text.
const label = process.argv[2];
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = list.find((x) => x.title === 'FuseClip' && x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = (ev) => { const d = JSON.parse(ev.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d.result); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const m = ++id; pend.set(m, res); ws.send(JSON.stringify({ id: m, method, params })); });
await send('Runtime.enable');
const r = await send('Runtime.evaluate', { expression: `(() => {
  const els = [...document.querySelectorAll('*')].filter(x => (x.innerText||'').trim() === ${JSON.stringify(label)} && x.children.length === 0);
  if (!els.length) return { ok: false, reason: 'text-not-found' };
  let el = els[0];
  // Walk up to a clickable ancestor (button, link, role=button, or pointer cursor).
  let target = el;
  while (target && target !== document.body) {
    const tag = target.tagName.toLowerCase();
    const cs = getComputedStyle(target);
    if (tag === 'button' || tag === 'a' || target.getAttribute('role') === 'button' || cs.cursor === 'pointer') break;
    target = target.parentElement;
  }
  const rect = target.getBoundingClientRect();
  const opts = { bubbles: true, cancelable: true, view: window, clientX: rect.x + rect.width/2, clientY: rect.y + rect.height/2, button: 0 };
  target.dispatchEvent(new PointerEvent('pointerdown', opts));
  target.dispatchEvent(new PointerEvent('pointerup', opts));
  target.dispatchEvent(new MouseEvent('click', opts));
  return { ok: true, tag: target.tagName, cls: target.className && String(target.className).slice(0, 80) };
})()`, returnByValue: true });
console.log('CLICK', label, JSON.stringify(r.result.value));
await new Promise(res => setTimeout(res, 5000));
const u = await send('Runtime.evaluate', { expression: 'document.body.innerText.slice(0, 1800)', returnByValue: true });
console.log(JSON.stringify(u.result.value));
process.exit(0);

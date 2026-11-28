// Scratch helper: click a button by exact text via CDP, then print page text.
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
  const b = [...document.querySelectorAll('button')].find(x => (x.innerText||'').trim() === ${JSON.stringify(label)});
  if (!b) return { ok: false, reason: 'button-not-found' };
  if (b.disabled) return { ok: false, reason: 'button-disabled' };
  const rect = b.getBoundingClientRect();
  const opts = { bubbles: true, cancelable: true, view: window, clientX: rect.x + rect.width/2, clientY: rect.y + rect.height/2, button: 0 };
  b.dispatchEvent(new PointerEvent('pointerdown', opts));
  b.dispatchEvent(new PointerEvent('pointerup', opts));
  b.dispatchEvent(new MouseEvent('click', opts));
  return { ok: true };
})()`, returnByValue: true });
console.log('CLICK', label, JSON.stringify(r.result.value));
await new Promise(res => setTimeout(res, 4000));
const u = await send('Runtime.evaluate', { expression: 'document.body.innerText.slice(0, 1800)', returnByValue: true });
console.log(JSON.stringify(u.result.value));
process.exit(0);

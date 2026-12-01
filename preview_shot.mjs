// Render a colour app's 3D view to PNG with headless Chrome (for preview.jpg).
//   node preview_shot.mjs '<page URL with #finishes>' out.png 2400 1260
// Then crop to 1.905:1 and resize to 1200x630 JPEG (sips), as 4_elm/kitchen-v17/preview.jpg was on 2026-12-01
// from the Opula travertine floor look (the URL is in that commit's message).
import { spawn } from 'node:child_process';
const [url, out, W, H] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5]];
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-port=9333', '--user-data-dir=/tmp/shot/prof', '--hide-scrollbars',
  '--enable-gpu', '--ignore-gpu-blocklist', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let targets; for (let i = 0; i < 50; i++) { try { targets = await (await fetch('http://127.0.0.1:9333/json')).json(); break; } catch { await sleep(200); } }
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await sleep(15000);
console.log('webgl:', await ev(`(()=>{const g=document.createElement('canvas').getContext('webgl2');return g? g.getParameter(g.RENDERER):'none'})()`));
await ev(`for (const s of ['#viewbar','#hint','#labels','#card','#tag','#fade']) { const e=document.querySelector(s); if(e) e.style.display='none'; }`);
await sleep(1500);
const r = await ev(`JSON.stringify(document.querySelector('#view').getBoundingClientRect())`);
console.log('canvas', r);
const b = JSON.parse(r);
const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: b.x, y: b.y, width: b.width, height: b.height, scale: 1 } });
(await import('node:fs')).writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
ws.close(); chrome.kill(); process.exit(0);

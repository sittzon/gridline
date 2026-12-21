#!/usr/bin/env node
// The installed app's splash screens and the link-share image, drawn in a browser (a canvas has the fonts and the
// SVG; Node, with no dependencies, has neither) and written here.
//
//   node tools/splash/build.js [--port 8098]
//
// then open http://127.0.0.1:8098/ in a browser (the built-in pane will do): page.html draws every image and posts it
// back, and the server writes it and exits when the page says it's done.
//   public/splash/<w>x<h>.png  iOS's start-up images, one per screen size and orientation (SPLASH in page.html; the
//                              <link rel="apple-touch-startup-image"> lines for index.html are written to
//                              tools/splash/links.html to paste in). Chrome on Android makes its own from the
//                              manifest's name, background_color and 512 px icon.
//   public/share.jpg           1200 x 630, the link preview (og:image), over tools/splash/share-backdrop.jpg: a
//                              frame of the game (BF.grab()). The game's page may fetch only from its own server (its
//                              content security policy), but may open any web socket: from its console, framed as
//                              wanted (BF.camOverride, BF.env, the HUD hidden),
//                                const ws = new WebSocket('ws://127.0.0.1:8098/backdrop');
//                                ws.onopen = async () => ws.send(await BF.grab('image/jpeg', 0.92));
//
// The splash images go down to 64-colour palettes once written (ffmpeg: flat colour and a few greys; a third of
// the size, no visible change). 127.0.0.1 only; it writes only those names.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { acceptUpgrade } from '../../fieldkit/server/ws.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 8098;
const FILES = { '/': ['page.html', 'text/html'], '/icon.svg': ['../../public/icons/icon.svg', 'image/svg+xml'], '/backdrop.jpg': ['share-backdrop.jpg', 'image/jpeg'] };
const OUT = /^\/save\/(splash\/\d{3,4}x\d{3,4}\.png|share\.jpg)$/;
const body = (req) => new Promise((res, rej) => { const b = []; req.on('data', (d) => b.push(d)); req.on('end', () => res(Buffer.concat(b))); req.on('error', rej); });

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && FILES[req.url]) {
      const [f, type] = FILES[req.url];
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(await readFile(join(here, f)));
      return;
    }
    const m = req.method === 'POST' && OUT.exec(req.url);
    if (m) {
      const b = await body(req), out = join(root, 'public', m[1]);
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, b);
      let kb = Math.round(b.length / 1024);
      if (m[1].endsWith('.png')) {   // (to 64 colours, written back over itself)
        execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', out, '-vf', 'split[a][b];[a]palettegen=max_colors=64:reserve_transparent=0[p];[b][p]paletteuse=dither=none', out + '.tmp.png']);
        await writeFile(out, await readFile(out + '.tmp.png')); await unlink(out + '.tmp.png');
        kb = `${kb} -> ${Math.round((await readFile(out)).length / 1024)}`;
      }
      console.log(`public/${m[1]} ${kb} KB`);
      res.writeHead(200).end('ok');
      return;
    }
    if (req.method === 'POST' && req.url === '/links') {
      await writeFile(join(here, 'links.html'), await body(req));
      console.log('tools/splash/links.html');
      res.writeHead(200).end('ok');
      return;
    }
    if (req.method === 'POST' && req.url === '/done') { res.writeHead(200).end('ok'); console.log('done'); server.close(); setTimeout(() => process.exit(0), 50); return; }
    res.writeHead(404).end();
  } catch (e) { console.error(e); res.writeHead(500).end(String(e.message || e)); }
});
// the backdrop, over a web socket from the game's page: one binary message, written as it comes
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/backdrop') { socket.destroy(); return; }
  const ws = acceptUpgrade(req, socket, head, { maxPayload: 16 * 1024 * 1024 });
  ws?.on('message', async (data, binary) => {
    if (!binary) return;
    await writeFile(join(here, 'share-backdrop.jpg'), data);
    console.log(`tools/splash/share-backdrop.jpg ${Math.round(data.length / 1024)} KB`);
    ws.send?.('saved');
  });
});
server.listen(port, '127.0.0.1', () => console.log(`splash: open http://127.0.0.1:${port}/ in a browser`));

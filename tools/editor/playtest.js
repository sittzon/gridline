// "Play": a normal game server as a child of the editor's, on 127.0.0.1, playing the map as it is right now from a
// directory of its own (so trying something doesn't mean saving over the map).
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mapFileOf } from '../../server/library.js';
import { Refused } from './model.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const WATCHDOG = pathToFileURL(fileURLToPath(new URL('./watchdog.js', import.meta.url))).href;
const START_MS = 30000;

const freePort = () => new Promise((resolve, reject) => {
  const s = createServer().on('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export class Playtest {
  constructor() { this.child = null; this.url = null; this.starting = false; }
  async start(key, bytes) {
    if (this.starting) throw new Refused('a playtest is starting');
    this.starting = true;
    try {
      this.stop();
      const port = await freePort(), dir = mkdtempSync(join(tmpdir(), 'gridline-playtest-'));
      writeFileSync(mapFileOf(key, dir), bytes);
      const env = { ...process.env };
      // the map and the port are the editor's to say, whatever this shell has set for a game server
      for (const k of ['SEED', 'SEEDS', 'LEVEL', 'ALLOWED_ORIGINS', 'TRUST_PROXY', 'BOTS', 'BOT_FILL', 'MAX_PLAYERS']) delete env[k];
      Object.assign(env, { PORT: String(port), HOST: '127.0.0.1', DEV: '1', LEVELS: key, MAPS_DIR: dir, MAP_ROTATION: '0', ADMIN_TOKEN: randomBytes(24).toString('base64url') });
      const child = spawn(process.execPath, ['--import', WATCHDOG, 'server/index.js'], { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'] });
      child.stdin.on('error', () => {});
      this.child = child;
      let said = '';
      child.stderr.on('data', (d) => { said = (said + d).slice(-400); });
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Refused('the playtest server didn’t start in time')), START_MS);
          const settle = (fn) => (v) => { clearTimeout(timer); fn(v); };
          child.stdout.on('data', (d) => { if (String(d).includes('listening')) settle(resolve)(); });
          child.on('error', (e) => settle(reject)(new Refused(`the playtest server didn’t start: ${e.message}`)));
          child.on('exit', () => settle(reject)(new Refused(`the playtest server didn’t start: ${said.replace(/[^\x20-\x7e]/g, ' ').trim()}`)));
        });
      } catch (e) {
        this.stop();
        throw e;
      } finally {
        rmSync(dir, { recursive: true, force: true });   // it reads its map before it listens
      }
      if (this.child !== child) throw new Refused('the playtest was stopped');
      child.on('exit', () => { if (this.child === child) { this.child = null; this.url = null; } });
      this.url = `http://127.0.0.1:${port}/`;
      return this.url;
    } finally {
      this.starting = false;
    }
  }
  stop() {
    const child = this.child;
    this.child = null; this.url = null;
    if (!child) return;
    child.stdin.end();
    child.kill('SIGTERM');
  }
}

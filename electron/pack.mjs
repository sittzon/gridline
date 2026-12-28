// Packages Gridline as a desktop app for this machine (node pack.mjs [--platform darwin|win32|linux] [--arch arm64|x64]):
// stages the game's runtime files (server, shared, fieldkit, public, maps, and the title's level editor in tools) beside the Electron main script and runs
// @electron/packager into out/. The game sits in Resources/game, outside the asar, so the server reads it with plain fs.
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { packager } from '@electron/packager';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const STAGE = join(HERE, 'stage');
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };

rmSync(STAGE, { recursive: true, force: true });
const app = join(STAGE, 'app'), game = join(STAGE, 'game');
mkdirSync(app, { recursive: true });
for (const f of ['main.cjs', 'discovery.cjs', 'connect-preload.cjs', 'game-preload.cjs', 'connect.html']) cpSync(join(HERE, f), join(app, f));
const pkg = JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8'));
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, main: 'main.cjs', license: pkg.license }, null, 2));

// the game: what the server runs and serves, nothing of the other tools, tests or docs
const skip = (src) => /(^|\/)(\.DS_Store|\.autosave\.glproject.*)$/.test(src) || /\/(fieldkit\/(test|examples)|editor\/spike)(\/|$)/.test(src);
for (const d of ['server', 'shared', 'fieldkit', 'public', 'maps']) cpSync(join(ROOT, d), join(game, d), { recursive: true, filter: (s) => !skip(s) });
for (const d of ['editor', 'graphics.js', 'graphics.css']) cpSync(join(ROOT, 'tools', d), join(game, 'tools', d), { recursive: true, filter: (s) => !skip(s) });   // (STATIC_APART in server/static-files.js)
cpSync(join(ROOT, 'package.json'), join(game, 'package.json'));   // "type": "module" for the server's files
// the static files' compressed copies, made now so the app's first start doesn't spend a minute on them (keyed by
// content hash, so the checkout's own cache serves; it fills whatever is missing first)
execFileSync(process.execPath, [join(ROOT, 'tools', 'precompress.js')], { stdio: 'inherit', env: { ...process.env, STATIC_CACHE: join(ROOT, '.static-cache') } });
cpSync(join(ROOT, '.static-cache'), join(game, '.static-cache'), { recursive: true });

const paths = await packager({
  dir: app, out: join(HERE, 'out'), overwrite: true, asar: true,
  name: pkg.productName, appVersion: pkg.version, appBundleId: 'se.gridline.desktop',
  platform: arg('--platform'), arch: arg('--arch'),
  extraResource: [game],
});
console.log('packaged:', paths.join(', '));

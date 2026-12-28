// What the server serves as static files, shared by server/index.js and tools/precompress.js (which fills the
// compression cache ahead, as the Docker image build does, so a container start compresses nothing).
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { modelPacks } from './packs.js';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// fieldkit/: only the parts that run in the browser are served (fieldkit/server and the fieldkit/pwa template stay private)
export const STATIC_MOUNTS = [...['core', 'wire', 'client', 'input', 'audio', 'assets', 'devtools', 'gfx', 'quality'].map((d) => [`/fieldkit/${d}/`, join(ROOT, 'fieldkit', d)]), ['/shared/', join(ROOT, 'shared')], ['/', join(ROOT, 'public')]];
export const STATIC_DERIVE = modelPacks(join(ROOT, 'public', 'models'));   // the models as they're sent (packs.js)
export const STATIC_SW = { name: 'gridline', workers: ['/js/roadtex-worker.js', '/js/texcompress-worker.js', '/js/hdtex-worker.js'], lazy: ['/models/', '/sounds/'], bypass: ['/ws', '/api', '/healthz', '/maps/', '/textures/', '/splash/', '/share.jpg', '/drawtest.html', '/gputest.html'] };   // the model and sound files download when the game asks for them; maps are the network's and the HTTP cache's; the HD textures (opt-in) are kept by the page itself (public/js/hdtex.js); the iOS start-up images (a device takes its one when the app is added to its home screen) and the link preview never through the worker (precached, every player had downloaded ~3 MB of them)
// The level editor in the player's own browser (tools/editor/README.md): its page scripts, and the worker that builds the maps and runs
// the battle it's looked at on - the server's own game, so what that imports of server/ is served too, and nothing else of it. Only
// for who opens it: apart from the game's own files, under the build's address
export const STATIC_APART = {
  entries: ['/tools/editor/browser.js', '/tools/editor/client.js', '/tools/editor/thumbs.js', '/tools/editor/browser-worker.js', '/tools/editor/trial-worker.js', '/tools/editor/editor.css', '/tools/graphics.css'],
  roots: [['/tools/', join(ROOT, 'tools')], ['/server/', join(ROOT, 'server')], ['/fieldkit/', join(ROOT, 'fieldkit')]],
};
// compressed copies by content hash (gitignored; STATIC_CACHE moves it, STATIC_CACHE=0 keeps them in memory only)
export const staticCacheDir = (env = process.env) => (env.STATIC_CACHE === '0' ? null : env.STATIC_CACHE || join(ROOT, '.static-cache'));

// Compresses the server's static files into its compression cache (server/static-files.js, fieldkit/server/static.js
// `cacheDir`), so the next start reads them instead of spending most of a minute of a core: the Dockerfile runs it.
//   node tools/precompress.js
import { createStaticHost } from '../fieldkit/server/static.js';
import { STATIC_MOUNTS, STATIC_SW, STATIC_DERIVE, STATIC_APART, staticCacheDir } from '../server/static-files.js';

const cacheDir = staticCacheDir();
if (!cacheDir) { console.error('precompress: STATIC_CACHE=0, nothing to fill'); process.exit(1); }
createStaticHost({ mounts: STATIC_MOUNTS, sw: STATIC_SW, derive: STATIC_DERIVE, apart: STATIC_APART, cacheDir });

// SPIKE. node --import ./tools/editor/spike/hooks.js ...: shared/map.js with the spike's patch.
import { registerHooks } from 'node:module';
import { PATCHES } from './patches.js';

const MAP = new URL('../../../shared/map.js', import.meta.url).href;
registerHooks({
  load(url, context, nextLoad) {
    const out = nextLoad(url, context);
    return url === MAP ? { ...out, source: PATCHES['/shared/map.js'](String(out.source)) } : out;
  },
});

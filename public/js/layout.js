// An element's CSS size without asking layout for it every frame. Reading clientWidth / clientHeight after the frame
// has written styles (the HUD does, every frame) makes the browser recalculate style and layout there and then, in
// the middle of the frame - in Safari a large share of it. cssSize(el) reads the size once and then keeps it from a
// ResizeObserver, which reports changes after layout, when it happens anyway.

const sizes = new WeakMap();
let observer = null;

export function cssSize(el) {
  let s = sizes.get(el);
  if (!s) {
    s = { w: el.clientWidth, h: el.clientHeight };   // (the first time: once)
    sizes.set(el, s);
    if (typeof ResizeObserver !== 'undefined') {
      observer ||= new ResizeObserver((entries) => {
        for (const e of entries) {
          const t = sizes.get(e.target);
          if (t) { t.w = e.target.clientWidth; t.h = e.target.clientHeight; }   // (called after layout: no extra one)
        }
      });
      observer.observe(el);
    } else sizes.delete(el);   // (no observer: read it every time, as before)
  }
  return s;
}

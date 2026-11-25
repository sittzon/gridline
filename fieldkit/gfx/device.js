// Device classes and render resolution: a pixel budget per kind of device, the resolution setting, a preset's density.
//
// Render resolution. 100% is a fixed pixel budget for the kind of device - 2560x1440 on a desktop, 1920x1080 on a
// tablet, 1280x720 on a phone - in the display's own shape: any aspect ratio (ultrawide, 4:3, a phone held upright)
// gets the same pixel count, so a 4K display renders 1440p's worth and is upscaled. A display with fewer pixels
// renders at its own size. The render-resolution setting (or the auto scale) and the quality preset's scale then
// scale those dimensions.
export const RES_TARGET = { desktop: [2560, 1440], tablet: [1920, 1080], phone: [1280, 720] };
export function deviceClass() {
  if (!matchMedia('(pointer: coarse)').matches) return 'desktop';   // primary pointer: touch laptops stay desktops
  return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
}
// The render-resolution setting as a scale on the 100% size: a percentage, or a named resolution ('1080p': that
// many pixels in the display's shape; never above 100%, never above the display)
export function resScale(mode, cw, ch, cls = deviceClass(), targets = RES_TARGET) {
  const named = /^(\d+)p$/.exec(mode);
  if (!named) return Number(mode) || 1;
  const lines = Number(named[1]), [tw, th] = targets[cls], D = cw * ch;
  const full = Math.min(1, Math.sqrt((tw * th) / D)), want = Math.min(1, Math.sqrt((lines * lines * 16 / 9) / D));
  return Math.min(1, want / full);
}
// A preset's pixel density on this device: { dpr, scale } from the preset's { maxDpr, scale }. Phones and tablets
// get at least `touchDpr` density at `touchScale` (the device class's pixel budget, RES_TARGET, still caps it): a 1x,
// 0.7 preset left a phone at ~0.7 pixel per CSS pixel on a 3x screen - too soft to see by.
export function presetDensity(q, cls = deviceClass(), { touchDpr = 2, touchScale = 0.85 } = {}) {
  const touch = cls !== 'desktop';
  return { dpr: Math.min(window.devicePixelRatio || 1, touch ? Math.max(q.maxDpr, touchDpr) : q.maxDpr), scale: touch ? Math.max(q.scale, touchScale) : q.scale };
}
// render size for a canvas of cw x ch device pixels at a given scale
export function renderSize(cw, ch, scale, cls = deviceClass(), targets = RES_TARGET) {
  // (a scale above 1 may pass the budget, never the canvas's own size)
  const [tw, th] = targets[cls], k = Math.min(1, Math.min(1, Math.sqrt((tw * th) / (cw * ch))) * scale);
  return [Math.max(64, Math.round(cw * k)), Math.max(64, Math.round(ch * k))];
}


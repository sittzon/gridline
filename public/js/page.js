// Small helpers of the page's own that several of its parts share.
import { levelLabel } from '/shared/levels.js';

export const $ = (s) => document.querySelector(s);
const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ENTITY[c]);
// a level's name by its key (a seed as text too, as addresses and records have it); the key itself for one not known here
export function mapName(key) {
  try { return levelLabel(/^\d+$/.test(key) ? Number(key) : key); } catch { return String(key).toUpperCase(); }
}
// Copy text in the tap that asked for it, the old way: a selected text field and the browser's own copy command. It
// works where navigator.clipboard doesn't - a page over plain http (a LAN game: the clipboard API is for secure pages
// only) and iPhones - and leaves the page as it was. -> false if the browser refused
export function copyNow(text) {
  const t = document.createElement('textarea');
  t.value = text; t.readOnly = true;
  t.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';   // (16px: iOS doesn't zoom to it)
  document.body.append(t);
  let ok = false;
  try { t.focus(); t.select(); t.setSelectionRange(0, text.length); ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}

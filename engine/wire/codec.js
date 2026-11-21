// Big-endian binary writer and reader for wire messages. Writes clamp to the field's range; reads throw RangeError
// on a truncated message. Dependency-free, identical in Node and the browser.
export const POS_Q = 64; // position quantization (1/64 m)

const enc = new TextEncoder();
const dec = new TextDecoder();

export class Writer {
  constructor(size = 256) { this.buf = new ArrayBuffer(size); this.dv = new DataView(this.buf); this.o = 0; }
  ensure(n) {
    if (this.o + n <= this.buf.byteLength) return;
    let s = this.buf.byteLength * 2; while (s < this.o + n) s *= 2;
    const nb = new ArrayBuffer(s); new Uint8Array(nb).set(new Uint8Array(this.buf, 0, this.o));
    this.buf = nb; this.dv = new DataView(nb);
  }
  u8(v) { this.ensure(1); this.dv.setUint8(this.o, v); this.o += 1; return this; }
  i8(v) { this.ensure(1); this.dv.setInt8(this.o, Math.max(-128, Math.min(127, Math.round(v)))); this.o += 1; return this; }
  u16(v) { this.ensure(2); this.dv.setUint16(this.o, Math.max(0, Math.min(65535, v | 0))); this.o += 2; return this; }
  i16(v) { this.ensure(2); this.dv.setInt16(this.o, Math.max(-32768, Math.min(32767, Math.round(v)))); this.o += 2; return this; }
  u32(v) { this.ensure(4); this.dv.setUint32(this.o, v >>> 0); this.o += 4; return this; }
  f32(v) { this.ensure(4); this.dv.setFloat32(this.o, v); this.o += 4; return this; }
  f64(v) { this.ensure(8); this.dv.setFloat64(this.o, v); this.o += 8; return this; }
  pos(v) { return this.i16(v * POS_Q); }
  str(s) {
    let b = enc.encode(String(s ?? ''));
    if (b.length > 255) b = b.subarray(0, 255);
    this.u8(b.length); this.ensure(b.length); new Uint8Array(this.buf, this.o, b.length).set(b); this.o += b.length; return this;
  }
  // append bytes as they are (a part shared between messages)
  raw(u8) { this.ensure(u8.length); new Uint8Array(this.buf, this.o, u8.length).set(u8); this.o += u8.length; return this; }
  bytes() { return new Uint8Array(this.buf, 0, this.o); }
  reset() { this.o = 0; return this; }
}

export class Reader {
  constructor(data) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
    this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.u = u8; this.o = 0;
  }
  need(n) { if (this.o + n > this.dv.byteLength) throw new RangeError('truncated message'); }
  get left() { return this.dv.byteLength - this.o; }
  u8() { this.need(1); return this.dv.getUint8(this.o++); }
  i8() { this.need(1); return this.dv.getInt8(this.o++); }
  u16() { this.need(2); const v = this.dv.getUint16(this.o); this.o += 2; return v; }
  i16() { this.need(2); const v = this.dv.getInt16(this.o); this.o += 2; return v; }
  u32() { this.need(4); const v = this.dv.getUint32(this.o); this.o += 4; return v; }
  f32() { this.need(4); const v = this.dv.getFloat32(this.o); this.o += 4; return v; }
  f64() { this.need(8); const v = this.dv.getFloat64(this.o); this.o += 8; return v; }
  pos() { return this.i16() / POS_Q; }
  str() { const n = this.u8(); this.need(n); const s = dec.decode(this.u.subarray(this.o, this.o + n)); this.o += n; return s; }
}

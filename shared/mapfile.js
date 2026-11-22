// The map file (.glmap): generateMap's data as bytes, exactly. The server sends the map it built in this format
// (server/maps.js) and the client plays on that, so neither has to trust the other's engine to generate the same.
//
// Lossless to the bit (every double, -0, Infinity, shared and cyclic references) and generic: a new field of the map
// travels without this file knowing of it, and anything that isn't data (a function, a Map) is refused at encode.
// Laid out to compress: the structure in one stream, and each field's numbers in two of their own - integers as
// varint differences, doubles with their bytes shuffled into planes.
//
//   u32 magic, u32 header length, header (JSON: format, strings, shapes, streams, arrays), structure bytes,
//   each Float32Array (differences of the bit patterns, shuffled), each field's integers, each field's doubles
export const MAP_FILE_FORMAT = 1;
const MAGIC = 0x474c4d50;   // "GLMP"
const T = { NULL: 0, UNDEFINED: 1, TRUE: 2, FALSE: 3, INT: 4, DOUBLE: 5, STRING: 6, REF: 7, FLOAT32S: 8, ARRAY: 9, OBJECT: 10 };
const INT_MAX = 2 ** 30;
const SHORT = 4;   // an array this short is a tuple (a point, a box corner): each place has its own stream

class Bytes {
  constructor() { this.u = new Uint8Array(256); this.n = 0; }
  byte(v) {
    if (this.n === this.u.length) { const u = new Uint8Array(this.n * 2); u.set(this.u); this.u = u; }
    this.u[this.n++] = v;
  }
  varint(v) {
    while (v >= 128) { this.byte((v % 128) | 128); v = Math.floor(v / 128); }
    this.byte(v);
  }
  done() { return this.u.subarray(0, this.n); }
}
class Cursor {
  constructor(u) { this.u = u; this.i = 0; }
  byte() {
    if (this.i >= this.u.length) throw new Error('map file: truncated');
    return this.u[this.i++];
  }
  varint() {
    let v = 0, k = 1;
    for (;;) { const b = this.byte(); v += (b & 127) * k; if (b < 128) return v; k *= 128; }
  }
}

// little-endian whatever the machine: the bytes go through a DataView
function packDoubles(list) {
  const n = list.length, out = new Uint8Array(n * 8), dv = new DataView(new ArrayBuffer(8)), b = new Uint8Array(dv.buffer);
  for (let i = 0; i < n; i++) { dv.setFloat64(0, list[i], true); for (let k = 0; k < 8; k++) out[k * n + i] = b[k]; }
  return out;
}
function unpackDoubles(u, n) {
  const out = new Float64Array(n), dv = new DataView(new ArrayBuffer(8)), b = new Uint8Array(dv.buffer);
  for (let i = 0; i < n; i++) { for (let k = 0; k < 8; k++) b[k] = u[k * n + i]; out[i] = dv.getFloat64(0, true); }
  return out;
}
function packFloats(a) {
  const n = a.length, out = new Uint8Array(n * 4), bits = new Uint32Array(a.buffer, a.byteOffset, n);
  for (let i = 0, last = 0; i < n; i++) {
    const d = (bits[i] - last) >>> 0;
    last = bits[i];
    for (let k = 0; k < 4; k++) out[k * n + i] = (d >>> (8 * k)) & 255;
  }
  return out;
}
function unpackFloats(u, n) {
  const bits = new Uint32Array(n);
  for (let i = 0, v = 0; i < n; i++) { v = (v + (u[i] | (u[n + i] << 8) | (u[2 * n + i] << 16) | (u[3 * n + i] << 24))) >>> 0; bits[i] = v; }
  return new Float32Array(bits.buffer);
}

export function encodeMap(data) {
  const structure = new Bytes(), strings = new Map(), shapes = new Map(), streams = new Map(), seen = new Map(), arrays = [];
  const stringId = (s) => { let i = strings.get(s); if (i === undefined) strings.set(s, (i = strings.size)); return i; };
  const streamOf = (name) => {
    let s = streams.get(name);
    if (!s) streams.set(name, (s = { name, last: 0, ints: new Bytes(), doubles: [], tuple: null }));
    return s;
  };
  function write(v, stream) {
    if (v === null) return structure.byte(T.NULL);
    if (v === undefined) return structure.byte(T.UNDEFINED);
    if (v === true || v === false) return structure.byte(v ? T.TRUE : T.FALSE);
    if (typeof v === 'number') {
      if (Number.isInteger(v) && v < INT_MAX && v > -INT_MAX && !Object.is(v, -0)) {
        const d = v - stream.last;
        stream.last = v;
        structure.byte(T.INT);
        return stream.ints.varint(d >= 0 ? d * 2 : -d * 2 - 1);
      }
      structure.byte(T.DOUBLE);
      stream.doubles.push(v);
      return;
    }
    if (typeof v === 'string') { structure.byte(T.STRING); return structure.varint(stringId(v)); }
    if (typeof v !== 'object') throw new TypeError(`map file: ${stream.name || 'the map'} holds a ${typeof v}, not data`);
    const earlier = seen.get(v);
    if (earlier !== undefined) { structure.byte(T.REF); return structure.varint(seen.size - earlier); }
    seen.set(v, seen.size);
    if (v instanceof Float32Array) {
      structure.byte(T.FLOAT32S);
      arrays.push(v);
      return;
    }
    if (Array.isArray(v)) {
      structure.byte(T.ARRAY); structure.varint(v.length);
      if (v.length <= SHORT) {
        const places = stream.tuple || (stream.tuple = []);
        for (let i = 0; i < v.length; i++) write(v[i], places[i] || (places[i] = streamOf(`${stream.name}/${i}`)));
      } else for (let i = 0; i < v.length; i++) write(v[i], stream);
      return;
    }
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) throw new TypeError(`map file: ${stream.name || 'the map'} holds a ${v.constructor?.name}, not data`);
    const keys = Object.keys(v), sig = keys.join('\n');
    let shape = shapes.get(sig);
    if (!shape) shapes.set(sig, (shape = { id: shapes.size, keys: keys.map(stringId), streams: keys.map(streamOf) }));
    structure.byte(T.OBJECT); structure.varint(shape.id);
    for (let i = 0; i < keys.length; i++) write(v[keys[i]], shape.streams[i]);
  }
  write(data, streamOf(''));

  const list = [...streams.values()];
  const header = new TextEncoder().encode(JSON.stringify({
    format: MAP_FILE_FORMAT, strings: [...strings.keys()], shapes: [...shapes.values()].map((s) => s.keys),
    structure: structure.n, arrays: arrays.map((a) => a.length), streams: list.map((s) => [s.name, s.ints.n, s.doubles.length]),
  }));
  const parts = [header, structure.done(), ...arrays.map(packFloats), ...list.map((s) => s.ints.done()), ...list.map((s) => packDoubles(s.doubles))];
  const out = new Uint8Array(8 + parts.reduce((n, p) => n + p.length, 0)), dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC); dv.setUint32(4, header.length);
  let o = 8;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function decodeMap(input) {
  const u = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (u.length < 8) throw new Error('map file: truncated');
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  if (dv.getUint32(0) !== MAGIC) throw new Error('map file: not a map');
  let o = 8;
  const take = (n) => {
    if (!Number.isSafeInteger(n) || n < 0 || o + n > u.length) throw new Error('map file: truncated');
    o += n;
    return u.subarray(o - n, o);
  };
  const H = JSON.parse(new TextDecoder().decode(take(dv.getUint32(4))));
  if (H.format !== MAP_FILE_FORMAT) throw new Error(`map file: format ${H.format}, this build reads ${MAP_FILE_FORMAT}`);
  const S = new Cursor(take(H.structure));
  const arrays = H.arrays.map((n) => unpackFloats(take(n * 4), n));
  const list = H.streams.map(([name, n]) => ({ name, last: 0, ints: new Cursor(take(n)), doubles: null, next: 0, tuple: null }));
  H.streams.forEach(([, , n], i) => { list[i].doubles = unpackDoubles(take(n * 8), n); });
  if (o !== u.length) throw new Error('map file: trailing bytes');
  const byName = new Map(list.map((s) => [s.name, s]));
  const shapes = H.shapes.map((ids) => {
    const keys = ids.map((i) => H.strings[i]);
    if (keys.some((k) => typeof k !== 'string' || k === '__proto__') || new Set(keys).size !== keys.length) throw new Error('map file: bad field names');
    return { keys, streams: keys.map((k) => byName.get(k)) };
  });
  const seen = [];
  let array = 0;
  function read(stream) {
    const tag = S.byte();
    switch (tag) {
      case T.NULL: return null;
      case T.UNDEFINED: return undefined;
      case T.TRUE: return true;
      case T.FALSE: return false;
      case T.INT: { const z = stream.ints.varint(); stream.last += z % 2 ? -(z + 1) / 2 : z / 2; return stream.last; }
      case T.DOUBLE:
        if (stream.next >= stream.doubles.length) throw new Error('map file: truncated');
        return stream.doubles[stream.next++];
      case T.STRING: return H.strings[S.varint()];
      case T.REF: {
        const v = seen[seen.length - S.varint()];
        if (v === undefined) throw new Error('map file: bad reference');
        return v;
      }
      case T.FLOAT32S: { const v = arrays[array++]; seen.push(v); return v; }
      case T.ARRAY: {
        const n = S.varint(), out = [];
        seen.push(out);
        if (n <= SHORT) {
          const places = stream.tuple || (stream.tuple = []);
          for (let i = 0; i < n; i++) out.push(read(places[i] || (places[i] = byName.get(`${stream.name}/${i}`))));
        } else for (let i = 0; i < n; i++) out.push(read(stream));
        return out;
      }
      case T.OBJECT: {
        const shape = shapes[S.varint()], out = {};
        seen.push(out);
        for (let i = 0; i < shape.keys.length; i++) out[shape.keys[i]] = read(shape.streams[i]);
        return out;
      }
      default: throw new Error(`map file: bad tag ${tag}`);
    }
  }
  return read(byName.get(''));
}

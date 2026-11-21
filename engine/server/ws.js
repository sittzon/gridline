// Minimal, dependency-free RFC 6455 WebSocket server implementation.
// Supports binary/text frames, fragmentation, ping/pong, close handshake,
// payload limits and backpressure reporting.
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { CONT: 0, TEXT: 1, BIN: 2, CLOSE: 8, PING: 9, PONG: 10 };

export class WSConnection extends EventEmitter {
  constructor(socket, { maxPayload = 64 * 1024 } = {}) {
    super();
    this.socket = socket;
    this.maxPayload = maxPayload;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragOp = 0;
    this.open = true;
    this.lastSeen = Date.now();
    socket.setNoDelay(true);
    socket.on('data', (d) => this._onData(d));
    socket.on('close', () => this._closed(1006, 'socket closed'));
    socket.on('error', () => this._closed(1006, 'socket error'));
  }

  get bufferedAmount() { return this.socket.writableLength; }

  _onData(chunk) {
    this.lastSeen = Date.now();
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    try {
      while (this._parseFrame());
    } catch (e) {
      this.close(1002, e.message || 'protocol error');
    }
  }

  _parseFrame() {
    const b = this.buffer;
    if (b.length < 2) return false;
    const fin = (b[0] & 0x80) !== 0;
    const rsv = b[0] & 0x70;
    const op = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (rsv) throw new Error('RSV bits set');
    if (!masked) throw new Error('client frames must be masked');
    if (len === 126) { if (b.length < 4) return false; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) {
      if (b.length < 10) return false;
      const hi = b.readUInt32BE(2), lo = b.readUInt32BE(6);
      if (hi !== 0) throw new Error('frame too large');
      len = lo; off = 10;
    }
    if (len > this.maxPayload) throw new Error('payload too large');
    if (b.length < off + 4 + len) return false;
    const mask = b.subarray(off, off + 4);
    off += 4;
    const payload = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) payload[i] = b[off + i] ^ mask[i & 3];
    this.buffer = b.subarray(off + len);

    if (op >= 8) {
      if (!fin || len > 125) throw new Error('bad control frame');
      if (op === OP.PING) this._send(OP.PONG, payload);
      else if (op === OP.CLOSE) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        this.close(code === 1005 ? 1000 : code);
      }
      return true;
    }
    if (op === OP.CONT) {
      if (!this.fragOp) throw new Error('unexpected continuation');
      this.fragments.push(payload);
      const total = this.fragments.reduce((a, f) => a + f.length, 0);
      if (total > this.maxPayload) throw new Error('message too large');
      if (fin) { const msg = Buffer.concat(this.fragments); const t = this.fragOp; this.fragments = []; this.fragOp = 0; this._deliver(t, msg); }
      return true;
    }
    if (op !== OP.TEXT && op !== OP.BIN) throw new Error('unknown opcode');
    if (this.fragOp) throw new Error('interleaved fragments');
    if (!fin) { this.fragOp = op; this.fragments = [payload]; return true; }
    this._deliver(op, payload);
    return true;
  }

  _deliver(op, payload) {
    this.emit('message', op === OP.TEXT ? payload.toString('utf8') : payload, op === OP.BIN);
  }

  _send(op, data) {
    if (!this.open || this.socket.destroyed) return false;
    const len = data.length;
    let header;
    if (len < 126) { header = Buffer.allocUnsafe(2); header[1] = len; }
    else if (len < 65536) { header = Buffer.allocUnsafe(4); header[1] = 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.allocUnsafe(10); header[1] = 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(len, 6); }
    header[0] = 0x80 | op;
    this.socket.cork();
    this.socket.write(header);
    this.socket.write(data);
    this.socket.uncork();
    return true;
  }

  send(data) {
    if (typeof data === 'string') return this._send(OP.TEXT, Buffer.from(data));
    return this._send(OP.BIN, Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  }

  ping() { this._send(OP.PING, Buffer.alloc(0)); }

  close(code = 1000, reason = '') {
    if (!this.open) return;
    const r = Buffer.from(String(reason).slice(0, 100));
    const p = Buffer.allocUnsafe(2 + r.length);
    p.writeUInt16BE(code, 0); r.copy(p, 2);
    this._send(OP.CLOSE, p);
    this.open = false;
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref();
    this._closed(code, reason);
  }

  terminate() { this.socket.destroy(); this._closed(1006, 'terminated'); }

  _closed(code, reason) {
    if (this._didClose) return;
    this._didClose = true;
    this.open = false;
    this.emit('close', code, reason);
  }
}

// Perform the HTTP upgrade handshake. Returns WSConnection or null.
export function acceptUpgrade(req, socket, head, opts) {
  const key = req.headers['sec-websocket-key'];
  const ver = req.headers['sec-websocket-version'];
  if (req.headers.upgrade?.toLowerCase() !== 'websocket' || !key || ver !== '13') {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return null;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  const ws = new WSConnection(socket, opts);
  if (head && head.length) ws._onData(head);
  return ws;
}

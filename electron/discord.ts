// Discord Rich Presence: shows "Learning Python · Lesson title" on the user's Discord profile.
// Talks to the Discord desktop app over its local IPC socket (no login, nothing leaves the PC
// except through Discord itself). Off when the build has no Discord application ID or the user
// turns it off in Settings. If Discord isn't running it quietly retries every 20 seconds.
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';

export interface Presence { details?: string; state?: string; smallImage?: string; smallText?: string }

const OP_HANDSHAKE = 0, OP_FRAME = 1, OP_CLOSE = 2, OP_PING = 3, OP_PONG = 4;

export function encodeFrame(op: number, data: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0); head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

export function ipcPath(i: number, platform = process.platform, env = process.env) {
  if (platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
  const base = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || '/tmp';
  return path.join(base, `discord-ipc-${i}`);
}

const clip = (t: unknown, n = 128) => { const s = String(t ?? '').trim(); return s.length < 2 ? undefined : s.length > n ? s.slice(0, n - 1) + '…' : s; };

export class DiscordPresence {
  private sock: net.Socket | null = null;
  private ready = false;
  private enabled = true;
  private current: Presence | null = null;
  private timer: NodeJS.Timeout | null = null;
  private buf = Buffer.alloc(0);
  private readonly started = Date.now();

  constructor(private clientId: string, private invite = 'https://discord.gg/k4S4HuDTbQ', private pathFor = ipcPath) {}

  get available() { return /^\d{17,20}$/.test(this.clientId); }

  start() { if (this.available) this.connect(0); }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) this.send(null);
    else if (this.current) this.send(this.current);
  }

  update(p: Presence) {
    this.current = p;
    if (this.enabled) this.send(p);
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try { this.sock?.destroy(); } catch { /* ignore */ }
    this.sock = null; this.ready = false;
  }

  private retry() {
    if (this.timer || !this.available) return;
    this.timer = setTimeout(() => { this.timer = null; this.connect(0); }, 20000);
  }

  private connect(i: number) {
    if (i > 9) { this.retry(); return; }
    const sock = net.createConnection(this.pathFor(i));
    let opened = false;
    sock.once('connect', () => {
      opened = true;
      this.sock = sock; this.buf = Buffer.alloc(0);
      sock.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: this.clientId }));
    });
    sock.on('data', d => this.onData(Buffer.from(d as any)));
    sock.on('error', () => { if (!opened) { sock.destroy(); this.connect(i + 1); } });
    sock.on('close', () => { if (opened) { this.sock = null; this.ready = false; this.retry(); } });
  }

  private onData(d: Buffer) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0), len = this.buf.readInt32LE(4);
      if (this.buf.length < 8 + len) return;
      let msg: any = null;
      try { msg = JSON.parse(this.buf.subarray(8, 8 + len).toString('utf8')); } catch { /* ignore */ }
      this.buf = this.buf.subarray(8 + len);
      if (op === OP_PING) this.sock?.write(encodeFrame(OP_PONG, msg));
      else if (op === OP_CLOSE) this.stop();
      else if (op === OP_FRAME && msg?.cmd === 'DISPATCH' && msg?.evt === 'READY') {
        this.ready = true;
        if (this.enabled && this.current) this.send(this.current);
      }
    }
  }

  private send(p: Presence | null) {
    if (!this.sock || !this.ready) return;
    const activity = p ? {
      details: clip(p.details), state: clip(p.state),
      timestamps: { start: Math.floor(this.started / 1000) },
      assets: { large_image: 'codera', large_text: 'CODERA: learn to code for real', ...(p.smallImage ? { small_image: p.smallImage, small_text: clip(p.smallText) } : {}) },
      buttons: [{ label: 'Join the CODERA Discord', url: this.invite }],
      instance: false,
    } : null;
    try { this.sock.write(encodeFrame(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: crypto.randomUUID() })); } catch { /* ignore */ }
  }
}

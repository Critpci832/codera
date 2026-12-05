import { describe, expect, it } from 'vitest';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { DiscordPresence, encodeFrame } from '../electron/discord';
import { levelOf, levelStart, totalXp, xpForKind } from '../src/renderer/lib/xp';
import { setKindLookup } from '../src/renderer/lib/progress';
import { DEFAULT_STATE } from '../src/shared/types';

describe('XP and levels', () => {
  it('levels need 100 more XP each time', () => {
    expect([1, 2, 3, 4, 5].map(levelStart)).toEqual([0, 100, 300, 600, 1000]);
    expect(levelOf(0)).toMatchObject({ level: 1, title: 'Newcomer' });
    expect(levelOf(99).level).toBe(1);
    expect(levelOf(100)).toMatchObject({ level: 2, into: 0, need: 200 });
    expect(levelOf(1000)).toMatchObject({ level: 5, title: 'Coder' });
  });
  it('counts lessons by kind, review answers, achievements and certificates', () => {
    setKindLookup((_c, l) => (l === 'p' ? 'project' : 'lesson'));
    const s = structuredClone(DEFAULT_STATE);
    s.courses.py = { startedAt: '', lessons: { a: { status: 'completed', attempts: 1, hintsUsed: 0 }, p: { status: 'completed', attempts: 1, hintsUsed: 0 }, b: { status: 'started', attempts: 1, hintsUsed: 0 } } } as any;
    s.review.correct = 5; s.achievements = { x: '' }; s.certificates = { py: { id: 'c', courseId: 'py', name: '', issuedAt: '' } };
    expect(totalXp(s)).toBe(xpForKind('lesson') + xpForKind('project') + 5 * 2 + 25 + 250);
  });
});

describe('Discord Rich Presence', () => {
  it('handshakes with the Discord app and sets the activity', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dipc-'));
    // Like the real Discord: a named pipe on Windows, a socket file elsewhere.
    const sock = process.platform === 'win32' ? `\\\\?\\pipe\\codera-test-${process.pid}-${Date.now()}` : path.join(dir, 'discord-ipc-0');
    const frames: any[] = [];
    let ready!: () => void;
    const gotActivity = new Promise<void>(r => (ready = r));
    const server = net.createServer(c => {
      let buf = Buffer.alloc(0);
      c.on('data', d => {
        buf = Buffer.concat([buf, Buffer.from(d as any)]);
        while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
          const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
          const msg = JSON.parse(buf.subarray(8, 8 + len).toString());
          buf = buf.subarray(8 + len);
          frames.push({ op, msg });
          if (op === 0) c.write(encodeFrame(1, { cmd: 'DISPATCH', evt: 'READY', data: {} }));
          if (msg.cmd === 'SET_ACTIVITY') ready();
        }
      });
    });
    await new Promise<void>(r => server.listen(sock, r));
    const p = new DiscordPresence('123456789012345678', 'https://discord.gg/x', () => sock);
    p.update({ details: 'Learning Python', state: 'Variables (3/62)', smallImage: 'python', smallText: 'Python' });
    p.start();
    await gotActivity;
    expect(frames[0]).toMatchObject({ op: 0, msg: { v: 1, client_id: '123456789012345678' } });
    const act = frames.find(f => f.msg.cmd === 'SET_ACTIVITY').msg.args.activity;
    expect(act).toMatchObject({ details: 'Learning Python', state: 'Variables (3/62)', assets: { large_image: 'codera', small_image: 'python' } });
    expect(act.buttons[0].url).toBe('https://discord.gg/x');
    p.stop(); server.close();
  });
  it('is off without a valid application ID', () => {
    expect(new DiscordPresence('').available).toBe(false);
    expect(new DiscordPresence('abc').available).toBe(false);
  });
});

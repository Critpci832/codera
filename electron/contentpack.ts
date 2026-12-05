// Encrypted course content. Release builds ship the lessons as one AES-256-GCM encrypted file
// (resources/content/content.pack) instead of readable YAML. The key is never in the app:
// the licence server hands it over only after a purchase is verified, and the app keeps it in
// the encrypted licence file. Format: "CDRPACK1" | keyId (8 bytes) | iv (12) | tag (16) | ciphertext.
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import type { ContentReader } from './content';

const MAGIC = Buffer.from('CDRPACK1');

export function encryptPack(files: Record<string, string>, keyHex: string, keyIdHex: string): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
  const body = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(files)), { level: 9 })), c.final()]);
  return Buffer.concat([MAGIC, Buffer.from(keyIdHex, 'hex').subarray(0, 8), iv, c.getAuthTag(), body]);
}

export function decryptPack(buf: Buffer, keyHex: string): Record<string, string> {
  if (!buf.subarray(0, 8).equals(MAGIC)) throw new Error('Not a CODERA content pack');
  const iv = buf.subarray(16, 28), tag = buf.subarray(28, 44), body = buf.subarray(44);
  const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
  d.setAuthTag(tag);
  return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(body), d.final()])).toString('utf8'));
}

/** Reads from the encrypted pack, decrypting it the first time content is needed. */
export function packReader(file: string, key: () => string | undefined): ContentReader {
  let files: Record<string, string> | null = null;
  return (rel) => {
    if (!files) {
      const k = key();
      if (!k) throw new Error('Course content is locked until your purchase is verified.');
      files = decryptPack(fs.readFileSync(file), k);
    }
    const v = files[rel];
    if (v === undefined) throw new Error(`Missing content: ${rel}`);
    return v;
  };
}

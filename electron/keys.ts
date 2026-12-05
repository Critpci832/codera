// Everything secret is derived from one master key (64 hex characters) that only you hold:
// it lives as a secret in Cloudflare (licence server) and in GitHub Actions (release builds).
// From it come the content key (encrypts the lessons) and an Ed25519 key pair (the server
// signs its answers; the app holds only the public half, so a fake server can't unlock it).
import crypto from 'node:crypto';

const sha = (label: string, master: string) => crypto.createHash('sha256').update(`${label}:${master.trim().toLowerCase()}`).digest();
export const isMasterKey = (m?: string) => !!m && /^[0-9a-f]{64}$/i.test(m.trim());
export const contentKeyHex = (master: string) => sha('codera-content-v1', master).toString('hex');
export const keyIdHex = (master: string) => sha('codera-keyid-v1', master).toString('hex').slice(0, 16);

const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

export function signingPublicKeyB64(master: string): string {
  const priv = crypto.createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, sha('codera-sign-v1', master)]), format: 'der', type: 'pkcs8' });
  return (crypto.createPublicKey(priv).export({ format: 'der', type: 'spki' }) as Buffer).subarray(SPKI_ED25519.length).toString('base64');
}

/** The exact text the licence server signs. */
export const signedText = (r: { purchase: string; device: string; email?: string; issued: string; contentKey?: string }) =>
  `codera-licence-v1|${r.purchase}|${r.device}|${r.email || ''}|${r.issued}|${r.contentKey || ''}`;

export function verifySignature(pubB64: string, r: { purchase: string; device: string; email?: string; issued: string; contentKey?: string; sig?: string }): boolean {
  try {
    if (!r.sig) return false;
    const pub = crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(pubB64, 'base64')]), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.from(signedText(r)), pub, Buffer.from(r.sig, 'base64'));
  } catch { return false; }
}

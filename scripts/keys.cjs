// Build-time copy of electron/keys.ts (plain CommonJS so build scripts can use it without a compiler).
const crypto = require('node:crypto');
const sha = (label, master) => crypto.createHash('sha256').update(`${label}:${master.trim().toLowerCase()}`).digest();
const isMasterKey = m => !!m && /^[0-9a-f]{64}$/i.test(m.trim());
const contentKeyHex = m => sha('codera-content-v1', m).toString('hex');
const keyIdHex = m => sha('codera-keyid-v1', m).toString('hex').slice(0, 16);
function signingPublicKeyB64(m) {
  const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), sha('codera-sign-v1', m)]);
  const pub = crypto.createPublicKey(crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }));
  return pub.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64');
}
module.exports = { isMasterKey, contentKeyHex, keyIdHex, signingPublicKeyB64 };

// Keys derived from APP_SECRET: one to encrypt stored secrets (AES-256-GCM), one to sign short-lived tokens (HMAC).
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function createKeys(secret) {
  const derive = (info) => Buffer.from(hkdfSync('sha256', secret, 'ranked-game', info, 32));
  const encKey = derive('secrets-v1');
  const signKey = derive('signing-v1');
  const mac = (data) => createHmac('sha256', signKey).update(data).digest('base64url');

  return {
    encrypt(plaintext, aad) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', encKey, iv);
      cipher.setAAD(Buffer.from(aad, 'utf8'));
      const body = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
      return ['v1', iv.toString('base64url'), body.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
    },
    decrypt(box, aad) {
      const [version, iv, body, tag] = String(box).split('.');
      if (version !== 'v1' || !iv || body === undefined || !tag) throw new Error('unreadable secret');
      const decipher = createDecipheriv('aes-256-gcm', encKey, Buffer.from(iv, 'base64url'));
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
    },
    // A signed, expiring token: base64url(JSON).hmac. ttlMs is required so nothing signed lives forever.
    sign(payload, ttlMs) {
      const data = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlMs })).toString('base64url');
      return `${data}.${mac(data)}`;
    },
    verify(token) {
      const [data, sig] = String(token ?? '').split('.');
      if (!data || !sig) return null;
      const expected = Buffer.from(mac(data));
      const given = Buffer.from(sig);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
      try {
        const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
        return typeof payload.exp === 'number' && payload.exp > Date.now() ? payload : null;
      } catch {
        return null;
      }
    },
  };
}

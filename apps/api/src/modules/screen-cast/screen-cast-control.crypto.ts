import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'crypto';

const TOKEN_PREFIX = 'sc1';

function deriveKey(secret: string): Buffer {
  return scryptSync(secret, 'mali-screen-cast-control', 32);
}

export function hashBridgeSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function verifyBridgeSecret(secret: string, hash: string): boolean {
  const got = Buffer.from(hashBridgeSecret(secret), 'hex');
  const expected = Buffer.from(hash, 'hex');
  if (got.length !== expected.length) return false;
  return timingSafeEqual(got, expected);
}

export function generateBridgeSecret(): string {
  return randomBytes(32).toString('base64url');
}

/** Encrypt CONSUMER_WS pairing token at rest (AES-256-GCM). */
export function encryptControlToken(plaintext: string, secret: string): string {
  const key = deriveKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    TOKEN_PREFIX,
    iv.toString('base64url'),
    tag.toString('base64url'),
    enc.toString('base64url'),
  ].join('.');
}

export function decryptControlToken(blob: string, secret: string): string {
  const parts = blob.split('.');
  if (parts.length !== 4 || parts[0] !== TOKEN_PREFIX) {
    throw new Error('Token cifrado inválido');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveKey(secret);
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64!, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagB64!, 'base64url'));
  const out = Buffer.concat([
    decipher.update(Buffer.from(dataB64!, 'base64url')),
    decipher.final(),
  ]);
  return out.toString('utf8');
}

export function controlCryptoSecret(envSecret: string | undefined, jwtSecret: string): string {
  return (envSecret?.trim() || jwtSecret).trim();
}

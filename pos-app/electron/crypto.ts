import crypto from 'node:crypto';

/**
 * "Light deterrent" symmetric key, embedded in the compiled app. This is
 * deliberately NOT a strong DRM scheme: the app runs fully offline and must
 * be able to decrypt the shipped catalog (images + product database) on its
 * own at every launch, with no server to check in with — so this key ships
 * inside the installed app either way. What this DOES stop is someone
 * casually opening the install folder (or the installer itself) and finding
 * a ready-to-use images/ folder and a plain SQLite file to copy. It will NOT
 * stop someone willing to unpack the app (electron-builder's asar archive)
 * and pull the key out of the compiled source. See resources/README.md.
 */
const KEY = Buffer.from('e58faaac8b873bb13cecb6c298b82d184876d0c5fdae3b4f34820328a64dcb7f', 'hex');

const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export function encryptBuffer(plain: Buffer): Buffer {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]);
}

export function decryptBuffer(blob: Buffer): Buffer {
  const iv = blob.subarray(0, IV_LENGTH);
  const tag = blob.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = blob.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

import { createHash, createPublicKey, verify } from 'node:crypto';
import { createReadStream } from 'node:fs';

/** Güncelleme imzası (Ed25519) açık anahtarı; gizli anahtar yalnızca yayınlayanın bilgisayarında. */
export const ACIK_ANAHTAR = 'z+tlz40r5wK8DYKCTXudaRm6b6OVIIN1OREFS0ME0wA=';

const ED25519_SPKI_ON_EKI = Buffer.from('302a300506032b6570032100', 'hex');

/** latest.yml'in imzasını doğrular; geçerliyse içindeki sürüm ve SHA-512'yi döner. */
export function bildirimiDogrula(yml: string, imzaB64: string, acikAnahtar = ACIK_ANAHTAR): { surum: string; sha512: string } {
  const anahtar = createPublicKey({ key: Buffer.concat([ED25519_SPKI_ON_EKI, Buffer.from(acikAnahtar, 'base64')]), format: 'der', type: 'spki' });
  if (!verify(null, Buffer.from(yml, 'utf8'), anahtar, Buffer.from(imzaB64.trim(), 'base64')))
    throw new Error('Güncelleme imzası doğrulanamadı');
  const surum = /^version:\s*(\S+)\s*$/m.exec(yml)?.[1];
  const sha512 = /^sha512:\s*(\S+)\s*$/m.exec(yml)?.[1];
  if (!surum || !sha512) throw new Error('Güncelleme bildirimi eksik');
  return { surum, sha512 };
}

export function dosyaOzeti(yol: string): Promise<string> {
  return new Promise((coz, reddet) => {
    const h = createHash('sha512');
    createReadStream(yol)
      .on('data', (d) => h.update(d))
      .on('end', () => coz(h.digest('base64')))
      .on('error', reddet);
  });
}

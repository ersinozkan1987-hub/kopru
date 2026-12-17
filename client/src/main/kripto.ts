import { createHash, randomFillSync } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { once } from 'node:events';
import sodium from 'libsodium-wrappers';

export const hazir = sodium.ready;

export const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
export const ub = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

export class ZarfHatasi extends Error {}

/* ---------- Dosya: secretstream, 64 KB parçalar ---------- */

const PARCA = 64 * 1024;

async function* parcalar(yol: string, boyut: number) {
  let tampon = Buffer.alloc(0);
  for await (const p of createReadStream(yol, { highWaterMark: boyut })) {
    tampon = Buffer.concat([tampon, p as Buffer]);
    while (tampon.length >= boyut) {
      yield tampon.subarray(0, boyut);
      tampon = tampon.subarray(boyut);
    }
  }
  if (tampon.length > 0) yield tampon;
}

async function yaz(akis: NodeJS.WritableStream, veri: Uint8Array) {
  if (!akis.write(veri)) await once(akis, 'drain');
}

async function bitir(akis: NodeJS.WritableStream) {
  akis.end();
  await once(akis, 'finish');
}

export async function dosyaSifrele(kaynak: string, hedef: string): Promise<{ anahtar: string; sha256: string; boyut: number }> {
  const anahtar = sodium.crypto_secretstream_xchacha20poly1305_keygen();
  const { state, header } = sodium.crypto_secretstream_xchacha20poly1305_init_push(anahtar);
  const ozet = createHash('sha256');
  const cikis = createWriteStream(hedef);
  await yaz(cikis, header);
  let boyut = 0;
  let onceki: Buffer | null = null;
  const TAG_MESSAGE = sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
  const TAG_FINAL = sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL;
  // Son parçayı FINAL etiketiyle yazabilmek için bir parça geriden gidilir.
  for await (const p of parcalar(kaynak, PARCA)) {
    if (onceki) await yaz(cikis, sodium.crypto_secretstream_xchacha20poly1305_push(state, onceki, null, TAG_MESSAGE));
    ozet.update(p);
    boyut += p.length;
    onceki = Buffer.from(p);
  }
  await yaz(cikis, sodium.crypto_secretstream_xchacha20poly1305_push(state, onceki ?? new Uint8Array(0), null, TAG_FINAL));
  await bitir(cikis);
  return { anahtar: b64(anahtar), sha256: ozet.digest('hex'), boyut };
}

/**
 * Şifreli dosyanın çözülmüş parçaları, sırayla. Dosya bozuksa, eksikse ya da özeti uyuşmuyorsa ZarfHatasi verir;
 * özet ancak son parçadan sonra denetlenebildiği için hata, parçalar verildikten sonra da gelebilir.
 */
async function* cozulenParcalar(kaynak: string, anahtar: string, sha256: string): AsyncGenerator<Uint8Array> {
  const ek = sodium.crypto_secretstream_xchacha20poly1305_ABYTES;
  const basBoyut = sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES;
  const ozet = createHash('sha256');
  let state: ReturnType<typeof sodium.crypto_secretstream_xchacha20poly1305_init_pull> | null = null;
  let son = false;
  let bas: Buffer | null = null;
  // İlk okumada başlık, sonra her biri PARCA + ABYTES uzunluğunda şifreli parçalar.
  for await (const p of baslikVeParcalar(kaynak, basBoyut, PARCA + ek)) {
    if (!bas) {
      bas = p;
      state = sodium.crypto_secretstream_xchacha20poly1305_init_pull(bas, ub(anahtar));
      continue;
    }
    if (son) throw new ZarfHatasi('Dosya sonunda fazladan veri');
    const r = sodium.crypto_secretstream_xchacha20poly1305_pull(state!, p, null);
    if (!r) throw new ZarfHatasi('Dosya bozuk');
    ozet.update(r.message);
    yield r.message;
    son = r.tag === sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL;
  }
  if (!son) throw new ZarfHatasi('Dosya eksik');
  if (ozet.digest('hex') !== sha256) throw new ZarfHatasi('Dosya özeti uyuşmuyor');
}

export async function dosyaCoz(kaynak: string, hedef: string, anahtar: string, sha256: string): Promise<void> {
  const cikis = createWriteStream(hedef);
  try {
    for await (const p of cozulenParcalar(kaynak, anahtar, sha256)) await yaz(cikis, p);
  } finally {
    await bitir(cikis);
  }
}

/** Şifreli dosyayı belleğe çözer (fotoğraf penceresinde gösterilecek fotoğraf): çözülmüş içerik diske yazılmaz. */
export async function dosyaCozBellege(kaynak: string, anahtar: string, sha256: string): Promise<Buffer> {
  const parcalar: Uint8Array[] = [];
  for await (const p of cozulenParcalar(kaynak, anahtar, sha256)) parcalar.push(p);
  return Buffer.concat(parcalar);
}

async function* baslikVeParcalar(yol: string, ilk: number, sonra: number) {
  let tampon = Buffer.alloc(0);
  let gerek = ilk;
  for await (const p of createReadStream(yol)) {
    tampon = Buffer.concat([tampon, p as Buffer]);
    while (tampon.length >= gerek) {
      yield tampon.subarray(0, gerek);
      tampon = tampon.subarray(gerek);
      gerek = sonra;
    }
  }
  if (tampon.length > 0) yield tampon;
}

/* ---------- Yerel geçmiş şifrelemesi ---------- */

export const yerelAnahtarUret = () => b64(sodium.crypto_secretbox_keygen());

export function yerelSifrele(veri: string, anahtar: string): string {
  // Nonce Node'un üretecinden alınır: libsodium.js 24 baytı 24 ayrı çağrıyla doldurur ve geçmiş yeniden yazılırken
  // (silme, içe alma) sürenin onda dokuzu oraya gider.
  const nonce = randomFillSync(new Uint8Array(sodium.crypto_secretbox_NONCEBYTES));
  const c = sodium.crypto_secretbox_easy(sodium.from_string(veri), nonce, ub(anahtar));
  return b64(nonce) + '.' + b64(c);
}

export function yerelCoz(satir: string, anahtar: string): string {
  const [n, c] = satir.split('.');
  return sodium.to_string(sodium.crypto_secretbox_open_easy(ub(c!), ub(n!), ub(anahtar)));
}

/* ---------- Geçmiş aktarım paketi: tek kullanımlık anahtarla, bellekte ---------- */

export function paketSifrele(veri: Uint8Array): { anahtar: string; sifreli: Buffer } {
  const anahtar = sodium.crypto_secretbox_keygen();
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
  return { anahtar: b64(anahtar), sifreli: Buffer.concat([nonce, sodium.crypto_secretbox_easy(veri, nonce, anahtar)]) };
}

/** Anahtar yanlışsa ya da paket değiştirilmişse hata verir. */
export function paketCoz(sifreli: Uint8Array, anahtar: string): Buffer {
  const n = sodium.crypto_secretbox_NONCEBYTES;
  return Buffer.from(sodium.crypto_secretbox_open_easy(sifreli.subarray(n), sifreli.subarray(0, n), ub(anahtar)));
}

/* ---------- Güvenlik numarası ---------- */

/** İki kişinin tüm cihaz Signal kimlik anahtarlarından, iki tarafta da aynı çıkan 60 haneli numara. */
export function guvenlikNumarasi(a: { id: number; ed: string[] }, b: { id: number; ed: string[] }): string {
  const parca = (k: { id: number; ed: string[] }) => `${k.id}:${[...k.ed].sort().join(',')}`;
  const [x, y] = [parca(a), parca(b)].sort();
  const h = createHash('sha512').update(`${x}|${y}`).digest();
  const gruplar: string[] = [];
  for (let i = 0; i < 12; i++) gruplar.push(String(h.readUInt32BE(i * 4) % 100000).padStart(5, '0'));
  return gruplar.join(' ');
}

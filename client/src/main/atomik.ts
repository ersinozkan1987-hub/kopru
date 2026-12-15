import { mkdir, open, rename } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Windows'ta virüs tarayıcı ya da dizinleyici dosyayı kısa süre kilitleyebilir; bu hatalarda yeniden denenir. */
const GECICI_KILIT = new Set(['EPERM', 'EBUSY', 'EACCES']);
const hataKodu = (e: unknown) => (e as NodeJS.ErrnoException | null)?.code;
const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Geçici kilit hatasında birkaç kez yeniden dener; başka hatayı ya da son denemeyi olduğu gibi fırlatır. */
export async function kilitliyseYineDene<T>(f: () => Promise<T>, deneme = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= deneme || !GECICI_KILIT.has(hataKodu(e) ?? '')) throw e;
      await bekle(40 * i);
    }
  }
}

/**
 * Dosyayı yarım kalmayacak biçimde yazar: geçici dosya diske işlenir (fsync), sonra asıl adın üzerine taşınır.
 * Elektrik kesilse de diskte ya eski ya yeni içerik kalır; boş ya da yarım dosya kalmaz.
 */
export async function atomikYaz(yol: string, veri: string | Buffer): Promise<void> {
  await mkdir(dirname(yol), { recursive: true });
  const gecici = `${yol}.yeni`;
  const d = await kilitliyseYineDene(() => open(gecici, 'w'));
  try {
    await d.writeFile(veri);
    await d.sync();
  } finally {
    await d.close();
  }
  await kilitliyseYineDene(() => rename(gecici, yol));
}

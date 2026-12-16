import { ONIZLEME_UST } from '@sydv/shared';
import { GORUNTU_UST, goruntuTuru } from '../../ortak';

/** Önizlemenin uzun kenarı (piksel), büyükten küçüğe: boyut sınırına sığan ilki kullanılır. */
const KENARLAR = [240, 200, 160, 120];
const KALITELER = [0.7, 0.55, 0.4];

function base64(veri: ArrayBuffer): string {
  let metin = '';
  for (const bayt of new Uint8Array(veri)) metin += String.fromCharCode(bayt);
  return btoa(metin);
}

/**
 * Fotoğrafın mesajla birlikte gidecek küçük önizlemesi: JPEG, base64, en çok ONIZLEME_UST karakter (bkz.
 * DosyaBilgisi.onizleme). Dosya fotoğraf değilse, çözülemiyorsa ya da sınıra sığdırılamıyorsa undefined: dosya yine
 * gider, alıcıda adıyla görünür. Resim burada, korumalı pencere sürecinde çözülür; yönü (telefonla dik çekilmiş
 * fotoğraf) tarayıcı düzeltir. Küçültülmüş kopyada fotoğrafın konum ve aygıt bilgisi (EXIF) bulunmaz.
 */
export async function onizlemeUret(dosya: File): Promise<string | undefined> {
  if (!goruntuTuru(dosya.name) || dosya.size > GORUNTU_UST) return undefined;
  let resim: ImageBitmap;
  try {
    resim = await createImageBitmap(dosya);
  } catch {
    return undefined;
  }
  try {
    for (const kenar of KENARLAR) {
      const olcek = Math.min(1, kenar / Math.max(resim.width, resim.height));
      const tuval = new OffscreenCanvas(Math.max(1, Math.round(resim.width * olcek)), Math.max(1, Math.round(resim.height * olcek)));
      const cizim = tuval.getContext('2d');
      if (!cizim) return undefined;
      // Saydam zemin JPEG'de siyah çıkmasın.
      cizim.fillStyle = '#ffffff';
      cizim.fillRect(0, 0, tuval.width, tuval.height);
      cizim.drawImage(resim, 0, 0, tuval.width, tuval.height);
      for (const kalite of KALITELER) {
        const b64 = base64(await (await tuval.convertToBlob({ type: 'image/jpeg', quality: kalite })).arrayBuffer());
        if (b64.length <= ONIZLEME_UST) return b64;
      }
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    resim.close();
  }
}

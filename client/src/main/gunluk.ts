import { appendFile } from 'node:fs/promises';

/**
 * Hata günlüğü (%APPDATA%\SYDV Mesaj\hata.log). Electron'a bağlı değildir: dosya yolu ve sürüm
 * açılışta `gunlukKur` ile verilir; verilmezse (testlerde) yazılmaz.
 */
let hedef: { dosya: string; surum: string } | null = null;

export function gunlukKur(dosya: string, surum: string) {
  hedef = { dosya, surum };
}

export function gunluk(metin: string) {
  if (!hedef) return;
  void appendFile(hedef.dosya, `${new Date().toISOString()} v${hedef.surum} ${metin}\n`).catch(() => {
    /* günlük yazılamıyorsa yapılacak bir şey yok */
  });
}

export const hataMetni = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Akışı durdurmaması gereken ama izi kalması gereken hatalar için: `.catch(yutVeKaydet('nerede'))`.
 * Hata yutulur, `hata.log`'a nerede olduğuyla yazılır.
 */
export const yutVeKaydet =
  (nerede: string) =>
  (e: unknown): undefined => {
    gunluk(`${nerede}: ${hataMetni(e)}`);
    return undefined;
  };

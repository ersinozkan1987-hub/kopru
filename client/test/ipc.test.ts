/**
 * IPC sınırının politikası: hangi pencere hangi kanalı çağırabilir. Ana süreç (`pencereIzinli`, `tut`) bu listelere
 * göre karar verir; burada listelerin kendisi sınanır. Bir listeye kanal eklemek bilinçli bir güvenlik kararıdır:
 * o pencerede çalışan bir sayfa (ör. sohbetteki içerikten doğacak bir açık) o kanalı da kullanabilir. Liste değişince
 * bu test kırılır; değişikliğin gerekçesi yazılıp beklenen liste güncellenir (bkz. denetim/REHBER.md).
 *
 * Argüman doğrulayıcılarının (sayi, sohbetNo, metin…) ve pencere ayrımının çalıştığı gerçek programda sınanır:
 * program-test/kopru.test.ts ("Bu pencereden yapılamaz" denetimleri).
 */
import { describe, expect, it } from 'vitest';
import { FOTO_KANALLARI, HATIRLATICI_KANALLARI, HATIRLATMA_KANALLARI, KANALLAR, KILIT_KANALLARI, SOHBET_KANALLARI } from '../src/ortak';

/** Kişinin yazışmalarını, kişilerini ya da duyurularını okuyan kanallar: kilitliyken hiçbiri çağrılamaz. */
const ICERIK_OKUR = [
  'ben', 'kisiler', 'kisi', 'bilgisayariVar', 'ara', 'vakifPersonel', 'engellenenler', 'gecmis', 'yuklemeler', 'fotografOku', 'foto',
  'guvenlikNumarasi', 'cihazIstekleri', 'cihazlarim', 'yeniCihazlar', 'basvurum', 'yonetim', 'yoneticiVakiflar', 'yoneticiOzet', 'grup', 'eskiGrup',
  'duyurular', 'duyuruOkuma', 'duyuruIller', 'duyuruKitle', 'yoneticiler', 'hatirlaticilar',
];
/** İşletim sistemine iş yaptıran kanallar: dosya açar, kaydeder ya da tarayıcıda adres açar. */
const ISLETIM_SISTEMI = ['dosyaKaydet', 'dosyaAc', 'fotografAc', 'baglantiAc', 'duyuruDosyaSec', 'duyuruDosyaKaydet', 'hatirlaticilariAc'];
/** Hesabı, cihazı, PIN'i ya da başkasının yetkisini kalıcı değiştiren kanallar. */
const HESAP_DEGISTIRIR = [
  'kaldir', 'hesapSil', 'pinDegistir', 'pinOlustur', 'cihazOnayla', 'cihazReddet', 'cihazKapat', 'cihazlariTanidim', 'gecmisAktar',
  'kodKullan', 'vakifDegistir', 'basvuruOnayla', 'basvuruReddet', 'davetUret', 'davetIptal', 'uyeDuzelt', 'uyeCikar', 'mudurAyarla',
  'sorumluAyarla', 'yoneticiAyarla', 'fotoDegistir', 'fotoKaldir', 'kosulKabul',
];

describe('IPC pencere izinleri', () => {
  it('kısıtlı pencerelerin listeleri bilinçli olarak değişir', () => {
    // Bu beklenen listeler bilerek elle yazılmıştır: bir kanal eklemek o pencerenin yetkisini büyütür.
    expect([...KILIT_KANALLARI].sort()).toEqual(
      ['asama', 'surum', 'cikis', 'yeniSurum', 'simdiGuncelle', 'guncellemeDurumu', 'pinGir', 'kaldir', 'okunmamisSayisi', 'kilitBilgisi'].sort(),
    );
    expect([...HATIRLATMA_KANALLARI].sort()).toEqual(['asama', 'hatirlaticilar', 'hatirlaticiTamamla', 'hatirlaticiErtele'].sort());
    expect([...HATIRLATICI_KANALLARI].sort()).toEqual(
      ['asama', 'hatirlaticilar', 'hatirlaticiKaydet', 'hatirlaticiSil', 'hatirlaticiTamamla', 'hatirlaticiErtele'].sort(),
    );
    expect([...FOTO_KANALLARI].sort()).toEqual(['asama', 'gecmis', 'fotografOku', 'dosyaKaydet', 'dosyaAc'].sort());
    // 35.: bilgisayariVar (2026-12-21). Sohbet, yazmadan önce kişinin Köprü'ye girmiş bilgisayarı olmadığını söyler;
    // kanal yalnızca evet / hayır döndürür, bilgisayarların adını ya da sayısını vermez.
    // 36.: cokluSohbettenCik (2026-12-28). Çoklu sohbetin penceresi kapatılırken sorulan onayın işi: sohbetten çıkar ve
    // o pencereyi kapatır. Yeni yetki vermez, pencere gruptan çıkmayı (grupUyeCikar) zaten yapabiliyor.
    expect(SOHBET_KANALLARI).toHaveLength(36);
  });

  it('kilitliyken içerik okuyan hiçbir kanal çağrılamaz', () => {
    expect(KILIT_KANALLARI.filter((k) => ICERIK_OKUR.includes(k))).toEqual([]);
  });

  it('işletim sistemine iş yaptıran kanallar yalnızca gereken pencerede', () => {
    const disarida = (liste: readonly string[]) => liste.filter((k) => ISLETIM_SISTEMI.includes(k)).sort();
    expect(disarida(KILIT_KANALLARI)).toEqual([]);
    expect(disarida(HATIRLATMA_KANALLARI)).toEqual([]);
    expect(disarida(HATIRLATICI_KANALLARI)).toEqual([]);
    expect(disarida(FOTO_KANALLARI)).toEqual(['dosyaAc', 'dosyaKaydet']);
    expect(disarida(SOHBET_KANALLARI)).toEqual(['baglantiAc', 'dosyaKaydet', 'fotografAc']);
  });

  it('hesabı ya da yetkiyi değiştiren kanallar yalnızca ana pencerede; tek istisna kilitteki PIN unutma yolu', () => {
    const kisitli = { KILIT_KANALLARI, HATIRLATMA_KANALLARI, HATIRLATICI_KANALLARI, FOTO_KANALLARI, SOHBET_KANALLARI };
    const bulunan = Object.entries(kisitli).flatMap(([ad, l]) => l.filter((k) => HESAP_DEGISTIRIR.includes(k)).map((k) => `${ad}:${k}`));
    expect(bulunan).toEqual(['KILIT_KANALLARI:kaldir']);
  });

  it('sınıflama listelerindeki her ad gerçek bir kanal', () => {
    const hepsi = new Set<string>(KANALLAR);
    expect([...ICERIK_OKUR, ...ISLETIM_SISTEMI, ...HESAP_DEGISTIRIR].filter((k) => !hepsi.has(k))).toEqual([]);
  });
});

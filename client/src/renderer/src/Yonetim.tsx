import { useCallback, useState, type FormEvent } from 'react';
import {
  kodGoster,
  MUDUR_UNVANI,
  SORUMLU_ADI,
  UNVANLAR,
  UYE_UNVANLARI,
  type Basvuru,
  type BasvuruBilgi,
  type Davet,
  type Unvan,
  type Uye,
  type YonetimOzeti,
} from '@sydv/shared';
import { api, hataMetni } from './api';
import { gunAyYaz } from './bicim';
import { Ikon } from './Ikon';
import { HataKutusu, Onay, PanelBasligi, Pencerecik, tamAd, useEsc, useGonderim } from './ortak';
import { PinPenceresi } from './Pin';
import { UnvanSecimi, vakifYazi } from './Uyelik';

type UyeUnvani = (typeof UYE_UNVANLARI)[number];
const gun = (z: string) => gunAyYaz(new Date(z));
/** Yönetim panelinin alt pencereleri; aynı anda yalnızca biri açık olabilir. */
type AltPencere =
  | { t: 'onayla' | 'reddet'; basvuru: Basvuru }
  | { t: 'duzelt' | 'cikar' | 'mudurYap' | 'mudurlukAl' | 'sorumluYap' | 'sorumlulukAl'; uye: Uye }
  | { t: 'kod'; kod: string; mudur: boolean };
const uyeUnvani = (u: string): UyeUnvani | '' => ((UYE_UNVANLARI as readonly string[]).includes(u) ? (u as UyeUnvani) : '');

/**
 * Vakıf yönetimi (müdür ve vakıf sorumlusu): üyelik başvuruları, davet kodları ve üyeler. Özet ana pencerede tutulur
 * (bekleyen başvuru sayısı orada da gösterilir); her işlemden sonra `yenile` ile tazelenir.
 * `vakifId` verilirse paneli Köprü yöneticisi kullanıyordur: işlemler o vakıf için yapılır, ayrıca müdür
 * belirleyebilir ve müdür daveti üretebilir (il merkezinde yalnızca genel yönetici ve kurucu, bkz. `mudur_atar`);
 * müdürü Köprü'de olmayan vakfa vakıf sorumlusu atar. Vakıf sorumluluğunu yönetici ya da vakfın müdürü (`benMudur`)
 * kaldırır; sorumlunun bilgisini düzeltmek ve onu çıkarmak yalnızca yöneticinindir (müdürle aynı derecededir).
 */
export function Yonetim({
  ozet,
  yenile,
  kapat,
  vakifId,
  benMudur = false,
}: {
  ozet: YonetimOzeti;
  yenile: () => Promise<void>;
  kapat: () => void;
  vakifId?: number;
  benMudur?: boolean;
}) {
  const yonetici = vakifId !== undefined;
  const mudurAtar = yonetici && ozet.mudur_atar;
  const mudurlu = ozet.uyeler.some((u) => u.mudur);
  const sorumluVar = ozet.uyeler.some((u) => u.sorumlu);
  /** Vakıf sorumlusu yalnızca müdürü Köprü'de olmayan vakfa atanır. */
  const sorumluAtar = yonetici && !mudurlu;
  const sorumlulukAlir = yonetici || benMudur;
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  /** Panelin üstünde açık olan tek alt pencere. */
  const [pencere, setPencere] = useState<AltPencere | null>(null);
  const pencereKapat = useCallback(() => setPencere(null), []);

  useEsc(kapat, !pencere);

  /** İşlemi yapar, özeti tazeler; hata olursa panelin üstünde gösterir. */
  const calistir = async (f: () => Promise<unknown>) => {
    setHata('');
    try {
      await f();
    } catch (e) {
      setHata(hataMetni(e));
    }
    await yenile().catch(() => {});
  };

  const kodUret = async (mudur = false) => {
    setBekle(true);
    await calistir(async () => setPencere({ t: 'kod', kod: await api.davetUret(vakifId, mudur), mudur }));
    setBekle(false);
  };

  return (
    <div className="perde alt" onClick={kapat}>
      <div className="panel yonetim" role="dialog" aria-label="Vakıf yönetimi" onClick={(e) => e.stopPropagation()}>
        <PanelBasligi ikon="bina" baslik="Vakıf yönetimi" altBaslik={vakifYazi(ozet.vakif)} kapat={kapat} />

        {hata && <HataKutusu metin={hata} />}

        <div className="yonetim-govde">
          <h4>
            Başvurular
            {ozet.basvurular.length > 0 && <span className="rozet">{ozet.basvurular.length}</span>}
          </h4>
          {ozet.basvurular.length === 0 && <p className="not">Bekleyen başvuru yok. Davet kodu olmadan başvuranlar burada görünür.</p>}
          {ozet.basvurular.map((b) => (
            <div key={b.id} className="basvuru-kart">
              <div className="satir-ad">
                {tamAd(b)}
                {b.unvan === MUDUR_UNVANI && (
                  <span className="etiket uyari" style={{ marginLeft: 8 }}>
                    Müdürlük başvurusu
                  </span>
                )}
              </div>
              <div className="alt-yazi" style={{ whiteSpace: 'normal' }}>
                {[
                  b.unvan,
                  b.cihaz_adi ? `${b.cihaz_adi} bilgisayarından` : b.mevcut?.vakif === ozet.vakif.ad ? 'ünvan değişikliği' : 'vakıf değişikliği',
                  gun(b.olusturma),
                ].join(' · ')}
              </div>
              {b.mevcut &&
                (b.cihaz_adi ? (
                  <div className="kutu uyari" style={{ alignItems: 'flex-start', lineHeight: 1.45 }}>
                    <Ikon ad="bilgi" boyut={16} />
                    <span>
                      Bu T.C. şu kişiye kayıtlı: <b>{tamAd(b.mevcut)}</b>, {b.mevcut.unvan} · {b.mevcut.vakif} SYDV. Onaylarsanız
                      başvuran kişi <b>o hesapla</b> devam eder; aynı kişi olduğundan emin olun.
                    </span>
                  </div>
                ) : (
                  <div className="alt-yazi" style={{ whiteSpace: 'normal' }}>
                    Şimdi: {b.mevcut.unvan} · {b.mevcut.vakif} SYDV
                  </div>
                ))}
              <div className="dugmeler">
                <button className="dugme ikincil kucuk" onClick={() => setPencere({ t: 'reddet', basvuru: b })}>
                  Reddet
                </button>
                <button className="dugme kucuk" onClick={() => setPencere({ t: 'onayla', basvuru: b })}>
                  İncele ve onayla
                </button>
              </div>
            </div>
          ))}

          <h4>Davet kodları</h4>
          <p className="not">Kodu verdiğiniz kişi onay beklemeden üye olur. Her kod bir kişi içindir ve 7 gün geçerlidir.</p>
          {ozet.davetler.map((d: Davet) => (
            <div key={d.id} className="satir davet-satir">
              <code>{d.ipucu}-••••</code>
              <span className="alt-yazi" style={{ flex: 1 }}>{`${d.mudur ? 'Müdür daveti · ' : ''}${gun(d.son)} gününe kadar`}</span>
              <button className="dugme ikincil kucuk" onClick={() => void calistir(() => api.davetIptal(d.id, vakifId))}>
                İptal et
              </button>
            </div>
          ))}
          <button className="dugme ikincil" disabled={bekle} onClick={() => void kodUret()}>
            <Ikon ad="arti" boyut={17} />
            Yeni davet kodu
          </button>
          {mudurAtar && (
            <button className="dugme ikincil" disabled={bekle} onClick={() => void kodUret(true)}>
              <Ikon ad="kalkan" boyut={17} />
              Müdür daveti üret
            </button>
          )}
          {yonetici && !mudurAtar && (
            <p className="not">Bu vakıf il merkezidir: müdürü ilin il sorumlusudur, bu yüzden müdürünü genel yönetici belirler.</p>
          )}

          <h4>
            Üyeler
            <span className="etiket">{ozet.uyeler.length}</span>
          </h4>
          {!mudurlu && yonetici && (
            <p className="not">
              Bu vakfın müdürü Köprü’de değil. Personelden birini <b>vakıf sorumlusu</b> yaparsanız başvuruları müdür gibi o onaylar,
              davet kodu üretir; kendi ünvanıyla görünür. Müdür katılınca birlikte yönetirler, müdür isterse sorumluluğu kaldırır.
            </p>
          )}
          {!mudurlu && !yonetici && <p className="not">Bu vakfın müdürü Köprü’de değil; başvuruları vakıf sorumlusu olarak onaylıyorsunuz.</p>}
          {mudurlu && benMudur && sorumluVar && (
            <p className="not">
              Vakıf sorumlusu, siz katılmadan önce Köprü yönetiminin atadığı personeldir; sizinle birlikte başvurulara bakar. İsterseniz
              sorumluluğunu kaldırabilirsiniz.
            </p>
          )}
          {ozet.uyeler.map((u) => (
            <div key={u.id} className="satir uye-satir uye-kisi">
              <div className="satir-orta">
                <div className="satir-ad">{tamAd(u)}</div>
                {/* Sorumlu kendi ünvanıyla görünür; rolü ünvanın önünde yazar (dar panelde düğmelere yer kalsın). */}
                <div className="alt-yazi">
                  {u.sorumlu && <span className="sorumlu-isaret">{SORUMLU_ADI}</span>}
                  {u.sorumlu && ' · '}
                  {u.unvan}
                </div>
              </div>
              <div className="uye-islemleri">
                {u.mudur ? (
                  <>
                    <span className="etiket">Müdür</span>
                    {mudurAtar && (
                      <button className="dugme ikincil kucuk" onClick={() => setPencere({ t: 'mudurlukAl', uye: u })}>
                        Müdürlüğü al
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {mudurAtar && (
                      <button className="dugme ikincil kucuk" onClick={() => setPencere({ t: 'mudurYap', uye: u })}>
                        Müdür yap
                      </button>
                    )}
                    {u.sorumlu
                      ? sorumlulukAlir && (
                          <button className="dugme ikincil kucuk" onClick={() => setPencere({ t: 'sorumlulukAl', uye: u })}>
                            Sorumluluğu kaldır
                          </button>
                        )
                      : sorumluAtar && (
                          <button className="dugme ikincil kucuk" onClick={() => setPencere({ t: 'sorumluYap', uye: u })}>
                            Sorumlu yap
                          </button>
                        )}
                    {/* Vakıf sorumlusu müdürle aynı derecededir: bilgisini düzeltmek ve onu çıkarmak yöneticinin işidir. */}
                    {(!u.sorumlu || yonetici) && (
                      <>
                        <button
                          className="ikon-dugme kucuk"
                          aria-label={`${tamAd(u)} bilgilerini düzelt`}
                          title="Bilgileri düzelt"
                          onClick={() => setPencere({ t: 'duzelt', uye: u })}
                        >
                          <Ikon ad="kalem" boyut={16} />
                        </button>
                        <button
                          className="ikon-dugme kucuk"
                          aria-label={`${tamAd(u)} vakıftan çıkar`}
                          title="Vakıftan çıkar"
                          onClick={() => setPencere({ t: 'cikar', uye: u })}
                        >
                          <Ikon ad="kullaniciSil" boyut={16} />
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Alt pencereler panele değil perdeye tıklama saymasın diye olay durdurulur. */}
      <div onClick={(e) => e.stopPropagation()}>
        {pencere?.t === 'onayla' && (
          <BilgiFormu
            baslik="Başvuruyu onayla"
            not={
              pencere.basvuru.unvan === MUDUR_UNVANI
                ? 'Onaylarsanız kişi bu vakfın müdürü olur: başvuruları onaylar, davet kodu üretir. Müdür olmayacaksa başka bir ünvan seçin.'
                : 'Ad, soyad ve ünvanı kontrol edin; gerekiyorsa düzeltin. Onayladığınızda kişi bu vakfın üyesi olarak herkese görünür.'
            }
            ilk={{ ad: pencere.basvuru.ad, soyad: pencere.basvuru.soyad, unvan: pencere.basvuru.unvan === MUDUR_UNVANI ? MUDUR_UNVANI : uyeUnvani(pencere.basvuru.unvan) }}
            secenekler={pencere.basvuru.unvan === MUDUR_UNVANI ? UNVANLAR : UYE_UNVANLARI}
            dugme="Onayla"
            kaydet={(bilgi) => api.basvuruOnayla(pencere.basvuru.id, bilgi, vakifId)}
            bitti={yenile}
            kapat={pencereKapat}
          />
        )}
        {pencere?.t === 'duzelt' && (
          <BilgiFormu
            baslik="Üye bilgilerini düzelt"
            ilk={{ ad: pencere.uye.ad, soyad: pencere.uye.soyad, unvan: uyeUnvani(pencere.uye.unvan) }}
            secenekler={UYE_UNVANLARI}
            dugme="Kaydet"
            kaydet={(bilgi) => api.uyeDuzelt(pencere.uye.id, { ...bilgi, unvan: bilgi.unvan as UyeUnvani }, vakifId)}
            bitti={yenile}
            kapat={pencereKapat}
          />
        )}
        {pencere?.t === 'kod' && <YeniKod kod={pencere.kod} mudur={pencere.mudur} kapat={pencereKapat} />}
        {pencere?.t === 'mudurlukAl' && (
          <UnvanFormu
            uye={pencere.uye}
            kaydet={(unvan) => api.mudurAyarla(vakifId!, pencere.uye.id, false, unvan)}
            bitti={yenile}
            kapat={pencereKapat}
          />
        )}
      </div>
      {pencere?.t === 'reddet' && (
        <Onay
          ikon="kullaniciSil"
          tehlike
          baslik="Başvuru reddedilsin mi?"
          onayMetni="Reddet"
          onayla={() => calistir(() => api.basvuruReddet(pencere.basvuru.id, vakifId))}
          kapat={pencereKapat}
        >
          <b>{tamAd(pencere.basvuru)}</b> bu vakfa katılamaz. İsterse yeniden başvurabilir.
        </Onay>
      )}
      {pencere?.t === 'cikar' && (
        <Onay
          ikon="kullaniciSil"
          tehlike
          baslik="Üye vakıftan çıkarılsın mı?"
          not="Vakıftan ayrılan ya da yanlışlıkla onaylanan kişiler için kullanın. Kişi yeniden ancak sizin onayınızla katılabilir."
          notUyari
          onayMetni="Çıkar"
          onayla={() => calistir(() => api.uyeCikar(pencere.uye.id, vakifId))}
          kapat={pencereKapat}
        >
          <b>{tamAd(pencere.uye)}</b> Köprü’de aranamaz, bütün bilgisayarlarındaki oturumu kapanır.
        </Onay>
      )}
      {pencere?.t === 'mudurYap' && (
        <Onay
          ikon="kalkan"
          baslik="Vakıf müdürü yapılsın mı?"
          not="Müdür bu vakfın başvurularını onaylar, davet kodu üretir ve üyeleri çıkarabilir."
          onayMetni="Müdür yap"
          onayla={() => calistir(() => api.mudurAyarla(vakifId!, pencere.uye.id, true))}
          kapat={pencereKapat}
        >
          <b>{tamAd(pencere.uye)}</b> {vakifYazi(ozet.vakif)} müdürü olur; ünvanı “Vakıf Müdürü” olarak görünür.
        </Onay>
      )}
      {(pencere?.t === 'sorumluYap' || pencere?.t === 'sorumlulukAl') && (
        <PinPenceresi
          baslik={pencere.t === 'sorumluYap' ? 'Vakıf sorumlusu yapmak için PIN' : 'Sorumluluğu kaldırmak için PIN'}
          ozet={
            <p className="not">
              {pencere.t === 'sorumluYap' ? (
                <>
                  <b>{tamAd(pencere.uye)}</b> müdür gelene kadar başvuruları onaylar, davet kodu üretir, personelin bilgisini düzeltir ve
                  çıkarabilir. Ünvanı değişmez. Müdür katılınca birlikte yönetirler.
                </>
              ) : (
                <>
                  <b>{tamAd(pencere.uye)}</b> vakfın üyesi olarak kalır ama artık başvuru onaylayamaz, davet kodu üretemez.
                </>
              )}
            </p>
          }
          islem={async (pin) => {
            const r = await api.sorumluAyarla(pencere.uye.id, pencere.t === 'sorumluYap', pin, vakifId);
            if (r.ok) await yenile().catch(() => {});
            return r;
          }}
          kapat={pencereKapat}
        />
      )}
    </div>
  );
}

/** Müdürlüğü alınan kişinin yeni ünvanı. */
function UnvanFormu({
  uye,
  kaydet,
  bitti,
  kapat,
}: {
  uye: Uye;
  kaydet: (u: UyeUnvani) => Promise<void>;
  bitti: () => Promise<void>;
  kapat: () => void;
}) {
  const [unvan, setUnvan] = useState<UyeUnvani | ''>('');
  const { bekle, hata, gonder } = useGonderim(kapat);
  async function formGonder(e: FormEvent) {
    e.preventDefault();
    if (!unvan) return;
    await gonder(() => kaydet(unvan));
    await bitti().catch(() => {});
  }
  return (
    <Pencerecik baslik="Müdürlüğü al" kapat={kapat}>
      <form onSubmit={formGonder} style={{ display: 'contents' }}>
        <p className="not">
          <b>{tamAd(uye)}</b> vakfın üyesi olarak kalır ama artık başvuru onaylayamaz, davet kodu üretemez. Yeni ünvanını seçin.
        </p>
        <label className="alan">
          Ünvan
          <UnvanSecimi deger={unvan} setDeger={setUnvan} secenekler={UYE_UNVANLARI} />
        </label>
        {hata && <HataKutusu metin={hata} />}
        <div className="dugmeler">
          <button type="button" className="dugme ikincil kucuk" onClick={kapat}>
            Vazgeç
          </button>
          <button type="submit" className="dugme kucuk" disabled={bekle || !unvan}>
            Müdürlüğü al
          </button>
        </div>
      </form>
    </Pencerecik>
  );
}

/** Ad, soyad ve ünvan formu: başvuru onayında ve üye düzeltmede. */
function BilgiFormu({
  baslik,
  not,
  ilk,
  secenekler,
  dugme,
  kaydet,
  bitti,
  kapat,
}: {
  baslik: string;
  not?: string;
  ilk: { ad: string; soyad: string; unvan: Unvan | '' };
  secenekler: readonly Unvan[];
  dugme: string;
  kaydet: (b: BasvuruBilgi) => Promise<void>;
  bitti: () => Promise<void>;
  kapat: () => void;
}) {
  const [ad, setAd] = useState(ilk.ad);
  const [soyad, setSoyad] = useState(ilk.soyad);
  const [unvan, setUnvan] = useState(ilk.unvan);
  const { bekle, hata, gonder } = useGonderim(kapat);

  async function formGonder(e: FormEvent) {
    e.preventDefault();
    if (!unvan) return;
    await gonder(() => kaydet({ ad: ad.trim(), soyad: soyad.trim(), unvan }));
    await bitti().catch(() => {});
  }

  return (
    <Pencerecik baslik={baslik} kapat={kapat}>
      <form onSubmit={formGonder} style={{ display: 'contents' }}>
        {not && <p className="not">{not}</p>}
        <div className="iki-alan">
          <label className="alan">
            Ad
            <input className="girdi" value={ad} onChange={(e) => setAd(e.target.value)} maxLength={100} required autoFocus />
          </label>
          <label className="alan">
            Soyad
            <input className="girdi" value={soyad} onChange={(e) => setSoyad(e.target.value)} maxLength={100} required />
          </label>
        </div>
        <label className="alan">
          Ünvan
          <UnvanSecimi deger={unvan} setDeger={setUnvan} secenekler={secenekler} />
        </label>
        {hata && <HataKutusu metin={hata} />}
        <div className="dugmeler">
          <button type="button" className="dugme ikincil kucuk" onClick={kapat}>
            Vazgeç
          </button>
          <button type="submit" className="dugme kucuk" disabled={bekle || !ad.trim() || !soyad.trim() || !unvan}>
            {dugme}
          </button>
        </div>
      </form>
    </Pencerecik>
  );
}

/** Üretilen kod yalnızca burada, bir kez gösterilir (sunucuda kendisi saklanmaz). */
function YeniKod({ kod, mudur, kapat }: { kod: string; mudur: boolean; kapat: () => void }) {
  const [kopyalandi, setKopyalandi] = useState(false);
  const yazi = kodGoster(kod);
  return (
    <Pencerecik baslik={mudur ? 'Müdür daveti' : 'Yeni davet kodu'} kapat={kapat}>
      <div className="davet-kodu" aria-label={`Davet kodu ${yazi}`}>
        {yazi}
      </div>
      <p className="not">
        {mudur
          ? 'Bu kodu vakfın müdürüne iletin: girişte ünvan olarak “Vakıf Müdürü” seçip bu kodu yazar.'
          : 'Bu kodu vakfa katılacak kişiye iletin.'}{' '}
        Kod <b>yalnızca şimdi</b> gösterilir; kaybolursa iptal edip yenisini üretebilirsiniz.
      </p>
      <div className="dugmeler">
        <button className="dugme ikincil kucuk" onClick={() => void navigator.clipboard.writeText(yazi).then(() => setKopyalandi(true))}>
          {kopyalandi ? 'Kopyalandı' : 'Kopyala'}
        </button>
        <button className="dugme kucuk" onClick={kapat} autoFocus>
          Tamam
        </button>
      </div>
    </Pencerecik>
  );
}

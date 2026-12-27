import { useEffect, useState } from 'react';
import {
  ANKET_SECENEK_UST,
  DUYURU_DOSYA_BOYUT,
  DUYURU_DOSYA_UST,
  DUYURU_UST,
  DUYURU_VARSAYILAN_GUN,
  DUYURU_ZAMANLAMA_EN_ERKEN_DK,
  DUYURU_ZAMANLAMA_GUN,
  MUDUR_UNVANI,
  UNVANLAR,
  type Duyuru,
  type DuyuruEk,
  type DuyuruHedefi,
  type Unvan,
  type VakifSecenegi,
} from '@sydv/shared';
import type { Ben, SecilenDosya } from '../../ortak';
import { api, hataMetni } from './api';
import { baslikliMetin, girdidenZaman, gunSonra, tarihGirdisi, zamanEtiketi } from './bicim';
import { DuyuruIcerik, DuyuruSatiri, illerYazi, MetinAlani, sayiYaz, SureSecici, sureGunu, UNVAN_KISA, type Sure } from './DuyuruParcalari';
import { Ikon, type IkonAdi } from './Ikon';
import { boyutYaz, HataKutusu, IlSecici, sydv } from './ortak';
import { VakifSecici } from './Uyelik';

/** Başlık kısa tutulur: listede tek satıra sığsın. */
export const DUYURU_BASLIK_UST = 120;

type Kime = 'herkes' | 'mudurler' | 'unvan' | 'vakif';
const KIME: [Kime, IkonAdi, string, string][] = [
  ['herkes', 'kisiler', 'Herkes', 'Bütün üyeler'],
  ['mudurler', 'kimlik', 'Yalnız müdürler', 'Vakıf müdürleri'],
  ['unvan', 'belge', 'Ünvan seç', 'Bir ya da birkaç ünvan'],
  ['vakif', 'bina', 'Tek bir vakıf', 'Bir vakfın üyeleri'],
];
type Adim = 'kime' | 'metin' | 'gonderim';
const ADIM_ADI: Record<Adim, string> = {
  kime: 'Kime',
  metin: 'Metin',
  gonderim: 'Gönderim',
};

/** Yazılan duyurunun taslağı. */
interface Taslak {
  adim: number;
  kime: Kime;
  /** "Ünvan seç"te seçilen ünvanlar. */
  unvanlar: Unvan[];
  vakif: VakifSecenegi | null;
  /** İllerle sınırla; kapalıysa yazanın bütün yetki alanı (bütün Türkiye ya da il sorumlusunun bütün illeri). */
  ilSecimi: boolean;
  iller: string[];
  baslik: string;
  metin: string;
  dosyalar: SecilenDosya[];
  /** Anket: null kapalı; açıkken en az iki dolu seçenek gerekir. */
  anket: { coklu: boolean; secenekler: string[] } | null;
  /** Zamanlanmış yayın: gün ve saat girdileri ("2026-12-18", "09:00"). */
  zamanla: boolean;
  yayinGunu: string;
  yayinSaati: string;
  sure: Sure;
  sabit: boolean;
  onay: boolean;
  onemli: boolean;
}
const BOS_TASLAK: Taslak = {
  adim: 0,
  kime: 'herkes',
  unvanlar: [],
  vakif: null,
  ilSecimi: false,
  iller: [],
  baslik: '',
  metin: '',
  dosyalar: [],
  anket: null,
  zamanla: false,
  yayinGunu: '',
  yayinSaati: '09:00',
  sure: { gun: DUYURU_VARSAYILAN_GUN },
  sabit: false,
  onay: false,
  onemli: false,
};
/**
 * Yarım kalan duyuru: yazma ekranından çıkınca, panel kapanınca ya da Köprü kilitlenince kaybolmaz, program kapanınca
 * gider. Sahibinin kimliğiyle tutulur: aynı programda başka hesapla girilirse gösterilmez.
 */
let taslakBellek: { sahip: number; t: Taslak } | null = null;
const taslakDolu = (t: Taslak) => !!(t.baslik.trim() || t.metin.trim() || t.dosyalar.length || t.anket);
/** Bu hesabın yarım kalmış, içi dolu bir taslağı var mı: listedeki düğme "Taslağa dön" olur. */
export const taslakVar = (benId: number) => taslakBellek?.sahip === benId && taslakDolu(taslakBellek.t);

/**
 * Yeni duyuru, adım adım: kime (yalnız yönetici; müdür kendi vakfına yazar), metin (başlık, metin, ekler, anket),
 * gönderim (ne zaman, ne kadar süre, seçenekler). Kaç kişiye gideceği baştan görünür; gönderilmeden önce alıcının
 * göreceği hâli önizlenir. Taslak ekrandan çıkınca saklanır.
 */
export function DuyuruYaz({
  ben,
  yenile,
  geri,
  kapat,
  yayinlandi,
}: {
  ben: Ben;
  yenile: () => Promise<unknown>;
  geri: () => void;
  kapat: () => void;
  yayinlandi: (bilgi: string) => void;
}) {
  // Duyuru yetkisi olan yönetici "Kime"yi seçer ve duyuruyu illere sınırlayabilir: bütün Türkiye yetkilisi vakıfların
  // illerinden, il sorumlusu kendi illerinden seçer. Müdür yalnızca kendi vakfına yazar.
  const yonetici = !!ben.yetki?.duyuru;
  const kendiIllerim = ben.yetki?.iller ?? null;
  const adimlar: Adim[] = yonetici ? ['kime', 'metin', 'gonderim'] : ['metin', 'gonderim'];
  const [t, setT] = useState<Taslak>(() => (taslakBellek?.sahip === ben.id ? taslakBellek.t : BOS_TASLAK));
  const degis = (p: Partial<Taslak>) => setT((x) => ({ ...x, ...p }));
  useEffect(() => {
    taslakBellek = t === BOS_TASLAK ? null : { sahip: ben.id, t };
    // Ekrandan çıkınca geri alınmaz: taslak bellekte durur, güncelleme onu silmesin (bkz. ortak.tsx → useTaslak).
    api.taslakBildir(taslakDolu(t));
  }, [t, ben.id]);
  const adimNo = Math.min(t.adim, adimlar.length - 1);
  const adim = adimlar[adimNo]!;
  const git = (n: number) => degis({ adim: n });

  // Seçilebilecek iller: il sorumlusunun kendi illeri; bütün Türkiye yetkilisi için vakıfların illeri (bir kez sorulur).
  const [turkiyeIlleri, setTurkiyeIlleri] = useState<string[]>([]);
  useEffect(() => {
    if (yonetici && !kendiIllerim) void api.duyuruIller().then(setTurkiyeIlleri, () => {});
  }, [yonetici, kendiIllerim]);
  const ilSecenekleri = kendiIllerim ?? turkiyeIlleri;
  const vakifSec = yonetici && t.kime === 'vakif';
  const ilSecilir = yonetici && !vakifSec && ilSecenekleri.length > 1;
  const tekIl = kendiIllerim?.length === 1 ? kendiIllerim[0]! : null;
  const seciliIller = t.iller.filter((il) => ilSecenekleri.includes(il));

  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  const [onizle, setOnizle] = useState(false);
  // Önizlemede denenen oy ve "Okudum": yalnızca ekranda, hiçbir yere gönderilmez.
  const [deneme, setDeneme] = useState<{ oyum: number[]; okundu: boolean }>({
    oyum: [],
    okundu: false,
  });

  const metin = baslikliMetin(t.baslik, t.metin);
  const secenekler = t.anket?.secenekler.map((s) => s.trim()).filter(Boolean) ?? [];

  // Zamanlanmış yayın: en erken birkaç dakika, en geç DUYURU_ZAMANLAMA_GUN gün sonrası. Süre yayın gününden sayılır.
  const simdi = Date.now();
  const yayinAni = t.zamanla ? girdidenZaman(t.yayinGunu, t.yayinSaati) : null;
  const yayinGecerli =
    yayinAni !== null && yayinAni >= simdi + DUYURU_ZAMANLAMA_EN_ERKEN_DK * 60_000 && yayinAni <= simdi + DUYURU_ZAMANLAMA_GUN * 86_400_000;
  const baz = yayinAni !== null && yayinGecerli ? new Date(yayinAni) : new Date(simdi);
  const gun = sureGunu(t.sure, baz);

  /** Duyurunun kime gideceği; seçim eksikse (vakıf, ünvan ya da il seçilmesi bekleniyor) null. */
  const hedefi = (): {
    hedef: DuyuruHedefi;
    ek: Pick<DuyuruEk, 'vakif_id' | 'unvanlar' | 'iller'>;
  } | null => {
    if (!yonetici) return { hedef: 'vakif', ek: {} };
    if (t.kime === 'vakif') return t.vakif ? { hedef: 'vakif', ek: { vakif_id: t.vakif.id } } : null;
    if (ilSecilir && t.ilSecimi && seciliIller.length === 0) return null;
    const iller = ilSecilir && t.ilSecimi ? seciliIller : undefined;
    if (t.kime === 'herkes') return { hedef: 'herkes', ek: { iller } };
    const unvanlar = t.kime === 'mudurler' ? [MUDUR_UNVANI] : t.unvanlar;
    return unvanlar.length ? { hedef: 'unvan', ek: { unvanlar, iller } } : null;
  };
  const hedef = hedefi();
  const tamam: Record<Adim, boolean> = {
    kime: !!hedef,
    metin: !!metin && metin.length <= DUYURU_UST && !(t.anket && secenekler.length < 2),
    gonderim: gun !== null && (!t.zamanla || yayinGecerli),
  };
  const hazir = adimlar.every((a) => tamam[a]);

  // Kaç kişiye gideceği: seçim durulduktan kısa süre sonra sorulur; eski yanıt yenisinin üstüne yazılmaz.
  const hedefAnahtari = JSON.stringify(hedef);
  const [kisiSayisi, setKisiSayisi] = useState<number | null>(null);
  useEffect(() => {
    setKisiSayisi(null);
    const h = JSON.parse(hedefAnahtari) as ReturnType<typeof hedefi>;
    if (!h) return;
    let gecerli = true;
    const z = setTimeout(() => {
      api.duyuruKitle(h.hedef, h.ek).then(
        (n) => gecerli && setKisiSayisi(n),
        () => {},
      );
    }, 300);
    return () => {
      gecerli = false;
      clearTimeout(z);
    };
  }, [hedefAnahtari]);

  /** Kime gideceğinin kısa yazısı: "Herkes · Kocaeli, Sakarya", "DERİNCE SYDV". */
  const kimeOzeti = !yonetici
    ? sydv(ben.vakif.ad)
    : t.kime === 'vakif'
      ? t.vakif
        ? sydv(t.vakif.ad)
        : 'Vakıf seçilmedi'
      : [
          t.kime === 'herkes'
            ? 'Herkes'
            : t.kime === 'mudurler'
              ? 'Vakıf müdürleri'
              : t.unvanlar.map((u) => UNVAN_KISA[u]).join(', ') || 'Ünvan seçilmedi',
          ilSecilir && t.ilSecimi ? illerYazi(seciliIller) || 'İl seçilmedi' : tekIl ? tekIl : kendiIllerim ? 'Bütün illeriniz' : 'Bütün Türkiye',
        ].join(' · ');
  const kisiYazi = kisiSayisi === null ? '' : kisiSayisi === 0 ? 'Bu seçimde kimse yok' : `${sayiYaz(kisiSayisi)} kişiye`;

  // Esc: önizleme kapanır, değilse bir önceki adıma, ilk adımda listeye dönülür (taslak saklanır).
  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (onizle) setOnizle(false);
      else if (adimNo > 0) degis({ adim: adimNo - 1 });
      else geri();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [onizle, adimNo, geri]);

  /** Taslağın alıcıdaki görünümü: yayınlanacak duyuruyla aynı, alıcının gözünden (okunmamış, oy verilmemiş). */
  const taslak = (): Duyuru => {
    const h = hedef?.hedef ?? 'vakif';
    return {
      id: 0,
      hedef: h,
      hedef_vakif: h === 'vakif' ? (yonetici ? (t.vakif?.ad ?? '…') : ben.vakif.ad) : null,
      hedef_unvanlar: h === 'unvan' ? (hedef?.ek.unvanlar ?? null) : null,
      hedef_iller: h === 'vakif' ? null : (hedef?.ek.iller ?? kendiIllerim),
      metin,
      zaman: new Date(baz).toISOString(),
      duzenlendi: null,
      yazan: {
        id: ben.id,
        ad: ben.ad,
        soyad: ben.soyad,
        unvan: ben.unvan,
        vakif: ben.vakif.ad,
      },
      benim: false,
      okundu: deneme.okundu,
      dosyalar: t.dosyalar.map((f) => ({
        id: f.yol,
        ad: f.ad,
        boyut: f.boyut,
      })),
      sabit: t.sabit,
      bitis: gunSonra(baz, (gun ?? DUYURU_VARSAYILAN_GUN) + 1).toISOString(),
      onay: t.onay,
      onemli: t.onemli,
      yonetir: false,
      anket: t.anket && {
        coklu: t.anket.coklu,
        secenekler: secenekler.map((m, i) => ({
          id: i + 1,
          metin: m,
          oy: deneme.oyum.length ? (deneme.oyum.includes(i + 1) ? 1 : 0) : null,
        })),
        oyum: deneme.oyum,
        katilan: deneme.oyum.length ? 1 : null,
      },
      okuyan: null,
      hedef_sayisi: null,
      yayin: null,
      hatirlatildi: null,
    };
  };

  async function dosyaEkle() {
    setHata('');
    try {
      const yeni = await api.duyuruDosyaSec();
      setT((x) => ({
        ...x,
        dosyalar: [...x.dosyalar, ...yeni.filter((y) => !x.dosyalar.some((v) => v.yol === y.yol))].slice(0, DUYURU_DOSYA_UST),
      }));
    } catch (e) {
      setHata(hataMetni(e));
    }
  }

  async function yayinla() {
    if (!hedef || gun === null || !hazir) return;
    setBekle(true);
    setHata('');
    const ek: DuyuruEk = {
      ...hedef.ek,
      sabit: t.sabit || undefined,
      onay: t.onay || undefined,
      onemli: t.onemli || undefined,
      bitis_gun: gun,
      anket: t.anket ? { coklu: t.anket.coklu, secenekler } : undefined,
      yayin: yayinAni !== null ? new Date(yayinAni).toISOString() : undefined,
    };
    try {
      await api.duyuruYaz(
        hedef.hedef,
        metin,
        ek,
        t.dosyalar.map((f) => f.yol),
      );
      taslakBellek = null;
      api.taslakBildir(false);
      await yenile().catch(() => {});
      yayinlandi(yayinAni !== null ? `Duyuru zamanlandı: ${zamanEtiketi(new Date(yayinAni), new Date())}.` : 'Duyuru yayınlandı.');
    } catch (e) {
      setHata(hataMetni(e));
      setBekle(false);
    }
  }

  const ustCubuk = (
    <div className="duyuru-ust-cubuk">
      <button className="duyuru-geri" onClick={onizle ? () => setOnizle(false) : geri} title={onizle ? undefined : 'Taslak, Köprü kapanana kadar saklanır'}>
        <Ikon ad="geri" boyut={18} />
        {onizle ? 'Düzenlemeye dön' : 'Duyurular'}
      </button>
      <button className="ikon-dugme kucuk dolgu" aria-label="Kapat" title="Kapat (taslak, Köprü kapanana kadar saklanır)" onClick={kapat}>
        <Ikon ad="kapat" boyut={16} />
      </button>
    </div>
  );

  if (onizle) {
    const d = taslak();
    return (
      <div className="duyuru-ekran">
        {ustCubuk}
        <div className="duyuru-ekran-govde">
          <p className="kutu bilgi">Önizleme: alıcılar duyuruyu böyle görecek. Henüz gönderilmedi; buradaki oy ve “Okudum” yalnızca denemedir.</p>
          <h4>Listede</h4>
          <DuyuruSatiri d={d} ac={() => {}} />
          <h4>Açınca</h4>
          <DuyuruIcerik d={d} dosyaKaydet={() => {}} oyla={(oyum) => setDeneme((x) => ({ ...x, oyum }))} />
        </div>
        {d.onay && !d.okundu && (
          <div className="duyuru-ekran-alt">
            <span>{`${ben.ad} ${ben.soyad} okuduğunuzu onaylamanızı istiyor.`}</span>
            <button className="dugme" onClick={() => setDeneme((x) => ({ ...x, okundu: true }))}>
              Okudum
            </button>
          </div>
        )}
      </div>
    );
  }

  const kitle = (
    <div className="duyuru-kitle" aria-live="polite">
      <span className="duyuru-kitle-sayi">{kisiSayisi === null ? '…' : sayiYaz(kisiSayisi)}</span>
      <span className="satir-orta">
        <b>{kisiSayisi === 0 ? 'Bu seçimde kimse yok' : 'kişiye gider'}</b>
        <span className="satir-bilgi">{kimeOzeti}</span>
      </span>
    </div>
  );

  return (
    <div className="duyuru-ekran">
      {ustCubuk}
      <div className="duyuru-yaz-baslik">
        <h2>Yeni duyuru</h2>
        <span className="alt-yazi">{taslakDolu(t) ? 'Taslak, Köprü kapanana kadar saklanır' : yonetici ? '' : `Vakfınıza: ${sydv(ben.vakif.ad)}`}</span>
      </div>
      <ol className="yaz-adimlari">
        {adimlar.map((a, i) => (
          <li key={a} className={i < adimNo ? 'bitti' : i === adimNo ? 'simdi' : ''} aria-current={i === adimNo ? 'step' : undefined}>
            <button type="button" disabled={i >= adimNo} onClick={() => git(i)}>
              <span className="adim-no">{i < adimNo ? <Ikon ad="onay" boyut={13} /> : i + 1}</span>
              {ADIM_ADI[a]}
            </button>
          </li>
        ))}
      </ol>

      <div className="duyuru-ekran-govde duyuru-yaz-govde">
        {adim === 'kime' && (
          <>
            <h4>Kime</h4>
            <div className="secim-kartlari" role="radiogroup" aria-label="Kime">
              {KIME.map(([k, ikon, ad, alt]) => (
                <button key={k} type="button" role="radio" className="secim-karti" aria-checked={t.kime === k} onClick={() => degis({ kime: k })}>
                  <Ikon ad={ikon} boyut={18} />
                  <b>{ad}</b>
                  <small>{alt}</small>
                </button>
              ))}
            </div>
            {t.kime === 'unvan' && (
              <div className="duyuru-kime" role="group" aria-label="Ünvanlar">
                {UNVANLAR.map((u) => (
                  <button
                    type="button"
                    key={u}
                    className="kime-cip"
                    title={u}
                    aria-pressed={t.unvanlar.includes(u)}
                    onClick={() =>
                      degis({
                        unvanlar: t.unvanlar.includes(u) ? t.unvanlar.filter((v) => v !== u) : [...t.unvanlar, u],
                      })
                    }
                  >
                    {UNVAN_KISA[u]}
                  </button>
                ))}
              </div>
            )}
            {vakifSec && <VakifSecici secili={t.vakif} setSecili={(vakif) => degis({ vakif })} />}
            {ilSecilir && (
              <>
                <h4>Nerede</h4>
                <div className="bolumlu" role="radiogroup" aria-label="Nerede">
                  <button type="button" role="radio" aria-checked={!t.ilSecimi} onClick={() => degis({ ilSecimi: false })}>
                    {kendiIllerim ? 'Bütün illerim' : 'Bütün Türkiye'}
                  </button>
                  <button type="button" role="radio" aria-checked={t.ilSecimi} onClick={() => degis({ ilSecimi: true })}>
                    Seçtiğim iller
                  </button>
                </div>
                {t.ilSecimi && <IlSecici iller={ilSecenekleri} secili={seciliIller} setSecili={(iller) => degis({ iller })} />}
              </>
            )}
            {tekIl && !vakifSec && <p className="not">{`Duyuru yalnızca ${tekIl} ilindekilere gider.`}</p>}
            {kitle}
          </>
        )}

        {adim === 'metin' && (
          <>
            <label className="alan-etiketi" htmlFor="duyuru-baslik">
              Başlık <small>isteğe bağlı</small>
            </label>
            <input
              id="duyuru-baslik"
              className="girdi"
              maxLength={DUYURU_BASLIK_UST}
              placeholder="Kısa ve açık bir başlık"
              value={t.baslik}
              onChange={(e) => degis({ baslik: e.target.value })}
            />
            <label className="alan-etiketi" htmlFor="duyuru-metin">
              {t.anket ? 'Anket sorusu' : 'Metin'}
            </label>
            <MetinAlani
              id="duyuru-metin"
              deger={t.metin}
              setDeger={(m) => degis({ metin: m })}
              yerTutucu={t.anket ? 'Anket sorusu' : 'Duyuru metni'}
              satir={7}
              uzunluk={metin.length}
            />
            <p className="not">Duyurular şifreli değildir. Vatandaşlara ait kişisel veri yazmayın, ek olarak da göndermeyin.</p>

            <h4>Ekler</h4>
            {t.dosyalar.map((f) => (
              <div key={f.yol} className="duyuru-dosya">
                <span className="duyuru-dosya-tur">
                  <Ikon ad="belge" boyut={18} />
                </span>
                <span className="satir-orta">
                  <span className="duyuru-dosya-ad">{f.ad}</span>
                  <span className="satir-bilgi">{boyutYaz(f.boyut)}</span>
                </span>
                <button
                  className="ikon-dugme kucuk"
                  aria-label={`${f.ad} ekini çıkar`}
                  onClick={() =>
                    degis({
                      dosyalar: t.dosyalar.filter((x) => x.yol !== f.yol),
                    })
                  }
                >
                  <Ikon ad="kapat" boyut={14} />
                </button>
              </div>
            ))}
            {t.dosyalar.length < DUYURU_DOSYA_UST && (
              <button type="button" className="dosya-ekle" onClick={() => void dosyaEkle()}>
                <Ikon ad="atac" boyut={18} />
                <span>
                  <b>Dosya ekle</b>
                  <small>{`En çok ${DUYURU_DOSYA_UST} dosya, her biri en çok ${boyutYaz(DUYURU_DOSYA_BOYUT)}`}</small>
                </span>
              </button>
            )}
            {t.dosyalar.length > 0 && <span className="alt-yazi sarili">Ekler şifresiz saklanır; kişisel veri içeren belge eklemeyin.</span>}

            <div className="duyuru-secenekler">
              <Anahtar
                ikon="anket"
                ad="Anket ekle"
                aciklama="Okuyanlar seçeneklerden birini (ya da birkaçını) seçer"
                acik={!!t.anket}
                degis={(a) =>
                  degis({
                    anket: a ? { coklu: false, secenekler: ['', ''] } : null,
                  })
                }
              />
            </div>
            {t.anket && (
              <div className="anket-yaz">
                {t.anket.secenekler.map((s, i) => (
                  <input
                    key={i}
                    className="girdi"
                    maxLength={100}
                    placeholder={`${i + 1}. seçenek`}
                    aria-label={`${i + 1}. seçenek`}
                    value={s}
                    onChange={(e) =>
                      degis({
                        anket: {
                          ...t.anket!,
                          secenekler: t.anket!.secenekler.map((x, j) => (j === i ? e.target.value : x)),
                        },
                      })
                    }
                  />
                ))}
                <div className="anket-yaz-alt">
                  <label className="secim">
                    <input
                      type="checkbox"
                      checked={t.anket.coklu}
                      onChange={(e) =>
                        degis({
                          anket: { ...t.anket!, coklu: e.target.checked },
                        })
                      }
                    />
                    Birden çok seçilebilir
                  </label>
                  {t.anket.secenekler.length < ANKET_SECENEK_UST && (
                    <button
                      type="button"
                      className="baglanti-dugme"
                      onClick={() =>
                        degis({
                          anket: {
                            ...t.anket!,
                            secenekler: [...t.anket!.secenekler, ''],
                          },
                        })
                      }
                    >
                      Seçenek ekle
                    </button>
                  )}
                </div>
                <span className="alt-yazi sarili">Oylar gizlidir: kimin neyi seçtiği görünmez, yalnızca sayılar.</span>
              </div>
            )}
          </>
        )}

        {adim === 'gonderim' && (
          <>
            <h4>Ne zaman</h4>
            <div className="bolumlu" role="radiogroup" aria-label="Ne zaman">
              <button type="button" role="radio" aria-checked={!t.zamanla} onClick={() => degis({ zamanla: false })}>
                Hemen
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={t.zamanla}
                onClick={() => {
                  // İlk seçişte yarın sabah dokuz önerilir.
                  const yarin = gunSonra(new Date(), 1);
                  degis({
                    zamanla: true,
                    yayinGunu: t.yayinGunu || tarihGirdisi(yarin),
                  });
                }}
              >
                Zamanla
              </button>
            </div>
            {t.zamanla && (
              <>
                <div className="duyuru-zaman">
                  <label>
                    <span>Gün</span>
                    <input
                      type="date"
                      className="girdi"
                      value={t.yayinGunu}
                      min={tarihGirdisi(new Date(simdi))}
                      max={tarihGirdisi(new Date(simdi + DUYURU_ZAMANLAMA_GUN * 86_400_000))}
                      onChange={(e) => degis({ yayinGunu: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>Saat</span>
                    <input type="time" className="girdi" value={t.yayinSaati} onChange={(e) => degis({ yayinSaati: e.target.value })} />
                  </label>
                </div>
                <span className={`alt-yazi sarili ${yayinGecerli ? '' : 'uyari-yazi'}`}>
                  {yayinGecerli
                    ? 'Duyuru o zamana dek yalnızca “Gönderdiklerim”de durur; zamanı gelince alıcılara bildirilir.'
                    : `En erken ${DUYURU_ZAMANLAMA_EN_ERKEN_DK} dakika, en geç ${DUYURU_ZAMANLAMA_GUN} gün sonrasını seçin.`}
                </span>
              </>
            )}

            <h4>Ne kadar süre</h4>
            <SureSecici sure={t.sure} setSure={(sure) => degis({ sure })} baz={baz} />

            <h4>Seçenekler</h4>
            <div className="duyuru-secenekler">
              <Anahtar
                ikon="onay"
                ad="Okudum onayı iste"
                aciklama="Okuyan “Okudum”a basar; kimin onayladığını görürsünüz"
                acik={t.onay}
                degis={(onay) => degis({ onay })}
              />
              <Anahtar
                ikon="raptiye"
                ad="Listenin başına sabitle"
                aciklama="Süresi boyunca en üstte durur"
                acik={t.sabit}
                degis={(sabit) => degis({ sabit })}
              />
              <Anahtar
                ikon="uyari"
                ad="“Önemli” olarak işaretle"
                aciklama="Listede ve bildirimde öne çıkar"
                acik={t.onemli}
                degis={(onemli) => degis({ onemli })}
              />
            </div>

            <div className="duyuru-kitle">
              <span className="satir-orta">
                <b>{kisiSayisi === null ? '…' : kisiSayisi === 0 ? kisiYazi : `${kisiYazi} ${t.zamanla ? 'zamanında' : 'hemen'} gider`}</b>
                <span className="satir-bilgi">
                  {[kimeOzeti, t.zamanla && yayinGecerli ? `Yayın: ${zamanEtiketi(new Date(yayinAni!), new Date())}` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <button
                className="dugme kucuk ikincil"
                disabled={!metin}
                title="Alıcıların göreceği hâli, göndermeden gösterir"
                onClick={() => (setDeneme({ oyum: [], okundu: false }), setOnizle(true))}
              >
                Önizle
              </button>
            </div>
          </>
        )}
        {hata && <HataKutusu metin={hata} />}
      </div>

      <div className="duyuru-ekran-alt yaz">
        {adimNo > 0 && (
          <button className="dugme ikincil" onClick={() => git(adimNo - 1)}>
            Geri
          </button>
        )}
        {adim !== 'gonderim' ? (
          <button className="dugme" disabled={!tamam[adim]} onClick={() => git(adimNo + 1)}>
            {`İleri: ${ADIM_ADI[adimlar[adimNo + 1]!]}`}
          </button>
        ) : (
          <button className="dugme" disabled={bekle || !hazir} onClick={() => void yayinla()}>
            {bekle ? 'Gönderiliyor' : t.zamanla ? 'Zamanla' : 'Duyur'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Açılıp kapanan seçenek satırı (ayarlardaki anahtarla aynı görünüm). */
function Anahtar({ ikon, ad, aciklama, acik, degis }: { ikon: IkonAdi; ad: string; aciklama: string; acik: boolean; degis: (a: boolean) => void }) {
  return (
    <button type="button" className="ayar-satir" role="switch" aria-checked={acik} onClick={() => degis(!acik)}>
      <Ikon ad={ikon} boyut={19} />
      <span className="ayar-metin">
        <span>{ad}</span>
        <small>{aciklama}</small>
      </span>
      <span className={`anahtar ${acik ? 'acik' : ''}`} aria-hidden="true" />
    </button>
  );
}

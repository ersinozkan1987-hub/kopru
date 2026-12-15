import { createElement, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ANKET_SECENEK_UST,
  DUYURU_DOSYA_UST,
  DUYURU_UST,
  UNVANLAR,
  type Duyuru,
  type DuyuruEk,
  type DuyuruOkuma,
  type Unvan,
  type VakifSecenegi,
} from '@sydv/shared';
import type { Ben, SecilenDosya } from '../../ortak';
import { api, hataMetni } from './api';
import { bicimle, gunAyYaz, kalinYap, listeYap, type Parca } from './bicim';
import { Ikon } from './Ikon';
import { boyutYaz, Onay, Pencerecik, zamanKisa, PanelBasligi, HataKutusu, tamAd, sydv } from './ortak';
import { VakifSecici } from './Uyelik';

/** Yöneticinin "Kime" seçenekleri: herkes ve bir vakıf tek başına; ünvanlar birlikte seçilebilir. */
const UNVAN_KISA: Record<Unvan, string> = {
  'Vakıf Müdürü': 'Müdürler',
  'Sosyal Yardım ve İnceleme Görevlisi': 'İnceleme',
  'Büro Görevlisi': 'Büro',
  'Yardımcı Hizmet Görevlisi': 'Yardımcı hizmet',
  'Geçici Personel': 'Geçici',
  'FRIT Personeli': 'FRIT',
};
type Kime = 'herkes' | 'vakif' | Unvan[];

/** Duyurunun kendiliğinden kalkacağı süre seçenekleri (gün); 0: süresiz. */
const SURELER: [number, string][] = [
  [0, 'Süresiz'],
  [1, '1 gün'],
  [7, '1 hafta'],
  [30, '1 ay'],
];

const hedefYazi = (d: Duyuru) =>
  d.hedef === 'vakif'
    ? `${d.hedef_vakif ?? ''} SYDV`
    : d.hedef === 'mudurler'
      ? 'Vakıf müdürleri'
      : d.hedef === 'unvan'
        ? (d.hedef_unvanlar ?? []).map((u) => UNVAN_KISA[u as Unvan] ?? u).join(', ')
        : 'Herkes';

const tarih = (z: string) => gunAyYaz(new Date(z));

/**
 * Duyurular: Köprü yönetimi herkese, seçtiği ünvanlara ya da seçtiği vakfa, müdür kendi vakfına yazar; diğerleri yalnızca okur.
 * Duyuruya dosya ve anket eklenebilir, sabitlenebilir, süre verilebilir, "okudum" onayı istenebilir.
 * Panel açılınca gelen duyurular okundu sayılır (onay istenenler hariç). Yazan kişi kimin okuduğunu görür.
 */
export function Duyurular({ ben, liste, yenile, kapat }: { ben: Ben; liste: Duyuru[]; yenile: () => Promise<unknown>; kapat: () => void }) {
  const [hata, setHata] = useState('');
  const [silinecek, setSilinecek] = useState<Duyuru | null>(null);
  const [okumasi, setOkumasi] = useState<Duyuru | null>(null);
  const silKapat = useCallback(() => setSilinecek(null), []);
  const okumaKapat = useCallback(() => setOkumasi(null), []);
  // Yazan kişi kendi duyurusunun metnini kartın içinde düzeltir.
  const [duzenlenen, setDuzenlenen] = useState<{ id: number; metin: string } | null>(null);
  const calistir = (p: Promise<unknown>) => (setHata(''), p.then(yenile).catch((e) => setHata(hataMetni(e))));

  // Liste panel açılınca alınır: panel kapalıyken gelen değişiklikler yalnızca okunmamış sayısına yansır, okuyan sayıları
  // da yazana ayrıca bildirilmez. Eldeki (eski olabilecek) liste o ana dek gösterilir; "duyuru yok" yazısı yanıtı bekler.
  const [tazelendi, setTazelendi] = useState(false);
  useEffect(() => {
    void yenile()
      .catch(() => {})
      .finally(() => setTazelendi(true));
  }, [yenile]);

  // Açıkken gelen duyurular da okundu sayılır; "okudum" onayı istenenlere kişi kendisi basar.
  const okunmamis = liste.some((d) => !d.okundu && !d.onay);
  useEffect(() => {
    if (okunmamis) void api.duyuruOkundu().catch(() => {});
  }, [okunmamis]);

  const pencereAcik = !!silinecek || !!okumasi;
  useEffect(() => {
    const tus = (e: KeyboardEvent) => e.key === 'Escape' && !pencereAcik && (duzenlenen ? setDuzenlenen(null) : kapat());
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [kapat, pencereAcik, duzenlenen]);

  return (
    <div className="perde alt" onClick={kapat}>
      <div className="panel yonetim" role="dialog" aria-label="Duyurular" onClick={(e) => e.stopPropagation()}>
        <PanelBasligi ikon="duyuru" baslik="Duyurular" altBaslik="Yönetimden ve müdürünüzden" kapat={kapat} />

        <div className="yonetim-govde">
          {(ben.yetki?.duyuru || ben.mudur) && <DuyuruYaz ben={ben} yenile={yenile} />}
          {hata && <HataKutusu metin={hata} />}

          {liste.length === 0 && tazelendi && <p className="not">Henüz duyuru yok.</p>}
          {liste.map((d) => (
            <DuyuruKarti
              key={d.id}
              d={d}
              dosyaKaydet={(f) => void calistir(api.duyuruDosyaKaydet(f.id, f.ad))}
              oyla={(sec) => void calistir(api.duyuruOy(d.id, sec))}
              okudum={() => void calistir(api.duyuruOkudum(d.id))}
              govde={
                duzenlenen?.id === d.id && (
                  <div className="duyuru-yaz ic">
                    <MetinAlani deger={duzenlenen.metin} setDeger={(metin) => setDuzenlenen({ id: d.id, metin })} yerTutucu="Duyuru metni" satir={7} />
                    {d.onay && <span className="alt-yazi">Metin değişince verilmiş “Okudum” onayları sıfırlanır; herkes yeniden onaylar.</span>}
                    <div className="duyuru-yaz-alt">
                      <span className="alt-yazi" />
                      <button className="dugme kucuk ikincil" onClick={() => setDuzenlenen(null)}>
                        Vazgeç
                      </button>
                      <button
                        className="dugme kucuk"
                        disabled={!duzenlenen.metin.trim()}
                        onClick={() => void calistir(api.duyuruDuzenle(d.id, duzenlenen.metin).then(() => setDuzenlenen(null)))}
                      >
                        Kaydet
                      </button>
                    </div>
                  </div>
                )
              }
            >
              {d.yonetir && (
                <div className="duyuru-alt">
                  <button className="baglanti-dugme" title="Kim okudu, kim okumadı" onClick={() => setOkumasi(d)}>
                    {`${d.okuyan} / ${d.hedef_sayisi} kişi okudu`}
                  </button>
                  <span className="duyuru-islem">
                    {d.benim && (
                      <button className="baglanti-dugme" onClick={() => setDuzenlenen({ id: d.id, metin: d.metin })}>
                        Düzenle
                      </button>
                    )}
                    <button className="baglanti-dugme" onClick={() => void calistir(api.duyuruSabitle(d.id, !d.sabit))}>
                      {d.sabit ? 'Sabiti kaldır' : 'Sabitle'}
                    </button>
                    <button className="ikon-dugme kucuk" aria-label="Duyuruyu kaldır" title="Duyuruyu kaldır" onClick={() => setSilinecek(d)}>
                      <Ikon ad="cop" boyut={15} />
                    </button>
                  </span>
                </div>
              )}
            </DuyuruKarti>
          ))}
          <p className="not">Duyurular ve ekleri, mesajlardan farklı olarak uçtan uca şifreli değildir; Köprü sunucusunda saklanır.</p>
        </div>
      </div>
      {okumasi && <OkumaListesi d={okumasi} kapat={okumaKapat} />}
      {silinecek && (
        <Onay
          ikon="cop"
          tehlike
          baslik="Duyuru kaldırılsın mı?"
          onayMetni="Kaldır"
          onayla={() => api.duyuruSil(silinecek.id).then(yenile, (e) => setHata(hataMetni(e)))}
          kapat={silKapat}
        >
          Duyuru, ekleri ve anket sonuçlarıyla birlikte herkesin listesinden kalkar. Geri alınamaz.
        </Onay>
      )}
    </div>
  );
}

/**
 * Tek duyurunun kartı; listede ve yazarken önizlemede ortaktır. `govde` verilirse metnin yerine çizilir (düzenleme);
 * `children` kartın altına eklenir (yönetim satırı).
 */
function DuyuruKarti({
  d,
  dosyaKaydet,
  oyla,
  okudum,
  govde,
  children,
}: {
  d: Duyuru;
  dosyaKaydet: (f: Duyuru['dosyalar'][number]) => void;
  oyla: (secenekler: number[]) => void;
  okudum: () => void;
  govde?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={`duyuru-kart ${d.okundu ? '' : 'yeni'}`}>
      <div className="duyuru-ust">
        <b>{d.benim ? 'Siz' : tamAd(d.yazan)}</b>
        <span className="etiket">{[hedefYazi(d), d.hedef_iller?.join(', ')].filter(Boolean).join(' · ')}</span>
        {d.sabit && <span className="etiket uyari">Sabit</span>}
        <span className="satir-zaman">{zamanKisa(d.zaman)}</span>
      </div>
      {!d.benim && <div className="satir-bilgi">{`${d.yazan.unvan} · ${sydv(d.yazan.vakif)}`}</div>}
      {govde || <BicimliMetin metin={d.metin} />}

      {d.dosyalar.map((f) => (
        <button key={f.id} className="duyuru-dosya" title="Kaydet" onClick={() => dosyaKaydet(f)}>
          <Ikon ad="atac" boyut={15} />
          <span className="duyuru-dosya-ad">{f.ad}</span>
          <span className="sayi">{boyutYaz(f.boyut)}</span>
          <Ikon ad="indir" boyut={15} />
        </button>
      ))}

      {d.anket && <Anket d={d} oyla={oyla} />}

      {d.onay && !d.benim && (
        <div className="duyuru-alt">
          {d.okundu ? (
            <span>Okudum olarak işaretlediniz</span>
          ) : (
            <>
              <span>Okuduğunuzu onaylamanız isteniyor</span>
              <button className="dugme kucuk" onClick={okudum}>
                Okudum
              </button>
            </>
          )}
        </div>
      )}
      {(d.bitis || d.duzenlendi) && (
        <div className="satir-bilgi">
          {[d.duzenlendi && `Düzenlendi: ${zamanKisa(d.duzenlendi)}`, d.bitis && `${tarih(d.bitis)} günü kendiliğinden kalkar`].filter(Boolean).join(' · ')}
        </div>
      )}
      {children}
    </div>
  );
}

/** Duyuru metnini sade biçimiyle çizer: kalın, listeler ve tarayıcıda açılan bağlantılar. HTML'e çevrilmez. */
function BicimliMetin({ metin }: { metin: string }) {
  const parca = (p: Parca, i: number) => {
    const ic = p.bag ? (
      <a
        href={p.m}
        title="Tarayıcıda aç"
        onClick={(e) => {
          e.preventDefault();
          void api.baglantiAc(p.m).catch(() => {});
        }}
      >
        {p.m}
      </a>
    ) : (
      p.m
    );
    return p.kalin ? <b key={i}>{ic}</b> : <span key={i}>{ic}</span>;
  };
  return (
    <div className="duyuru-metin">
      {bicimle(metin).map((b, i) =>
        b.t === 'p' ? (
          <p key={i}>
            {b.satirlar.map((s, j) => (
              <span key={j}>
                {s.map(parca)}
                {j < b.satirlar.length - 1 && '\n'}
              </span>
            ))}
          </p>
        ) : (
          createElement(
            b.t,
            { key: i },
            b.maddeler.map((m, j) => <li key={j}>{m.map(parca)}</li>),
          )
        ),
      )}
    </div>
  );
}

/** Metin kutusu ve biçim düğmeleri: kalın (Ctrl+B) ve madde listesi. Yeni duyuruda ve düzenlemede ortak. */
function MetinAlani({ deger, setDeger, yerTutucu, satir = 3 }: { deger: string; setDeger: (m: string) => void; yerTutucu: string; satir?: number }) {
  const alan = useRef<HTMLTextAreaElement>(null);
  const uygula = (f: typeof kalinYap) => {
    const a = alan.current;
    if (!a) return;
    const y = f(deger, a.selectionStart, a.selectionEnd);
    if (y.metin.length > DUYURU_UST) return;
    setDeger(y.metin);
    requestAnimationFrame(() => {
      a.focus();
      a.setSelectionRange(y.bas, y.son);
    });
  };
  return (
    <>
      <textarea
        ref={alan}
        className="girdi"
        rows={satir}
        maxLength={DUYURU_UST}
        placeholder={yerTutucu}
        value={deger}
        onChange={(e) => setDeger(e.target.value)}
        onKeyDown={(e) => {
          if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'b') {
            e.preventDefault();
            uygula(kalinYap);
          }
        }}
      />
      <div className="bicim-cubuk">
        <button type="button" className="bicim-dugme" title="Kalın (Ctrl+B)" aria-label="Kalın" onClick={() => uygula(kalinYap)}>
          <b>K</b>
        </button>
        <button type="button" className="bicim-dugme" title="Seçili satırları maddeye çevir" onClick={() => uygula(listeYap)}>
          • Liste
        </button>
        <span className="alt-yazi">Bağlantılar kendiliğinden tanınır.</span>
      </div>
    </>
  );
}

/** Yazma alanı: metin, kime, ekler, anket ve seçenekler (sabitle, okudum onayı, süre). */
function DuyuruYaz({ ben, yenile }: { ben: Ben; yenile: () => Promise<unknown> }) {
  // Duyuru yetkisi olan yönetici "Kime"yi seçer (vakıfsa hangisi olduğunu da); il sorumlusunun duyurusu yalnızca kendi illerine gider.
  // Müdür yalnızca kendi vakfına yazar.
  const yonetici = !!ben.yetki?.duyuru;
  const kapsam = ben.yetki?.iller?.join(', ');
  const [kime, setKime] = useState<Kime>('herkes');
  // Ünvan açılıp kapanır; sonuncusu da kapanırsa yeniden herkese döner.
  const unvanDegistir = (u: Unvan) =>
    setKime((k) => {
      const y = Array.isArray(k) ? (k.includes(u) ? k.filter((x) => x !== u) : [...k, u]) : [u];
      return y.length ? y : 'herkes';
    });
  const [vakif, setVakif] = useState<VakifSecenegi | null>(null);
  const vakifSec = yonetici && kime === 'vakif';
  const [metin, setMetin] = useState('');
  const [dosyalar, setDosyalar] = useState<SecilenDosya[]>([]);
  const [sabit, setSabit] = useState(false);
  const [onay, setOnay] = useState(false);
  const [sure, setSure] = useState(0);
  // Anket: null kapalı; açıkken en az iki dolu seçenek gerekir.
  const [anket, setAnket] = useState<{ coklu: boolean; secenekler: string[] } | null>(null);
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  const [onizle, setOnizle] = useState(false);
  // Önizlemede denenen oy ve "Okudum": yalnızca ekranda, hiçbir yere gönderilmez.
  const [deneme, setDeneme] = useState<{ oyum: number[]; okundu: boolean }>({ oyum: [], okundu: false });
  const secenekler = anket?.secenekler.map((s) => s.trim()).filter(Boolean) ?? [];
  const hazir = !!metin.trim() && !(vakifSec && !vakif) && !(anket && secenekler.length < 2);

  /** Taslağın alıcıdaki görünümü: yayınlanacak duyuruyla aynı kart, alıcının gözünden (okunmamış, oy verilmemiş). */
  const taslak = (): Duyuru => {
    const hedef = !yonetici || kime === 'vakif' ? 'vakif' : Array.isArray(kime) ? 'unvan' : 'herkes';
    return {
      id: 0,
      hedef,
      hedef_vakif: hedef === 'vakif' ? (yonetici ? (vakif?.ad ?? '…') : ben.vakif.ad) : null,
      hedef_unvanlar: Array.isArray(kime) && yonetici ? kime : null,
      hedef_iller: hedef === 'vakif' ? null : (ben.yetki?.iller ?? null),
      metin,
      zaman: new Date().toISOString(),
      duzenlendi: null,
      yazan: { id: ben.id, ad: ben.ad, soyad: ben.soyad, unvan: ben.unvan, vakif: ben.vakif.ad },
      benim: false,
      okundu: deneme.okundu,
      dosyalar: dosyalar.map((f) => ({ id: f.yol, ad: f.ad, boyut: f.boyut })),
      sabit,
      bitis: sure ? new Date(Date.now() + sure * 86_400_000).toISOString() : null,
      onay,
      yonetir: false,
      anket: anket && {
        coklu: anket.coklu,
        secenekler: secenekler.map((m, i) => ({ id: i + 1, metin: m, oy: deneme.oyum.length ? (deneme.oyum.includes(i + 1) ? 1 : 0) : null })),
        oyum: deneme.oyum,
        katilan: deneme.oyum.length ? 1 : null,
      },
      okuyan: null,
      hedef_sayisi: null,
    };
  };

  async function dosyaEkle() {
    setHata('');
    try {
      const yeni = await api.duyuruDosyaSec();
      setDosyalar((l) => [...l, ...yeni.filter((y) => !l.some((x) => x.yol === y.yol))].slice(0, DUYURU_DOSYA_UST));
    } catch (e) {
      setHata(hataMetni(e));
    }
  }

  async function yayinla() {
    setBekle(true);
    setHata('');
    const ek: DuyuruEk = {
      sabit: sabit || undefined,
      onay: onay || undefined,
      bitis_gun: sure || undefined,
      anket: anket ? { coklu: anket.coklu, secenekler } : undefined,
    };
    const yollar = dosyalar.map((f) => f.yol);
    try {
      if (!yonetici) await api.duyuruYaz('vakif', metin, ek, yollar);
      else if (Array.isArray(kime)) await api.duyuruYaz('unvan', metin, { ...ek, unvanlar: kime }, yollar);
      else if (kime === 'vakif') await api.duyuruYaz('vakif', metin, { ...ek, vakif_id: vakif?.id }, yollar);
      else await api.duyuruYaz('herkes', metin, ek, yollar);
      setMetin('');
      setDosyalar([]);
      setAnket(null);
      setSabit(false);
      setOnay(false);
      setSure(0);
      setOnizle(false);
      await yenile();
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setBekle(false);
    }
  }

  return (
    <div className="duyuru-yaz">
      <MetinAlani deger={metin} setDeger={setMetin} yerTutucu={anket ? 'Anket sorusu' : 'Duyuru metni'} />
      {yonetici && (
        <div className="duyuru-kime" role="group" aria-label="Kime">
          <button type="button" className="kime-cip" aria-pressed={kime === 'herkes'} onClick={() => setKime('herkes')}>
            Herkes
          </button>
          {UNVANLAR.map((u) => (
            <button
              type="button"
              key={u}
              className="kime-cip"
              title={u}
              aria-pressed={Array.isArray(kime) && kime.includes(u)}
              onClick={() => unvanDegistir(u)}
            >
              {UNVAN_KISA[u]}
            </button>
          ))}
          <button type="button" className="kime-cip" aria-pressed={kime === 'vakif'} onClick={() => setKime('vakif')}>
            Bir vakıf
          </button>
        </div>
      )}
      {vakifSec && <VakifSecici secili={vakif} setSecili={setVakif} />}

      {anket && (
        <div className="anket-yaz">
          {anket.secenekler.map((s, i) => (
            <input
              key={i}
              className="girdi"
              maxLength={100}
              placeholder={`${i + 1}. seçenek`}
              aria-label={`${i + 1}. seçenek`}
              value={s}
              onChange={(e) => setAnket({ ...anket, secenekler: anket.secenekler.map((x, j) => (j === i ? e.target.value : x)) })}
            />
          ))}
          <div className="duyuru-yaz-alt">
            <label className="secim">
              <input type="checkbox" checked={anket.coklu} onChange={(e) => setAnket({ ...anket, coklu: e.target.checked })} />
              Birden çok seçilebilir
            </label>
            {anket.secenekler.length < ANKET_SECENEK_UST && (
              <button type="button" className="baglanti-dugme" onClick={() => setAnket({ ...anket, secenekler: [...anket.secenekler, ''] })}>
                Seçenek ekle
              </button>
            )}
          </div>
          <span className="alt-yazi">Oylar gizlidir: kimin neyi seçtiği görünmez, yalnızca sayılar.</span>
        </div>
      )}

      {dosyalar.map((f) => (
        <div key={f.yol} className="duyuru-dosya">
          <Ikon ad="atac" boyut={15} />
          <span className="duyuru-dosya-ad">{f.ad}</span>
          <span className="sayi">{boyutYaz(f.boyut)}</span>
          <button
            className="ikon-dugme kucuk"
            aria-label={`${f.ad} ekini çıkar`}
            onClick={() => setDosyalar((l) => l.filter((x) => x.yol !== f.yol))}
          >
            <Ikon ad="kapat" boyut={13} />
          </button>
        </div>
      ))}
      {dosyalar.length > 0 && <span className="alt-yazi">Ekler şifresiz saklanır; kişisel veri içeren belge eklemeyin.</span>}

      <div className="duyuru-kime" role="group" aria-label="Seçenekler">
        <button type="button" className="kime-cip" disabled={dosyalar.length >= DUYURU_DOSYA_UST} onClick={() => void dosyaEkle()}>
          Dosya ekle
        </button>
        <button
          type="button"
          className="kime-cip"
          aria-pressed={!!anket}
          onClick={() => setAnket(anket ? null : { coklu: false, secenekler: ['', ''] })}
        >
          Anket
        </button>
        <button type="button" className="kime-cip" aria-pressed={sabit} onClick={() => setSabit(!sabit)}>
          Sabitle
        </button>
        <button type="button" className="kime-cip" aria-pressed={onay} title="Okuyan kişi “Okudum” düğmesine basar" onClick={() => setOnay(!onay)}>
          Okudum onayı
        </button>
      </div>

      <div className="duyuru-yaz-alt">
        <select className="girdi" aria-label="Süre" value={sure} onChange={(e) => setSure(Number(e.target.value))}>
          {SURELER.map(([gun, ad]) => (
            <option key={gun} value={gun}>
              {ad}
            </option>
          ))}
        </select>
        <span className="alt-yazi">
          {yonetici ? (kapsam ? `Yalnızca ${kapsam}` : 'Birden çok ünvan seçilebilir') : `Vakfıma (${sydv(ben.vakif.ad)})`}
        </span>
        <button
          className="dugme kucuk ikincil"
          aria-pressed={onizle}
          disabled={!metin.trim()}
          title="Alıcıların göreceği hali, yayınlamadan gösterir"
          onClick={() => (setDeneme({ oyum: [], okundu: false }), setOnizle(!onizle))}
        >
          {onizle ? 'Önizlemeyi kapat' : 'Önizle'}
        </button>
        <button className="dugme kucuk" disabled={bekle || !hazir} onClick={() => void yayinla()}>
          {bekle ? 'Gönderiliyor' : 'Duyur'}
        </button>
      </div>
      {hata && <HataKutusu metin={hata} />}
      {onizle && !!metin.trim() && (
        <>
          <span className="alt-yazi">Önizleme: alıcılar duyuruyu böyle görecek. Henüz yayınlanmadı; buradaki oy ve “Okudum” yalnızca denemedir.</span>
          <DuyuruKarti
            d={taslak()}
            dosyaKaydet={() => {}}
            oyla={(oyum) => setDeneme((x) => ({ ...x, oyum }))}
            okudum={() => setDeneme((x) => ({ ...x, okundu: true }))}
          />
        </>
      )}
    </div>
  );
}

/** Anket: seçeneğe basınca oy verilir ya da geri alınır; sonuçlar oy verince (yazana her zaman) görünür. */
function Anket({ d, oyla }: { d: Duyuru; oyla: (secenekler: number[]) => void }) {
  const a = d.anket!;
  const enCok = Math.max(1, ...a.secenekler.map((s) => s.oy ?? 0));
  const sec = (id: number) => oyla(a.oyum.includes(id) ? a.oyum.filter((x) => x !== id) : a.coklu ? [...a.oyum, id] : [id]);
  return (
    <div className="anket" role="group" aria-label="Anket">
      {a.secenekler.map((s) => (
        <button key={s.id} className="anket-secenek" disabled={d.benim} aria-pressed={a.oyum.includes(s.id)} onClick={() => sec(s.id)}>
          {s.oy !== null && <span className="anket-cubuk" style={{ width: `${(s.oy / enCok) * 100}%` }} />}
          <span className="anket-metin">{s.metin}</span>
          {s.oy !== null && <span className="anket-oy">{s.oy}</span>}
        </button>
      ))}
      <span className="alt-yazi">
        {[a.katilan !== null ? `${a.katilan} kişi oy verdi` : a.coklu ? 'Birden çok seçebilirsiniz' : 'Bir seçenek seçin', 'oylar gizlidir'].join(
          ' · ',
        )}
      </span>
    </div>
  );
}

/** Kim okudu, kim okumadı (yazana ve duyuruyu yönetebilen yöneticiye). */
function OkumaListesi({ d, kapat }: { d: Duyuru; kapat: () => void }) {
  const [okuma, setOkuma] = useState<DuyuruOkuma | null>(null);
  const [hata, setHata] = useState('');
  useEffect(() => {
    api.duyuruOkuma(d.id).then(setOkuma, (e) => setHata(hataMetni(e)));
  }, [d.id]);
  const satir = (k: { ad: string; soyad: string; vakif: string; zaman?: string }, i: number) => (
    <div key={i} className="okuma-satir">
      <span className="satir-ad">{tamAd(k)}</span>
      <span className="alt-yazi">{[sydv(k.vakif), k.zaman && zamanKisa(k.zaman)].filter(Boolean).join(' · ')}</span>
    </div>
  );
  return (
    <Pencerecik baslik="Kim okudu" kapat={kapat}>
      {hata && <HataKutusu metin={hata} />}
      {okuma && (
        <div className="okuma-liste">
          <h4>{`Okumayanlar (${okuma.okumayan_sayisi})`}</h4>
          {okuma.okumayanlar.map(satir)}
          {okuma.okumayan_sayisi > okuma.okumayanlar.length && <p className="not">{`İlk ${okuma.okumayanlar.length} kişi gösteriliyor.`}</p>}
          {okuma.okumayan_sayisi === 0 && <p className="not">Herkes okudu.</p>}
          <h4>{`Okuyanlar (${okuma.okuyanlar.length})`}</h4>
          {okuma.okuyanlar.map(satir)}
        </div>
      )}
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Kapat
        </button>
      </div>
    </Pencerecik>
  );
}

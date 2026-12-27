import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ayniTekrar,
  ertelemeSecenekleri,
  GUN_ADLARI,
  GUN_KISA,
  hazirZamanlar,
  ilkZaman,
  ONEM_ADLARI,
  SIRA_ADLARI,
  siradaki,
  sonraki,
  tekrariTasi,
  tekrarMetni,
  tekrarSecenekleri,
  vadesiGeldi,
  vadesiGelenler,
  type Bitis,
  type Hatirlatici,
  type HatirlaticiGirdi,
  type Onem,
  type Tekrar,
} from '../../hatirlatma';
import { hatirlaticiApi as api, hataMetni } from './api';
import { girdidenZaman, gunAnahtari, gunAyYilYaz, gunKisaAyYaz, haftaGunuYaz, saatGirdisi, saatYaz, tarihGirdisi, zamanEtiketi } from './bicim';
import { Ikon, type IkonAdi } from './Ikon';
import { HataKutusu, Onay, tekTik, useDakika, useEsc, useGonderim, useTaslak } from './ortak';

/*
 * Hatırlatıcıların kendi penceresi: solda listeler, ortada hatırlatıcılar (zamanına göre gruplu), sağda seçilenin
 * ayrıntısı. Ayrıntıdaki değişiklikler yazıldıkları anda kaydedilir; zaman ve tekrar kendi seçicilerinde seçilir.
 * Hatırlatıcılar yalnızca bu bilgisayarda, şifreli dosyada durur.
 */

type Gorunum = 'tumu' | 'bugun' | 'onemli' | 'tekrar' | 'tamam';
const GORUNUMLER: { k: Gorunum; ad: string; ikon: IkonAdi }[] = [
  { k: 'tumu', ad: 'Tümü', ikon: 'liste' },
  { k: 'bugun', ad: 'Bugün', ikon: 'gunes' },
  { k: 'onemli', ad: 'Önemli', ikon: 'bayrak' },
  { k: 'tekrar', ad: 'Tekrarlanan', ikon: 'tekrar' },
  { k: 'tamam', ad: 'Tamamlanan', ikon: 'onay' },
];
const ONEMLER: Onem[] = ['normal', 'onemli', 'acil'];

const bekliyor = (h: Hatirlatici) => h.tamamlandi === undefined;
const gunEk = (simdi: number, ek: number) => {
  const t = new Date(simdi);
  return gunAnahtari(new Date(t.getFullYear(), t.getMonth(), t.getDate() + ek));
};
const SUZGEC: Record<Gorunum, (h: Hatirlatici, simdi: number) => boolean> = {
  tumu: bekliyor,
  bugun: (h, simdi) => bekliyor(h) && (siradaki(h) <= simdi || gunAnahtari(new Date(siradaki(h))) === gunEk(simdi, 0)),
  onemli: (h) => bekliyor(h) && h.onem !== 'normal',
  tekrar: (h) => bekliyor(h) && !!h.tekrar,
  tamam: (h) => !bekliyor(h),
};
const BOS_YAZI: Record<Gorunum, string> = {
  tumu: 'Bekleyen hatırlatıcı yok. Eklemek için “Yeni hatırlatıcı”ya tıklayın.',
  bugun: 'Bugün için hatırlatıcı yok.',
  onemli: 'Önemli ya da acil işaretli hatırlatıcı yok.',
  tekrar: 'Tekrarlanan hatırlatıcı yok.',
  tamam: 'Tamamlanan hatırlatıcı yok.',
};

interface Grup {
  ad: string;
  gecikti?: true;
  liste: Hatirlatici[];
}

/** Bekleyenler zamanına göre gruplanır (zamanı gelenler en üstte, acil önce); tamamlananlar yeniden eskiye. */
function grupla(liste: Hatirlatici[], gorunum: Gorunum, simdi: number): Grup[] {
  if (gorunum === 'tamam') return liste.length === 0 ? [] : [{ ad: 'Tamamlanan', liste: [...liste].sort((a, b) => b.tamamlandi! - a.tamamlandi!) }];
  const ileride = liste.filter((h) => siradaki(h) > simdi).sort((a, b) => siradaki(a) - siradaki(b));
  const gunu = (h: Hatirlatici) => gunAnahtari(new Date(siradaki(h)));
  const [bugun, yarin] = [gunEk(simdi, 0), gunEk(simdi, 1)];
  const gruplar: Grup[] = [
    { ad: 'Zamanı geldi', gecikti: true, liste: vadesiGelenler(liste, simdi) },
    { ad: 'Bugün', liste: ileride.filter((h) => gunu(h) === bugun) },
    { ad: 'Yarın', liste: ileride.filter((h) => gunu(h) === yarin) },
    { ad: 'Daha sonra', liste: ileride.filter((h) => gunu(h) !== bugun && gunu(h) !== yarin) },
  ];
  return gruplar.filter((g) => g.liste.length > 0);
}

/** Satırdaki zaman: grubun başlığı günü söylediği için bugün ve yarın yalnızca saattir. */
function satirZamani(h: Hatirlatici, simdi: number): string {
  if (h.tamamlandi !== undefined) return `Tamamlandı: ${zamanEtiketi(new Date(h.tamamlandi), new Date(simdi))}`;
  const t = new Date(siradaki(h));
  if (siradaki(h) <= simdi) return zamanEtiketi(t, new Date(simdi));
  const gun = gunAnahtari(t);
  if (gun === gunEk(simdi, 0) || gun === gunEk(simdi, 1)) return saatYaz(t);
  const yil = t.getFullYear() === new Date(simdi).getFullYear() ? '' : ` ${t.getFullYear()}`;
  return `${gunKisaAyYaz(t)}${yil} ${haftaGunuYaz(t)} ${saatYaz(t)}`;
}

const bitisMetni = (b: Bitis) => ('kez' in b ? `${b.kez} kez` : `${gunAyYilYaz(new Date(`${b.tarih}T00:00`))} tarihine kadar`);

/** Hatırlatıcının kaydedilecek hali: `d`'deki alanlar değişir (undefined verilen alan kalkar). */
function girdiYap(h: Hatirlatici, d: Partial<HatirlaticiGirdi> = {}): HatirlaticiGirdi {
  const { baslik, not, onem, baslangic, tekrar, bitis } = { ...h, ...d };
  return {
    baslik,
    ...(not ? { not } : {}),
    onem,
    baslangic,
    ...(tekrar ? { tekrar } : {}),
    ...(tekrar && bitis ? { bitis } : {}),
  };
}

/** Açık seçici ya da onay; hatırlatıcı kimlikle tutulur, her çizimde listedeki güncel hali okunur. */
type Secici = { t: 'yeni' } | { t: 'zaman' | 'tekrar' | 'ertele'; id: string } | { t: 'sil'; idler: string[] };

/** Yeni eklenen hatırlatıcının onay şeridi bu kadar görünür ("Geri al" bu sürede yapılır). */
const EKLENDI_MS = 10_000;

/** `tazele`: Köprü kilidi her açıldığında artar; kilitliyken gizli duran pencere listeyi yeniden okur (yazılanlar durur). */
export function HatirlaticiPenceresi({ tazele }: { tazele: number }) {
  const [liste, setListe] = useState<Hatirlatici[] | null>(null);
  const [hata, setHata] = useState('');
  const [gorunum, setGorunum] = useState<Gorunum>('tumu');
  /** Kullanıcının seçtiği; yoksa (ya da silindiyse) görünen listenin ilki seçili sayılır. */
  const [secili, setSecili] = useState<string | null>(null);
  const [secici, setSecici] = useState<Secici | null>(null);
  /** Az önce eklenen: "Eklendi" şeridi ve "Geri al" için. */
  const [eklendi, setEklendi] = useState<{ id: string; zaman: number } | null>(null);
  const yeniDugme = useRef<HTMLButtonElement>(null);
  const seciciKapat = useCallback(() => setSecici(null), []);
  useEffect(() => {
    if (!eklendi) return;
    const t = setTimeout(() => setEklendi(null), EKLENDI_MS);
    return () => clearTimeout(t);
  }, [eklendi]);
  // "Zamanı geldi", "Bugün" ve göreli zamanlar saate bağlıdır.
  useDakika();

  useEffect(() => {
    document.title = 'Hatırlatıcılar';
    const yenile = () => void api.hatirlaticilar().then(setListe, (e) => setHata(hataMetni(e)));
    setHata('');
    yenile();
    return api.olay((o) => o.t === 'hatirlaticilar' && yenile());
  }, [tazele]);

  const calistir = useCallback((p: Promise<unknown>) => (setHata(''), void p.catch((e) => setHata(hataMetni(e)))), []);

  if (!liste) return hata ? <HataKutusu metin={hata} /> : null;
  const simdi = Date.now();
  const gorunen = liste.filter((h) => SUZGEC[gorunum](h, simdi));
  const gruplar = grupla(gorunen, gorunum, simdi);
  const secilen = liste.find((h) => h.id === secili) ?? gruplar[0]?.liste[0] ?? null;
  const bul = (id: string) => liste.find((h) => h.id === id);
  const seciciH = secici && 'id' in secici ? bul(secici.id) : undefined;
  const gorunumAdi = GORUNUMLER.find((g) => g.k === gorunum)!.ad;

  /**
   * Yeni hatırlatıcı kurulur ve seçilir; görünen liste onu göstermiyorsa "Tümü"ne geçilir. Liste seçimle birlikte
   * tazelenir: yenisi listede yokken seçilen, ilk satıra düşüp orada sabitlenmesin.
   */
  async function yeniKur(girdi: HatirlaticiGirdi) {
    const id = await api.hatirlaticiKaydet(girdi);
    // Kurulduktan sonra okuma hatası pencereyi açık tutup ikinci kez kurdurmasın: liste olay gelince de tazelenir.
    const yeni = await api.hatirlaticilar().catch(() => null);
    if (yeni) setListe(yeni);
    setSecili(id);
    const zaman = ilkZaman(girdi, Date.now()) ?? girdi.baslangic;
    if (!SUZGEC[gorunum]({ ...girdi, id, zaman, olusturma: Date.now() }, Date.now())) setGorunum('tumu');
    setEklendi({ id, zaman });
    yeniDugme.current?.focus();
  }

  return (
    <div className="hp">
      <nav className="hp-kenar" aria-label="Listeler">
        {GORUNUMLER.map((g) => {
          const sayi = liste.filter((h) => SUZGEC[g.k](h, simdi)).length;
          return (
            <button key={g.k} className="hp-gorunum" aria-current={gorunum === g.k ? 'page' : undefined} onClick={() => (setGorunum(g.k), setSecili(null))}>
              <Ikon ad={g.ikon} boyut={18} />
              <span className="hp-gorunum-ad">{g.ad}</span>
              {sayi > 0 && <span className="hp-sayi">{sayi}</span>}
            </button>
          );
        })}
        <p className="hp-gizlilik">
          <Ikon ad="kilit" boyut={14} />
          <span>Bilgisayarlarınız arasında şifreli eşitlenir, sunucuda tutulmaz. Hatırlatma, Köprü’yü kullandığınız bilgisayarda gelir; Köprü kapalıyken gelmez.</span>
        </p>
      </nav>

      <section className="hp-orta" aria-labelledby="hp-baslik">
        <div className="hp-orta-ust">
          <div className="hp-baslik">
            <div>
              <h1 id="hp-baslik">{gorunumAdi}</h1>
              <span className="alt-yazi">{BUGUN.format(new Date(simdi))}</span>
            </div>
            <button ref={yeniDugme} className="dugme kucuk" onClick={() => setSecici({ t: 'yeni' })} autoFocus>
              <Ikon ad="arti" boyut={16} />
              Yeni hatırlatıcı
            </button>
          </div>
          {eklendi && (
            <div className="hp-eklendi" role="status">
              <Ikon ad="onay" boyut={16} />
              <span>
                <b>Eklendi.</b> Hatırlatma: {zamanEtiketi(new Date(eklendi.zaman), new Date(simdi))}
              </span>
              <button className="serit-ad" onClick={() => (setEklendi(null), calistir(api.hatirlaticiSil([eklendi.id])))}>
                Geri al
              </button>
            </div>
          )}
          {hata && <HataKutusu metin={hata} />}
        </div>
        <div className="hp-liste">
          {gruplar.length === 0 && <p className="hp-bos">{BOS_YAZI[gorunum]}</p>}
          {gruplar.map((g) => (
            <div key={g.ad} role="group" aria-label={g.ad}>
              <h2 className={g.gecikti ? 'hp-grup gecikti' : 'hp-grup'}>{g.ad}</h2>
              {g.liste.map((h) => (
                <Satir
                  key={h.id}
                  h={h}
                  simdi={simdi}
                  secili={h.id === secilen?.id}
                  sec={() => setSecili(h.id)}
                  calistir={calistir}
                  ertele={() => setSecici({ t: 'ertele', id: h.id })}
                />
              ))}
            </div>
          ))}
          {gorunum === 'tamam' && gorunen.length > 0 && (
            <button className="baglanti-dugme hp-temizle" onClick={() => setSecici({ t: 'sil', idler: gorunen.map((h) => h.id) })}>
              Tamamlananları temizle
            </button>
          )}
        </div>
      </section>

      <section className="hp-ayrinti" aria-label="Seçili hatırlatıcı">
        {secilen ? (
          <Ayrinti
            key={secilen.id}
            h={secilen}
            simdi={simdi}
            calistir={calistir}
            hata={setHata}
            sabitle={liste.some((h) => h.id === secili) ? undefined : setSecili}
            sec={(t) => setSecici({ t, id: secilen.id })}
            sil={() => setSecici({ t: 'sil', idler: [secilen.id] })}
          />
        ) : (
          <p className="hp-bos">Ayrıntısını görmek için bir hatırlatıcı seçin.</p>
        )}
      </section>

      {secici?.t === 'yeni' && <YeniHatirlatici ekle={yeniKur} kapat={seciciKapat} />}
      {secici?.t === 'zaman' && seciciH && (
        <ZamanSecici
          baslik={seciciH.tekrar ? 'Başlangıç ve saat' : 'Ne zaman?'}
          alt={seciciH.baslik}
          ilk={seciciH.baslangic}
          hizli={!seciciH.tekrar}
          uygula={(z) => api.hatirlaticiKaydet(girdiYap(seciciH, { baslangic: z, tekrar: tekrariTasi(seciciH.tekrar, seciciH.baslangic, z) }), seciciH.id)}
          kapat={seciciKapat}
        />
      )}
      {secici?.t === 'tekrar' && seciciH && (
        <TekrarSecici h={seciciH} uygula={(d) => api.hatirlaticiKaydet(girdiYap(seciciH, d), seciciH.id)} kapat={seciciKapat} />
      )}
      {secici?.t === 'ertele' && seciciH && <ErteleSecici h={seciciH} kapat={seciciKapat} />}
      {secici?.t === 'sil' && (
        <Onay
          ikon="cop"
          tehlike
          baslik={secici.idler.length === 1 ? 'Hatırlatıcı silinsin mi?' : `${secici.idler.length} tamamlanan hatırlatıcı silinsin mi?`}
          onayMetni="Sil"
          onayla={() => api.hatirlaticiSil(secici.idler)}
          kapat={seciciKapat}
        >
          {secici.idler.length === 1 ? (
            <>
              <b>{bul(secici.idler[0]!)?.baslik}</b> {bul(secici.idler[0]!)?.tekrar ? 'bütün tekrarlarıyla silinir.' : 'silinir.'} Geri alınamaz.
            </>
          ) : (
            'Tamamlanan hatırlatıcıların hepsi listeden kalkar. Geri alınamaz.'
          )}
        </Onay>
      )}
    </div>
  );
}

const BUGUN = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
const AY_YIL = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' });
const GUN_UZUN = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** Yeni hatırlatıcının takvimde önerilen zamanı: bir sonraki saat başı. */
const sonrakiSaatBasi = (simdi: number) => Math.ceil((simdi + 60_000) / 3_600_000) * 3_600_000;

/**
 * Önemin ne işe yaradığı (eklerken, ayrıntıda ve düğmenin ipucunda). Üçü de zamanı gelince bildirim ve pencereyle uyarır;
 * yalnızca acil, tamamlanana ya da ertelenene dek yeniden uyarır (main/hatirlatici.ts → ISRAR_MS).
 */
const ONEM_ACIKLAMA: Record<Onem, string> = {
  normal: 'Zamanı gelince bildirim ve küçük pencereyle bir kez hatırlatır.',
  onemli: 'Normal gibi bir kez hatırlatır; turuncu bayrakla görünür, “Önemli” listesinde de durur.',
  acil: 'Tamamlayana ya da erteleyene kadar 5 dakikada bir yeniden uyarır.',
};

/** Yeni hatırlatıcı penceresinde gösterilen hazır tekrarlar: Her gün, Hafta içi her gün, Her <gün>, Her ayın <günü>. */
const GORUNEN_TEKRAR = 4;

/**
 * "Yeni hatırlatıcı" penceresi: başlık, zaman, tekrar, önem ve not tek pencerede seçilir; altta ne zaman hatırlatacağı
 * yazar, "Hatırlatıcıyı ekle" ile kaydedilir. Zaman seçilmeden eklenmez (yanlışlıkla varsayılan bir zamana kurulmasın).
 * Takvim ve "Diğer…" tekrarları var olan seçicilerde açılır; açıkken Esc yalnızca onları kapatır.
 */
function YeniHatirlatici({ ekle, kapat }: { ekle: (g: HatirlaticiGirdi) => Promise<unknown>; kapat: () => void }) {
  const simdi = Date.now();
  const [baslik, setBaslik] = useState('');
  /** Hazır zamanın adı ("30 dk sonra") tutulur: eklerken yeniden hesaplanır. Takvimden seçilende ad yoktur. */
  const [zaman, setZaman] = useState<{ ad: string | null; zaman: number } | null>(null);
  const [tekrar, setTekrar] = useState<Tekrar | undefined>();
  const [bitis, setBitis] = useState<Bitis | undefined>();
  const [onem, setOnem] = useState<Onem>('normal');
  const [not, setNot] = useState<string | null>(null);
  const [ic, setIc] = useState<'takvim' | 'tekrar' | null>(null);
  const icKapat = useCallback(() => setIc(null), []);
  const { bekle, hata, gonder } = useGonderim(kapat);
  /**
   * Yazı varken pencere yanlışlıkla kapanmaz: dışına tıklamak (metni seçerken fareyi dışarıda bırakmak da) bir şey yapmaz,
   * Esc ve çarpı sorar. "Vazgeç" sormadan kapatır.
   */
  const dolu = !!(baslik.trim() || not?.trim());
  const [birakilsin, setBirakilsin] = useState(false);
  const birakmaKapat = useCallback(() => setBirakilsin(false), []);
  const cik = () => (dolu ? setBirakilsin(true) : kapat());
  useEsc(cik, ic === null && !birakilsin);
  useTaslak(dolu, `${baslik}\n${not ?? ''}`);

  const cipa = zaman?.zaman ?? sonrakiSaatBasi(simdi);
  const s = new Date(simdi);
  const hazir = hazirZamanlar(simdi);
  const secenekler = tekrarSecenekleri(cipa).slice(0, GORUNEN_TEKRAR);
  const digerTekrar = !!tekrar && !secenekler.some((o) => ayniTekrar(o.tekrar, tekrar));
  /** Zaman değişince günden türeyen hazır tekrar yeni günü izler ("Her Salı" → "Her Cuma"). */
  const zamanSec = (z: { ad: string | null; zaman: number }) => {
    setTekrar((t) => tekrariTasi(t, cipa, z.zaman));
    setZaman(z);
  };
  const kural = zaman && { baslangic: zaman.zaman, ...(tekrar ? { tekrar } : {}), ...(tekrar && bitis ? { bitis } : {}) };
  const ilk = kural ? ilkZaman(kural, simdi) : null;
  const ikinci = kural?.tekrar && ilk !== null ? sonraki(kural, ilk) : null;
  const eklenebilir = !!baslik.trim() && ilk !== null && !bekle;
  /** "Diğer…" tekrar seçicisine taslak: seçici kayıtlı hatırlatıcıyla çalışır. */
  const taslak: Hatirlatici = { id: '', baslik, onem, baslangic: cipa, zaman: cipa, olusturma: simdi, ...(tekrar ? { tekrar } : {}), ...(bitis ? { bitis } : {}) };

  function gonderYeni() {
    if (!eklenebilir || !zaman) return;
    // Görece hazır zaman ("30 dk sonra") eklendiği andan sayılır; tekrar da o güne taşınır.
    const baslangic = (zaman.ad !== null && hazirZamanlar(Date.now()).find((z) => z.ad === zaman.ad)?.zaman) || zaman.zaman;
    const t = tekrariTasi(tekrar, zaman.zaman, baslangic);
    const n = not?.trim();
    void gonder(() => ekle({ baslik: baslik.trim(), onem, baslangic, ...(n ? { not: n } : {}), ...(t ? { tekrar: t } : {}), ...(t && bitis ? { bitis } : {}) }));
  }

  return (
    <>
      <div className="perde" onClick={dolu ? undefined : kapat}>
        <form
          className="pencerecik hp-yeni"
          role="dialog"
          aria-labelledby="hp-yeni-baslik"
          onClick={(e) => e.stopPropagation()}
          onSubmit={(e) => (e.preventDefault(), gonderYeni())}
        >
          <div className="hp-yeni-ust">
            <h3 id="hp-yeni-baslik">Yeni hatırlatıcı</h3>
            <button type="button" className="ikon-dugme dolgu kucuk" aria-label="Kapat" title="Kapat" onClick={cik}>
              <Ikon ad="kapat" boyut={16} />
            </button>
          </div>

          <label className="alan">
            Neyi hatırlatayım?
            <input
              className="girdi"
              maxLength={200}
              placeholder="Örneğin: Ödeme listesini müdüre gönder"
              value={baslik}
              onChange={(e) => setBaslik(e.target.value)}
              autoFocus
            />
          </label>

          <div className="hp-yeni-iki">
            <div className="alan">
              <span id="hp-yeni-zaman">Ne zaman?</span>
              <div className="hp-cipler" role="group" aria-labelledby="hp-yeni-zaman">
                {hazir.map((z) => (
                  <button key={z.ad} type="button" className="kime-cip" aria-pressed={zaman?.ad === z.ad} title={zamanEtiketi(new Date(z.zaman), s)} onClick={() => zamanSec(z)}>
                    {z.ad}
                  </button>
                ))}
                {zaman?.ad === null && (
                  <button type="button" className="kime-cip" aria-pressed onClick={() => setIc('takvim')}>
                    {zamanEtiketi(new Date(zaman.zaman), s)}
                  </button>
                )}
                <button type="button" className="kime-cip hp-takvim-cip" onClick={() => setIc('takvim')}>
                  <Ikon ad="takvim" boyut={14} />
                  Takvimden seç…
                </button>
              </div>
            </div>
            <div className="alan">
              <span id="hp-yeni-tekrar">Tekrarlansın mı?</span>
              <div className="hp-cipler" role="group" aria-labelledby="hp-yeni-tekrar">
                <button type="button" className="kime-cip" aria-pressed={!tekrar} onClick={() => (setTekrar(undefined), setBitis(undefined))}>
                  Tekrarlanmaz
                </button>
                {secenekler.map((o) => (
                  <button
                    key={o.ad}
                    type="button"
                    className="kime-cip"
                    disabled={!zaman}
                    aria-pressed={!!tekrar && ayniTekrar(o.tekrar, tekrar)}
                    onClick={() => (setTekrar(o.tekrar), setBitis(undefined))}
                  >
                    {o.ad}
                  </button>
                ))}
                {digerTekrar && tekrar && (
                  <button type="button" className="kime-cip" aria-pressed onClick={() => setIc('tekrar')}>
                    {tekrarMetni({ baslangic: cipa, tekrar })}
                  </button>
                )}
                <button type="button" className="kime-cip" disabled={!zaman} onClick={() => setIc('tekrar')}>
                  Diğer…
                </button>
              </div>
              {!zaman && <span className="not">Tekrar seçenekleri, zamanı seçince açılır.</span>}
            </div>
          </div>

          <div className="alan">
            <span id="hp-yeni-onem">Önem</span>
            <div className="hp-bolumlu" role="group" aria-labelledby="hp-yeni-onem">
              {ONEMLER.map((o) => (
                <button key={o} type="button" className={`onem-yazi ${o}`} aria-pressed={onem === o} title={ONEM_ACIKLAMA[o]} onClick={() => setOnem(o)}>
                  {o !== 'normal' && <Ikon ad="bayrak" boyut={12} dolu />}
                  {ONEM_ADLARI[o]}
                </button>
              ))}
            </div>
            <span className="not">{ONEM_ACIKLAMA[onem]}</span>
          </div>

          {not !== null && (
            <label className="alan">
              Not
              <textarea className="girdi cok-satir" rows={2} maxLength={2000} placeholder="İsteğe bağlı" value={not} onChange={(e) => setNot(e.target.value)} autoFocus />
            </label>
          )}

          <div className={`ozet-kutu${zaman && (ilk === null || (!tekrar && zaman.zaman <= simdi)) ? ' uyari' : ''}`} role="status">
            {!zaman ? (
              <span>Ne zaman hatırlatayım? Yukarıdan bir zaman seçin.</span>
            ) : ilk === null ? (
              <span>Bu tekrarın ileride kalan zamanı yok. Zamanı ya da tekrarı değiştirin.</span>
            ) : (
              <>
                <span>
                  Hatırlatma: <b>{zamanEtiketi(new Date(ilk), s)}</b>
                </span>
                {tekrar && (
                  <span>
                    {tekrarMetni({ baslangic: zaman.zaman, tekrar })}
                    {tekrar.t !== 'aralik' && `, ${saatYaz(new Date(zaman.zaman))}`}
                    {bitis && ` · ${bitisMetni(bitis)}`}
                    {ikinci !== null && ` · ardından ${zamanEtiketi(new Date(ikinci), s)}`}
                  </span>
                )}
                {!tekrar && zaman.zaman <= simdi && <span>Bu zaman geçti; ekleyince hemen hatırlatır.</span>}
              </>
            )}
          </div>
          {hata && <HataKutusu metin={hata} />}

          <div className="hp-yeni-alt">
            {not === null ? (
              <button type="button" className="baglanti-dugme" onClick={() => setNot('')}>
                + Not ekle
              </button>
            ) : (
              <span />
            )}
            <div className="dugmeler">
              <button type="button" className="dugme ikincil" onClick={kapat}>
                Vazgeç
              </button>
              <button type="submit" className="dugme" disabled={!eklenebilir}>
                <Ikon ad="arti" boyut={16} />
                Hatırlatıcıyı ekle
              </button>
            </div>
          </div>
        </form>
      </div>
      {ic === 'takvim' && (
        <ZamanSecici
          baslik="Ne zaman hatırlatayım?"
          alt={baslik.trim() || 'Yeni hatırlatıcı'}
          ilk={cipa}
          hizli
          uygula={(z) => (zamanSec({ ad: null, zaman: z }), Promise.resolve())}
          kapat={icKapat}
        />
      )}
      {ic === 'tekrar' && <TekrarSecici h={taslak} uygula={(d) => (setTekrar(d.tekrar), setBitis(d.bitis), Promise.resolve())} kapat={icKapat} />}
      {birakilsin && (
        <Onay ikon="cop" tehlike baslik="Yazdıklarınız silinsin mi?" vazgecMetni="Yazmaya dön" onayMetni="Sil" onayla={kapat} kapat={birakmaKapat}>
          Hatırlatıcı henüz eklenmedi. Pencere kapanınca yazdıklarınız silinir.
        </Onay>
      )}
    </>
  );
}

function Satir({
  h,
  simdi,
  secili,
  sec,
  calistir,
  ertele,
}: {
  h: Hatirlatici;
  simdi: number;
  secili: boolean;
  sec: () => void;
  calistir: (p: Promise<unknown>) => void;
  ertele: () => void;
}) {
  const tamam = h.tamamlandi !== undefined;
  const vadesi = vadesiGeldi(h, simdi);
  return (
    <div className={`hp-satir${secili ? ' secili' : ''}${tamam ? ' tamam' : ''}`}>
      <button
        className={`hp-tamam ${h.onem}`}
        role="checkbox"
        aria-checked={tamam}
        aria-label={`Tamamlandı: ${h.baslik}`}
        title={tamam ? 'Tamamlanmadı olarak işaretle' : h.tekrar ? 'Tamamlandı olarak işaretle (sıradaki tekrara geçer)' : 'Tamamlandı olarak işaretle'}
        {...tekTik(() => calistir(api.hatirlaticiTamamla(h.id, h.zaman, tamam)))}
      >
        {/* İşaret üzerine gelince de görünür: halkanın bir onay kutusu olduğu anlaşılsın. */}
        <span className="hp-halka">
          <Ikon ad="onay" boyut={13} />
        </span>
      </button>
      <button className="hp-satir-govde" aria-current={secili ? 'true' : undefined} onClick={sec}>
        <span className="hp-satir-baslik">{h.baslik}</span>
        <span className="hp-satir-alt">
          <span className={vadesi ? 'gecikti' : undefined}>
            {satirZamani(h, simdi)}
            {!tamam && h.ertelendi !== undefined && ' · ertelendi'}
          </span>
          {!tamam && h.onem !== 'normal' && (
            <span className={`onem-yazi ${h.onem}`}>
              <Ikon ad="bayrak" boyut={11} dolu />
              {ONEM_ADLARI[h.onem]}
            </span>
          )}
          {!tamam && h.tekrar && (
            <span>
              <Ikon ad="tekrar" boyut={11} />
              {tekrarMetni({ baslangic: h.baslangic, tekrar: h.tekrar })}
            </span>
          )}
        </span>
      </button>
      {vadesi && (
        <button className="dugme kucuk ikincil" onClick={ertele}>
          Ertele
        </button>
      )}
    </div>
  );
}

/* ---------- Ayrıntı: değişiklikler kendiliğinden kaydedilir ---------- */

/** Başlık ve not yazılırken bu kadar duraklanınca kaydedilir (alandan çıkınca ve Enter'da hemen). */
const YAZI_BEKLEME_MS = 800;
/** Kayıttan sonra başlıkta "Kaydedildi" bu kadar görünür. */
const KAYDEDILDI_MS = 2500;

function Ayrinti({
  h,
  simdi,
  calistir,
  hata,
  sabitle,
  sec,
  sil,
}: {
  h: Hatirlatici;
  simdi: number;
  calistir: (p: Promise<unknown>) => void;
  hata: (m: string) => void;
  /**
   * Seçili yoksa (ya da silindiyse) gösterilen ilk hatırlatıcıyı seçili yapar: liste yeniden sıralanınca (ör. önemi
   * değişince) ayrıntı başkasına geçmez.
   */
  sabitle?: (id: string) => void;
  sec: (t: 'zaman' | 'tekrar' | 'ertele') => void;
  sil: () => void;
}) {
  const [baslik, setBaslik] = useState(h.baslik);
  const [not, setNot] = useState(h.not ?? '');
  /** Yazılan ama henüz kaydedilmemiş başlık ve not; kayıt her zaman hatırlatıcının en güncel haliyle birleştirilir. */
  const taslak = useRef({ baslik: h.baslik, not: h.not ?? '' });
  /** Yazıldı ama henüz kaydedilmedi. Yazılmadıysa alanlar kaydı izler: öteki bilgisayarda değişen başlık geri çevrilmez. */
  const kirli = useRef(false);
  const guncel = useRef(h);
  guncel.current = h;
  const zamanlayici = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Kaydetme düğmesi olmadığı için kaydın olduğu başlıkta görünür: "Kaydediliyor…", sonra kısa süre "Kaydedildi". */
  const [kayit, setKayit] = useState<'bos' | 'oluyor' | 'oldu'>('bos');
  const kayitSilici = useRef<ReturnType<typeof setTimeout>>(undefined);
  const kayitIzle = useCallback(<T,>(p: Promise<T>) => {
    clearTimeout(kayitSilici.current);
    setKayit('oluyor');
    return p.then(
      (r) => {
        setKayit('oldu');
        kayitSilici.current = setTimeout(() => setKayit('bos'), KAYDEDILDI_MS);
        return r;
      },
      (e: unknown) => {
        setKayit('bos');
        throw e;
      },
    );
  }, []);
  useEffect(() => () => clearTimeout(kayitSilici.current), []);

  /** Başlık ya da not değiştiyse kaydeder. Boş başlık kaydedilmez (alan uyarı gösterir). */
  const yaz = useCallback(() => {
    clearTimeout(zamanlayici.current);
    const [g, t] = [guncel.current, taslak.current];
    const [b, n] = [t.baslik.trim(), t.not.trim()];
    if (!kirli.current || !b) return;
    if (b === g.baslik && n === (g.not ?? '')) return void (kirli.current = false);
    void kayitIzle(api.hatirlaticiKaydet(girdiYap(g, { baslik: b, not: n || undefined }), g.id)).then(
      () => void (taslak.current === t && (kirli.current = false)),
      (e) => hata(hataMetni(e)),
    );
  }, [hata, kayitIzle]);
  // Kaydın yeni hâli okundu. Yazılan, Köprü kilitlendiği için kaydedilemediyse kilit açılınca bu hâlin üstüne kaydedilir;
  // bekleyen yazı yoksa alanlar yeni hâli gösterir (yalnızca sonundaki boşluğu farklı olan yazıya dokunulmaz).
  useEffect(() => {
    if (kirli.current) return yaz();
    const [b, n] = [h.baslik, h.not ?? ''];
    if (taslak.current.baslik.trim() === b && taslak.current.not.trim() === n) return;
    taslak.current = { baslik: b, not: n };
    setBaslik(b);
    setNot(n);
  }, [h, yaz]);
  // Her çizimde: liste görünümü değişip aynı hatırlatıcı ilk sırada kalsa da seçim sabitlenir.
  useEffect(() => sabitle?.(h.id));
  // Başka hatırlatıcı seçilince ya da pencere kapanırken bekleyen yazı kaydedilir.
  useEffect(() => {
    window.addEventListener('beforeunload', yaz);
    return () => (window.removeEventListener('beforeunload', yaz), yaz());
  }, [yaz]);

  const yaziDegisti = (d: Partial<{ baslik: string; not: string }>) => {
    taslak.current = { ...taslak.current, ...d };
    kirli.current = true;
    if (d.baslik !== undefined) setBaslik(d.baslik);
    if (d.not !== undefined) setNot(d.not);
    clearTimeout(zamanlayici.current);
    zamanlayici.current = setTimeout(yaz, YAZI_BEKLEME_MS);
  };
  /** Önem gibi anında kaydedilen değişiklik: yazılmış başlık ve not da birlikte gider. */
  const kaydet = (d: Partial<HatirlaticiGirdi>) => {
    clearTimeout(zamanlayici.current);
    const t = taslak.current;
    const [b, n] = [t.baslik.trim(), t.not.trim()];
    calistir(
      kayitIzle(api.hatirlaticiKaydet(girdiYap(h, { baslik: b || h.baslik, not: n || undefined, ...d }), h.id)).then(() => void (taslak.current === t && (kirli.current = false))),
    );
  };

  const tamam = h.tamamlandi !== undefined;
  const vadesi = vadesiGeldi(h, simdi);
  const s = new Date(simdi);
  const ardindan = !tamam && h.tekrar ? sonraki(h, h.zaman) : null;

  return (
    <>
      <div className="hp-ayrinti-govde">
        <div className="hp-ayrinti-ust">
          <h2>Ayrıntılar</h2>
          <span className={`hp-kayit${kayit === 'oldu' ? ' kaydedildi' : ''}`} role="status">
            {kayit === 'oldu' && <Ikon ad="onay" boyut={14} />}
            {kayit === 'bos' ? 'Kendiliğinden kaydedilir' : kayit === 'oluyor' ? 'Kaydediliyor…' : 'Kaydedildi'}
          </span>
        </div>
        <label className="alan">
          Başlık
          <input
            className="girdi hp-baslik-girdi"
            maxLength={200}
            value={baslik}
            onChange={(e) => yaziDegisti({ baslik: e.target.value })}
            onBlur={yaz}
            onKeyDown={(e) => e.key === 'Enter' && yaz()}
          />
          {!baslik.trim() && <span className="not">Başlık boş kalamaz; yazmazsanız eski başlık kalır.</span>}
        </label>
        <label className="alan">
          Not
          <textarea
            className="girdi cok-satir"
            rows={2}
            maxLength={2000}
            placeholder="İsteğe bağlı"
            value={not}
            onChange={(e) => yaziDegisti({ not: e.target.value })}
            onBlur={yaz}
          />
        </label>

        <div className="hp-ozellikler">
          <button className="hp-ozellik" onClick={() => sec('zaman')}>
            <Ikon ad="takvim" boyut={18} />
            <span className="hp-ozellik-metin">
              <span className="hp-ozellik-ad">{h.tekrar ? 'Başlangıç' : 'Ne zaman'}</span>
              <span className="hp-ozellik-deger">{zamanEtiketi(new Date(h.baslangic), s)}</span>
            </span>
            <Ikon ad="sag" boyut={16} />
          </button>
          <button className="hp-ozellik" onClick={() => sec('tekrar')}>
            <Ikon ad="tekrar" boyut={18} />
            <span className="hp-ozellik-metin">
              <span className="hp-ozellik-ad">Tekrar</span>
              <span className="hp-ozellik-deger">
                {h.tekrar ? `${tekrarMetni({ baslangic: h.baslangic, tekrar: h.tekrar })}${h.tekrar.t === 'aralik' ? '' : `, ${saatYaz(new Date(h.baslangic))}`}` : 'Tekrarlanmaz'}
                {h.bitis && ` · ${bitisMetni(h.bitis)}`}
              </span>
            </span>
            <Ikon ad="sag" boyut={16} />
          </button>
        </div>

        <div className="alan">
          <span id="hp-onem">Önem</span>
          <div className="hp-bolumlu" role="group" aria-labelledby="hp-onem">
            {ONEMLER.map((o) => (
              <button key={o} className={`onem-yazi ${o}`} aria-pressed={h.onem === o} title={ONEM_ACIKLAMA[o]} onClick={() => h.onem !== o && kaydet({ onem: o })}>
                {o !== 'normal' && <Ikon ad="bayrak" boyut={12} dolu />}
                {ONEM_ADLARI[o]}
              </button>
            ))}
          </div>
          <span className="not">{ONEM_ACIKLAMA[h.onem]}</span>
        </div>

        <div className={`ozet-kutu${vadesi ? ' uyari' : ''}`} role="status">
          {tamam ? (
            <span>Tamamlandı: {zamanEtiketi(new Date(h.tamamlandi!), s)}</span>
          ) : (
            <>
              <span>
                {vadesi ? 'Zamanı geldi: ' : 'Sıradaki hatırlatma: '}
                <b>{zamanEtiketi(new Date(siradaki(h)), s)}</b>
                {h.ertelendi !== undefined && ' (ertelendi)'}
              </span>
              {ardindan !== null && <span>Ardından: {zamanEtiketi(new Date(ardindan), s)}</span>}
            </>
          )}
        </div>
      </div>
      {/* Eylemler altta, sade düğmeler: dolu yeşil bir "Tamamla" ekranda tek göze çarpan düğme olunca "Kaydet" sanılıyordu. */}
      <div className="hp-ayrinti-alt">
        {!tamam && <span className="not">İş bitince “Tamamlandı”ya tıklayın.</span>}
        <div className="hp-ayrinti-dugmeler">
          {tamam ? (
            <button className="dugme kucuk ikincil" {...tekTik(() => calistir(api.hatirlaticiTamamla(h.id, h.zaman, true)))}>
              Geri al
            </button>
          ) : (
            <>
              <button
                className="dugme kucuk ikincil hp-tamamlandi"
                title={h.tekrar ? 'Bu seferki tamamlanır, sıradaki tekrara geçer' : 'Tamamlanan listesine geçer'}
                {...tekTik(() => calistir(api.hatirlaticiTamamla(h.id, h.zaman)))}
              >
                <Ikon ad="onay" boyut={15} />
                Tamamlandı
              </button>
              <button className="dugme kucuk ikincil" onClick={() => sec('ertele')}>
                Ertele
              </button>
            </>
          )}
          <button className="dugme kucuk tehlike" onClick={sil}>
            <Ikon ad="cop" boyut={15} />
            Sil
          </button>
        </div>
      </div>
    </>
  );
}

/* ---------- Seçiciler ---------- */

function SeciciPenceresi({ baslik, alt, kapat, children }: { baslik: string; alt: string; kapat: () => void; children: ReactNode }) {
  useEsc(kapat);
  return (
    <div className="perde" onClick={kapat}>
      <div className="pencerecik hp-secici" role="dialog" aria-label={baslik} onClick={(e) => e.stopPropagation()}>
        <div>
          <h3>{baslik}</h3>
          <p className="not hp-secici-alt">{alt}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

const SAATLER = ['09:00', '10:00', '14:00', '17:00'];

/**
 * Tarih ve saat: hazır zamanlar (bir tıkla seçilir ve uygulanır), ay takvimi ve saat. Geçmiş günler seçilemez; bugünün
 * geçmiş bir saati seçilebilir (tek seferlik hatırlatıcı kaydedilince hemen hatırlatır).
 */
function ZamanSecici({
  baslik,
  alt,
  ilk,
  hizli,
  uygula,
  kapat,
}: {
  baslik: string;
  alt: string;
  ilk: number;
  /** Hazır zamanlar gösterilsin mi (tekrarlıda başlangıç için anlamsızdır). */
  hizli: boolean;
  uygula: (zaman: number) => Promise<unknown>;
  kapat: () => void;
}) {
  const simdi = Date.now();
  const [gun, setGun] = useState(() => tarihGirdisi(new Date(ilk)));
  const [saat, setSaat] = useState(() => saatGirdisi(new Date(ilk)));
  const { bekle, hata, gonder } = useGonderim(kapat);
  const zaman = girdidenZaman(gun, saat);
  return (
    <SeciciPenceresi baslik={baslik} alt={alt} kapat={kapat}>
      <div className="hp-zaman">
        <Takvim secili={gun} sec={setGun} simdi={simdi} />
        <div className="hp-zaman-yan">
          {hizli && (
            <div className="alan">
              <span id="hp-hizli">Hızlı seç</span>
              <div className="hp-cipler" role="group" aria-labelledby="hp-hizli">
                {hazirZamanlar(simdi).map((z) => (
                  <button key={z.ad} className="kime-cip" disabled={bekle} title={zamanEtiketi(new Date(z.zaman), new Date(simdi))} onClick={() => void gonder(() => uygula(z.zaman))}>
                    {z.ad}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="alan">
            <span id="hp-saat">Saat</span>
            <div className="hp-cipler" role="group" aria-labelledby="hp-saat">
              {SAATLER.map((s) => (
                <button key={s} className="kime-cip" aria-pressed={saat === s} onClick={() => setSaat(s)}>
                  {s}
                </button>
              ))}
              <label>
                <span className="gizli-etiket">Başka saat</span>
                <input className="girdi hp-saat-girdi" type="time" value={saat} onChange={(e) => setSaat(e.target.value)} />
              </label>
            </div>
          </div>
        </div>
      </div>
      <div className={`ozet-kutu${zaman !== null && zaman <= simdi && hizli ? ' uyari' : ''}`} role="status">
        {zaman === null ? (
          'Geçerli bir saat girin.'
        ) : (
          <>
            <span>
              {hizli ? 'Hatırlatma: ' : 'Başlangıç: '}
              <b>{zamanEtiketi(new Date(zaman), new Date(simdi))}</b>
            </span>
            {zaman <= simdi && hizli && <span>Bu zaman geçti; kaydedince hemen hatırlatır.</span>}
          </>
        )}
      </div>
      {hata && <HataKutusu metin={hata} />}
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Vazgeç
        </button>
        <button className="dugme" disabled={bekle || zaman === null} onClick={() => zaman !== null && void gonder(() => uygula(zaman))}>
          Tamam
        </button>
      </div>
    </SeciciPenceresi>
  );
}

/** Ay takvimi; hafta Pazartesi başlar. `secili`: 'YYYY-AA-GG'. */
function Takvim({ secili, sec, simdi }: { secili: string; sec: (gun: string) => void; simdi: number }) {
  const [ay, setAy] = useState(() => {
    const t = new Date(`${secili}T00:00`);
    return new Date(t.getFullYear(), t.getMonth(), 1);
  });
  const bugun = new Date(simdi);
  const bugunA = gunAnahtari(bugun);
  const [yil, a] = [ay.getFullYear(), ay.getMonth()];
  const bosluk = (ay.getDay() + 6) % 7;
  const gunler = Array.from({ length: new Date(yil, a + 1, 0).getDate() }, (_, i) => new Date(yil, a, i + 1));
  const oncekiYok = yil * 12 + a <= bugun.getFullYear() * 12 + bugun.getMonth();
  return (
    <div className="hp-takvim">
      <div className="hp-takvim-ust">
        <button className="ikon-dugme kucuk" aria-label="Önceki ay" disabled={oncekiYok} onClick={() => setAy(new Date(yil, a - 1, 1))}>
          <Ikon ad="geri" boyut={16} />
        </button>
        <span aria-live="polite">{AY_YIL.format(ay)}</span>
        <button className="ikon-dugme kucuk" aria-label="Sonraki ay" onClick={() => setAy(new Date(yil, a + 1, 1))}>
          <Ikon ad="sag" boyut={16} />
        </button>
      </div>
      <div className="hp-takvim-izgara" aria-hidden="true">
        {GUN_KISA.map((g) => (
          <span key={g} className="hp-takvim-gun-adi">
            {g}
          </span>
        ))}
      </div>
      <div className="hp-takvim-izgara" role="group" aria-label="Gün">
        {Array.from({ length: bosluk }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {gunler.map((t) => {
          const deger = tarihGirdisi(t);
          return (
            <button
              key={deger}
              className={`hp-gun${gunAnahtari(t) === bugunA ? ' bugun' : ''}`}
              aria-pressed={deger === secili}
              aria-label={GUN_UZUN.format(t)}
              disabled={gunAnahtari(t) < bugunA}
              onClick={() => sec(deger)}
            >
              {t.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Tekrar seçicisi ---------- */

type Birim = 'dakika' | 'saat' | 'gun' | 'hafta' | 'ay' | 'yil';
const BIRIMLER: [Birim, string][] = [
  ['dakika', 'dakika'],
  ['saat', 'saat'],
  ['gun', 'gün'],
  ['hafta', 'hafta'],
  ['ay', 'ay'],
  ['yil', 'yıl'],
];
type Sira = 1 | 2 | 3 | 4 | -1;
const SIRALAR: Sira[] = [1, 2, 3, 4, -1];

/** "Özel…" tekrarın alanları: girdiler metin olarak tutulur, `ozelTekrar` ile kurala çevrilir. */
interface Ozel {
  birim: Birim;
  her: string;
  gunler: number[];
  /** Ay ve yılda: ayın belirli günü mü, sıralı bir haftanın günü mü. */
  ayTuru: 'gun' | 'sira';
  ayGunu: number;
  sira: Sira;
  siraGunu: number | 'isgunu';
}

const haftaGunu = (t: Date) => ((t.getDay() + 6) % 7) + 1;

function ozelKur(h: Hatirlatici): Ozel {
  const b = new Date(h.baslangic);
  const t = h.tekrar;
  let birim: Birim = 'hafta';
  let her = 1;
  if (t?.t === 'aralik') [birim, her] = t.dk % 60 === 0 ? ['saat', t.dk / 60] : ['dakika', t.dk];
  else if (t?.t === 'gun' || t?.t === 'hafta') [birim, her] = [t.t, t.her];
  else if (t) [birim, her] = t.her % 12 === 0 ? ['yil', t.her / 12] : ['ay', t.her];
  return {
    birim,
    her: String(her),
    gunler: t?.t === 'hafta' ? t.gunler : [haftaGunu(b)],
    ayTuru: t?.t === 'ayGunu' ? 'sira' : 'gun',
    ayGunu: t?.t === 'ay' ? t.gun : b.getDate(),
    sira: t?.t === 'ayGunu' ? t.sira : (Math.min(4, Math.ceil(b.getDate() / 7)) as Sira),
    siraGunu: t?.t === 'ayGunu' ? t.gun : haftaGunu(b),
  };
}

const tamSayi = (s: string, ust: number) => {
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= ust ? n : null;
};

/** Özel tekrarın kuralı; eksik ya da geçersiz alan varsa null. */
function ozelTekrar(o: Ozel): Tekrar | null {
  const her = tamSayi(o.her, o.birim === 'yil' ? 80 : 1000);
  if (her === null) return null;
  if (o.birim === 'dakika' || o.birim === 'saat') return { t: 'aralik', dk: o.birim === 'saat' ? her * 60 : her };
  if (o.birim === 'gun') return { t: 'gun', her };
  if (o.birim === 'hafta') return o.gunler.length === 0 ? null : { t: 'hafta', her, gunler: [...o.gunler].sort((a, b) => a - b) };
  const ay = o.birim === 'yil' ? her * 12 : her;
  return o.ayTuru === 'gun' ? { t: 'ay', her: ay, gun: o.ayGunu } : { t: 'ayGunu', her: ay, sira: o.sira, gun: o.siraGunu };
}

/**
 * Tekrar: başlangıç gününden türetilmiş hazır seçenekler (bir tıkla), az kullanılanlar "Özel…"in içinde. Altında bitiş
 * ve sıradaki iki zaman. Tamam'a basılınca kaydedilir.
 */
function TekrarSecici({ h, uygula, kapat }: { h: Hatirlatici; uygula: (d: Partial<HatirlaticiGirdi>) => Promise<unknown>; kapat: () => void }) {
  const simdi = Date.now();
  /** Tekrar kaldırılırsa hatırlatıcı sıradaki zamanında bir kez gelir (geçmişteki ilk başlangıcında hemen uyarmaz). */
  const tekSefer = h.tekrar ? h.zaman : h.baslangic;
  const secenekler = tekrarSecenekleri(h.baslangic);
  const [secim, setSecim] = useState<number | 'yok' | 'ozel'>(() => {
    if (!h.tekrar) return 'yok';
    const i = secenekler.findIndex((s) => ayniTekrar(s.tekrar, h.tekrar));
    return i === -1 ? 'ozel' : i;
  });
  const [ozel, setOzel] = useState(() => ozelKur(h));
  const [bitisTuru, setBitisTuru] = useState<'yok' | 'tarih' | 'kez'>(!h.bitis ? 'yok' : 'kez' in h.bitis ? 'kez' : 'tarih');
  const [bitisTarih, setBitisTarih] = useState(h.bitis && 'tarih' in h.bitis ? h.bitis.tarih : '');
  const [bitisKez, setBitisKez] = useState(String(h.bitis && 'kez' in h.bitis ? h.bitis.kez : 10));
  const { bekle, hata, gonder } = useGonderim(kapat);
  const ayarla = (d: Partial<Ozel>) => setOzel((o) => ({ ...o, ...d }));

  const tekrar: Tekrar | null | undefined = secim === 'yok' ? undefined : secim === 'ozel' ? ozelTekrar(ozel) : secenekler[secim]!.tekrar;
  let bitis: Bitis | null | undefined;
  if (bitisTuru === 'tarih') bitis = /^\d{4}-\d{2}-\d{2}$/.test(bitisTarih) ? { tarih: bitisTarih } : null;
  else if (bitisTuru === 'kez') bitis = ((k) => (k === null ? null : { kez: k }))(tamSayi(bitisKez, 10_000));
  const gecerli = tekrar !== null && (tekrar === undefined || bitis !== null);
  const kural = { baslangic: h.baslangic, ...(tekrar ? { tekrar } : {}), ...(tekrar && bitis ? { bitis } : {}) };
  const ilk = gecerli ? ilkZaman(kural, simdi) : null;
  const ikinci = tekrar && ilk !== null ? sonraki(kural, ilk) : null;
  const s = new Date(simdi);
  const aylik = ozel.birim === 'ay' || ozel.birim === 'yil';

  return (
    <SeciciPenceresi baslik="Tekrar" alt={`Başlangıç: ${zamanEtiketi(new Date(h.baslangic), s)}`} kapat={kapat}>
      <fieldset className="hp-tekrarlar">
        <legend className="gizli-etiket">Ne sıklıkla</legend>
        <label className="hp-tekrar">
          <input type="radio" name="tekrar" checked={secim === 'yok'} onChange={() => setSecim('yok')} />
          Tekrarlanmaz
        </label>
        {secenekler.map((o, i) => (
          <label key={o.ad} className="hp-tekrar">
            <input type="radio" name="tekrar" checked={secim === i} onChange={() => setSecim(i)} />
            {o.ad}
          </label>
        ))}
        <label className="hp-tekrar" title="2 haftada bir, saatte bir, ayın 2. salısı…">
          <input type="radio" name="tekrar" checked={secim === 'ozel'} onChange={() => setSecim('ozel')} />
          Özel…
        </label>
      </fieldset>

      {secim === 'ozel' && (
        <div className="hp-ozel">
          <div className="hp-cipler">
            <span>Her</span>
            <label>
              <span className="gizli-etiket">Kaç</span>
              <input className="girdi hp-sayi-girdi" type="number" min={1} max={ozel.birim === 'yil' ? 80 : 1000} value={ozel.her} onChange={(e) => ayarla({ her: e.target.value })} />
            </label>
            <div className="hp-cipler" role="group" aria-label="Birim">
              {BIRIMLER.map(([b, ad]) => (
                <button key={b} className="kime-cip" aria-pressed={ozel.birim === b} onClick={() => ayarla({ birim: b })}>
                  {ad}
                </button>
              ))}
            </div>
          </div>
          {ozel.birim === 'hafta' && (
            <div className="hp-cipler" role="group" aria-label="Haftanın günleri">
              {GUN_KISA.map((ad, i) => {
                const g = i + 1;
                const sec = ozel.gunler.includes(g);
                return (
                  <button key={ad} className="kime-cip" aria-pressed={sec} aria-label={GUN_ADLARI[i]} onClick={() => ayarla({ gunler: sec ? ozel.gunler.filter((x) => x !== g) : [...ozel.gunler, g] })}>
                    {ad}
                  </button>
                );
              })}
            </div>
          )}
          {aylik && (
            <>
              <div className="hp-cipler" role="group" aria-label="Gün türü">
                <button className="kime-cip" aria-pressed={ozel.ayTuru === 'gun'} onClick={() => ayarla({ ayTuru: 'gun' })}>
                  Ayın günü
                </button>
                <button className="kime-cip" aria-pressed={ozel.ayTuru === 'sira'} onClick={() => ayarla({ ayTuru: 'sira' })}>
                  Haftanın günü
                </button>
              </div>
              {ozel.ayTuru === 'gun' ? (
                <label className="alan">
                  Ayın kaçıncı günü
                  <select className="girdi" value={ozel.ayGunu} onChange={(e) => ayarla({ ayGunu: Number(e.target.value) })}>
                    {Array.from({ length: 30 }, (_, i) => (
                      <option key={i + 1} value={i + 1}>{`${i + 1}. gün`}</option>
                    ))}
                    <option value={31}>Son gün</option>
                  </select>
                </label>
              ) : (
                <div className="iki-alan">
                  <label className="alan">
                    Kaçıncı
                    <select className="girdi" value={ozel.sira} onChange={(e) => ayarla({ sira: Number(e.target.value) as Sira })}>
                      {SIRALAR.map((x) => (
                        <option key={x} value={x}>
                          {SIRA_ADLARI[x][0]!.toLocaleUpperCase('tr-TR') + SIRA_ADLARI[x].slice(1)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="alan">
                    Hangi gün
                    <select className="girdi" value={ozel.siraGunu} onChange={(e) => ayarla({ siraGunu: e.target.value === 'isgunu' ? 'isgunu' : Number(e.target.value) })}>
                      {GUN_ADLARI.map((ad, i) => (
                        <option key={ad} value={i + 1}>
                          {ad}
                        </option>
                      ))}
                      <option value="isgunu">İş günü</option>
                    </select>
                  </label>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {secim !== 'yok' && (
        <div className="alan">
          <span id="hp-bitis">Bitiş</span>
          <div className="hp-bolumlu" role="group" aria-labelledby="hp-bitis">
            {(
              [
                ['yok', 'Bitmez'],
                ['tarih', 'Tarihte'],
                ['kez', 'Kaç kez'],
              ] as const
            ).map(([k, ad]) => (
              <button key={k} aria-pressed={bitisTuru === k} onClick={() => setBitisTuru(k)}>
                {ad}
              </button>
            ))}
          </div>
          {bitisTuru === 'tarih' && (
            <label className="alan">
              Son gün (dahil)
              <input className="girdi" type="date" value={bitisTarih} onChange={(e) => setBitisTarih(e.target.value)} />
            </label>
          )}
          {bitisTuru === 'kez' && (
            <label className="alan">
              Kaç kez
              <input className="girdi" type="number" min={1} max={10000} value={bitisKez} onChange={(e) => setBitisKez(e.target.value)} />
            </label>
          )}
        </div>
      )}

      <div className={`ozet-kutu${gecerli && ilk === null ? ' uyari' : ''}`} role="status">
        {!gecerli ? (
          <span>Eksik ya da geçersiz alan var.</span>
        ) : !tekrar ? (
          <span>
            Bir kez: <b>{zamanEtiketi(new Date(tekSefer), s)}</b>
          </span>
        ) : (
          <>
            <b>
              {tekrarMetni({ baslangic: h.baslangic, tekrar })}
              {tekrar.t !== 'aralik' && `, ${saatYaz(new Date(h.baslangic))}`}
              {bitis && ` · ${bitisMetni(bitis)}`}
            </b>
            {ilk === null ? (
              <span>Bu tekrarın ileride kalan zamanı yok. Başlangıcı ya da bitişi değiştirin.</span>
            ) : (
              <span>
                Sıradaki: {zamanEtiketi(new Date(ilk), s)}
                {ikinci !== null && `, ardından ${zamanEtiketi(new Date(ikinci), s)}`}
              </span>
            )}
          </>
        )}
      </div>
      {hata && <HataKutusu metin={hata} />}
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Vazgeç
        </button>
        <button
          className="dugme"
          disabled={bekle || !gecerli || (!!tekrar && ilk === null)}
          onClick={() =>
            gecerli && void gonder(() => uygula(tekrar ? { tekrar, bitis: bitis ?? undefined } : { tekrar: undefined, bitis: undefined, baslangic: tekSefer }))
          }
        >
          Tamam
        </button>
      </div>
    </SeciciPenceresi>
  );
}

/** Erteleme: hazır süreler bir tıkla, ya da seçilen bir zaman. */
function ErteleSecici({ h, kapat }: { h: Hatirlatici; kapat: () => void }) {
  const simdi = Date.now();
  const [baska, setBaska] = useState(() => {
    const t = new Date(simdi + 30 * 60_000);
    return `${tarihGirdisi(t)}T${saatGirdisi(t)}`;
  });
  const { bekle, hata, gonder } = useGonderim(kapat);
  const baskaZaman = girdidenZaman(baska.slice(0, 10), baska.slice(11));
  const ertele = (zaman: number) => void gonder(() => api.hatirlaticiErtele(h.id, zaman));
  return (
    <SeciciPenceresi baslik="Ertele" alt={h.baslik} kapat={kapat}>
      <div className="hp-cipler" role="group" aria-label="Hazır süreler">
        {ertelemeSecenekleri(simdi).map((s) => (
          <button key={s.ad} className="kime-cip" disabled={bekle} title={zamanEtiketi(new Date(s.zaman), new Date(simdi))} onClick={() => ertele(s.zaman)}>
            {s.ad}
          </button>
        ))}
      </div>
      <label className="alan">
        Başka zaman
        <input className="girdi" type="datetime-local" value={baska} onChange={(e) => setBaska(e.target.value)} />
      </label>
      {hata && <HataKutusu metin={hata} />}
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Vazgeç
        </button>
        <button className="dugme" disabled={bekle || baskaZaman === null || baskaZaman <= simdi} onClick={() => baskaZaman !== null && ertele(baskaZaman)}>
          Ertele
        </button>
      </div>
    </SeciciPenceresi>
  );
}

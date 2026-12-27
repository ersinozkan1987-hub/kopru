import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as TusOlayi, type MouseEvent as FareOlayi, type ReactNode } from 'react';
import { AYDINLATMA_ADRESI, DURUM_ADI, KOSUL_ADRESI, ONAYCI_GUN, type Durum, type Grup, type Kisi, type ListeKisi, type Vakif } from '@sydv/shared';
import { createPortal } from 'react-dom';
import { kaldirmaBilgisi, type KaldirmaBilgisi } from '../../kaldirma';
import { ALICI_BEKLEME_GUN, type Ben } from '../../ortak';
import { api, hataMetni } from './api';
import { adresSitesi, gunAyYaz, gunKisaAyYaz, haftaGunuYaz, saatYaz } from './bicim';
import { Ikon, type IkonAdi } from './Ikon';

/** Kişiye göre sabit kalan yumuşak avatar renkleri (metin/zemin kontrastı yeterli). */
const RENKLER = [
  ['#E0E9FF', '#1E40AF'],
  ['#FDE7D7', '#9A3412'],
  ['#DCFCE7', '#166534'],
  ['#EDE9FE', '#5B21B6'],
  ['#CFFAFE', '#155E75'],
  ['#FCE7F3', '#9D174D'],
  ['#FEF3C7', '#92400E'],
];

/** Pencere başına fotoğraf önbelleği (ana süreçte de önbellek var). */
const fotoOnbellek = new Map<string, Promise<string | null>>();

function useFoto(id?: number, surum?: number): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!id || !surum) return setUrl(null);
    const anahtar = `${id}:${surum}`;
    let p = fotoOnbellek.get(anahtar);
    if (!p) {
      p = api.foto(id, surum).then(
        // Alınamayan fotoğraf önbellekte kalmaz: sonraki gösterimde yeniden denenir.
        (u) => (u || fotoOnbellek.delete(anahtar), u),
        () => (fotoOnbellek.delete(anahtar), null),
      );
      fotoOnbellek.set(anahtar, p);
    }
    let gecerli = true;
    void p.then((u) => gecerli && setUrl(u));
    return () => {
      gecerli = false;
    };
  }, [id, surum]);
  return url;
}

export function Avatar({
  kisi,
  durum,
  boyut = 44,
  vurgu,
  okunmamis,
  sessiz,
}: {
  kisi: Pick<Kisi, 'ad' | 'soyad'> & Partial<Pick<Kisi, 'id' | 'foto'>>;
  durum?: Durum;
  boyut?: number;
  /** Kendi avatarı: vurgu renginde. */
  vurgu?: boolean;
  /** Liste satırında: okunmamış mesaj sayısı fotoğrafın sol üstünde. */
  okunmamis?: number | undefined;
  sessiz?: boolean | undefined;
}) {
  const url = useFoto(kisi.id, kisi.foto);
  const bas = `${kisi.ad[0] ?? ''}${kisi.soyad[0] ?? ''}`.toLocaleUpperCase('tr-TR');
  const [zemin, yazi] = vurgu ? ['var(--vurgu)', '#FFFFFF'] : RENKLER[(kisi.id ?? 0) % RENKLER.length]!;
  return (
    <span className="avatar" style={{ width: boyut, height: boyut, fontSize: Math.round(boyut * 0.34) }}>
      <span className="avatar-yuz" style={{ background: zemin, color: yazi }}>
        {url ? <img src={url} alt="" draggable={false} /> : bas}
      </span>
      {durum && <span className={`avatar-nokta ${durum}`} title={DURUM_ADI[durum]} />}
      <AvatarRozeti sayi={okunmamis} sessiz={sessiz} />
    </span>
  );
}

export const tamAd = (k: { ad: string; soyad: string }) => `${k.ad} ${k.soyad}`;

/** Büyük harfle saklanan yer adı, Türkçe yazımla: "KARAMÜRSEL" → "Karamürsel", "İZMİT" → "İzmit". */
export const yerAdi = (s: string) =>
  s.toLocaleLowerCase('tr-TR').replace(/(^|[\s(/-])(\p{L})/gu, (_, on: string, harf: string) => on + harf.toLocaleUpperCase('tr-TR'));

/** Vakfın görünen adı: "Gebze SYDV". */
export const sydv = (ad: string) => `${yerAdi(ad)} SYDV`;

/** Grubun türü, satırlarda ve sohbet penceresinin başında görünen adıyla. */
export const grupTuru = (g: Grup) => (g.mudurler ? 'İl grubu' : g.vakif ? 'Vakıf grubu' : g.coklu ? 'Çoklu sohbet' : 'Grup');

/** İl, vakıf adıyla aynıysa (il merkezi vakfı) ikinci kez yazılmaz. */
const ilAyri = (v: Vakif) => !!v.il && v.il.toLocaleUpperCase('tr-TR') !== v.ad.toLocaleUpperCase('tr-TR');

export const vakifAdi = (k: Kisi) => `${yerAdi(k.vakif.ad)}${ilAyri(k.vakif) ? ` / ${yerAdi(k.vakif.il)}` : ''}`;

/** Vakıf ve il: "Derince SYDV · Kocaeli". */
export const vakifSatiri = (k: Kisi) => `${sydv(k.vakif.ad)}${ilAyri(k.vakif) ? ` · ${yerAdi(k.vakif.il)}` : ''}`;

/**
 * Liste satırındaki kimlik, herkes için aynı: "Körfez, Kocaeli · Büro Görevlisi" (il merkezi vakfında "Sakarya · Vakıf
 * Müdürü"). Kendi vakfı ve ili de yazılır ki boşluk "bilgi eksik" sanılmasın. Vakıf önde durur ki uzun ünvan
 * kesildiğinde vakıf görünür kalsın.
 */
export const kimlikSatiri = (k: Kisi) => `${yerAdi(k.vakif.ad)}${ilAyri(k.vakif) ? `, ${yerAdi(k.vakif.il)}` : ''} · ${k.unvan}`;

/** Kişinin durum mesajı: durum renginde küçük etiket. Mesaj yoksa hiçbir şey çizilmez. */
export function DurumEtiketi({ kisi }: { kisi: Pick<ListeKisi, 'durum' | 'durum_mesaji'> }) {
  if (!kisi.durum_mesaji) return null;
  return (
    <span className={`durum-etiketi ${kisi.durum}`} title={kisi.durum_mesaji}>
      <Ikon ad="mesaj" boyut={13} />
      <span>{kisi.durum_mesaji}</span>
    </span>
  );
}

/** Kişinin durumu, renkli noktayla: "Dışarıda"; çevrimdışıysa "Son görülme 5 dk önce". */
export function DurumCipi({ kisi }: { kisi: Pick<ListeKisi, 'durum' | 'son_gorulme'> }) {
  return <span className={`durum-cipi ${kisi.durum}`}>{kisi.durum === 'cevrimdisi' ? sonGorulmeYaz(kisi.son_gorulme) : DURUM_ADI[kisi.durum]}</span>;
}

/** Okunmamış mesaj sayısı: fotoğrafın sol üstünde (durum noktası sağ altta). Sessizdeki sohbette gri. */
export function AvatarRozeti({ sayi, sessiz }: { sayi?: number | undefined; sessiz?: boolean | undefined }) {
  if (!sayi) return null;
  return (
    <span className={`avatar-rozet ${sessiz ? 'sessiz' : ''}`}>
      {sayi > 99 ? '99+' : sayi}
      <span className="gizli-etiket"> okunmamış mesaj</span>
    </span>
  );
}

export function boyutYaz(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

/** Liste için kısa zaman: bugün saat, dün "Dün", bu hafta gün adı, daha eskisi tarih. */
export function zamanKisa(z: string) {
  const t = new Date(z);
  const simdi = new Date();
  const gunFark = Math.floor((new Date(simdi.toDateString()).getTime() - new Date(t.toDateString()).getTime()) / 86_400_000);
  if (gunFark <= 0) return saatYaz(t);
  if (gunFark === 1) return 'Dün';
  if (gunFark < 7) return haftaGunuYaz(t);
  return gunKisaAyYaz(t);
}

/** "Son görülme 5 dk önce" — çevrimdışı kişiler için. */
export function sonGorulmeYaz(z: string | null): string {
  if (!z) return 'Çevrimdışı';
  const t = new Date(z);
  const dk = Math.floor((Date.now() - t.getTime()) / 60_000);
  const saatMetni = saatYaz(t);
  if (dk < 1) return 'Son görülme az önce';
  if (dk < 60) return `Son görülme ${dk} dk önce`;
  const bugun = new Date();
  if (t.toDateString() === bugun.toDateString()) return `Son görülme ${Math.floor(dk / 60)} saat önce`;
  if (t.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return `Son görülme dün ${saatMetni}`;
  return `Son görülme ${gunAyYaz(t)} ${saatMetni}`;
}

/** Liste satırının sağ üstü için kısa son görülme: "az önce", "5 dk önce", "2 sa önce", "Dün", "3 Ara". */
export function sonGorulmeKisa(z: string | null): string {
  if (!z) return 'Çevrimdışı';
  const t = new Date(z);
  const dk = Math.floor((Date.now() - t.getTime()) / 60_000);
  if (dk < 1) return 'az önce';
  if (dk < 60) return `${dk} dk önce`;
  if (t.toDateString() === new Date().toDateString()) return `${Math.floor(dk / 60)} sa önce`;
  return zamanKisa(z);
}

/** Göreli zamanlar ("5 dk önce") güncel kalsın diye dakikada bir yeniden çizdirir. */
export function useDakika(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  return n;
}

/**
 * Sağ tık menüsü: tıklanan noktada açılır, pencere kenarından taşmaz. Dışarı tıklanınca, Esc'ye
 * basılınca, pencere değişince ya da bir seçenek seçilince kapanır.
 */
export function BaglamMenusu({ x, y, kapat, children }: { x: number; y: number; kapat: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [konum, setKonum] = useState({ x, y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setKonum({
      x: Math.max(6, Math.min(x, window.innerWidth - el.offsetWidth - 6)),
      y: Math.max(6, Math.min(y, window.innerHeight - el.offsetHeight - 6)),
    });
  }, [x, y]);
  useEffect(() => {
    const disari = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && kapat();
    const tus = (e: KeyboardEvent) => e.key === 'Escape' && kapat();
    window.addEventListener('mousedown', disari);
    window.addEventListener('keydown', tus);
    window.addEventListener('blur', kapat);
    window.addEventListener('resize', kapat);
    window.addEventListener('wheel', kapat);
    return () => {
      window.removeEventListener('mousedown', disari);
      window.removeEventListener('keydown', tus);
      window.removeEventListener('blur', kapat);
      window.removeEventListener('resize', kapat);
      window.removeEventListener('wheel', kapat);
    };
  }, [kapat]);
  return (
    <div ref={ref} role="menu" className="menu" style={{ left: konum.x, top: konum.y }} onClick={kapat}>
      {children}
    </div>
  );
}

/**
 * Onay penceresi (Windows kutusu yerine). Belgenin gövdesine çizilir; Esc, dışarı tıklama ve
 * Vazgeç kapatır. Odak Vazgeç'tedir: Enter'a yanlışlıkla basmak bir şeyi silmez.
 */
export function Onay({
  ikon,
  tehlike = false,
  baslik,
  children,
  not,
  notUyari = false,
  onayMetni,
  onayla,
  kapat,
  vazgecMetni = 'Vazgeç',
  vazgec,
  ikinci,
}: {
  ikon: IkonAdi;
  tehlike?: boolean;
  baslik: string;
  children: ReactNode;
  not?: ReactNode;
  notUyari?: boolean;
  onayMetni: string;
  onayla: () => unknown;
  kapat: () => void;
  /** Sol düğme; verilmezse yalnızca kapatır. */
  vazgecMetni?: string;
  vazgec?: () => unknown;
  /** Üçüncü seçenek (ör. "Benden sil"): düğmeler alt alta dizilir, onay en üstte, Vazgeç en altta. */
  ikinci?: { metin: string; yap: () => unknown };
}) {
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');
  useEsc(kapat);
  /**
   * İşlem başarılıysa pencere kapanır; hata verirse açık kalır ve hatayı gösterir (başarılı gibi kapanmaz).
   * İşlem `false` dönerse de kapanmaz: iş bitmedi, çağıran bir sonraki adımı (ör. PIN) kendisi gösterir.
   */
  async function calistir(f: () => unknown) {
    setBekle(true);
    setHata('');
    try {
      if ((await f()) !== false) kapat();
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setBekle(false);
    }
  }
  const evet = () => calistir(onayla);
  const vazgecDugmesi = (
    <button className="dugme ikincil" onClick={vazgec ? () => void calistir(vazgec) : kapat} disabled={bekle} autoFocus>
      {vazgecMetni}
    </button>
  );
  const onayDugmesi = (
    <button className={`dugme ${tehlike ? 'kirmizi' : ''}`} onClick={() => void evet()} disabled={bekle}>
      {onayMetni}
    </button>
  );
  return createPortal(
    <div className="perde" onClick={(e) => (e.stopPropagation(), !bekle && kapat())}>
      <div className="onay" role="alertdialog" aria-modal="true" aria-label={baslik} onClick={(e) => e.stopPropagation()}>
        <span className={`onay-ikon ${tehlike ? 'tehlike' : ''}`}>
          <Ikon ad={ikon} boyut={24} />
        </span>
        <div className="onay-metin">
          <h2>{baslik}</h2>
          <p>{children}</p>
        </div>
        {not && (
          <div className={`onay-not ${notUyari ? 'uyari' : ''}`}>
            <Ikon ad="bilgi" boyut={15} />
            <span>{not}</span>
          </div>
        )}
        {hata && <HataKutusu metin={hata} />}
        {ikinci ? (
          <div className="onay-dugmeler alt-alta">
            {onayDugmesi}
            <button className="dugme ikincil" onClick={() => void calistir(ikinci.yap)} disabled={bekle}>
              {ikinci.metin}
            </button>
            {vazgecDugmesi}
          </div>
        ) : (
          <div className="onay-dugmeler">
            {vazgecDugmesi}
            {onayDugmesi}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Bilgisayar adı satır sonunda tireden bölünmesin ("EV-DIZUSTU"): bölünmez tire. */
export const bilgisayarAdi = (ad: string) => ad.replace(/-/g, '\u2011');

/** Hesabı bu bilgisayardan kaldırınca ne olur (bkz. kaldirmaBilgisi). Öteki bilgisayarlar sorulamadıysa koşullu yazılır. */
function KaldirmaSonuclari({ k }: { k: KaldirmaBilgisi }) {
  const kimden = { mudur: 'vakıf müdürünüzün onayı gerekir.', yonetim: 'Köprü yönetiminin onayı gerekir.', sunucu: 'Köprü sunucusundan onay gerekir; Köprü’de buna kimse karar veremez.' }[k.karar];
  const giris = k.onayci ? (
    <>
      Yeniden girmek için T.C. kimlik numaranız ve <b>{bilgisayarAdi(k.onayci)}</b> bilgisayarınızdan onay gerekir.
    </>
  ) : (
    `${k.son || k.bilinmiyor ? '' : `Öteki bilgisayarınızda Köprü’yü ${ONAYCI_GUN} günden uzun süredir açmadığınız için girişinizi oradan onaylayamazsınız. `}Yeniden girmek için T.C. kimlik numaranız ve ${kimden}`
  );
  return (
    <ul className="kaldirma-liste">
      {k.son && (
        <li className="uyari">
          <Ikon ad="uyari" boyut={18} />
          <span>
            <b>Hesabınızın açık olduğu son bilgisayar bu.</b>
          </span>
        </li>
      )}
      {k.bilinmiyor && (
        <li className="gri">
          <Ikon ad="bilgi" boyut={18} />
          <span>Bağlantı olmadığı için öteki bilgisayarlarınıza bakılamadı. Köprü’yü başka bir bilgisayarda kullanıyorsanız yazışmalarınız oradan gelir; kullanmıyorsanız aşağıdakiler geçerlidir.</span>
        </li>
      )}
      <li>
        <Ikon ad="onay" boyut={18} />
        <span>Hesabınız, kişileriniz ve gruplarınız durur.</span>
      </li>
      {k.onayci ? (
        <li>
          <Ikon ad="tekrar" boyut={18} />
          <span>
            Yazışmalarınız ve hatırlatıcılarınız <b>{bilgisayarAdi(k.onayci)}</b> bilgisayarınızdan yeniden gelir.
          </span>
        </li>
      ) : (
        <li className="uyari">
          <Ikon ad="cop" boyut={18} />
          <span>
            {k.son || k.bilinmiyor ? (
              <>
                Mesaj geçmişiniz ve hatırlatıcılarınız <b>kalıcı olarak silinir</b>; hiçbir yerden geri gelmez.
              </>
            ) : (
              'Bu bilgisayardaki mesaj geçmişiniz ve hatırlatıcılarınız silinir.'
            )}
          </span>
        </li>
      )}
      <li className="gri">
        <Ikon ad="kimlik" boyut={18} />
        <span>{giris}</span>
      </li>
      {!k.onayci && k.yetki && (
        <li className="uyari">
          <Ikon ad="kalkan" boyut={18} />
          <span>
            Yetkiniz (<b>{k.yetki}</b>) yeni bilgisayara geçmez; {k.karar === 'sunucu' ? 'sunucudan yeniden verilmesi' : 'Köprü yönetiminin yeniden vermesi'}{' '}
            gerekir.
          </span>
        </li>
      )}
      {(k.son || k.bilinmiyor) && (
        <li className="gri">
          <Ikon ad="saat" boyut={18} />
          <span>Siz yeniden girene dek size yazılan mesajlar en çok {ALICI_BEKLEME_GUN} gün gönderenlerin bilgisayarında bekler.</span>
        </li>
      )}
    </ul>
  );
}

/**
 * Hesabı bu bilgisayardan kaldırma penceresi: "Hesabımı bu bilgisayardan kaldır" ve "PIN'imi unuttum". Neyin kalacağını,
 * yazışmaların geri gelip gelmeyeceğini, yeniden girişe kimin karar vereceğini ve yeni bilgisayara geçmeyen yetkiyi
 * yazar. `bilgi` gelene dek kaldırma düğmesi kapalıdır.
 */
export function KaldirmaPenceresi({
  ikon,
  baslik,
  aciklama,
  bilgi,
  not,
  onayMetni,
  vazgecMetni = 'Vazgeç',
  altAlta = false,
  kapat,
}: {
  ikon: IkonAdi;
  baslik: string;
  aciklama: ReactNode;
  bilgi: KaldirmaBilgisi | null;
  not?: ReactNode;
  onayMetni: string;
  vazgecMetni?: string;
  /** Uzun düğme metinleri: düğmeler alt alta, kaldırma üstte. */
  altAlta?: boolean;
  kapat: () => void;
}) {
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');
  useEsc(kapat);
  async function kaldir() {
    setBekle(true);
    setHata('');
    try {
      await api.kaldir();
      kapat();
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setBekle(false);
    }
  }
  const vazgecDugmesi = (
    <button className="dugme ikincil" onClick={kapat} disabled={bekle} autoFocus>
      {vazgecMetni}
    </button>
  );
  const kaldirDugmesi = (
    <button className="dugme kirmizi" onClick={() => void kaldir()} disabled={bekle || !bilgi}>
      {onayMetni}
    </button>
  );
  return createPortal(
    <div className="perde" onClick={(e) => (e.stopPropagation(), !bekle && kapat())}>
      <div className="onay" role="alertdialog" aria-modal="true" aria-label={baslik} onClick={(e) => e.stopPropagation()}>
        <span className="onay-ikon tehlike">
          <Ikon ad={ikon} boyut={24} />
        </span>
        <div className="onay-metin">
          <h2>{baslik}</h2>
          <p>{aciklama}</p>
        </div>
        {bilgi ? <KaldirmaSonuclari k={bilgi} /> : <p className="kaldirma-bekle">Bilgisayarlarınıza bakılıyor…</p>}
        {not && (
          <div className="onay-not">
            <Ikon ad="bilgi" boyut={15} />
            <span>{not}</span>
          </div>
        )}
        {hata && <HataKutusu metin={hata} />}
        {altAlta ? (
          <div className="onay-dugmeler alt-alta">
            {kaldirDugmesi}
            {vazgecDugmesi}
          </div>
        ) : (
          <div className="onay-dugmeler">
            {vazgecDugmesi}
            {kaldirDugmesi}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Ayarlardaki "Hesabımı bu bilgisayardan kaldır" onayı: hesabın öteki bilgisayarları pencere açılınca sorulur. */
export function KaldirOnayi({ ben, kapat }: { ben: Ben | null; kapat: () => void }) {
  const [bilgi, setBilgi] = useState<KaldirmaBilgisi | null>(null);
  useEffect(() => {
    let gecerli = true;
    void api.cihazlarim().then(
      (l) => gecerli && setBilgi(kaldirmaBilgisi(ben, l)),
      () => gecerli && setBilgi(kaldirmaBilgisi(ben, null)),
    );
    return () => {
      gecerli = false;
    };
  }, [ben]);
  return (
    <KaldirmaPenceresi
      ikon="kullaniciSil"
      baslik="Hesabınız bu bilgisayardan kaldırılsın mı?"
      aciklama="Köprü bu bilgisayardaki oturumunuzu kapatır."
      bilgi={bilgi}
      not={
        <>
          Yalnızca kapatmak istiyorsanız <b>Programı kapat</b>’ı seçin.
        </>
      }
      onayMetni="Kaldır"
      kapat={kapat}
    />
  );
}

/** Ayarlardaki ve tepsideki "Programı kapat" onayı. */
export function KapatOnayi({ kapat }: { kapat: () => void }) {
  return (
    <Onay
      ikon="guc"
      baslik="Köprü kapatılsın mı?"
      not={
        <>
          Pencereyi yalnızca gizlemek için sağ üstteki <b>×</b> düğmesini kullanın.
        </>
      }
      onayMetni="Kapat"
      onayla={() => api.cikis()}
      kapat={kapat}
    >
      Kapalıyken mesaj bildirimi ve hatırlatma alamazsınız. Mesajlarınız kaybolmaz, program açılınca gelir.
    </Onay>
  );
}

/** Esc ile kapatır; `etkin` yanlışken (üstte başka pencere açıkken) dinlemez. */
export function useEsc(kapat: () => void, etkin = true) {
  useEffect(() => {
    if (!etkin) return;
    const tus = (e: KeyboardEvent) => e.key === 'Escape' && kapat();
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [kapat, etkin]);
}

/**
 * Listeden satır kaldıran ya da ilerleten düğmenin olayları: çift tıklamanın ikincisi ve basılı kalan Enter sayılmaz. İlk
 * tıklamayla satır kalkınca sıradakinin düğmesi imlecin altına gelir; ikinci tıklama onu da tamamlardı.
 */
export const tekTik = (f: () => void) => ({
  onClick: (e: FareOlayi) => void (e.detail < 2 && f()),
  onKeyDown: (e: TusOlayi) => void (e.repeat && e.key === 'Enter' && e.preventDefault()),
});

/**
 * Bu pencerede gönderilmemiş yazı var: ana süreç, bilgisayar boştayken güncelleme kurup programı yeniden açmayı bekletir
 * (bkz. main/taslak.ts). `yazi` değiştikçe bildirilir: uzun süredir dokunulmayan yazı güncellemeyi sonsuza dek bekletmez.
 */
export function useTaslak(dolu: boolean, ...yazi: unknown[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `yazi` yalnızca değiştiğini anlamak içindir
  useEffect(() => void api.taslakBildir(dolu), [dolu, ...yazi]);
  useEffect(() => () => api.taslakBildir(false), []);
}

/** Pencerecik formlarının gönderimi: işi yapar, başarılıysa kapatır; hata olursa gösterir ve düğmeyi yeniden açar. */
export function useGonderim(kapat: () => void) {
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');
  async function gonder(is: () => Promise<unknown>) {
    setHata('');
    setBekle(true);
    try {
      await is();
      kapat();
    } catch (h) {
      setHata(hataMetni(h));
      setBekle(false);
    }
  }
  return { bekle, hata, gonder };
}

export function HataKutusu({ metin }: { metin: string }) {
  return (
    <div className="kutu hata" role="alert">
      <Ikon ad="uyari" boyut={16} />
      {metin}
    </div>
  );
}

/** Alttan açılan panellerin tutamağı ve başlığı: ikon, ad, alt yazı, kapat düğmesi. */
export function PanelBasligi({ ikon, baslik, altBaslik, kapat }: { ikon: IkonAdi; baslik: string; altBaslik: string; kapat: () => void }) {
  return (
    <>
      <div className="panel-tutamak" />
      <div className="yonetim-baslik">
        <span className="bilgi-ikon renk-vurgu">
          <Ikon ad={ikon} boyut={20} />
        </span>
        <div className="satir-orta">
          <div className="profil-ad">{baslik}</div>
          <div className="alt-yazi">{altBaslik}</div>
        </div>
        <button className="ikon-dugme kucuk dolgu" aria-label="Kapat" onClick={kapat}>
          <Ikon ad="kapat" boyut={16} />
        </button>
      </div>
    </>
  );
}

/** Ortada açılan küçük pencere; dışına tıklayınca ya da Esc ile kapanır. */
export function Pencerecik({ baslik, kapat, children }: { baslik: string; kapat: () => void; children: ReactNode }) {
  useEsc(kapat);
  return (
    <div className="perde" onClick={(e) => (e.stopPropagation(), kapat())}>
      <div className="pencerecik" role="dialog" aria-label={baslik} onClick={(e) => e.stopPropagation()}>
        <h3>{baslik}</h3>
        {children}
      </div>
    </div>
  );
}

/**
 * İl seçimi (yönetici atarken, duyuruyu illere gönderirken): seçilen iller ve aramaya uyanlar çip olarak görünür, basınca
 * seçilir ya da bırakılır. Seçenek azsa (il sorumlusunun illeri) arama kutusu çıkmaz, hepsi gösterilir. `tumu` verilirse
 * başta bir çip daha durur: hiç il seçili değilken basılıdır ("Tüm Türkiye"), basınca seçimi boşaltır.
 */
export function IlSecici({ iller, secili, setSecili, tumu }: { iller: string[]; secili: string[]; setSecili: (l: string[]) => void; tumu?: string }) {
  const [q, setQ] = useState('');
  const az = iller.length <= 12;
  const aranan = q.trim().toLocaleUpperCase('tr-TR');
  const gorunen = az ? iller : iller.filter((il) => secili.includes(il) || (aranan && il.toLocaleUpperCase('tr-TR').includes(aranan)));
  const degistir = (il: string) => (setSecili(secili.includes(il) ? secili.filter((x) => x !== il) : [...secili, il]), setQ(''));
  return (
    <>
      {!az && (
        <label className="arama-alani cerceveli">
          <Ikon ad="ara" />
          <span className="gizli-etiket">İl ara</span>
          <input placeholder="İl yazın" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      )}
      <div className="duyuru-kime" role="group" aria-label="İller">
        {tumu && (
          <button type="button" className="kime-cip" aria-pressed={secili.length === 0} onClick={() => setSecili([])}>
            {tumu}
          </button>
        )}
        {gorunen.map((il) => (
          <button type="button" key={il} className="kime-cip" aria-pressed={secili.includes(il)} onClick={() => degistir(il)}>
            {il}
          </button>
        ))}
      </div>
    </>
  );
}

/**
 * Duyuru ya da mesaj metnindeki http(s) adresi: tıklanınca varsayılan tarayıcıda açılır. Yazısı adresin kendisidir
 * (arkasına başka adres gizlenemez); pencere kendi içinde hiçbir adrese gitmez. `bdi` adresi çevresindeki yön
 * karakterlerinden ayırır: önüne konan bir RLO onu tersten, başka bir adres gibi çizdiremez. İpucu gidilecek siteyi yazar.
 */
export function AdresBaglantisi({ adres, children }: { adres: string; children?: ReactNode }) {
  const site = adresSitesi(adres);
  return (
    <bdi dir="ltr">
      <a
        href={adres}
        title={site ? `Tarayıcıda aç: ${site}` : 'Tarayıcıda aç'}
        onClick={(e) => {
          e.preventDefault();
          void api.baglantiAc(adres).catch(() => {});
        }}
      >
        {children ?? adres}
      </a>
    </bdi>
  );
}

/** Aydınlatma Metni ya da Kullanım Koşulları: varsayılan tarayıcıda açılır. */
export function MetinBaglantisi({ adres, children }: { adres: string; children: ReactNode }) {
  return (
    <button type="button" className="metin-baglanti" onClick={() => void api.baglantiAc(adres)}>
      {children}
    </button>
  );
}

/**
 * Metinleri henüz kabul etmemiş (ya da eski sürümünü kabul etmiş) üyeye açılışta gösterilir; kabul edilmeden kapanmaz.
 * `guncellendi`: üye önceki bir sürümü kabul etmişti; pencere metinlerin değiştiğini ve değişikliğin nerede yazdığını söyler.
 */
export function MetinKabul({ guncellendi }: { guncellendi: boolean }) {
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');
  const kabul = () => {
    setBekle(true);
    setHata('');
    api.kosulKabul().catch((e) => (setHata(hataMetni(e)), setBekle(false)));
  };
  return createPortal(
    <div className="perde">
      <div className="onay" role="alertdialog" aria-modal="true" aria-label="Aydınlatma Metni ve Kullanım Koşulları">
        <span className="onay-ikon">
          <Ikon ad="kalkan" boyut={24} />
        </span>
        <div className="onay-metin">
          <h2>Aydınlatma Metni ve Kullanım Koşulları</h2>
          <p>
            {guncellendi
              ? 'Aydınlatma Metni’ni ve Kullanım Koşulları’nı güncelledik. Neyin değiştiği iki metnin de “Değişiklikler” bölümünde yazar. Devam etmek için metinleri okuyup kabul edin.'
              : 'Köprü’nün kişisel verilerinizi nasıl işlediğini ve kullanım kurallarını iki metinde topladık. Devam etmek için metinleri okuyup kabul edin.'}
          </p>
        </div>
        <div className="metin-satirlari">
          <MetinBaglantisi adres={AYDINLATMA_ADRESI}>Aydınlatma Metni’ni oku</MetinBaglantisi>
          <MetinBaglantisi adres={KOSUL_ADRESI}>Kullanım Koşulları’nı oku</MetinBaglantisi>
        </div>
        {hata && <HataKutusu metin={hata} />}
        <div className="onay-dugmeler">
          <button className="dugme ikincil" onClick={() => void api.cikis()} disabled={bekle}>
            Programı kapat
          </button>
          <button className="dugme" onClick={kabul} disabled={bekle}>
            Kabul ediyorum
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

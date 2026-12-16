import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { DURUM_ADI, type GrupAyrinti, type ListeKisi } from '@sydv/shared';
import { HAZIR_IFADELER, type GecmisKayit, type MesajDurumu, type Yukleme } from '../../ortak';
import { hataMetni } from './api';
import { baglantiParcalari, bulunanParcalar } from './bicim';
import { Ikon, Tik } from './Ikon';
import { IfadeSimge, ifadeAdi } from './IfadeSimge';
import { GrupAvatar } from './Grup';
import { AdresBaglantisi, Avatar, BaglamMenusu, boyutYaz, sonGorulmeYaz, sydv, vakifAdi, vakifSatiri, tamAd } from './ortak';

/* Sohbet penceresinin durum tutmayan parçaları; durum ve olaylar Sohbet.tsx'te. */

const ISARET_ADI: Record<MesajDurumu, string> = {
  gonderiliyor: 'Gönderiliyor (bağlantı gelince gönderilecek)',
  gonderildi: 'Sunucuya ulaştı, kişinin bilgisayarı kapalı',
  teslim: 'Kişiye ulaştı',
  okundu: 'Okundu',
  hata: 'Gönderilemedi',
};

/** Grupta tik bütün üyelere göre ilerler; kimin aldığı ve okuduğu "Mesaj bilgisi"nde görünür. */
const GRUP_ISARET_ADI: Partial<Record<MesajDurumu, string>> = {
  gonderildi: 'Gönderildi; henüz herkese ulaşmadı',
  teslim: 'Herkese ulaştı',
  okundu: 'Herkes okudu',
};

/** Yazarken eklenebilen ifadeler. */
export const EMOJILER = [
  '😀',
  '😃',
  '😄',
  '😁',
  '😆',
  '😅',
  '😂',
  '🙂',
  '😉',
  '😊',
  '😇',
  '🥰',
  '😍',
  '😘',
  '😋',
  '😎',
  '🤗',
  '🤔',
  '🤨',
  '😐',
  '🙄',
  '😏',
  '😔',
  '😢',
  '😭',
  '😤',
  '😡',
  '😱',
  '😴',
  '🤒',
  '🥳',
  '😮',
  '👍',
  '👎',
  '👌',
  '✌️',
  '🤝',
  '👏',
  '🙌',
  '🙏',
  '💪',
  '👋',
  '❤️',
  '💔',
  '🔥',
  '⭐',
  '✅',
  '❌',
  '🎉',
  '🌹',
  '☕',
  '🍰',
  '📌',
  '📎',
  '📄',
  '📅',
  '⏰',
  '📞',
  '💡',
  '⚠️',
];

const uzanti = (ad: string) => (/\.([a-z0-9]{1,5})$/i.exec(ad)?.[1] ?? 'DOSYA').toUpperCase().slice(0, 4);

export function Isaret({ durum, grupta }: { durum: MesajDurumu; grupta: boolean }) {
  const baslik = (grupta && GRUP_ISARET_ADI[durum]) || ISARET_ADI[durum];
  return (
    <span className={`isaret ${durum}`} title={baslik}>
      {durum === 'gonderiliyor' ? (
        <Ikon ad="saat" boyut={12} />
      ) : durum === 'hata' ? (
        <Ikon ad="uyari" boyut={12} />
      ) : (
        <Tik cift={durum !== 'gonderildi'} title={baslik} />
      )}
    </span>
  );
}

export type Adli = Pick<ListeKisi, 'ad' | 'soyad'> & Partial<Pick<ListeKisi, 'id' | 'foto'>>;
/** Gruptan ayrılmış birinin mesajı ya da ifadesi. */
export const ESKI_UYE: Adli = { ad: 'Eski', soyad: 'üye' };

/** Balonun sol altındaki ifade rozeti; tıklanınca kimin hangi ifadeyi bıraktığını gösteren kart açılır. */
export function IfadeRozet({
  ben,
  digerleri,
  acik,
  ac,
  kaldir,
}: {
  ben?: string;
  /** Benim dışımdakilerin ifadeleri: kişisel sohbette karşı kişi, grupta üyeler. */
  digerleri: { kim: string; kisi: Adli; ifade: string }[];
  acik: boolean;
  ac: () => void;
  kaldir: () => void;
}) {
  const kart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (acik) kart.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [acik]);
  const farkli = [...new Set([...digerleri.map((x) => x.ifade), ben].filter((x): x is string => !!x))];
  const sayi = (ben ? 1 : 0) + digerleri.length;
  const ozet = [...digerleri.map((x) => `${x.kisi.ad}: ${ifadeAdi(x.ifade)}`), ben && `Siz: ${ifadeAdi(ben)}`].filter(Boolean).join(' · ');
  return (
    <div className="ifade-alan">
      <button className={`ifade-rozet ${ben ? 'benim' : ''}`} aria-label={`İfadeler: ${ozet}`} title={ozet} aria-expanded={acik} onClick={ac}>
        {farkli.map((e) => (
          <span key={e} className="ifade-yuva">
            <IfadeSimge ifade={e} boyut={18} />
          </span>
        ))}
        <b>{sayi}</b>
      </button>
      {acik && (
        <div className="ifade-kart" ref={kart}>
          {digerleri.map((x) => (
            <div key={x.kim} className="ifade-kisi">
              <Avatar kisi={x.kisi} boyut={28} />
              <span className="ad">
                {x.kisi.ad} {x.kisi.soyad}
              </span>
              <IfadeSimge ifade={x.ifade} boyut={22} />
            </div>
          ))}
          {ben && (
            <button className="ifade-kisi" onClick={kaldir}>
              <Avatar kisi={{ ad: 'Siz', soyad: '' }} boyut={28} vurgu />
              <span className="ad">
                Siz
                <small>Kaldırmak için tıklayın</small>
              </span>
              <IfadeSimge ifade={ben} boyut={22} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Balonun yanında açılan ifade seçicisi: hazır ifadeler, "+" ile bütün liste. */
export function IfadeSecici({
  benim,
  asagi,
  genis,
  sec,
  genislet,
}: {
  /** Bu mesaja benim bıraktığım ifade. */
  benim?: string;
  asagi: boolean;
  genis: boolean;
  sec: (ifade: string) => void;
  genislet: (dugme: Element) => void;
}) {
  return (
    <div className={`ifade-secici ${asagi ? 'asagi' : ''}`} role="menu" aria-label="İfade seç">
      <div className="ifade-hazir">
        {HAZIR_IFADELER.map((e) => (
          <button key={e} role="menuitem" aria-label={ifadeAdi(e)} data-ad={ifadeAdi(e)} className={benim === e ? 'secili' : ''} onClick={() => sec(e)}>
            <IfadeSimge ifade={e} boyut={28} />
          </button>
        ))}
        <span className="ifade-ayrac" />
        <button
          className={`ifade-arti ${genis ? 'acik' : ''}`}
          aria-label="Diğer ifadeler"
          title="Diğer ifadeler"
          aria-expanded={genis}
          onClick={(e) => genislet(e.currentTarget)}
        >
          <Ikon ad="arti" boyut={18} />
        </button>
      </div>
      {genis && (
        <div className="ifade-tum">
          {EMOJILER.map((e) => (
            <button key={e} role="menuitem" className={benim === e ? 'secili' : ''} onClick={() => sec(e)}>
              {e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Metinde aranan geçen yerler işaretlenir; `aranan` katlanmış olmalıdır (bkz. katla). */
export function Vurgulu({ metin, aranan }: { metin: string; aranan: string }) {
  if (!aranan) return <>{metin}</>;
  return (
    <>
      {bulunanParcalar(metin, aranan).map((p, i) => (p.bulunan ? <mark key={i}>{p.m}</mark> : p.m))}
    </>
  );
}

/** Mesaj metni: http(s) adresleri tarayıcıda açılan bağlantı olur; aranan geçen yerler bağlantının içinde de işaretlenir. */
export function MesajMetni({ metin, aranan }: { metin: string; aranan: string }) {
  return (
    <>
      {baglantiParcalari(metin).map((p, i) =>
        p.bag ? (
          <AdresBaglantisi key={i} adres={p.m}>
            <Vurgulu metin={p.m} aranan={aranan} />
          </AdresBaglantisi>
        ) : (
          <Vurgulu key={i} metin={p.m} aranan={aranan} />
        ),
      )}
    </>
  );
}

/** `ac`: önizlemesi olan fotoğrafı pencerede büyütür; verilmezse fotoğraf da kart olarak görünür. */
export function DosyaKarti({
  dosya,
  kaydet,
  ac,
  aranan = '',
}: {
  dosya: NonNullable<GecmisKayit['dosya']>;
  kaydet: () => void;
  ac?: (() => void) | undefined;
  aranan?: string;
}) {
  // Önizleme gönderenin küçülttüğü resimdir (JPEG): burada, korumalı pencere sürecinde çözülür.
  if (dosya.onizleme && ac)
    return (
      <button className="foto" aria-label={`${dosya.ad} fotoğrafını büyüt`} title={`${dosya.ad} · ${boyutYaz(dosya.boyut)}\nBüyütmek için tıklayın`} onClick={ac}>
        <img src={`data:image/jpeg;base64,${dosya.onizleme}`} alt="" draggable={false} />
      </button>
    );
  return (
    <div className="dosya-kart">
      <span className="dosya-tur">{uzanti(dosya.ad)}</span>
      <div className="dosya-bilgi">
        <div className="dosya-ad" title={dosya.ad}>
          <Vurgulu metin={dosya.ad} aranan={aranan} />
        </div>
        <div className="dosya-boyut">{boyutYaz(dosya.boyut)} · şifreli</div>
      </div>
      <button className="ikon-dugme kaydet" aria-label="Dosyayı kaydet" title="Dosyayı kaydet" onClick={kaydet}>
        <Ikon ad="indir" />
      </button>
    </div>
  );
}

/**
 * Pencerenin üst şeridi: grupta ad ve üyeler, kişisel sohbette kişi, favori ve güvenlik numarası; ikisinde de
 * sohbette arama ve sessize alma. "Kişi ekle" kişisel sohbette çoklu sohbet açar, çoklu sohbette kişi ekler.
 */
export function SohbetUstu({
  grup,
  kisi,
  uyeDegil,
  uyelerAcik,
  uyeleriAc,
  kisiEkle,
  numaraAcik,
  favoriDegistir,
  numaraDegistir,
  aramaAcik,
  aramaDegistir,
  sessiz,
  sessizDegistir,
}: {
  grup: GrupAyrinti | null;
  kisi: ListeKisi | null;
  uyeDegil: boolean;
  uyelerAcik: boolean;
  uyeleriAc: () => void;
  kisiEkle: () => void;
  numaraAcik: boolean;
  favoriDegistir: () => void;
  numaraDegistir: () => void;
  aramaAcik: boolean;
  aramaDegistir: () => void;
  sessiz: boolean;
  sessizDegistir: () => void;
}) {
  const ortakDugmeler = (
    <>
      <button className={`ikon-dugme ${aramaAcik ? 'vurgulu' : 'dolgu'}`} aria-label="Bu sohbette ara" title="Bu sohbette ara (Ctrl+F)" onClick={aramaDegistir}>
        <Ikon ad="ara" />
      </button>
      <button
        className={`ikon-dugme ${sessiz ? 'vurgulu' : 'dolgu'}`}
        aria-label={sessiz ? 'Sesi aç' : 'Sessize al'}
        aria-pressed={sessiz}
        title={sessiz ? 'Sessizde: bu sohbetten bildirim gelmez. Sesi açmak için tıklayın.' : 'Sessize al: bu sohbetten bildirim gelmez'}
        onClick={sessizDegistir}
      >
        <Ikon ad={sessiz ? 'sessiz' : 'ses'} />
      </button>
    </>
  );
  const ekleDugmesi = (aciklama: string) => (
    <button className="ikon-dugme dolgu" aria-label="Kişi ekle" title={aciklama} onClick={kisiEkle}>
      <Ikon ad="kisiEkle" />
    </button>
  );
  return (
    <div className="sohbet-ust">
      {grup ? (
        <>
          <GrupAvatar coklu={grup.coklu} />
          <div className="profil-bilgi">
            <div className="profil-ad">{grup.ad}</div>
            <div className="alt-yazi">
              {`${grup.vakif ? 'Vakıf grubu' : grup.coklu ? 'Çoklu sohbet' : 'Grup'} · ${uyeDegil ? (grup.coklu ? 'çıktınız' : 'üyesi değilsiniz') : `${grup.uye_sayisi} üye`}`}
            </div>
            {/* Üye değilken eldeki liste yalnızca yazışmada mesajı olanlardır; üye listesi gibi gösterilmez. */}
            {!uyeDegil && (
              <div className="alt-yazi" title={grup.uyeler.map((u) => tamAd(u)).join(', ')}>
                {grup.uyeler.map((u) => u.ad).join(', ')}
              </div>
            )}
            {grup.coklu && !uyeDegil && <div className="alt-yazi coklu-uyari">Pencereyi kapatınca bu sohbetten çıkarsınız.</div>}
          </div>
          {ortakDugmeler}
          {grup.coklu && !uyeDegil && ekleDugmesi('Kişi ekle')}
          <button
            className={`ikon-dugme ${uyelerAcik ? 'vurgulu' : 'dolgu'}`}
            aria-label="Grup üyeleri"
            title="Grup üyeleri"
            disabled={uyeDegil}
            onClick={uyeleriAc}
          >
            <Ikon ad="kisiler" />
          </button>
        </>
      ) : (
        kisi && (
          <>
            <Avatar kisi={kisi} durum={kisi.durum} />
            <div className="profil-bilgi">
              <div className="profil-ad">{tamAd(kisi)}</div>
              <div className="alt-yazi" title={kisi.durum_mesaji}>
                {`${kisi.durum === 'cevrimdisi' ? sonGorulmeYaz(kisi.son_gorulme) : DURUM_ADI[kisi.durum]}${kisi.durum_mesaji ? ` · ${kisi.durum_mesaji}` : ''}`}
              </div>
              <div className="alt-yazi">{`${kisi.unvan} · ${vakifAdi(kisi)}`}</div>
            </div>
            {ortakDugmeler}
            {!kisi.engelli && ekleDugmesi('Kişi ekle: seçtiklerinizle çoklu sohbet açılır')}
            {!kisi.engelli && (
              <button
                className={`ikon-dugme yildiz ${kisi.favori ? 'dolu' : ''}`}
                aria-label={kisi.favori ? 'Favorilerimden çıkar' : 'Favorilerime ekle'}
                title={kisi.favori ? 'Favorilerimden çıkar' : 'Favorilerime ekle'}
                onClick={favoriDegistir}
              >
                <Ikon ad="yildiz" boyut={19} dolu={kisi.favori} />
              </button>
            )}
            <button
              className={`ikon-dugme ${numaraAcik ? 'vurgulu' : 'dolgu'}`}
              aria-label="Güvenlik numarası"
              title="Uçtan uca şifreleme doğrulaması"
              onClick={numaraDegistir}
            >
              <Ikon ad="kalkan" />
            </button>
          </>
        )
      )}
    </div>
  );
}

/**
 * Sohbette arama şeridi. Bulunanlar eskiden yeniye numaralanır; arama en yeni sonuçtan başlar, Enter ile daha eskiye,
 * Shift+Enter ile daha yeniye gidilir.
 */
export function AramaCubugu({
  alan,
  metin,
  yaz,
  sira,
  toplam,
  eskiye,
  yeniye,
  kapat,
}: {
  alan: RefObject<HTMLInputElement | null>;
  metin: string;
  yaz: (metin: string) => void;
  /** Seçili sonucun sondan sırası (0: en yeni). */
  sira: number;
  toplam: number;
  eskiye: () => void;
  yeniye: () => void;
  kapat: () => void;
}) {
  return (
    <div className="arama-serit">
      <label className="arama-alani cerceveli">
        <Ikon ad="ara" boyut={16} />
        <span className="gizli-etiket">Bu sohbette ara</span>
        <input
          ref={alan}
          value={metin}
          placeholder="Bu sohbette ara"
          autoFocus
          onChange={(e) => yaz(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') kapat();
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (e.shiftKey) yeniye();
            else eskiye();
          }}
        />
      </label>
      <span className="arama-sayi" aria-live="polite">
        {metin.trim() ? (toplam ? `${toplam - sira}/${toplam}` : 'Bulunamadı') : ''}
      </span>
      <button className="ikon-dugme kucuk" aria-label="Daha eski sonuç" title="Daha eski (Enter)" disabled={sira >= toplam - 1} onClick={eskiye}>
        <Ikon ad="yukari" boyut={16} />
      </button>
      <button className="ikon-dugme kucuk" aria-label="Daha yeni sonuç" title="Daha yeni (Shift+Enter)" disabled={sira <= 0} onClick={yeniye}>
        <Ikon ad="asagi" boyut={16} />
      </button>
      <button className="ikon-dugme kucuk" aria-label="Aramayı kapat" title="Aramayı kapat (Esc)" onClick={kapat}>
        <Ikon ad="kapat" boyut={16} />
      </button>
    </div>
  );
}

/** Yazma alanının üstünde gönderilmeyi bekleyen dosya. `kucuk`: fotoğrafsa küçük önizlemesi (hazır olunca dolar). */
export interface Bekleyen {
  id: string;
  dosya: File;
  /** Mesajla gidecek önizleme (bkz. onizlemeUret); fotoğraf değilse undefined döner. */
  onizleme: Promise<string | undefined>;
  kucuk?: string | undefined;
}

/**
 * Eklenen dosyalar: sürüklenip bırakılan, ataşla seçilen ya da yapıştırılan dosya hemen gitmez, burada bekler.
 * Kullanıcı çıkarabilir, yenisini ekleyebilir; Gönder'e basınca hepsi, ardından yazdığı açıklama gider.
 */
export function BekleyenDosyalar({ dosyalar, cikar, ekle }: { dosyalar: Bekleyen[]; cikar: (id: string) => void; ekle: () => void }) {
  return (
    <div className="bekleyen" role="group" aria-label="Gönderilecek dosyalar">
      <div className="bekleyen-ust">
        <b>{`${dosyalar.length} dosya · ${boyutYaz(dosyalar.reduce((t, d) => t + d.dosya.size, 0))}`}</b>
        <span>Henüz gönderilmedi; Gönder’e basınca gider</span>
      </div>
      <div className="bekleyen-liste">
        {dosyalar.map((d) => (
          <div key={d.id} className="bekleyen-dosya">
            {d.kucuk ? <img className="bekleyen-resim" src={`data:image/jpeg;base64,${d.kucuk}`} alt="" draggable={false} /> : <span className="dosya-tur">{uzanti(d.dosya.name)}</span>}
            <div className="dosya-bilgi">
              <div className="dosya-ad" title={d.dosya.name}>
                {d.dosya.name}
              </div>
              <div className="dosya-boyut">{boyutYaz(d.dosya.size)}</div>
            </div>
            <button className="ikon-dugme kucuk" aria-label={`${d.dosya.name} dosyasını çıkar`} title="Çıkar" onClick={() => cikar(d.id)}>
              <Ikon ad="kapat" boyut={16} />
            </button>
          </div>
        ))}
        <button className="bekleyen-ekle" aria-label="Başka dosya ekle" title="Başka dosya ekle" onClick={ekle}>
          <Ikon ad="arti" boyut={20} />
        </button>
      </div>
    </div>
  );
}

/**
 * Gönderilmeyi bekleyen ya da yüklenen dosyanın balonu: yüzde, sıra bilgisi ya da hata. Düğmesi yüklemeyi durdurur,
 * sıradakini kuyruktan çıkarır, hata vereni listeden kaldırır. Mesaj, yükleme bitince gerçek balonuyla gelir.
 */
export function YuklemeBalonu({ y, kucuk, iptal }: { y: Yukleme; kucuk?: string | undefined; iptal: () => void }) {
  const durum = y.durum === 'hata' ? (y.hata ?? 'Gönderilemedi') : y.durum === 'sirada' ? 'sırada' : `%${y.yuzde}`;
  const cubuk = y.durum === 'yukleniyor' && (
    <span className="yukleme-cubuk" role="progressbar" aria-label={`${y.ad} yükleniyor`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={y.yuzde}>
      <span style={{ width: `${y.yuzde}%` }} />
    </span>
  );
  const dugme = (
    <button
      className="yukleme-iptal"
      aria-label={y.durum === 'hata' ? `${y.ad}: listeden kaldır` : `${y.ad} gönderimini iptal et`}
      title={y.durum === 'hata' ? 'Listeden kaldır' : 'Gönderimi iptal et'}
      onClick={iptal}
    >
      <Ikon ad="kapat" boyut={14} />
    </button>
  );
  return (
    <div className="balon-satir giden">
      <div className={`balon giden yukleme ${y.durum} ${kucuk && y.durum !== 'hata' ? 'fotolu' : ''}`}>
        {kucuk && y.durum !== 'hata' ? (
          <div className="foto yukleniyor" title={y.ad}>
            <img src={`data:image/jpeg;base64,${kucuk}`} alt="" draggable={false} />
            <div className="yukleme-serit">
              <b>{durum}</b>
              {cubuk || <span className="yukleme-bosluk" />}
              {dugme}
            </div>
          </div>
        ) : (
          <div className="dosya-kart">
            <span className="dosya-tur">{uzanti(y.ad)}</span>
            <div className="dosya-bilgi">
              <div className="dosya-ad" title={y.ad}>
                {y.ad}
              </div>
              <div className="dosya-boyut">{`${boyutYaz(y.boyut)} · ${durum}`}</div>
              {cubuk}
            </div>
            {dugme}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Fotoğrafın pencereyi kaplayan büyük görünümü. Resim açılırken indirilip bellekte çözülür (diske yazılmaz);
 * kapatınca bırakılır. Esc, Kapat düğmesi ve resmin dışına tıklamak kapatır.
 */
export function FotografGorunumu({
  ad,
  bilgi,
  yukle,
  kaydet,
  kapat,
}: {
  ad: string;
  /** Başlığın altındaki satır: kimden, ne zaman, boyut. */
  bilgi: string;
  yukle: () => Promise<{ veri: Uint8Array; tur: string }>;
  kaydet: () => void;
  kapat: () => void;
}) {
  const [adres, setAdres] = useState<string | null>(null);
  const [hata, setHata] = useState('');
  const ilkYukle = useRef(yukle);
  useEffect(() => {
    let birakildi = false;
    let acilan: string | null = null;
    ilkYukle.current().then(
      (d) => {
        if (birakildi) return;
        acilan = URL.createObjectURL(new Blob([d.veri as BlobPart], { type: d.tur }));
        setAdres(acilan);
      },
      (e) => !birakildi && setHata(hataMetni(e)),
    );
    return () => {
      birakildi = true;
      if (acilan) URL.revokeObjectURL(acilan);
    };
  }, []);
  useEffect(() => {
    const tus = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && kapat();
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [kapat]);
  return (
    <div className="foto-gorunum" role="dialog" aria-modal="true" aria-label={ad}>
      <div className="foto-ust">
        <div className="foto-bilgi">
          <b title={ad}>{ad}</b>
          <span>{bilgi}</span>
        </div>
        <button className="foto-dugme" onClick={kaydet}>
          <Ikon ad="indir" boyut={18} />
          Kaydet
        </button>
        <button className="foto-dugme kare" aria-label="Kapat" title="Kapat (Esc)" autoFocus onClick={kapat}>
          <Ikon ad="kapat" boyut={20} />
        </button>
      </div>
      <div className="foto-alan" onClick={(e) => e.target === e.currentTarget && kapat()}>
        {adres ? (
          <img src={adres} alt={ad} draggable={false} />
        ) : hata ? (
          <div className="foto-hata" role="alert">
            {hata}
          </div>
        ) : (
          <div className="donen" role="status" aria-label="Fotoğraf açılıyor" />
        )}
      </div>
      <div className="foto-alt">Esc ile kapanır</div>
    </div>
  );
}

/** Grupta her üyenin adı kendi renginde yazılır (kimliğe göre sabit); renkler açık zeminde okunacak kadar koyudur. */
const YAZAN_RENKLERI = ['#3730a3', '#155e75', '#9d174d', '#92400e', '#166534', '#6b21a8'];

/**
 * Grup sohbetinde art arda mesajların başındaki satır: yazanın fotoğrafı, adı, ünvanı; başka vakıftansa vakfı da
 * (ünvandan önce yazılır: satır dar kalırsa kesilen ünvan olur). Tıklanınca kişi kartı açılır.
 */
export function Yazan({
  kisi,
  vakifGoster,
  ac,
}: {
  kisi: Adli & Partial<Pick<ListeKisi, 'unvan' | 'vakif'>>;
  vakifGoster: boolean;
  /** Verilmezse satır tıklanmaz (gruptan ayrılmış üye). */
  ac?: ((e: MouseEvent) => void) | undefined;
}) {
  const ek = [vakifGoster && kisi.vakif ? sydv(kisi.vakif.ad) : '', kisi.unvan ?? ''].filter(Boolean).join(' · ');
  const ad = tamAd(kisi);
  return (
    <button className="yazan" disabled={!ac} title={ac ? `${ad}: kişi kartını aç` : ad} onClick={ac}>
      <Avatar kisi={kisi} boyut={32} />
      <span className="yazan-yazi">
        <b style={{ color: YAZAN_RENKLERI[(kisi.id ?? 0) % YAZAN_RENKLERI.length] }}>{ad}</b>
        {ek && ` · ${ek}`}
      </span>
    </button>
  );
}

/** Grup mesajında ada ya da fotoğrafa tıklayınca açılan kart: kişinin ünvanı, vakfı, durumu; ona yazma ve favori. */
export function KisiKarti({
  kisi,
  x,
  y,
  kapat,
  mesajYaz,
  favoriDegistir,
}: {
  kisi: ListeKisi;
  x: number;
  y: number;
  kapat: () => void;
  mesajYaz: () => void;
  favoriDegistir: () => void;
}) {
  const durum = kisi.durum === 'cevrimdisi' ? sonGorulmeYaz(kisi.son_gorulme) : DURUM_ADI[kisi.durum];
  return (
    <BaglamMenusu x={x} y={y} kapat={kapat}>
      <div className="kisi-karti" role="group" aria-label={tamAd(kisi)}>
        <div className="kisi-karti-ust">
          <Avatar kisi={kisi} durum={kisi.durum} boyut={52} />
          <div className="kisi-karti-bilgi">
            <b>{tamAd(kisi)}</b>
            <span className="koyu">{kisi.unvan}</span>
            <span>{vakifSatiri(kisi)}</span>
          </div>
        </div>
        <div className={`kisi-karti-durum ${kisi.durum}`}>{`${durum}${kisi.durum_mesaji ? ` · ${kisi.durum_mesaji}` : ''}`}</div>
        <div className="kisi-karti-dugmeler">
          <button className="dugme kucuk" disabled={kisi.engelli} onClick={mesajYaz}>
            <Ikon ad="mesaj" boyut={17} />
            Mesaj yaz
          </button>
          <button className="dugme ikincil kucuk" onClick={favoriDegistir}>
            <Ikon ad="yildiz" boyut={17} />
            {kisi.favori ? 'Favorilerden çıkar' : 'Favorilere ekle'}
          </button>
        </div>
      </div>
    </BaglamMenusu>
  );
}

/**
 * Yazma satırı: dosya ve ifade düğmeleri, mesaj kutusu, gönder. Ataş düğmesi dosya seçtirir; seçilen ve kutuya
 * yapıştırılan dosyalar (ekran görüntüsü dahil) `dosyaEkle` ile bekleyenlere eklenir, hemen gönderilmez.
 */
export function Yazma({
  alan,
  secici,
  metin,
  yaz,
  tus,
  gonder,
  gonderilebilir,
  duzenleniyor,
  emojiAcik,
  emojiDegistir,
  dosyaEkle,
}: {
  alan: RefObject<HTMLTextAreaElement | null>;
  /** Gizli dosya seçme alanı: "Başka dosya ekle" düğmesi de bunu açar. */
  secici: RefObject<HTMLInputElement | null>;
  metin: string;
  yaz: (metin: string) => void;
  tus: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  gonder: () => void;
  /** Gönderilecek yazı ya da bekleyen dosya var. */
  gonderilebilir: boolean;
  duzenleniyor: boolean;
  emojiAcik: boolean;
  emojiDegistir: () => void;
  dosyaEkle: (dosyalar: FileList, yapistirma?: boolean) => void;
}) {
  return (
    <div className="yazma">
      <input
        ref={secici}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-label="Eklenecek dosyalar"
        onChange={(e) => {
          if (e.target.files?.length) dosyaEkle(e.target.files);
          // Aynı dosya yeniden seçilebilsin.
          e.target.value = '';
        }}
      />
      <button
        className="ikon-dugme dolgu"
        style={{ width: 44, height: 44, borderRadius: 14 }}
        aria-label="Dosya ekle"
        title="Dosya ekle (en çok 95 MB). Dosyayı pencereye sürükleyip bırakabilir ya da yapıştırabilirsiniz; Gönder’e basınca gider."
        disabled={duzenleniyor}
        onClick={() => secici.current?.click()}
      >
        <Ikon ad="atac" boyut={20} />
      </button>
      <button
        className={`ikon-dugme dolgu emoji-dugme ${emojiAcik ? 'vurgulu' : ''}`}
        style={{ width: 44, height: 44, borderRadius: 14 }}
        aria-label="İfadeler"
        title="İfadeler"
        onClick={emojiDegistir}
      >
        <Ikon ad="gulen" boyut={20} />
      </button>
      <label style={{ flex: 1, minWidth: 0, display: 'flex' }}>
        <span className="gizli-etiket">Mesaj</span>
        <textarea
          ref={alan}
          value={metin}
          rows={1}
          placeholder="Mesaj yazın…"
          title="Enter gönderir, Shift+Enter yeni satır"
          autoFocus
          onChange={(e) => yaz(e.target.value)}
          onKeyDown={tus}
          onPaste={(e) => {
            // Yapıştırılan dosya ya da ekran görüntüsü bekleyenlere eklenir; yazı olağan biçimde kutuya yapışır.
            if (duzenleniyor || e.clipboardData.files.length === 0) return;
            e.preventDefault();
            dosyaEkle(e.clipboardData.files, true);
          }}
        />
      </label>
      <button
        className="gonder-dugme"
        aria-label={duzenleniyor ? 'Değişikliği kaydet' : 'Gönder'}
        title={duzenleniyor ? 'Değişikliği kaydet (Enter)' : 'Gönder (Enter)'}
        onClick={gonder}
        disabled={!gonderilebilir}
      >
        <Ikon ad="gonder" boyut={19} />
      </button>
    </div>
  );
}

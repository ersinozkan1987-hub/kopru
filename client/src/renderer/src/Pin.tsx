import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PIN_HAK, pinUygunsuz, type KilitBilgisi, type PinSonucu } from '../../ortak';
import { api, hataMetni } from './api';
import { Ikon, Logo, type IkonAdi } from './Ikon';
import { HataKutusu, sydv, useEsc } from './ortak';

/**
 * PIN alanı: dört nokta ve rakam tuşları. Klavyeyle de yazılır (gizli alan odakta kalır); 4 rakam dolunca tamam()
 * çağrılır. `etiket` noktaların üstündedir; `hata` iken kırmızıdır ve noktalar sallanır. `ek`: noktalarla tuşlar arası.
 */
function PinGirisi({
  deger,
  setDeger,
  tamam,
  kapali,
  etiket,
  hata,
  uyari,
  ek,
}: {
  deger: string;
  setDeger: (s: string) => void;
  tamam: (pin: string) => void;
  kapali?: boolean;
  etiket: string;
  hata?: boolean;
  /** Etiket kırmızı ama noktalar sallanmaz (ör. son hak). */
  uyari?: boolean;
  ek?: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => ref.current?.focus(), [kapali]);

  const yaz = (v: string) => {
    v = v.replace(/\D/g, '').slice(0, 4);
    setDeger(v);
    if (v.length === 4) tamam(v);
    ref.current?.focus();
  };

  return (
    <>
      <div className="pin-alani">
        <label htmlFor={id} className={`pin-etiket ${hata || uyari ? 'hata' : ''}`} aria-live="polite">
          {(hata || uyari) && <Ikon ad="uyari" boyut={15} />}
          {etiket}
        </label>
        <div className={`pin-noktalar ${hata ? 'hatali' : ''}`} onClick={() => ref.current?.focus()}>
          <input
            ref={ref}
            id={id}
            className="pin-gizli"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            aria-label="PIN"
            value={deger}
            disabled={kapali}
            onChange={(e) => yaz(e.target.value)}
          />
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`pin-nokta ${i < deger.length ? 'dolu' : ''}`} />
          ))}
        </div>
        {ek}
      </div>
      <div className="tus-takimi">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((r) => (
          <button key={r} type="button" className="tus" disabled={kapali} onClick={() => yaz(deger + r)}>
            {r}
          </button>
        ))}
        <span />
        <button type="button" className="tus" disabled={kapali} onClick={() => yaz(deger + '0')}>
          0
        </button>
        <button type="button" className="tus sade" aria-label="Sil" disabled={kapali} onClick={() => yaz(deger.slice(0, -1))}>
          <Ikon ad="silTus" boyut={22} />
        </button>
      </div>
    </>
  );
}

const kalanMetni = (r: Extract<PinSonucu, { ok: false }>) =>
  r.kaldirildi ? 'PIN 5 kez yanlış girildi; Köprü hesabınızı bu bilgisayardan kaldırdı.' : `PIN yanlış · ${r.kalan} hakkınız kaldı`;

/** "5 denemenin 2’si kullanıldı": sayıdan sonraki ek. */
const IYELIK: Record<number, string> = { 1: '’i', 2: '’si', 3: '’ü', 4: '’ü', 5: '’i' };

/** Kullanılan yanlış PIN hakları: beş parçalı çubuk. */
function HakCubugu({ kalan }: { kalan: number }) {
  const kullanilan = PIN_HAK - kalan;
  return (
    <div className="hak-cubugu">
      <span aria-hidden="true">
        {Array.from({ length: PIN_HAK }, (_, i) => (
          <i key={i} className={i < kullanilan ? 'dolu' : ''} />
        ))}
      </span>
      {PIN_HAK} denemenin {kullanilan}
      {IYELIK[kullanilan] ?? ''} kullanıldı
    </div>
  );
}

/** Bilgisayar adı satır sonunda tireden bölünmesin ("EV-DIZUSTU"): bölünmez tire. */
const bilgisayarAdi = (ad: string) => ad.replace(/-/g, '\u2011');

/** Günün saatine göre karşılama: "Günaydın, Ali". */
function selamla(ad?: string, saat = new Date().getHours()) {
  const s = saat >= 5 && saat < 11 ? 'Günaydın' : saat >= 11 && saat < 18 ? 'Tekrar hoş geldiniz' : saat >= 18 && saat < 22 ? 'İyi akşamlar' : 'İyi geceler';
  return ad ? `${s}, ${ad}` : s;
}

/** Kilidin nedeni; açılışta yazılmaz (başka bilgisayarda kullanılınca ekran ayrıca anlatır). */
function nedenMetni(b: KilitBilgisi): string | null {
  if (b.neden === 'bosta') return `${b.bostaDk} dakika işlem yapılmadığı için kilitlendi`;
  if (b.neden === 'ekran') return 'Bilgisayarınız kilitlenince Köprü de kilitlendi';
  if (b.neden === 'elle') return 'Kilit düğmesiyle kilitlendi';
  return null;
}

/** Kimin Köprü'sü: profil fotoğrafı ya da baş harfler, üstünde kilit. Profil bilinmiyorsa Köprü'nün simgesi. */
function KilitAvatari({ ben }: { ben: KilitBilgisi['ben'] }) {
  return (
    <div className="kilit-avatar">
      {ben ? (
        <span className="kilit-yuz">
          {ben.foto ? <img src={ben.foto} alt="" draggable={false} /> : `${ben.ad[0] ?? ''}${ben.soyad[0] ?? ''}`.toLocaleUpperCase('tr-TR')}
        </span>
      ) : (
        <Logo boyut={68} />
      )}
      <span className="kilit-rozet">
        <Ikon ad="kilit" boyut={15} />
      </span>
    </div>
  );
}

/** Köprü'nün kullanıldığı öteki bilgisayardan buraya geçiş (görsel; metni başlık ve alt yazı söyler). */
function BilgisayarGecisi({ baska }: { baska: string }) {
  return (
    <div className="gecis" aria-hidden="true">
      <div className="gecis-kart etkin">
        <Ikon ad="bilgisayar" boyut={26} />
        <b>{bilgisayarAdi(baska)}</b>
        <span>
          <i className="yesil-nokta" />
          Kullanılıyor
        </span>
      </div>
      <Ikon ad="ileri" boyut={24} />
      <div className="gecis-kart">
        <Ikon ad="bilgisayar" boyut={26} />
        <b>Bu bilgisayar</b>
        <span>
          <Ikon ad="kilit" boyut={11} />
          Kilitli
        </span>
      </div>
    </div>
  );
}

/** Kilitliyken bekleyenler: yalnızca sayıları (kimden geldiği, metni, hatırlatıcının başlığı PIN'den sonra görünür). */
function Bekleyenler({ b }: { b: KilitBilgisi }) {
  const tumu: { n: number; ad: string; ikon: IkonAdi; sari?: boolean }[] = [
    { n: b.mesaj, ad: 'yeni mesaj', ikon: 'mesaj' },
    { n: b.duyuru, ad: 'duyuru', ikon: 'duyuru' },
    { n: b.hatirlatici, ad: 'hatırlatıcı', ikon: 'zil', sari: true },
  ];
  const sayilar = tumu.filter((x) => x.n > 0);
  if (sayilar.length === 0) return null;
  return (
    <ul className="kilit-sayilar" aria-label="Bekleyenler" style={{ gridTemplateColumns: `repeat(${sayilar.length}, minmax(0, 1fr))` }}>
      {sayilar.map((x) => (
        <li key={x.ad} className={x.sari ? 'sari' : ''}>
          <b>
            <Ikon ad={x.ikon} boyut={15} />
            {x.n > 99 ? '99+' : x.n}
          </b>{' '}
          <span>{x.ad}</span>
        </li>
      ))}
    </ul>
  );
}

/** Kilit ekranı (açılışta, bilgisayar boşta kalınca ya da kilitlenince, elle): PIN ile açılır. Bu sırada mesajlar alınmaya devam eder. */
export function PinGir() {
  const [bilgi, setBilgi] = useState<KilitBilgisi | null>(null);
  const [unuttum, setUnuttum] = useState(false);
  const unuttumKapat = useCallback(() => setUnuttum(false), []);
  const [pin, setPin] = useState('');
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  /** Bu ekranda yanlış girilince kalan hak (ana süreçteki sayı; programı kapatıp açmak sıfırlamaz). */
  const [kalan, setKalan] = useState<number | null>(null);
  useEffect(() => {
    let gecerli = true;
    const oku = () => void api.kilitBilgisi().then((b) => gecerli && setBilgi(b), () => {});
    oku();
    const birak = api.olay((o) => {
      if (o.t === 'okunmamis') setBilgi((b) => b && { ...b, mesaj: o.sayi });
      // Sayılar olayın içindedir: kilit ekranı her duyuruda sunucuya sormaz.
      if (o.t === 'kilit') setBilgi((b) => b && { ...b, duyuru: o.duyuru, hatirlatici: o.hatirlatici });
      if (o.t === 'etkin') oku();
    });
    return () => {
      gecerli = false;
      birak();
    };
  }, []);

  async function dene(p: string) {
    setBekle(true);
    try {
      const r = await api.pinGir(p);
      if (!r.ok) {
        setHata(kalanMetni(r));
        setKalan(r.kalan);
      }
    } catch (e) {
      // PIN doğru ama oturum açılamadı (ör. şifreleme verisi o an okunamadı): ekran kilitlenmez, yeniden denenir.
      setHata(hataMetni(e));
    } finally {
      setBekle(false);
      setPin('');
    }
  }

  const ben = bilgi?.ben ?? null;
  const baska = bilgi?.baska ?? null;
  const kalanHak = kalan ?? bilgi?.kalanHak ?? PIN_HAK;
  const sonHak = kalanHak === 1;
  const neden = bilgi && !baska ? nedenMetni(bilgi) : null;
  return (
    <main className="kilit-ekrani" aria-label="Köprü kilitli">
      {baska ? <BilgisayarGecisi baska={baska} /> : <KilitAvatari ben={ben} />}
      <div>
        <h1 className="kilit-baslik">{baska ? 'Köprü başka bilgisayarda açık' : selamla(ben?.ad)}</h1>
        <p className="kilit-alt">
          {baska
            ? `${ben ? `${ben.ad}, burada` : 'Burada'} devam etmek için PIN’inizi girin. ${bilgisayarAdi(baska)} kilitlenir.`
            : ben
              ? `${ben.ad} ${ben.soyad} · ${sydv(ben.vakif)}`
              : 'Devam etmek için PIN’inizi girin'}
        </p>
      </div>
      {neden && (
        <p className="kilit-neden">
          <Ikon ad="saat" boyut={14} />
          {neden}
        </p>
      )}
      {sonHak ? (
        <div className="kilit-uyari" role="alert">
          <Ikon ad="uyari" boyut={20} />
          <div>
            <h2>Son hakkınız</h2>
            <p>
              Bir kez daha yanlış girilirse Köprü hesabınızı bu bilgisayardan kaldırır. Emin değilseniz <b>PIN’imi unuttum</b>’a bakın.
            </p>
          </div>
        </div>
      ) : baska ? (
        <p className="kilit-not" role="status">
          <Ikon ad="mesaj" boyut={16} />
          <span>
            {bilgi && bilgi.mesaj > 0 ? (
              <>
                <b>{bilgi.mesaj} yeni mesaj</b> bu bilgisayara da geldi.
              </>
            ) : (
              'Mesajlarınız bu bilgisayara da gelir.'
            )}{' '}
            Bildirim ve hatırlatmalar şu an <b>{bilgisayarAdi(baska)}</b> bilgisayarında çıkıyor.
          </span>
        </p>
      ) : (
        bilgi && <Bekleyenler b={bilgi} />
      )}
      <PinGirisi
        deger={pin}
        setDeger={(v) => (setPin(v), setHata(''))}
        tamam={(p) => void dene(p)}
        kapali={bekle}
        etiket={hata || (sonHak ? 'Son deneme: PIN’inizi dikkatle girin' : 'PIN’inizi girin')}
        hata={!!hata}
        uyari={sonHak}
        ek={kalanHak < PIN_HAK && <HakCubugu kalan={kalanHak} />}
      />
      <button className={sonHak ? 'dugme ikincil kucuk kilit-unuttum' : 'baglanti-dugme kilit-unuttum'} onClick={() => setUnuttum(true)}>
        PIN’imi unuttum
      </button>
      {unuttum && <UnuttumOnayi diger={bilgi?.diger ?? null} kapat={unuttumKapat} />}
    </main>
  );
}

/**
 * "PIN'imi unuttum": PIN yalnızca bu bilgisayardadır, sıfırlanamaz; hesap bu bilgisayardan kaldırılıp yeniden girilir.
 * Neyin kalacağını, neyin öteki bilgisayardan geri geleceğini ve neyin gerekeceğini söyler.
 */
function UnuttumOnayi({ diger, kapat }: { diger: string | null; kapat: () => void }) {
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
  return createPortal(
    <div className="perde" onClick={(e) => (e.stopPropagation(), !bekle && kapat())}>
      <div className="onay" role="alertdialog" aria-modal="true" aria-label="PIN’inizi mi unuttunuz?" onClick={(e) => e.stopPropagation()}>
        <span className="onay-ikon tehlike">
          <Ikon ad="anahtar" boyut={24} />
        </span>
        <div className="onay-metin">
          <h2>PIN’inizi mi unuttunuz?</h2>
          <p>PIN yalnızca bu bilgisayarda durur; Köprü onu göremez, sıfırlayamaz. Hesabınızı bu bilgisayardan kaldırıp yeniden giriş yaparsınız.</p>
        </div>
        <ul className="unuttum-liste">
          <li>
            <Ikon ad="onay" boyut={18} />
            <span>Hesabınız, kişileriniz ve gruplarınız durur.</span>
          </li>
          <li>
            <Ikon ad="tekrar" boyut={18} />
            <span>
              {diger ? (
                <>
                  Yazışmalarınız ve hatırlatıcılarınız <b>{bilgisayarAdi(diger)}</b> bilgisayarınızdan yeniden gelir.
                </>
              ) : (
                'Köprü başka bir bilgisayarınızda açıksa yazışmalarınız ve hatırlatıcılarınız oradan yeniden gelir.'
              )}
            </span>
          </li>
          <li className="gri">
            <Ikon ad="kimlik" boyut={18} />
            <span>
              {diger ? (
                <>
                  Yeniden girmek için T.C. kimlik numaranız ve <b>{bilgisayarAdi(diger)}</b> bilgisayarınızdan onay gerekir.
                </>
              ) : (
                'Yeniden girmek için T.C. kimlik numaranız ve onay gerekir: başka bilgisayarınızdan ya da vakıf müdürünüzden.'
              )}
            </span>
          </li>
        </ul>
        {!diger && (
          <div className="onay-not uyari">
            <Ikon ad="bilgi" boyut={15} />
            <span>Başka bilgisayarınızda Köprü açık değilse buradaki mesaj geçmişi ve hatırlatıcılarınız silinir; kurtarılamaz.</span>
          </div>
        )}
        {hata && <HataKutusu metin={hata} />}
        <div className="onay-dugmeler alt-alta">
          <button className="dugme kirmizi" onClick={() => void kaldir()} disabled={bekle}>
            Hesabı bu bilgisayardan kaldır
          </button>
          <button className="dugme ikincil" onClick={kapat} disabled={bekle} autoFocus>
            Vazgeç, PIN’i yeniden deneyeyim
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** PIN belirlemede çiğnenen kural (pinUygunsuz'un iletisine göre); yoksa null. */
const cignenenKural = (hata: string): 'ayni' | 'ardisik' | null => (hata.includes('aynı') ? 'ayni' : hata.includes('ardışık') ? 'ardisik' : null);

/** İlk girişten sonra bir kez: PIN belirleme (iki adım). Kural yazarken denetlenir; uymayan PIN ikinci adıma geçmez. */
export function PinOlustur() {
  const [ilk, setIlk] = useState('');
  const [tekrar, setTekrar] = useState('');
  const [adim, setAdim] = useState<1 | 2>(1);
  const [hata, setHata] = useState('');

  const basaDon = (m: string) => {
    setHata(m);
    setIlk('');
    setTekrar('');
    setAdim(1);
  };

  function ilkBitti(pin: string) {
    const h = pinUygunsuz(pin);
    if (h) return basaDon(`${h}.`);
    setAdim(2);
  }

  async function bitir(pin: string) {
    if (pin !== ilk) return basaDon('PIN’ler uyuşmuyor, yeniden belirleyin.');
    try {
      await api.pinOlustur(pin);
    } catch (e) {
      basaDon(hataMetni(e));
    }
  }

  const cignenen = cignenenKural(hata);
  const kurallar: { k: 'ayni' | 'ardisik' | null; metin: string }[] = [
    { k: null, metin: '4 rakam' },
    { k: 'ayni', metin: 'Hepsi aynı rakam olmasın (1111 gibi)' },
    { k: 'ardisik', metin: 'Sıralı olmasın (1234 gibi)' },
  ];
  return (
    <main className="kilit-ekrani" aria-label="PIN belirleme">
      <div className="adim-gostergesi">
        <span aria-hidden="true">
          <i className="dolu" />
          <i className={adim === 2 ? 'dolu' : ''} />
        </span>
        Adım {adim} / 2
      </div>
      <div>
        <h1 className="kilit-baslik">{adim === 1 ? 'Bir PIN belirleyin' : 'PIN’i tekrar girin'}</h1>
        <p className="kilit-alt">
          {adim === 1 ? 'Köprü’yü açarken bu 4 rakamı soracağız. PIN yalnızca bu bilgisayarda durur.' : 'Aynı 4 rakamı bir kez daha girin.'}
        </p>
      </div>
      {adim === 1 && (
        <>
          <ul className="pin-kurallari" aria-label="PIN kuralları">
            {kurallar.map((x) => (
              <li key={x.metin} className={x.k && x.k === cignenen ? 'cignendi' : ''}>
                <Ikon ad={x.k && x.k === cignenen ? 'kapat' : 'onay'} boyut={15} />
                {x.metin}
              </li>
            ))}
          </ul>
          <p className="kilit-kucuk">Sorulduğu anlar: açarken · bilgisayar kilitlenince · 15 dk kullanılmayınca</p>
        </>
      )}
      {adim === 1 ? (
        <PinGirisi key="1" deger={ilk} setDeger={(v) => (setIlk(v), setHata(''))} tamam={ilkBitti} etiket={hata || 'Yeni PIN'} hata={!!hata} />
      ) : (
        <PinGirisi key="2" deger={tekrar} setDeger={setTekrar} tamam={(p) => void bitir(p)} etiket="Yeni PIN’i tekrar girin" />
      )}
      <p className="kilit-dipnot">
        <Ikon ad="bilgi" boyut={15} />
        <span>PIN {PIN_HAK} kez yanlış girilirse Köprü hesabınızı bu bilgisayardan kaldırır. Unutmayacağınız bir PIN seçin.</span>
      </p>
    </main>
  );
}

/** Ayarlar → PIN'i değiştir: mevcut PIN doğrulanır, yeni PIN iki kez girilir. */
export function PinDegistir({ kapat }: { kapat: () => void }) {
  const [adim, setAdim] = useState<'eski' | 'yeni' | 'tekrar' | 'bitti'>('eski');
  const [eski, setEski] = useState('');
  const [yeni, setYeni] = useState('');
  const [giris, setGiris] = useState('');
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);

  const gec = (a: typeof adim, m = '') => {
    setAdim(a);
    setGiris('');
    setHata(m);
  };

  /** Mevcut PIN'i (ve verilmişse yenisini) ana sürece sorar; yanlışsa ilk adıma döner. */
  async function sor(e: string, y?: string): Promise<boolean> {
    setBekle(true);
    try {
      const r = await api.pinDegistir(e, y);
      if (!r.ok) gec('eski', kalanMetni(r));
      return r.ok;
    } catch (x) {
      gec(y === undefined ? 'eski' : 'yeni', hataMetni(x));
      return false;
    } finally {
      setBekle(false);
    }
  }

  async function tamam(p: string) {
    if (adim === 'eski') {
      if (await sor(p)) {
        setEski(p);
        gec('yeni');
      }
    } else if (adim === 'yeni') {
      setYeni(p);
      gec('tekrar');
    } else if (p !== yeni) gec('yeni', 'PIN’ler uyuşmuyor, yeniden belirleyin.');
    else if (await sor(eski, p)) gec('bitti');
  }

  const baslik = { eski: 'Mevcut PIN’inizi girin', yeni: 'Yeni PIN belirleyin', tekrar: 'Yeni PIN’i tekrar girin', bitti: 'PIN’iniz değişti' }[adim];
  return (
    <div className="perde" onClick={kapat}>
      <div className="pencerecik" role="dialog" aria-label="PIN’i değiştir" onClick={(e) => e.stopPropagation()}>
        <div className="ortala">
          <h3>{baslik}</h3>
          {adim === 'bitti' ? (
            <p className="not">Köprü artık yeni PIN’inizi soracak.</p>
          ) : (
            <PinGirisi
              key={adim}
              deger={giris}
              setDeger={(v) => (setGiris(v), setHata(''))}
              tamam={(p) => void tamam(p)}
              kapali={bekle}
              etiket={hata || (adim === 'eski' ? 'Mevcut PIN' : 'Yeni PIN')}
              hata={!!hata}
            />
          )}
          {!hata && adim === 'yeni' && <p className="not">Dört aynı rakam (1111) ya da ardışık rakamlar (1234) kullanılamaz.</p>}
          <button className="dugme ikincil kucuk" onClick={kapat}>
            {adim === 'bitti' ? 'Kapat' : 'Vazgeç'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Bir iş için PIN sorar (yeni bilgisayar onayı, oturum kapatma, yetki değişikliği, hesap silme); doğruysa iş yapılır.
 * `ozet`: neyin onaylandığı (ör. bilgisayarın adı ve onay kodu), PIN'in hemen üstünde.
 */
export function PinPenceresi({
  islem,
  kapat,
  baslik,
  ozet,
}: {
  islem: (pin: string) => Promise<PinSonucu>;
  kapat: () => void;
  baslik: string;
  ozet?: ReactNode;
}) {
  const [pin, setPin] = useState('');
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);

  async function dene(p: string) {
    setBekle(true);
    const r = await islem(p).catch((x) => ({ ok: false as const, kalan: 0, kaldirildi: false, mesaj: hataMetni(x) }));
    setBekle(false);
    setPin('');
    if (r.ok) return kapat();
    setHata('mesaj' in r ? r.mesaj : kalanMetni(r));
  }

  return (
    <div className="perde" onClick={kapat}>
      <div className="pencerecik pin-penceresi" role="dialog" aria-label="PIN" onClick={(e) => e.stopPropagation()}>
        <div className="ortala">
          <div className="pin-penceresi-ust">
            <span className="onay-ikon">
              <Ikon ad="kilit" boyut={20} />
            </span>
            <div>
              <h3>{baslik}</h3>
              <p>PIN’iniz doğruysa işlem yapılır.</p>
            </div>
          </div>
          {ozet}
          <PinGirisi deger={pin} setDeger={(v) => (setPin(v), setHata(''))} tamam={(p) => void dene(p)} kapali={bekle} etiket={hata || 'PIN’inizi girin'} hata={!!hata} />
          <button className="dugme ikincil pin-vazgec" onClick={kapat}>
            Vazgeç
          </button>
        </div>
      </div>
    </div>
  );
}

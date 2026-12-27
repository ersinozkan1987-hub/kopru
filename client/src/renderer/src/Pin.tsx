import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { kaldirmaBilgisi, type KaldirmaBilgisi } from '../../kaldirma';
import { PIN_HAK, pinUygunsuz, type KilitBilgisi, type PinSonucu } from '../../ortak';
import { api, hataMetni } from './api';
import { Ikon, Logo, type IkonAdi } from './Ikon';
import { bilgisayarAdi, KaldirmaPenceresi, sydv } from './ortak';

/** Num Lock kapalıyken sayı tuş takımı rakam yerine ok, Home, End… gönderir; tuşun yeri (code) yine rakamdır. */
function basilanRakam(e: KeyboardEvent): string | null {
  const m = /^Numpad(\d)$/.exec(e.code);
  if (m) return m[1];
  return /^\d$/.test(e.key) ? e.key : null;
}

/** Başka bir yazı alanına yazılan rakam PIN'e gitmez. */
const yaziAlani = (el: Element) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

/** Bu PIN alanı önde mi: sonra açılmış (üstte duran) başka bir pencerecik onu örtmüyorsa. */
function onde(alan: HTMLElement | null) {
  if (!alan?.isConnected) return false;
  const pencerecikler = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
  const ust = pencerecikler[pencerecikler.length - 1];
  return !ust || ust.contains(alan);
}

/**
 * PIN alanı: dört nokta ve rakam tuşları. 4 rakam dolunca tamam() çağrılır. `etiket` noktaların üstündedir; `hata` iken
 * kırmızıdır ve noktalar sallanır. `ek`: noktalarla tuşlar arası (yoksa orada "klavyeden de yazabilirsiniz" yazar).
 *
 * Klavye pencerenin her yerinden yazar: boş bir yere tıklanıp gizli alan odaktan çıksa da rakamlar PIN'e gider (yalnız
 * yuvarlaklara tıklayınca yazılıyordu). Üst sıradaki rakamlar ve sayı tuş takımı (Num Lock kapalı da olsa) çalışır,
 * Backspace siler; basılan tuş ekranda kısa süre yanar. Pencere arkadayken Windows tuşları öteki programa verir: etiket
 * bunu söyler.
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
  useEffect(() => {
    // Üstünde bir pencere açıkken seçilmez: orada basılan rakamlar görünmeden yanlış PIN denemesi sayılırdı.
    if (onde(ref.current)) ref.current?.focus();
  }, [kapali]);
  const [odakta, setOdakta] = useState(() => document.hasFocus());
  /** Klavyeden basılan tuş ('sil' ya da rakam): ekrandaki karşılığı kısa süre yanar. */
  const [yanan, setYanan] = useState<string | null>(null);
  const sondur = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(sondur.current), []);

  const yaz = (v: string) => {
    v = v.replace(/\D/g, '').slice(0, 4);
    setDeger(v);
    if (v.length === 4) tamam(v);
    ref.current?.focus();
  };

  useEffect(() => {
    const ac = () => {
      setOdakta(true);
      // Pencere öne gelince PIN alanı seçilir (ekran okuyucu onu okur); başka bir yer seçiliyse dokunulmaz.
      if ((!document.activeElement || document.activeElement === document.body) && onde(ref.current)) ref.current?.focus();
    };
    const kapa = () => setOdakta(false);
    window.addEventListener('focus', ac);
    window.addEventListener('blur', kapa);
    return () => {
      window.removeEventListener('focus', ac);
      window.removeEventListener('blur', kapa);
    };
  }, []);

  // Her çizimde yeniden kurulur: içindeki `deger` hep son yazılandır.
  useEffect(() => {
    if (kapali) return;
    const bas = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target instanceof Element && e.target !== ref.current && yaziAlani(e.target)) return;
      if (!onde(ref.current)) return;
      const r = basilanRakam(e);
      if (r === null && e.key !== 'Backspace') return;
      e.preventDefault();
      // Basılı kalan tuşun yinelemesi rakam yazmaz: klavyeye konan bir dosya beş yanlış PIN'i saniyeler içinde girer,
      // hesabı ve geçmişi bu bilgisayardan sildirirdi. Backspace basılı tutulunca silmeyi sürdürür.
      if (r !== null && e.repeat) return;
      // Dört rakam dolunca deneme sürerken gelen tuş ikinci kez denetletmesin.
      if (r !== null && deger.length >= 4) return;
      yaz(r === null ? deger.slice(0, -1) : deger + r);
      setYanan(r ?? 'sil');
      clearTimeout(sondur.current);
      sondur.current = setTimeout(() => setYanan(null), 160);
    };
    document.addEventListener('keydown', bas);
    return () => document.removeEventListener('keydown', bas);
  });

  const dinliyor = odakta && !kapali;
  const arkada = !odakta && !kapali && !hata && !uyari;
  const ipucu = dinliyor && !deger && !hata && !uyari;
  const tusSinifi = (t: string, sade = false) => `tus${sade ? ' sade' : ''}${yanan === t ? ' yanik' : ''}`;

  return (
    <>
      <div className="pin-alani">
        <label htmlFor={id} className={`pin-etiket ${hata || uyari ? 'hata' : ''}`} aria-live="polite">
          {(hata || uyari) && <Ikon ad="uyari" boyut={15} />}
          {arkada && <Ikon ad="imlec" boyut={15} />}
          {arkada ? 'Yazmak için pencereye tıklayın' : etiket}
        </label>
        <div className={`pin-noktalar${hata ? ' hatali' : ''}${dinliyor ? ' dinliyor' : ''}`} onClick={() => ref.current?.focus()}>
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
        {ek || (
          <p className="pin-ipucu">
            {ipucu && (
              <>
                <Ikon ad="klavye" boyut={16} />
                Klavyeden de yazabilirsiniz
              </>
            )}
          </p>
        )}
      </div>
      <div className="tus-takimi">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((r) => (
          <button key={r} type="button" className={tusSinifi(r)} disabled={kapali} onClick={() => yaz(deger + r)}>
            {r}
          </button>
        ))}
        <span />
        <button type="button" className={tusSinifi('0')} disabled={kapali} onClick={() => yaz(deger + '0')}>
          0
        </button>
        <button type="button" className={tusSinifi('sil', true)} aria-label="Sil" disabled={kapali} onClick={() => yaz(deger.slice(0, -1))}>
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
              Bir kez daha yanlış girilirse Köprü hesabınızı bu bilgisayardan kaldırır.
              {bilgi?.kaldirma.son && ' Hesabınızın açık olduğu son bilgisayar bu: mesaj geçmişiniz geri gelmez.'} Emin değilseniz <b>PIN’imi unuttum</b>’a
              bakın.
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
      {unuttum && <UnuttumOnayi bilgi={bilgi?.kaldirma ?? kaldirmaBilgisi(null, null)} kapat={unuttumKapat} />}
    </main>
  );
}

/**
 * "PIN'imi unuttum": PIN yalnızca bu bilgisayardadır, sıfırlanamaz; hesap bu bilgisayardan kaldırılıp yeniden girilir.
 * Kilit ekranının bilgisi alınamadıysa öteki bilgisayarlar bilinmiyor sayılır: pencere yine açılır.
 */
function UnuttumOnayi({ bilgi, kapat }: { bilgi: KaldirmaBilgisi; kapat: () => void }) {
  return (
    <KaldirmaPenceresi
      ikon="anahtar"
      baslik="PIN’inizi mi unuttunuz?"
      aciklama="PIN yalnızca bu bilgisayarda durur; Köprü onu göremez, sıfırlayamaz. Hesabınızı bu bilgisayardan kaldırıp yeniden giriş yaparsınız."
      bilgi={bilgi}
      onayMetni="Hesabı bu bilgisayardan kaldır"
      vazgecMetni="Vazgeç, PIN’i yeniden deneyeyim"
      altAlta
      kapat={kapat}
    />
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
    <div className="perde" onClick={(e) => (e.stopPropagation(), kapat())}>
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

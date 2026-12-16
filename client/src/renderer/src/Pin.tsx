import { useCallback, useEffect, useRef, useState } from 'react';
import type { PinSonucu } from '../../ortak';
import { api, hataMetni } from './api';
import { Ikon, Logo } from './Ikon';
import { KaldirOnayi, HataKutusu } from './ortak';

/**
 * 4 kutulu PIN alanı ve rakam tuşları. Klavyeyle de yazılır (gizli alan odakta kalır);
 * 4 rakam dolunca tamam() çağrılır.
 */
function PinGirisi({
  deger,
  setDeger,
  tamam,
  kapali,
  hatali,
}: {
  deger: string;
  setDeger: (s: string) => void;
  tamam: (pin: string) => void;
  kapali?: boolean;
  hatali?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), [kapali]);

  const yaz = (v: string) => {
    v = v.replace(/\D/g, '').slice(0, 4);
    setDeger(v);
    if (v.length === 4) tamam(v);
    ref.current?.focus();
  };

  return (
    <>
      <div className={`pin-kutular ${hatali ? 'hatali' : ''}`} onClick={() => ref.current?.focus()}>
        <input
          ref={ref}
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
          <span key={i} className={`pin-kutu ${i < deger.length ? 'dolu' : ''} ${i === Math.min(deger.length, 3) ? 'imlec' : ''}`} />
        ))}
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

/** İlk girişten sonra bir kez: PIN belirleme. */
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

  async function bitir(pin: string) {
    if (pin !== ilk) return basaDon('PIN’ler uyuşmuyor, yeniden belirleyin.');
    try {
      await api.pinOlustur(pin);
    } catch (e) {
      basaDon(hataMetni(e));
    }
  }

  return (
    <div className="ortali-ekran">
      <div className="marka-logo">
        <Ikon ad="kilit" boyut={30} />
      </div>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>{adim === 1 ? 'PIN belirleyin' : 'PIN’i tekrar girin'}</h2>
        <p className="not" style={{ marginTop: 6 }}>
          Bu 4 haneli PIN programı açarken, bilgisayarınız kilitlenince ve 15 dakika kullanılmayınca sorulacak. 5 kez yanlış girilirse bu
          bilgisayardaki kullanıcı kaldırılır.
        </p>
      </div>
      {adim === 1 ? (
        <PinGirisi key="1" deger={ilk} setDeger={(v) => (setIlk(v), setHata(''))} tamam={() => setAdim(2)} hatali={!!hata} />
      ) : (
        <PinGirisi key="2" deger={tekrar} setDeger={setTekrar} tamam={(p) => void bitir(p)} />
      )}
      {hata ? <HataKutusu metin={hata} /> : <p className="not">Dört aynı rakam (1111) ya da ardışık rakamlar (1234) kullanılamaz.</p>}
    </div>
  );
}

/** Kilit ekranı (açılışta, bilgisayar boşta kalınca ya da kilitlenince, elle): PIN ile açılır. Bu sırada mesajlar alınmaya devam eder. */
export function PinGir() {
  const [unuttum, setUnuttum] = useState(false);
  const unuttumKapat = useCallback(() => setUnuttum(false), []);
  const [pin, setPin] = useState('');
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  /** Kilitliyken bekleyen okunmamış mesaj sayısı; yalnızca sayı (kimden geldiği ve metni PIN'den sonra görünür). */
  const [bekleyen, setBekleyen] = useState(0);
  useEffect(() => {
    void api.okunmamisSayisi().then(setBekleyen, () => {});
    return api.olay((o) => o.t === 'okunmamis' && setBekleyen(o.sayi));
  }, []);

  async function dene(p: string) {
    setBekle(true);
    try {
      const r = await api.pinGir(p);
      if (!r.ok) setHata(kalanMetni(r));
    } catch (e) {
      // PIN doğru ama oturum açılamadı (ör. şifreleme verisi o an okunamadı): ekran kilitlenmez, yeniden denenir.
      setHata(hataMetni(e));
    } finally {
      setBekle(false);
      setPin('');
    }
  }

  return (
    <div className="ortali-ekran">
      <Logo boyut={64} />
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Tekrar hoş geldiniz</h2>
        <p className="not" style={{ marginTop: 6 }}>
          Devam etmek için PIN’inizi girin
        </p>
      </div>
      {bekleyen > 0 && (
        <div className="bekleyen-mesaj" role="status">
          <Ikon ad="mesaj" boyut={15} />
          {bekleyen} yeni mesaj bekliyor
        </div>
      )}
      <PinGirisi deger={pin} setDeger={(v) => (setPin(v), setHata(''))} tamam={(p) => void dene(p)} kapali={bekle} hatali={!!hata} />
      {hata && <HataKutusu metin={hata} />}
      <button className="baglanti-dugme alt-bosluk" onClick={() => setUnuttum(true)}>
        PIN’imi unuttum
      </button>
      {unuttum && <KaldirOnayi kapat={unuttumKapat} />}
    </div>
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
      if (await sor(p)) (setEski(p), gec('yeni'));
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
            <PinGirisi key={adim} deger={giris} setDeger={(v) => (setGiris(v), setHata(''))} tamam={(p) => void tamam(p)} kapali={bekle} hatali={!!hata} />
          )}
          {hata ? (
            <HataKutusu metin={hata} />
          ) : (
            adim === 'yeni' && <p className="not">Dört aynı rakam (1111) ya da ardışık rakamlar (1234) kullanılamaz.</p>
          )}
          <button className="dugme ikincil kucuk" onClick={kapat}>
            {adim === 'bitti' ? 'Kapat' : 'Vazgeç'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Bir iş için PIN sorar (yeni bilgisayar onayı, oturum kapatma, yetki değişikliği, hesap silme); doğruysa iş yapılır. */
export function PinPenceresi({
  islem,
  kapat,
  baslik,
}: {
  islem: (pin: string) => Promise<PinSonucu>;
  kapat: () => void;
  baslik: string;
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
      <div className="pencerecik" role="dialog" aria-label="PIN" onClick={(e) => e.stopPropagation()}>
        <div className="ortala">
          <h3>{baslik}</h3>
          <PinGirisi deger={pin} setDeger={(v) => (setPin(v), setHata(''))} tamam={(p) => void dene(p)} kapali={bekle} hatali={!!hata} />
          {hata && <HataKutusu metin={hata} />}
          <button className="dugme ikincil kucuk" onClick={kapat}>
            Vazgeç
          </button>
        </div>
      </div>
    </div>
  );
}

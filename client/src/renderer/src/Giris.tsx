import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { AYDINLATMA_ADRESI, KOSUL_ADRESI, MUDUR_UNVANI, tcGecerli, UNVANLAR, type Unvan, type VakifSecenegi } from '@sydv/shared';
import type { Bekleme } from '../../ortak';
import { api } from './api';
import { Ikon, Logo, type IkonAdi } from './Ikon';
import { HataKutusu, MetinBaglantisi } from './ortak';
import { KodAlani, kodTam, MudursuzUyarisi, UnvanSecimi, VakifSecici } from './Uyelik';

interface Kimlik {
  tc: string;
  ad: string;
  soyad: string;
  unvan: Unvan | '';
}

/**
 * İlk açılış: karşılama (amaç, güven) → kimlik (T.C., ad, soyad, ünvan) → vakıf (davet kodu ya da başvuru).
 * Her adım kaydırmadan pencereye sığar.
 */
export function Giris() {
  const [adim, setAdim] = useState<1 | 2 | 3>(1);
  const [kimlik, setKimlik] = useState<Kimlik>({ tc: '', ad: '', soyad: '', unvan: '' });

  if (adim === 1) return <Karsilama devam={() => setAdim(2)} />;
  if (adim === 2) return <KimlikAdimi kimlik={kimlik} setKimlik={setKimlik} geri={() => setAdim(1)} devam={() => setAdim(3)} />;
  return <VakifAdimi kimlik={kimlik as Kimlik & { unvan: Unvan }} geri={() => setAdim(2)} />;
}

function Adimlar({ hangisi }: { hangisi: 1 | 2 | 3 }) {
  return (
    <div className="adimlar" aria-label={`Adım ${hangisi} / 3`}>
      {[1, 2, 3].map((n) => (
        <span key={n} className={hangisi === n ? 'aktif' : ''} />
      ))}
    </div>
  );
}

const FAYDALAR: { ikon: IkonAdi; baslik: string; metin: string }[] = [
  { ikon: 'ara', baslik: 'Herkese ulaşın', metin: 'Diğer vakıflardaki personeli adıyla ya da vakfıyla bulun, hemen yazın.' },
  { ikon: 'kilit', baslik: 'Yazışmalar size özel', metin: 'Uçtan uca şifreli: sunucumuz dahil kimse okuyamaz.' },
  { ikon: 'kalkan', baslik: 'Yalnızca vakıf personeli', metin: 'Her üyeyi kendi vakıf müdürü onaylar; kurum dışından kimse katılamaz.' },
];

function Karsilama({ devam }: { devam: () => void }) {
  return (
    <div className="karsilama">
      <div className="karsilama-ust">
        <Logo boyut={56} />
        <div>
          <div className="ust-etiket">Köprü</div>
          <h1>
            SYD Vakıfları
            <br />
            artık tek ağda.
          </h1>
          <p>Dosya ve kişi transfer isteklerini telefon trafiğine takılmadan, dakikalar içinde halledin.</p>
        </div>
      </div>

      <div className="faydalar">
        {FAYDALAR.map((f) => (
          <div key={f.baslik} className="fayda">
            <span className="fayda-ikon">
              <Ikon ad={f.ikon} boyut={20} />
            </span>
            <div>
              <b>{f.baslik}</b>
              <span>{f.metin}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="karsilama-alt">
        <Adimlar hangisi={1} />
        <button className="dugme genis buyuk" onClick={devam} autoFocus>
          Başlayalım
          <Ikon ad="ileri" />
        </button>
        <p className="dipnot">
          Vakıf personelinin gönüllü olarak geliştirdiği bağımsız bir programdır. Aile ve Sosyal Hizmetler Bakanlığı’nın ya da başka bir kamu
          kurumunun resmî yazılımı değildir.
        </p>
      </div>
    </div>
  );
}

function GuvenMaddesi({ children }: { children: ReactNode }) {
  return (
    <div className="guven-madde">
      <span className="tik">
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m5 12 5 5 9-10" />
        </svg>
      </span>
      {children}
    </div>
  );
}

function AdimUstu({ hangisi, geri }: { hangisi: 2 | 3; geri: () => void }) {
  return (
    <div className="giris-ust">
      <button type="button" className="ikon-dugme beyaz" aria-label="Geri" onClick={geri}>
        <Ikon ad="geri" />
      </button>
      <Adimlar hangisi={hangisi} />
    </div>
  );
}

/** Kişinin kendi beyanı: müdürü bunları görerek onaylar ve gerekirse düzeltir. */
function KimlikAdimi({ kimlik, setKimlik, geri, devam }: { kimlik: Kimlik; setKimlik: (k: Kimlik) => void; geri: () => void; devam: () => void }) {
  const [hata, setHata] = useState('');
  const ayarla = (alan: Partial<Kimlik>) => (setHata(''), setKimlik({ ...kimlik, ...alan }));

  function gonder(e: FormEvent) {
    e.preventDefault();
    if (!tcGecerli(kimlik.tc)) return setHata('T.C. kimlik numarası hatalı görünüyor; kontrol edip yeniden yazın.');
    devam();
  }

  return (
    <form className="giris-adim" onSubmit={gonder}>
      <AdimUstu hangisi={2} geri={geri} />
      <div>
        <h1 className="giris-baslik">Sizi tanıyalım</h1>
        <p className="giris-alt">Meslektaşlarınız sizi bu bilgilerle bulur; vakıf müdürünüz doğruluğunu onaylar.</p>
      </div>

      <div className="giris-alanlar">
        <label className="alan">
          T.C. kimlik numarası
          <input
            className="girdi"
            value={kimlik.tc}
            onChange={(e) => ayarla({ tc: e.target.value.replace(/\D/g, '').slice(0, 11) })}
            inputMode="numeric"
            placeholder="11 haneli numaranız"
            autoFocus={!kimlik.tc}
            required
            minLength={11}
          />
        </label>
        <div className="iki-alan">
          <label className="alan">
            Ad
            <input className="girdi" value={kimlik.ad} onChange={(e) => ayarla({ ad: e.target.value })} maxLength={100} required />
          </label>
          <label className="alan">
            Soyad
            <input className="girdi" value={kimlik.soyad} onChange={(e) => ayarla({ soyad: e.target.value })} maxLength={100} required />
          </label>
        </div>
        <label className="alan">
          Ünvan
          <UnvanSecimi deger={kimlik.unvan} setDeger={(unvan) => ayarla({ unvan })} secenekler={UNVANLAR} />
        </label>
      </div>

      {hata ? (
        <HataKutusu metin={hata} />
      ) : (
        <div className="guven-kart">
          <GuvenMaddesi>T.C. numaranız yalnızca hesabınızı tanımak içindir</GuvenMaddesi>
          <GuvenMaddesi>Sunucuda açık saklanmaz, kimseye gösterilmez</GuvenMaddesi>
          <GuvenMaddesi>Vakıf ya da bilgisayar değiştirseniz de hesabınız aynı kalır</GuvenMaddesi>
        </div>
      )}

      <div className="giris-alt-bolum">
        <button
          type="submit"
          className="dugme genis buyuk"
          disabled={kimlik.tc.length !== 11 || !kimlik.ad.trim() || !kimlik.soyad.trim() || !kimlik.unvan}
        >
          Devam
          <Ikon ad="ileri" />
        </button>
      </div>
    </form>
  );
}

/** Davet kodu olan hemen katılır; olmayan vakfını seçip başvurur ve müdür onayını bekler. */
function VakifAdimi({ kimlik, geri }: { kimlik: Kimlik & { unvan: Unvan }; geri: () => void }) {
  // Müdür kaydı: yöneticinin verdiği müdür davetiyle hemen, kodsuz başvuruyla Köprü yönetiminin onayıyla.
  const mudur = kimlik.unvan === MUDUR_UNVANI;
  const [kodlu, setKodlu] = useState(true);
  const [kod, setKod] = useState('');
  const [vakif, setVakif] = useState<VakifSecenegi | null>(null);
  const [kabul, setKabul] = useState(false);
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');

  async function gonder(e: FormEvent) {
    e.preventDefault();
    setHata('');
    setBekle(true);
    const y = await api.giris({ ...kimlik, ...(kodlu ? { kod } : { vakif_id: vakif!.id }) });
    setBekle(false);
    if (!y.ok) setHata(y.hata);
  }

  return (
    <form className="giris-adim" onSubmit={gonder}>
      <AdimUstu hangisi={3} geri={geri} />
      <div>
        <h1 className="giris-baslik">{kodlu ? 'Davet kodunuzu girin' : 'Vakfınıza başvurun'}</h1>
        <p className="giris-alt">
          {kodlu ? (
            mudur ? (
              <>
                Vakıf müdürü kaydı için <b>Köprü yöneticisinden</b> aldığınız kodu girin.
              </>
            ) : (
              <>
                Kodu <b>vakıf müdürünüzden</b> alın; girince hemen kullanmaya başlarsınız.
              </>
            )
          ) : mudur ? (
            <>
              Müdürü olduğunuz vakfı seçin. <b>Köprü yönetimi onaylayınca</b> giriş kendiliğinden tamamlanır.
            </>
          ) : (
            <>
              Vakfınızı seçin. <b>Müdürünüz onaylayınca</b> giriş kendiliğinden tamamlanır.
            </>
          )}
        </p>
      </div>

      <div className="giris-alanlar">
        {kodlu ? (
          <KodAlani deger={kod} setDeger={(k) => (setHata(''), setKod(k))} autoFocus />
        ) : (
          <VakifSecici secili={vakif} setSecili={(v) => (setHata(''), setVakif(v))} />
        )}
      </div>

      {hata ? (
        <HataKutusu metin={hata} />
      ) : kodlu ? (
        <div className="guven-kart">
          <GuvenMaddesi>Kod tek kullanımlıktır ve 7 gün geçerlidir</GuvenMaddesi>
          <GuvenMaddesi>Bu bilgisayarda yalnızca bir kez istenir</GuvenMaddesi>
          <button type="button" className="neden-baglanti" onClick={() => setKodlu(false)}>
            Davet kodum yok, vakfıma başvurmak istiyorum
            <Ikon ad="sag" boyut={14} />
          </button>
        </div>
      ) : (
        <>
          {!mudur && <MudursuzUyarisi vakif={vakif} />}
          <button type="button" className="neden-baglanti" onClick={() => setKodlu(true)}>
            Davet kodum var
            <Ikon ad="sag" boyut={14} />
          </button>
        </>
      )}

      <div className="giris-alt-bolum">
        <label className="kabul">
          <input type="checkbox" checked={kabul} onChange={(e) => setKabul(e.target.checked)} />
          <span>
            <MetinBaglantisi adres={AYDINLATMA_ADRESI}>Aydınlatma Metni</MetinBaglantisi>’ni okudum,{' '}
            <MetinBaglantisi adres={KOSUL_ADRESI}>Kullanım Koşulları</MetinBaglantisi>’nı kabul ediyorum.
          </span>
        </label>
        <button type="submit" className="dugme genis buyuk" disabled={bekle || !kabul || (kodlu ? !kodTam(kod) : !vakif)}>
          {bekle ? (
            'Gönderiliyor…'
          ) : (
            <>
              <Ikon ad="kalkan" />
              {kodlu ? 'Katıl' : 'Başvur'}
            </>
          )}
        </button>
        <p className="dipnot">Daha önce Köprü kullandıysanız aynı T.C. numarasıyla hesabınıza dönersiniz.</p>
      </div>
    </form>
  );
}

/**
 * Giriş onay bekliyor. Hesabın çalışan başka bir cihazı varsa oradan onaylanır (TC'sini bilen biri başkasının
 * hesabına cihaz ekleyemesin diye; kod iki ekranda da görünür). Yoksa vakıf müdürü onaylar.
 */
export function OnayBekleniyor() {
  const [bekleme, setBekleme] = useState<Bekleme | null>(null);
  const [vazgeciliyor, setVazgeciliyor] = useState(false);
  useEffect(() => void api.bekleme().then(setBekleme), []);
  if (!bekleme) return null;
  const cihaz = bekleme.tur === 'cihaz';
  const yonetici = bekleme.tur === 'yonetici';

  return (
    <div className="ortali-ekran">
      <span className="bilgi-ikon renk-vurgu buyuk-ikon">
        <Ikon ad={cihaz ? 'kalkan' : 'saat'} boyut={30} />
      </span>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>
          {cihaz ? 'Diğer bilgisayarınızdan onaylayın' : yonetici ? 'Başvurunuz Köprü yönetiminde' : 'Başvurunuz müdür onayında'}
        </h2>
        <p className="not" style={{ marginTop: 6 }}>
          {cihaz
            ? 'Hesabınız başka bir bilgisayarda açık. Güvenliğiniz için bu girişi oradaki Köprü’den onaylamanız gerekiyor.'
            : `${yonetici ? 'Köprü yönetimi' : 'Vakıf müdürünüz'} başvurunuzu onayladığında bu ekran kendiliğinden devam eder ve PIN belirlersiniz.`}
        </p>
      </div>
      {bekleme.kod && (
        <div className="onay-kodu" aria-label={`Onay kodu ${bekleme.kod}`}>
          {bekleme.kod.slice(0, 3)}
          <span>{bekleme.kod.slice(3)}</span>
        </div>
      )}
      <div className="kutu uyari" style={{ alignItems: 'flex-start', lineHeight: 1.5 }}>
        <Ikon ad="bilgi" boyut={16} />
        {cihaz ? (
          <span>
            Diğer bilgisayarda açılan pencerede bu kodu görüp <b>Onayla</b>’ya basın. O bilgisayarı artık kullanmıyorsanız 14 gün sonra yeniden
            deneyin; girişinizi vakıf müdürünüz onaylar.
          </span>
        ) : yonetici ? (
          <span>
            Müdürlük başvurularını ve müdürü henüz Köprü’de olmayan vakıfların başvurularını <b>Köprü yönetimi</b> onaylar. Bu pencereyi
            kapatabilirsiniz; başvurunuz 14 gün bekler.
          </span>
        ) : (
          <span>
            Müdürünüze haber verin: Köprü’de <b>Vakıf yönetimi</b> bölümünden onaylar. Bu pencereyi kapatabilirsiniz; başvurunuz 14 gün bekler.
          </span>
        )}
      </div>
      <p className="not">Onay bekleniyor…</p>
      <button
        className="baglanti-dugme alt-bosluk"
        disabled={vazgeciliyor}
        onClick={() => (setVazgeciliyor(true), void api.kaldir().finally(() => setVazgeciliyor(false)))}
      >
        Vazgeç
      </button>
    </div>
  );
}

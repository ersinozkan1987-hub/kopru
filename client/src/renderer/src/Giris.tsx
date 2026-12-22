import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { AYDINLATMA_ADRESI, KOSUL_ADRESI, MUDUR_UNVANI, tcGecerli, UNVANLAR, type Unvan, type VakifSecenegi } from '@sydv/shared';
import type { Bekleme } from '../../ortak';
import { api } from './api';
import { Ikon, Logo, type IkonAdi } from './Ikon';
import { HataKutusu, MetinBaglantisi, Onay } from './ortak';
import { KodAlani, kodTam, UnvanSecimi, VakifSecici } from './Uyelik';

interface Kimlik {
  tc: string;
  ad: string;
  soyad: string;
  unvan: Unvan | '';
}

type Adim = 1 | 2 | 3 | 4;
/** Karşılamadan ayrılan kısa yol: hesabı başka bilgisayarında açık olan kişi yalnızca T.C. ile bu bilgisayarı ekler. */
type Ekran = Adim | 'ekle';

/**
 * İlk açılış: karşılama (amaç, güven) → kimlik (T.C., ad, soyad, ünvan) → yol (davet kodum var / yok) → vakıf
 * (davet kodu ya da başvuru). Her adımda tek karar vardır ve her adım kaydırmadan pencereye sığar. Köprü'yü başka bir
 * bilgisayarında kullanan kişi karşılamadan kısa yola geçer (BilgisayarEkleAdimi): form doldurmaz.
 */
export function Giris() {
  const [adim, setAdim] = useState<Ekran>(1);
  const [kimlik, setKimlik] = useState<Kimlik>({ tc: '', ad: '', soyad: '', unvan: '' });
  const [kodlu, setKodlu] = useState(true);

  if (adim === 1) return <Karsilama devam={() => setAdim(2)} ekle={() => setAdim('ekle')} />;
  if (adim === 'ekle') return <BilgisayarEkleAdimi geri={() => setAdim(1)} />;
  if (adim === 2) return <KimlikAdimi kimlik={kimlik} setKimlik={setKimlik} geri={() => setAdim(1)} devam={() => setAdim(3)} />;
  const kisi = kimlik as Kimlik & { unvan: Unvan };
  if (adim === 3) return <YolAdimi mudur={kisi.unvan === MUDUR_UNVANI} geri={() => setAdim(2)} sec={(k) => (setKodlu(k), setAdim(4))} />;
  return <VakifAdimi kimlik={kisi} kodlu={kodlu} setKodlu={setKodlu} geri={() => setAdim(3)} />;
}

function Adimlar({ hangisi }: { hangisi: Adim }) {
  return (
    <div className="adimlar" aria-label={`Adım ${hangisi} / 4`}>
      {[1, 2, 3, 4].map((n) => (
        <span key={n} className={hangisi === n ? 'aktif' : ''} />
      ))}
    </div>
  );
}

const FAYDALAR: { ikon: IkonAdi; baslik: string; metin: string }[] = [
  { ikon: 'ara', baslik: 'Yerinde olmasa da ulaşır', metin: 'Adıyla ya da vakfıyla bulup yazın; Köprü’yü açınca mesajınızı görür.' },
  { ikon: 'kilit', baslik: 'Yalnızca yazdığınız kişi okur', metin: 'Mesajlar uçtan uca şifrelidir; Köprü’yü işletenler de okuyamaz.' },
  { ikon: 'kalkan', baslik: 'Kiminle yazıştığınız bellidir', metin: 'Üyeler davetle ya da onayla katılır; adları, ünvanları ve vakıfları görünür.' },
];

function Karsilama({ devam, ekle }: { devam: () => void; ekle: () => void }) {
  // Bu bilgisayarda oturumu kapanmış bir hesabın geçmişi saklanıyor (bkz. depo.ts → Emanet): kişi neden giriş ekranını
  // gördüğünü ve yazışmalarının durduğunu burada öğrenir.
  const [saklanan, setSaklanan] = useState(false);
  const [silOnayi, setSilOnayi] = useState(false);
  useEffect(() => void api.saklanan().then(setSaklanan, () => {}), []);

  return (
    <div className="karsilama">
      <div className="karsilama-ust">
        <Logo boyut={56} />
        <div>
          <div className="ust-etiket">Köprü</div>
          <h1>
            Vakıftan vakfa
            <br />
            doğrudan yazın.
          </h1>
          <p>Başka ilçedeki meslektaşınıza danışın, dosyanızı gönderin. Telefon numarasını bilmeniz gerekmez.</p>
        </div>
      </div>

      <div className="faydalar">
        {saklanan ? (
          <div className="guven-kart yan">
            <Ikon ad="bilgi" />
            <div>
              <b>Oturumunuz kapandı, yazışmalarınız duruyor</b>
              <span>
                Köprü bu bilgisayarda uzun süredir açılmadı ya da şifreleme dosyası bozuldu. Yeniden giriş yapın: mesaj geçmişiniz ve
                hatırlatıcılarınız girişiniz onaylanınca geri gelir. Bu bilgisayarda başka biri giriş yaparsa silinir.
              </span>
              <button type="button" className="baglanti-dugme saklanan-sil" onClick={() => setSilOnayi(true)}>
                Saklananları sil
              </button>
            </div>
          </div>
        ) : (
          FAYDALAR.map((f) => (
            <div key={f.baslik} className="fayda">
              <span className="fayda-ikon">
                <Ikon ad={f.ikon} boyut={20} />
              </span>
              <div>
                <b>{f.baslik}</b>
                <span>{f.metin}</span>
              </div>
            </div>
          ))
        )}
      </div>
      {silOnayi && (
        <Onay
          ikon="cop"
          tehlike
          baslik="Saklanan yazışmalar silinsin mi?"
          onayMetni="Sil"
          onayla={async () => setSaklanan(await api.saklanan(true))}
          kapat={() => setSilOnayi(false)}
        >
          Bu bilgisayarda saklanan <b>mesaj geçmişi</b> ve hatırlatıcılar silinir. Silinenleri kurtaramazsınız; yeniden giriş yapsanız da geri gelmez.
        </Onay>
      )}

      <div className="karsilama-alt">
        <Adimlar hangisi={1} />
        <button className="dugme genis buyuk" onClick={devam} autoFocus>
          Başlayalım
          <Ikon ad="ileri" />
        </button>
        <button className="baglanti-dugme" onClick={ekle}>
          Başka bilgisayarımda Köprü açık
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

function AdimUstu({ hangisi, geri }: { hangisi: 2 | 3 | 4; geri: () => void }) {
  return (
    <div className="giris-ust">
      <button type="button" className="ikon-dugme beyaz" aria-label="Geri" onClick={geri}>
        <Ikon ad="geri" />
      </button>
      <Adimlar hangisi={hangisi} />
    </div>
  );
}

/**
 * Hesabı olan kişinin yeni bilgisayarı: yalnızca T.C. sorulur. Hesabın açık olduğu bilgisayar varsa sonraki ekran onay
 * kodudur (OnayBekleniyor); yoksa sunucunun yanıtı burada görünür ve kişi üyelik formuna döner.
 */
function BilgisayarEkleAdimi({ geri }: { geri: () => void }) {
  const [tc, setTc] = useState('');
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');

  async function gonder(e: FormEvent) {
    e.preventDefault();
    if (!tcGecerli(tc)) return setHata('T.C. kimlik numarası hatalı görünüyor; kontrol edip yeniden yazın.');
    setHata('');
    setBekle(true);
    const y = await api.bilgisayarEkle(tc);
    setBekle(false);
    if (!y.ok) setHata(y.hata);
  }

  return (
    <form className="giris-adim" onSubmit={gonder}>
      <div className="giris-ust">
        <button type="button" className="ikon-dugme beyaz" aria-label="Geri" onClick={geri}>
          <Ikon ad="geri" />
        </button>
      </div>
      <div>
        <h1 className="giris-baslik">Bu bilgisayarı hesabınıza ekleyin</h1>
        <p className="giris-alt">
          Köprü’yü başka bir bilgisayarınızda kullanıyorsanız yalnızca T.C. kimlik numaranızı yazın. Girişi <b>o bilgisayardan</b> onaylarsınız.
        </p>
      </div>

      <div className="giris-alanlar">
        <label className="alan">
          T.C. kimlik numarası
          <input
            className="girdi"
            value={tc}
            onChange={(e) => (setHata(''), setTc(e.target.value.replace(/\D/g, '').slice(0, 11)))}
            inputMode="numeric"
            placeholder="11 haneli numaranız"
            autoFocus
            required
            minLength={11}
          />
        </label>
      </div>

      {hata ? (
        <HataKutusu metin={hata} />
      ) : (
        <div className="guven-kart">
          <GuvenMaddesi>Öteki bilgisayarınızda Köprü açık ve PIN’i girilmiş olsun</GuvenMaddesi>
          <GuvenMaddesi>Orada çıkan pencerede aynı kodu görüp onaylayın</GuvenMaddesi>
          <GuvenMaddesi>Yazışmalarınız bu bilgisayara kendiliğinden aktarılır</GuvenMaddesi>
        </div>
      )}

      <div className="giris-alt-bolum">
        <button type="submit" className="dugme genis buyuk" disabled={tc.length !== 11 || bekle}>
          {bekle ? 'Gönderiliyor…' : 'Devam'}
          {!bekle && <Ikon ad="ileri" />}
        </button>
        <p className="dipnot">Köprü’yü ilk kez kuruyorsanız ya da öteki bilgisayarınız artık yoksa geri dönüp <b>Başlayalım</b>’ı seçin.</p>
      </div>
    </form>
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

/**
 * Kişi yolunu seçer: davet kodu olan hemen katılır, olmayan vakfına başvurup onay bekler. Her kart sonucunu da
 * söyler; karta tıklamak ilerletir.
 */
function YolAdimi({ mudur, geri, sec }: { mudur: boolean; geri: () => void; sec: (kodlu: boolean) => void }) {
  return (
    <div className="giris-adim">
      <AdimUstu hangisi={3} geri={geri} />
      <div>
        <h1 className="giris-baslik">Davet kodunuz var mı?</h1>
        <p className="giris-alt">Köprü’ye yalnızca vakıf personeli katılır. Size uyan yolu seçin.</p>
      </div>

      <div className="yollar">
        <button type="button" className="yol" onClick={() => sec(true)} autoFocus>
          <span className="yol-ikon renk-vurgu">
            <Ikon ad="anahtar" boyut={22} />
          </span>
          <span className="yol-metin">
            <b>Davet kodum var</b>
            <span>{mudur ? 'Köprü yöneticisinin verdiği 8 haneli kodu yazarsınız.' : 'Müdürünüzün verdiği 8 haneli kodu yazarsınız.'}</span>
            <span className="yol-rozet hemen">Hemen başlarsınız</span>
          </span>
          <Ikon ad="sag" />
        </button>
        <button type="button" className="yol" onClick={() => sec(false)}>
          <span className="yol-ikon renk-gri">
            <Ikon ad="bina" boyut={22} />
          </span>
          <span className="yol-metin">
            <b>Davet kodum yok</b>
            <span>
              {mudur ? 'Müdürü olduğunuz vakfı seçip başvurursunuz; Köprü yönetimi onaylar.' : 'Vakfınızı seçip başvurursunuz; müdürünüz onaylar.'}
            </span>
            <span className="yol-rozet bekler">{mudur ? 'Köprü yönetiminin onayı beklenir' : 'Müdür onayı beklenir'}</span>
          </span>
          <Ikon ad="sag" />
        </button>
      </div>

      <div className="guven-kart yan">
        <Ikon ad="bilgi" />
        <div>
          <b>Kodu kim verir?</b>
          <span>
            {mudur ? 'Müdür kaydının kodunu Köprü yöneticisi verir.' : 'Vakıf müdürünüz Köprü’den üretir.'} Kod tek kullanımlıktır, 7 gün geçerlidir.
          </span>
        </div>
      </div>

      <div className="giris-alt-bolum">
        <p className="dipnot">Daha önce Köprü kullandıysanız aynı T.C. numarasıyla hesabınıza dönersiniz.</p>
      </div>
    </div>
  );
}

/** Başvurmadan önce: başvuru kime gider, ne kadar bekler, sonunda ne olur. */
function BasvuruAdimlari({ mudur, yonetim }: { mudur: boolean; yonetim: boolean }) {
  const adimlar = [
    yonetim
      ? { baslik: 'Başvurunuz Köprü yönetimine gider', metin: mudur ? 'Müdürlük başvurularını Köprü yönetimi onaylar.' : 'Vakfınızın müdürü henüz Köprü’de değil; onay gecikebilir.' }
      : { baslik: 'Başvurunuz vakfınıza gider', metin: 'Vakıf müdürünüz ya da vakıf sorumlusu Köprü’de Vakıf yönetimi bölümünde görür.' },
    { baslik: `${yonetim ? 'Köprü yönetimi' : 'Vakfınız'} bilgilerinizi onaylar`, metin: 'Başvurunuz 14 gün bekler.' },
    { baslik: 'PIN belirler, kullanmaya başlarsınız', metin: 'Bu pencere kendiliğinden devam eder.' },
  ];
  return (
    <div className="guven-kart">
      <b className="kart-baslik">Başvurunca ne olur?</b>
      <ol className="sira">
        {adimlar.map((a, i) => (
          <li key={a.baslik}>
            <span className="sira-no">{i + 1}</span>
            <div>
              <b>{a.baslik}</b>
              <span>{a.metin}</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Seçilen yolun tek işi: davet kodu olan kodu yazıp hemen katılır; olmayan vakfını seçip başvurur ve onayı bekler. */
function VakifAdimi({
  kimlik,
  kodlu,
  setKodlu,
  geri,
}: {
  kimlik: Kimlik & { unvan: Unvan };
  kodlu: boolean;
  setKodlu: (k: boolean) => void;
  geri: () => void;
}) {
  // Müdür kaydı: yöneticinin verdiği müdür davetiyle hemen, kodsuz başvuruyla Köprü yönetiminin onayıyla.
  const mudur = kimlik.unvan === MUDUR_UNVANI;
  const [kod, setKod] = useState('');
  const [vakif, setVakif] = useState<VakifSecenegi | null>(null);
  // Müdürlük başvurusunu ve müdürü henüz Köprü'de olmayan vakfın başvurusunu Köprü yönetimi onaylar.
  const yonetim = mudur || (vakif !== null && !vakif.mudur_var);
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
      <AdimUstu hangisi={4} geri={geri} />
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
          ) : (
            <>
              {mudur ? 'Müdürü olduğunuz vakfı seçin.' : 'Vakfınızı seçin.'} <b>{yonetim ? 'Köprü yönetimi' : 'Müdürünüz'} onaylayınca</b> giriş
              kendiliğinden tamamlanır.
            </>
          )}
        </p>
      </div>

      <div className="giris-alanlar">
        {kodlu ? (
          <>
            <KodAlani deger={kod} setDeger={(k) => (setHata(''), setKod(k))} autoFocus />
            <p className="not ortada">Harf büyüklüğü fark etmez. Kodu kopyalayıp yapıştırabilirsiniz.</p>
          </>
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
        </div>
      ) : (
        vakif && <BasvuruAdimlari mudur={mudur} yonetim={yonetim} />
      )}
      {kodlu && (
        <button type="button" className="neden-baglanti" onClick={() => (setHata(''), setKodlu(false))}>
          Kodum yok, vakfıma başvuracağım
          <Ikon ad="sag" boyut={14} />
        </button>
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
      </div>
    </form>
  );
}

/**
 * Giriş onay bekliyor. Hesabın çalışan başka bir cihazı varsa oradan onaylanır (TC'sini bilen biri başkasının
 * hesabına cihaz ekleyemesin diye; kod iki ekranda da görünür). Yoksa vakıf müdürü ya da vakıf sorumlusu onaylar.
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
          {cihaz ? 'Diğer bilgisayarınızdan onaylayın' : yonetici ? 'Başvurunuz Köprü yönetiminde' : 'Başvurunuz vakfınızın onayında'}
        </h2>
        <p className="not" style={{ marginTop: 6 }}>
          {cihaz
            ? 'Hesabınız başka bir bilgisayarda açık. Güvenliğiniz için bu girişi oradaki Köprü’den onaylamanız gerekiyor.'
            : `${yonetici ? 'Köprü yönetimi' : 'Vakıf müdürünüz ya da vakıf sorumlusu'} başvurunuzu onayladığında bu ekran kendiliğinden devam eder ve PIN belirlersiniz.`}
        </p>
      </div>
      {bekleme.kod && (
        <div className="onay-kodu" aria-label={`Onay kodu ${bekleme.kod}`}>
          {bekleme.kod.slice(0, 3)}
          <span>{bekleme.kod.slice(3)}</span>
        </div>
      )}
      {!cihaz && (
        <ol className="guven-kart asamalar" aria-label="Başvurunun aşamaları">
          <li className="bitti">
            <span className="tik">
              <Ikon ad="onay" boyut={13} />
            </span>
            Başvuru gönderildi
          </li>
          <li className="simdi" aria-current="step">
            <span className="asama-isaret" />
            {yonetici ? 'Köprü yönetiminin onayı bekleniyor' : 'Vakfınızın onayı bekleniyor'}
          </li>
          <li>
            <span className="asama-isaret" />
            PIN belirleme
          </li>
        </ol>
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
            Müdürlük başvurularını ve müdürü ya da vakıf sorumlusu henüz Köprü’de olmayan vakıfların başvurularını <b>Köprü yönetimi</b> onaylar. Bu pencereyi
            kapatabilirsiniz; başvurunuz 14 gün bekler.
          </span>
        ) : (
          <span>
            Müdürünüze ya da vakıf sorumlusuna haber verin: Köprü’de <b>Vakıf yönetimi</b> bölümünden onaylar. Bu pencereyi kapatabilirsiniz; başvurunuz 14 gün bekler.
          </span>
        )}
      </div>
      {cihaz && <p className="not">Onay bekleniyor…</p>}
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

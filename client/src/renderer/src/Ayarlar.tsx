import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AYDINLATMA_ADRESI, CIHAZ_UST, DERECE, yetkiDerecesi, type Cihazim, type ListeKisi } from '@sydv/shared';
import { vakifYetkilisi, type Ben } from '../../ortak';
import { api, hataMetni } from './api';
import { FotoKirp } from './FotoKirp';
import { Ikon, type IkonAdi } from './Ikon';
import { Avatar, MetinBaglantisi, Pencerecik, vakifAdi, vakifSatiri, zamanKisa, useEsc, HataKutusu, tamAd } from './ortak';
import { PinDegistir, PinPenceresi } from './Pin';
import { KodGir, VakifDegistir } from './Uyelik';

/** Kullanım kılavuzu (kilavuz/ klasörü; varsayılan tarayıcıda açılır). Kurulum dosyası da sayfanın başındaki düğmeyle iner. */
export const YARDIM_ADRESI = 'https://mesaj.ersinozkan.com/yardim/';
/** Her sürümün kaynak arşivi kılavuzda, indirme düğmesinin altından indirilir (kilavuz/index.html, #kaynak). */
const KAYNAK_ADRESI = `${YARDIM_ADRESI}#kaynak`;
const LISANS_ADRESI = 'https://www.gnu.org/licenses/agpl-3.0.html';

export function Ayarlar({
  ben,
  kapat,
  sor,
  basvuruSayisi,
  yonetimiAc,
  yoneticiBekleyen,
  yoneticiyiAc,
  yoneticileriAc,
  kvkkAc,
}: {
  ben: Ben;
  kapat: () => void;
  sor: (n: 'kaldir' | 'kapat') => void;
  /** Müdürde: onay bekleyen üyelik başvurusu sayısı. */
  basvuruSayisi: number;
  yonetimiAc: () => void;
  /** Köprü yöneticisinde: müdürü olmayan vakıflarda bekleyen başvuru sayısı. */
  yoneticiBekleyen: number;
  yoneticiyiAc: () => void;
  yoneticileriAc: () => void;
  /** Kişisel veri başvurusu penceresi: üyenin kendi başvuruları ya da (kurucuda) bütün başvurular. */
  kvkkAc: (n: 'basvuru' | 'yonetim') => void;
}) {
  const [surum, setSurum] = useState('');
  const [ses, setSes] = useState(true);
  const [guncDurum, setGuncDurum] = useState('');
  useEffect(
    () =>
      api.olay((o) => {
        if (o.t !== 'guncelleme') return;
        // Arka plandaki indirme bitince ya da yarıda kalınca satır yeniden sürümü gösterir ve tıklanır.
        setGuncDurum(o.durum === 'indiriliyor' ? `İndiriliyor %${o.yuzde}` : o.durum === 'kuruluyor' ? 'Kuruluyor…' : '');
      }),
    [],
  );
  const guncelle = () => {
    setGuncDurum('Denetleniyor…');
    api
      .simdiGuncelle()
      .then((r) => r === 'guncel' && setGuncDurum('Programınız güncel'))
      .catch((e) => setGuncDurum(hataMetni(e)));
  };
  const [engelliler, setEngelliler] = useState(false);
  const [aktarim, setAktarim] = useState(false);
  const [pin, setPin] = useState(false);
  const [uyelik, setUyelik] = useState<'kod' | 'vakif' | null>(null);
  const [hesapSil, setHesapSil] = useState(false);
  const [lisans, setLisans] = useState(false);
  useEffect(() => void api.bildirimSesi().then(setSes), []);
  const [hata, setHata] = useState('');
  useEffect(() => void api.surum().then(setSurum), []);

  // Fotoğraf seçilince kadraj penceresi açılır; yükleme oradan yapılır.
  const fotoGirdisi = useRef<HTMLInputElement>(null);
  const [fotoDosyasi, setFotoDosyasi] = useState<File | null>(null);
  const fotoKapat = useCallback(() => setFotoDosyasi(null), []);
  const foto = () => {
    setHata('');
    fotoGirdisi.current?.click();
  };
  useEsc(kapat, !uyelik && !pin && !fotoDosyasi);

  if (engelliler) return <Engellenenler kapat={() => setEngelliler(false)} />;
  if (pin) return <PinDegistir kapat={() => setPin(false)} />;
  if (aktarim) return <Bilgisayarlarim kapat={() => setAktarim(false)} />;
  if (hesapSil) return <HesapSil ben={ben} kapat={() => setHesapSil(false)} />;
  if (lisans) return <Lisans surum={surum} kapat={() => setLisans(false)} />;
  if (uyelik === 'kod') return <KodGir kapat={() => setUyelik(null)} />;
  if (uyelik === 'vakif') return <VakifDegistir ben={ben} kapat={() => setUyelik(null)} />;

  const yonetimVar = !!(ben.yetki?.kurucu || ben.yetki?.uyelik || vakifYetkilisi(ben));
  return (
    <div className="perde alt" onClick={kapat}>
      <div className="panel ayarlar" role="dialog" aria-label="Ayarlar" onClick={(e) => e.stopPropagation()}>
        <input
          ref={fotoGirdisi}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/bmp,image/gif"
          hidden
          onChange={(e) => {
            setFotoDosyasi(e.target.files?.[0] ?? null);
            e.target.value = '';
          }}
        />
        {/* Panel pencereyi doldurduğunda dışına tıklanacak yer kalmaz: başlık ve kapatma düğmesi kaydırırken de üstte kalır. */}
        <div className="ayar-ust">
          <h2>Ayarlar</h2>
          <button className="ikon-dugme" aria-label="Ayarları kapat" title="Kapat (Esc)" onClick={kapat}>
            <Ikon ad="kapat" boyut={18} />
          </button>
        </div>

        {hata && <HataKutusu metin={hata} />}

        <div className="ayar-kart ayar-profil">
          <div className="ayar-profil-ust">
            <Avatar kisi={ben} boyut={64} vurgu />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="profil-ad">{tamAd(ben)}</div>
              <div className="alt-yazi" style={{ whiteSpace: 'normal' }}>
                {ben.unvan}
              </div>
              <div className="alt-yazi">{vakifSatiri(ben)}</div>
            </div>
          </div>
          <div className="ayar-profil-dugmeler">
            <button className="dugme yumusak" onClick={foto}>
              <Ikon ad="kamera" boyut={17} />
              {ben.foto ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle'}
            </button>
            {!!ben.foto && (
              <button className="dugme ikincil" aria-label="Profil fotoğrafını kaldır" onClick={() => void api.fotoKaldir()}>
                Kaldır
              </button>
            )}
          </div>
        </div>

        {yonetimVar && (
          <AyarGrubu baslik="Yönetim">
            {ben.yetki && yetkiDerecesi(ben.yetki) >= DERECE.genel && (
              <AyarSatiri ikon="kisiler" ton="vurgu" deger="Yetkiler, işlem kaydı" onClick={yoneticileriAc}>
                Yöneticiler
              </AyarSatiri>
            )}
            {ben.yetki?.uyelik && (
              <AyarSatiri ikon="kalkan" ton="vurgu" deger="Vakıflar, müdürler" rozet={yoneticiBekleyen} onClick={yoneticiyiAc}>
                Köprü yönetimi
              </AyarSatiri>
            )}
            {ben.yetki?.kurucu && (
              <AyarSatiri ikon="belge" ton="vurgu" deger="Başvurular, cevaplar" rozet={ben.kvkk_bekleyen ?? 0} onClick={() => kvkkAc('yonetim')}>
                Kişisel veri başvuruları
              </AyarSatiri>
            )}
            {vakifYetkilisi(ben) && (
              <AyarSatiri ikon="bina" ton="vurgu" deger="Başvurular, davet kodları" rozet={basvuruSayisi} onClick={yonetimiAc}>
                Vakıf yönetimi
              </AyarSatiri>
            )}
          </AyarGrubu>
        )}

        <AyarGrubu baslik="Hesabım">
          <AyarSatiri ikon="kimlik" onClick={() => setUyelik('vakif')}>
            Vakıf ya da ünvan değiştir
          </AyarSatiri>
          <AyarSatiri ikon="anahtar" onClick={() => setUyelik('kod')}>
            Davet kodu gir
          </AyarSatiri>
          <AyarSatiri ikon="bilgisayar" aciklama="Oturumlar ve geçmiş aktarımı" onClick={() => setAktarim(true)}>
            Bilgisayarlarım
          </AyarSatiri>
        </AyarGrubu>

        <AyarGrubu baslik="Güvenlik ve bildirim">
          <AyarSatiri ikon="kilit" onClick={() => setPin(true)}>
            PIN’i değiştir
          </AyarSatiri>
          <AyarSatiri ikon="engel" onClick={() => setEngelliler(true)}>
            Engellenen kişiler
          </AyarSatiri>
          <button className="ayar-satir" role="switch" aria-checked={ses} onClick={() => void api.bildirimSesi(!ses).then(setSes)}>
            <Ikon ad={ses ? 'ses' : 'sessiz'} boyut={20} />
            <span className="ayar-metin">
              <span>Bildirim sesi</span>
            </span>
            <span className={`anahtar ${ses ? 'acik' : ''}`} aria-hidden="true" />
          </button>
        </AyarGrubu>

        <AyarGrubu baslik="Yardım ve hakkında">
          <AyarSatiri ikon="bilgi" son="disari" onClick={() => void api.baglantiAc(YARDIM_ADRESI)}>
            Yardım ve kullanım kılavuzu
          </AyarSatiri>
          <AyarSatiri ikon="belge" son="disari" onClick={() => void api.baglantiAc(AYDINLATMA_ADRESI)}>
            Aydınlatma metni ve kullanım koşulları
          </AyarSatiri>
          <AyarSatiri ikon="kalkan" aciklama="Verilerinizle ilgili talebinizi iletin" rozet={ben.kvkk_yanit ?? 0} onClick={() => kvkkAc('basvuru')}>
            Kişisel veri başvurusu
          </AyarSatiri>
          <AyarSatiri ikon="kod" onClick={() => setLisans(true)}>
            Lisans ve kaynak kodu
          </AyarSatiri>
          <AyarSatiri
            ikon="tekrar"
            deger={guncDurum || `Sürüm ${surum}`}
            son={null}
            onClick={guncelle}
            disabled={!!guncDurum && guncDurum !== 'Programınız güncel'}
          >
            Güncellemeleri denetle
          </AyarSatiri>
        </AyarGrubu>

        {/* Sarı: hesap durur, yalnız bu bilgisayardaki oturum ve geçmiş gider. Kırmızı: hesap her yerden, geri dönüşsüz silinir. */}
        <AyarGrubu baslik="Oturum ve hesap">
          <AyarSatiri ikon="guc" aciklama="Kapalıyken mesaj bildirimi ve hatırlatma gelmez." son={null} onClick={() => sor('kapat')}>
            Programı kapat
          </AyarSatiri>
          <AyarSatiri
            ikon="kullaniciSil"
            ton="uyari"
            aciklama="Hesabınız durur. Bu bilgisayardaki oturum, mesaj geçmişi ve hatırlatıcılar silinir."
            onClick={() => sor('kaldir')}
          >
            Hesabımı bu bilgisayardan kaldır
          </AyarSatiri>
          <AyarSatiri ikon="cop" ton="tehlike" aciklama="Hesabınız her yerden silinir. Geri alınamaz." onClick={() => setHesapSil(true)}>
            Hesabımı sil
          </AyarSatiri>
        </AyarGrubu>

        <div className="ayar-alt">
          <Ikon ad="kilit" boyut={13} />
          Uçtan uca şifreli
        </div>
      </div>
      {fotoDosyasi && <FotoKirp dosya={fotoDosyasi} kaydet={(jpeg) => api.fotoDegistir(jpeg)} kapat={fotoKapat} />}
    </div>
  );
}

/**
 * Lisans bildirimi. Köprü AGPL-3.0 ile dağıtılır (depo kökündeki LICENSE, KAYNAK.md); lisans, programın arayüzünde
 * telif ve garanti notunun, programın bu lisansla dağıtılabildiğinin, lisans metninin ve kaynağın yerinin
 * gösterilmesini ister. Aynı metin kurulum klasöründeki LISANS.txt dosyasındadır (build/lisanslar.cjs).
 */
function Lisans({ surum, kapat }: { surum: string; kapat: () => void }) {
  return (
    <Pencerecik baslik="Lisans ve kaynak kodu" kapat={kapat}>
      <p className="not">Köprü {surum} · © 2026 Ersin Özkan</p>
      <p className="not">
        Köprü özgür yazılımdır: GNU Affero Genel Kamu Lisansı’nın 3. sürümünün (AGPL-3.0) koşullarıyla kullanabilir, inceleyebilir,
        değiştirebilir ve dağıtabilirsiniz. Program olduğu hâliyle sunulur; kanunun izin verdiği ölçüde hiçbir garantisi yoktur.
      </p>
      <p className="not">
        <MetinBaglantisi adres={KAYNAK_ADRESI}>Kaynak kodu</MetinBaglantisi>
        {' · '}
        <MetinBaglantisi adres={LISANS_ADRESI}>Lisans metni</MetinBaglantisi>
      </p>
      <p className="not">Köprü’nün içindeki öteki kitaplıkların lisansları kurulum klasöründeki KITAPLIK-LISANSLARI.txt dosyasındadır.</p>
      <div className="dugmeler">
        <button className="dugme kucuk" onClick={kapat}>
          Kapat
        </button>
      </div>
    </Pencerecik>
  );
}

/** Ayarlar ekranında başlıklı bir grup: beyaz kart içinde alt alta satırlar. */
function AyarGrubu({ baslik, children }: { baslik: string; children: ReactNode }) {
  return (
    <section className="ayar-grup">
      <h3>{baslik}</h3>
      <div className="ayar-kart">{children}</div>
    </section>
  );
}

function AyarSatiri({
  ikon,
  ton,
  aciklama,
  deger,
  rozet = 0,
  son = 'sag',
  onClick,
  disabled,
  children,
}: {
  ikon: IkonAdi;
  /** vurgu: yönetim satırı. uyari ve tehlike: geri alınmayan hesap işlemleri. */
  ton?: 'vurgu' | 'uyari' | 'tehlike';
  /** Adın altında, satırın ne yaptığını söyleyen cümle. */
  aciklama?: string;
  /** Sağdaki soluk yazı (ör. sürüm). */
  deger?: string;
  /** Sıfırdan büyükse `deger` yerine sayı rozeti gösterilir. */
  rozet?: number;
  /** Sondaki işaret: alt pencere açar (sag), tarayıcıda açılır (disari) ya da yok. */
  son?: 'sag' | 'disari' | null;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const yazi = rozet > 0 ? undefined : deger;
  return (
    <button className={`ayar-satir${ton ? ` ${ton}` : ''}${yazi ? ' degerli' : ''}`} onClick={onClick} disabled={disabled}>
      <Ikon ad={ikon} boyut={20} />
      <span className="ayar-metin">
        <span>{children}</span>
        {aciklama && <small>{aciklama}</small>}
      </span>
      {rozet > 0 && <span className="rozet">{rozet}</span>}
      {yazi && <span className="ayar-deger">{yazi}</span>}
      {son && (
        <span className="ayar-son" title={son === 'disari' ? 'Tarayıcıda açılır' : undefined}>
          <Ikon ad={son} boyut={16} />
        </span>
      )}
    </button>
  );
}

/**
 * Hesabın oturum açık olduğu bilgisayarlar. Ötekilerdeki oturum buradan kapatılır (PIN ister) ve bu bilgisayardaki mesaj
 * geçmişi onlara gönderilebilir (yeni bilgisayar onaylanırken aktarılmadıysa). Hesaba başka yerden eklenen bilgisayar
 * burada işaretlenir; kullanıcı tanıdığını söyleyene ya da oturumunu kapatana kadar ana penceredeki uyarı durur.
 */
export function Bilgisayarlarim({ kapat }: { kapat: () => void }) {
  const [liste, setListe] = useState<Cihazim[] | null>(null);
  const [yeni, setYeni] = useState<number[]>([]);
  const [hata, setHata] = useState('');
  const [durum, setDurum] = useState<Record<number, string>>({});
  const [kapatilacak, setKapatilacak] = useState<Cihazim | null>(null);
  const pinKapat = useCallback(() => setKapatilacak(null), []);
  const yukle = useCallback(() => api.cihazlarim().then(setListe, (e) => setHata(hataMetni(e))), []);
  useEffect(() => void yukle(), [yukle]);
  useEffect(() => {
    void api.yeniCihazlar().then(setYeni, () => {});
    // Pencere açıkken eklenen bilgisayar listeye girer; oturumu kapatılan uyarıdan düşer.
    return api.olay((o) => o.t === 'yeni_cihazlar' && (setYeni(o.liste), void yukle()));
  }, [yukle]);
  const aktar = (c: Cihazim) => {
    setHata('');
    setDurum((d) => ({ ...d, [c.id]: 'Geçmiş gönderiliyor…' }));
    api.gecmisAktar(c.id).then(
      (n) => setDurum((d) => ({ ...d, [c.id]: n > 0 ? `${n} mesaj gönderildi` : 'Aktarılacak mesaj yok' })),
      (e) => (setDurum((d) => ({ ...d, [c.id]: '' })), setHata(hataMetni(e))),
    );
  };
  const gorulme = (c: Cihazim) => (c.bagli ? 'Şu an açık' : c.son_gorulme ? `Son görülme ${zamanKisa(c.son_gorulme)}` : 'Henüz bağlanmadı');
  if (kapatilacak)
    return (
      <PinPenceresi
        baslik={`“${kapatilacak.ad}” oturumunu kapatmak için PIN`}
        kapat={pinKapat}
        islem={async (pin) => {
          const r = await api.cihazKapat(kapatilacak.id, pin);
          if (r.ok) await yukle();
          return r;
        }}
      />
    );
  return (
    <Pencerecik baslik="Bilgisayarlarım" kapat={kapat}>
      <p className="not">
        Hesabınızın oturum açık olduğu bilgisayarlar (en çok {CIHAZ_UST}). Köprü aynı anda birinde kullanılır: PIN girdiğiniz bilgisayar
        kullanılır, ötekiler kilitlenir ve bildirim göstermez. Oturumunu kapattığınız bilgisayardan Köprü hesabınızı kaldırır, oradaki mesaj
        geçmişini ve hatırlatıcıları siler; o bilgisayarda yeniden giriş yapmanız gerekir.
      </p>
      {hata && <HataKutusu metin={hata} />}
      {yeni.length > 0 && (
        <div className="kutu uyari" role="alert">
          <Ikon ad="uyari" boyut={16} />
          <span>
            Hesabınıza yeni bir bilgisayar eklendi; aşağıda <b>Yeni eklendi</b> diye işaretli. Siz eklediyseniz <b>Tanıyorum</b>’a basın. Siz
            eklemediyseniz o bilgisayarın oturumunu kapatın ve müdürünüze ya da Köprü yönetimine haber verin. <b>Tanıyorum</b> deyince bu bilgisayardaki
            yazışmalarınız o bilgisayara da gönderilir.
          </span>
        </div>
      )}
      {liste?.map((c) => (
        <div key={c.id} className="satir" style={{ padding: '6px 0' }}>
          <div className="satir-orta">
            <div className="satir-ad">{c.ad}</div>
            <div className="alt-yazi">{c.bu ? 'Bu bilgisayar' : durum[c.id] || gorulme(c)}</div>
            {(c.etkin || yeni.includes(c.id)) && (
              <div style={{ marginTop: 4, display: 'flex', gap: 6 }}>
                {c.etkin && <span className="etiket etkin">Şu an kullanılıyor</span>}
                {yeni.includes(c.id) && <span className="etiket uyari">Yeni eklendi</span>}
              </div>
            )}
          </div>
          {!c.bu && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 'none' }}>
              <button
                className="dugme ikincil kucuk"
                title="Yazışmalar ve hatırlatıcılar onayda kendiliğinden gider; eksik kaldıysa bu bilgisayardakileri şifreli tek paket olarak yeniden gönderir"
                disabled={!!durum[c.id]}
                onClick={() => aktar(c)}
              >
                Geçmişi yeniden gönder
              </button>
              <button className="dugme ikincil kucuk" onClick={() => setKapatilacak(c)}>
                Oturumu kapat
              </button>
            </div>
          )}
        </div>
      ))}
      {liste?.length === 1 && <p className="not">Hesabınız yalnızca bu bilgisayarda açık.</p>}
      <div className="dugmeler">
        {yeni.length > 0 && (
          <button className="dugme uyari kucuk" onClick={() => api.cihazlariTanidim().catch((e) => setHata(hataMetni(e)))}>
            Tanıyorum
          </button>
        )}
        <button className="dugme kucuk" onClick={kapat}>
          Kapat
        </button>
      </div>
    </Pencerecik>
  );
}

/** Hesabı bütünüyle siler: önce ne olacağı anlatılır, sonra PIN sorulur. */
function HesapSil({ ben, kapat }: { ben: Ben; kapat: () => void }) {
  const [pin, setPin] = useState(false);
  if (pin) return <PinPenceresi baslik="Hesabınızı silmek için PIN" kapat={kapat} islem={(p) => api.hesapSil(p)} />;
  return (
    <Pencerecik baslik="Hesabınızı silin" kapat={kapat}>
      <p className="not">
        Köprü üyeliğiniz sona erer. Sunucudaki adınız, ünvanınız, fotoğrafınız, kimlik numaranızın özeti, favorileriniz ve grup üyelikleriniz
        silinir; bütün bilgisayarlarınızdaki oturum kapanır; bu bilgisayardaki mesaj geçmişi ve hatırlatıcılar silinir.
      </p>
      <p className="not">
        Bu işlem geri alınamaz. Yeniden katılmak için müdürünüzden davet kodu almanız ya da başvurmanız gerekir. Yalnızca bu bilgisayardan
        çıkmak istiyorsanız <b>Hesabımı bu bilgisayardan kaldır</b>’ı kullanın.
      </p>
      {ben.mudur && <HataKutusu metin="Vakfınızın müdürüsünüz. Hesabınızı silerseniz vakfınız müdürsüz kalır; başvuruları Köprü yönetimi onaylar." />}
      {!ben.mudur && ben.vakif_sorumlusu && (
        <HataKutusu metin="Vakfınızın sorumlusunuz. Hesabınızı silerseniz bu görev biter; başka sorumlu yoksa başvuruları Köprü yönetimi onaylar." />
      )}
      {ben.yetki?.kurucu && <HataKutusu metin="Kurucu hesabı silinemez." />}
      <div className="dugmeler">
        <button className="dugme ikincil kucuk" onClick={kapat}>
          Vazgeç
        </button>
        <button className="dugme kirmizi kucuk" disabled={!!ben.yetki?.kurucu} onClick={() => setPin(true)}>
          Devam
        </button>
      </div>
    </Pencerecik>
  );
}

function Engellenenler({ kapat }: { kapat: () => void }) {
  const [liste, setListe] = useState<ListeKisi[] | null>(null);
  const [hata, setHata] = useState('');
  const yukle = useCallback(
    () =>
      api
        .engellenenler()
        .then(setListe)
        .catch((e) => setHata(hataMetni(e))),
    [],
  );
  useEffect(() => void yukle(), [yukle]);
  return (
    <Pencerecik baslik="Engellenen kişiler" kapat={kapat}>
      <p className="not">Engellediğiniz kişiler size mesaj gönderemez ve sizi çevrimdışı görür.</p>
      {hata && <HataKutusu metin={hata} />}
      {liste?.length === 0 && (
        <div className="bos" style={{ padding: 16 }}>
          Engellediğiniz kimse yok.
        </div>
      )}
      {liste?.map((k) => (
        <div key={k.id} className="satir" style={{ padding: '6px 0' }}>
          <Avatar kisi={k} boyut={40} />
          <div className="satir-orta">
            <div className="satir-ad">{tamAd(k)}</div>
            <div className="alt-yazi">{`${k.unvan} · ${vakifAdi(k)}`}</div>
          </div>
          <button className="dugme ikincil kucuk" onClick={() => void api.engelKaldir(k.id).then(yukle)}>
            Engeli kaldır
          </button>
        </div>
      ))}
      <div className="dugmeler">
        <button className="dugme kucuk" onClick={kapat}>
          Kapat
        </button>
      </div>
    </Pencerecik>
  );
}

/* ---------- Kişi listesi ---------- */

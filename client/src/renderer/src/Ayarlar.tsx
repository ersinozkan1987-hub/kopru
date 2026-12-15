import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AYDINLATMA_ADRESI, type Cihazim, type ListeKisi } from '@sydv/shared';
import type { Ben } from '../../ortak';
import { api, hataMetni } from './api';
import { FotoKirp } from './FotoKirp';
import { Ikon } from './Ikon';
import { Avatar, MetinBaglantisi, Pencerecik, vakifAdi, zamanKisa, useEsc, HataKutusu, tamAd, sydv } from './ortak';
import { PinDegistir, PinPenceresi } from './Pin';
import { KodGir, VakifDegistir } from './Uyelik';

/** Kullanım kılavuzu (kilavuz/ klasörü; varsayılan tarayıcıda açılır). */
const YARDIM_ADRESI = 'https://mesaj.ersinozkan.com/yardim/';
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

  return (
    <div className="perde alt" onClick={kapat}>
      <div className="panel" role="dialog" aria-label="Ayarlar" onClick={(e) => e.stopPropagation()}>
        <div className="panel-tutamak" />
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
        <div className="panel-profil">
          <div className="foto-alani">
            <Avatar kisi={ben} boyut={64} vurgu />
            <button className="foto-dugme" aria-label="Profil fotoğrafını değiştir" title="Profil fotoğrafını değiştir" onClick={foto}>
              <Ikon ad="kamera" boyut={14} />
            </button>
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="profil-ad">{tamAd(ben)}</div>
            <div className="alt-yazi" style={{ whiteSpace: 'normal' }}>
              {ben.unvan}
            </div>
            <div className="alt-yazi">{`${sydv(ben.vakif.ad)} · ${ben.vakif.il}`}</div>
          </div>
          {/* Panel pencereyi doldurduğunda dışına tıklanacak yer kalmaz: kapatma düğmesi her zaman görünür. */}
          <button className="ikon-dugme kucuk dolgu panel-kapat" aria-label="Ayarları kapat" title="Kapat (Esc)" onClick={kapat}>
            <Ikon ad="kapat" boyut={16} />
          </button>
        </div>

        {hata && <HataKutusu metin={hata} />}

        {ben.yetki?.kurucu && (
          <div className="liste-kart" style={{ marginBottom: 6 }}>
            <button className="satir-dugme" onClick={yoneticileriAc}>
              <span className="bilgi-ikon renk-vurgu">
                <Ikon ad="kalkan" boyut={17} />
              </span>
              <span className="metin-alani">Yöneticiler</span>
              <span className="sayi">Yetkiler, işlem kaydı</span>
            </button>
          </div>
        )}
        {ben.yetki?.uyelik && (
          <div className="liste-kart" style={{ marginBottom: 6 }}>
            <button className="satir-dugme" onClick={yoneticiyiAc}>
              <span className="bilgi-ikon renk-vurgu">
                <Ikon ad="kalkan" boyut={17} />
              </span>
              <span className="metin-alani">Köprü yönetimi</span>
              {yoneticiBekleyen > 0 ? <span className="rozet">{yoneticiBekleyen}</span> : <span className="sayi">Vakıflar, müdürler</span>}
            </button>
          </div>
        )}
        {ben.mudur && (
          <div className="liste-kart" style={{ marginBottom: 6 }}>
            <button className="satir-dugme" onClick={yonetimiAc}>
              <span className="bilgi-ikon renk-vurgu">
                <Ikon ad="bina" boyut={17} />
              </span>
              <span className="metin-alani">Vakıf yönetimi</span>
              {basvuruSayisi > 0 ? <span className="rozet">{basvuruSayisi}</span> : <span className="sayi">Başvurular, davet kodları</span>}
            </button>
          </div>
        )}

        <div className="liste-kart">
          <PanelSatiri ikon={<Ikon ad="resim" boyut={17} />} renk="renk-mavi" onClick={foto}>
            {ben.foto ? 'Profil fotoğrafını değiştir' : 'Profil fotoğrafı ekle'}
          </PanelSatiri>
          {!!ben.foto && (
            <PanelSatiri ikon={<Ikon ad="cop" boyut={17} />} renk="renk-gri" onClick={() => void api.fotoKaldir()} ok={false}>
              Profil fotoğrafını kaldır
            </PanelSatiri>
          )}
          <button className="satir-dugme" role="switch" aria-checked={ses} onClick={() => void api.bildirimSesi(!ses).then(setSes)}>
            <span className="bilgi-ikon renk-sari">
              <Ikon ad={ses ? 'ses' : 'sessiz'} boyut={17} />
            </span>
            <span className="metin-alani">Bildirim sesi</span>
            <span className={`anahtar ${ses ? 'acik' : ''}`} aria-hidden="true" />
          </button>
          <PanelSatiri ikon={<Ikon ad="kilit" boyut={17} />} renk="renk-gok" onClick={() => setPin(true)}>
            PIN’i değiştir
          </PanelSatiri>
          <PanelSatiri ikon={<Ikon ad="engel" boyut={17} />} renk="renk-kirmizi" onClick={() => setEngelliler(true)}>
            Engellenen kişiler
          </PanelSatiri>
          <PanelSatiri ikon={<Ikon ad="indir" boyut={17} />} renk="renk-gok" onClick={() => setAktarim(true)}>
            Bilgisayarlarım
          </PanelSatiri>
          <PanelSatiri ikon={<Ikon ad="anahtar" boyut={17} />} renk="renk-gok" onClick={() => setUyelik('kod')}>
            Davet kodu gir
          </PanelSatiri>
          <PanelSatiri ikon={<Ikon ad="bina" boyut={17} />} renk="renk-gok" onClick={() => setUyelik('vakif')}>
            Vakıf ya da ünvan değiştir
          </PanelSatiri>
          <PanelSatiri ikon={<Ikon ad="bilgi" boyut={17} />} renk="renk-yesil" onClick={() => void api.baglantiAc(YARDIM_ADRESI)}>
            Yardım ve kullanım kılavuzu
          </PanelSatiri>
          <PanelSatiri ikon={<Ikon ad="kalkan" boyut={17} />} renk="renk-yesil" onClick={() => void api.baglantiAc(AYDINLATMA_ADRESI)}>
            Aydınlatma metni ve kullanım koşulları
          </PanelSatiri>
          <PanelSatiri ikon={<Ikon ad="kod" boyut={17} />} renk="renk-yesil" onClick={() => setLisans(true)}>
            Lisans ve kaynak kodu
          </PanelSatiri>
          <button className="satir-dugme" onClick={guncelle} disabled={!!guncDurum && guncDurum !== 'Programınız güncel'}>
            <span className="bilgi-ikon renk-yesil">
              <Ikon ad="indir" boyut={17} />
            </span>
            <span className="metin-alani">Güncellemeleri denetle</span>
            <span className="sayi">{guncDurum || `Sürüm ${surum}`}</span>
          </button>
          <PanelSatiri ikon={<Ikon ad="cikis" boyut={17} />} renk="renk-gri" onClick={() => sor('kapat')} ok={false}>
            Programı kapat
          </PanelSatiri>
        </div>

        {/* Sarı: hesap durur, yalnız bu bilgisayardaki oturum ve geçmiş gider. Kırmızı: hesap her yerden, geri dönüşsüz silinir. */}
        <button className="dugme uyari" style={{ marginTop: 8 }} onClick={() => sor('kaldir')}>
          <Ikon ad="kullaniciSil" boyut={17} />
          Hesabımı bu bilgisayardan kaldır
        </button>
        <button className="dugme tehlike" onClick={() => setHesapSil(true)}>
          <Ikon ad="cop" boyut={17} />
          Hesabımı sil
        </button>

        <div className="panel-alt">
          <span>Köprü {surum}</span>
          <span>
            <Ikon ad="kilit" boyut={13} />
            Uçtan uca şifreli
          </span>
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

function PanelSatiri({
  ikon,
  renk,
  onClick,
  ok = true,
  children,
}: {
  ikon: ReactNode;
  renk: string;
  onClick: () => void;
  ok?: boolean;
  children: ReactNode;
}) {
  return (
    <button className="satir-dugme" onClick={onClick}>
      <span className={`bilgi-ikon ${renk}`}>{ikon}</span>
      <span className="metin-alani">{children}</span>
      {ok && (
        <span className="ok">
          <Ikon ad="sag" boyut={16} />
        </span>
      )}
    </button>
  );
}

/**
 * Hesabın oturum açık olduğu bilgisayarlar. Ötekilerdeki oturum buradan kapatılır (PIN ister) ve bu bilgisayardaki mesaj
 * geçmişi onlara gönderilebilir (yeni bilgisayar onaylanırken aktarılmadıysa).
 */
function Bilgisayarlarim({ kapat }: { kapat: () => void }) {
  const [liste, setListe] = useState<Cihazim[] | null>(null);
  const [hata, setHata] = useState('');
  const [durum, setDurum] = useState<Record<number, string>>({});
  const [kapatilacak, setKapatilacak] = useState<Cihazim | null>(null);
  const pinKapat = useCallback(() => setKapatilacak(null), []);
  const yukle = useCallback(() => api.cihazlarim().then(setListe, (e) => setHata(hataMetni(e))), []);
  useEffect(() => void yukle(), [yukle]);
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
        Hesabınızın oturum açık olduğu bilgisayarlar. Oturumunu kapattığınız bilgisayardan Köprü hesabınızı kaldırır, oradaki mesaj geçmişini ve hatırlatıcıları siler;
        o bilgisayarda yeniden giriş yapmanız gerekir.
      </p>
      {hata && <HataKutusu metin={hata} />}
      {liste?.map((c) => (
        <div key={c.id} className="satir" style={{ padding: '6px 0' }}>
          <div className="satir-orta">
            <div className="satir-ad">{c.ad}</div>
            <div className="alt-yazi">{c.bu ? 'Bu bilgisayar' : durum[c.id] || gorulme(c)}</div>
          </div>
          {!c.bu && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 'none' }}>
              <button
                className="dugme ikincil kucuk"
                title="Bu bilgisayardaki yazışmaları şifreli tek paket olarak o bilgisayara gönderir"
                disabled={!!durum[c.id]}
                onClick={() => aktar(c)}
              >
                Geçmişi aktar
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

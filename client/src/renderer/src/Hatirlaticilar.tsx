import { useCallback, useState, type MouseEvent, type ReactNode } from 'react';
import {
  ertelemeSecenekleri,
  GUN_ADLARI,
  GUN_KISA,
  hazirZamanlar,
  ilkZaman,
  ONEM_ADLARI,
  SIRA_ADLARI,
  siradaki,
  tekrarMetni,
  vadesiGelenler,
  type Bitis,
  type Hatirlatici,
  type HatirlaticiGirdi,
  type Onem,
  type Tekrar,
} from '../../hatirlatma';
import { api, hataMetni } from './api';
import { girdidenZaman, gunAnahtari, saatGirdisi, saatYaz, tarihGirdisi, zamanEtiketi } from './bicim';
import { Ikon } from './Ikon';
import { BaglamMenusu, HataKutusu, Onay, PanelBasligi, Pencerecik, useDakika, useEsc, useGonderim } from './ortak';

const ONEMLER: Onem[] = ['normal', 'onemli', 'acil'];
const etiket = (t: number, simdi: number) => zamanEtiketi(new Date(t), new Date(simdi));

/**
 * Hatırlatıcılar: yalnızca bu bilgisayarda durur. Üstte hızlı ekleme (başlık + hazır zaman), altında zamanı gelenler,
 * bugünküler, yaklaşanlar ve tamamlananlar. Liste ana pencereden gelir; her değişiklikte ana süreç haber verir.
 */
export function Hatirlaticilar({ liste, kapat }: { liste: Hatirlatici[]; kapat: () => void }) {
  const [hata, setHata] = useState('');
  /** Açık form: düzenlenen hatırlatıcı ya da yenisi için başlık. */
  const [form, setForm] = useState<{ h?: Hatirlatici; baslik?: string } | null>(null);
  const [ertelenen, setErtelenen] = useState<Hatirlatici | null>(null);
  const [silinecek, setSilinecek] = useState<Hatirlatici[] | null>(null);
  const [tamamlananAcik, setTamamlananAcik] = useState(false);
  const formKapat = useCallback(() => setForm(null), []);
  const erteleKapat = useCallback(() => setErtelenen(null), []);
  const silKapat = useCallback(() => setSilinecek(null), []);
  useEsc(kapat, !form && !ertelenen && !silinecek);
  // "Bugün" ve "Zamanı geldi" bölümleri saate bağlıdır.
  useDakika();

  const simdi = Date.now();
  const calistir = (p: Promise<unknown>) => (setHata(''), void p.catch((e) => setHata(hataMetni(e))));
  const vadesi = vadesiGelenler(liste, simdi);
  const ileride = liste.filter((h) => h.tamamlandi === undefined && siradaki(h) > simdi).sort((a, b) => siradaki(a) - siradaki(b));
  const bugunMu = (h: Hatirlatici) => gunAnahtari(new Date(siradaki(h))) === gunAnahtari(new Date(simdi));
  const tamamlanan = liste.filter((h) => h.tamamlandi !== undefined).sort((a, b) => b.tamamlandi! - a.tamamlandi!);
  const satir = (h: Hatirlatici) => (
    <Satir key={h.id} h={h} simdi={simdi} calistir={calistir} duzenle={() => setForm({ h })} ertele={() => setErtelenen(h)} sil={() => setSilinecek([h])} />
  );

  return (
    <div className="perde alt" onClick={kapat}>
      <div className="panel yonetim" role="dialog" aria-label="Hatırlatıcılar" onClick={(e) => e.stopPropagation()}>
        <PanelBasligi ikon="zil" baslik="Hatırlatıcılar" altBaslik="Yalnızca bu bilgisayarda" kapat={kapat} />
        <div className="yonetim-govde">
          <HizliEkle simdi={simdi} calistir={calistir} ayrinti={(baslik) => setForm({ baslik })} />
          {hata && <HataKutusu metin={hata} />}
          {liste.length === 0 && <p className="not">Henüz hatırlatıcı yok. Başlığı yazıp bir zaman seçin; tekrar ve önem için Ayrıntı’yı açın.</p>}
          <Bolum baslik="Zamanı geldi" liste={vadesi} satir={satir} />
          <Bolum baslik="Bugün" liste={ileride.filter(bugunMu)} satir={satir} />
          <Bolum baslik="Yaklaşan" liste={ileride.filter((h) => !bugunMu(h))} satir={satir} />
          {tamamlanan.length > 0 && (
            <>
              <h4>
                <button className="bolum-ac" aria-expanded={tamamlananAcik} onClick={() => setTamamlananAcik((a) => !a)}>
                  <Ikon ad={tamamlananAcik ? 'asagi' : 'sag'} boyut={14} />
                  {`Tamamlanan (${tamamlanan.length})`}
                </button>
                {tamamlananAcik && (
                  <button className="baglanti-dugme" onClick={() => setSilinecek(tamamlanan)}>
                    Temizle
                  </button>
                )}
              </h4>
              {tamamlananAcik && tamamlanan.map(satir)}
            </>
          )}
          <p className="not">Hatırlatıcılar bu bilgisayarda şifreli saklanır, sunucuya gönderilmez. Köprü kapalıyken hatırlatma gelmez.</p>
        </div>
      </div>
      {form && <HatirlaticiFormu ilk={form.h} baslik={form.baslik} kapat={formKapat} />}
      {ertelenen && <ErtelePenceresi h={ertelenen} kapat={erteleKapat} />}
      {silinecek && (
        <Onay
          ikon="cop"
          tehlike
          baslik={silinecek.length === 1 ? 'Hatırlatıcı silinsin mi?' : `${silinecek.length} tamamlanan hatırlatıcı silinsin mi?`}
          onayMetni="Sil"
          onayla={() => api.hatirlaticiSil(silinecek.map((h) => h.id))}
          kapat={silKapat}
        >
          {silinecek.length === 1 ? (
            <>
              <b>{silinecek[0]!.baslik}</b> {silinecek[0]!.tekrar ? 'bütün tekrarlarıyla silinir.' : 'silinir.'} Geri alınamaz.
            </>
          ) : (
            'Tamamlanan hatırlatıcıların hepsi listeden kalkar. Geri alınamaz.'
          )}
        </Onay>
      )}
    </div>
  );
}

function Bolum({ baslik, liste, satir }: { baslik: string; liste: Hatirlatici[]; satir: (h: Hatirlatici) => ReactNode }) {
  if (liste.length === 0) return null;
  return (
    <>
      <h4>{baslik}</h4>
      {liste.map(satir)}
    </>
  );
}

/** Başlığı yazıp bir zaman düğmesine basmak hatırlatıcıyı kurar; Enter ya da "Ayrıntı…" formu açar. */
function HizliEkle({ simdi, calistir, ayrinti }: { simdi: number; calistir: (p: Promise<unknown>) => void; ayrinti: (baslik: string) => void }) {
  const [baslik, setBaslik] = useState('');
  const dolu = !!baslik.trim();
  const formuAc = () => (ayrinti(baslik.trim()), setBaslik(''));
  return (
    <div className="duyuru-yaz">
      <label>
        <span className="gizli-etiket">Yeni hatırlatıcının başlığı</span>
        <input
          className="girdi"
          placeholder="Neyi hatırlatayım?"
          maxLength={200}
          value={baslik}
          onChange={(e) => setBaslik(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && dolu && formuAc()}
          autoFocus
        />
      </label>
      <div className="duyuru-kime" role="group" aria-label="Ne zaman">
        {hazirZamanlar(simdi).map((z) => (
          <button
            key={z.ad}
            className="kime-cip"
            disabled={!dolu}
            title={etiket(z.zaman, simdi)}
            onClick={() => (
              calistir(
                api.hatirlaticiKaydet({
                  baslik: baslik.trim(),
                  onem: 'normal',
                  baslangic: z.zaman,
                }),
              ),
              setBaslik('')
            )}
          >
            {z.ad}
          </button>
        ))}
        <button className="kime-cip" onClick={formuAc}>
          Ayrıntı…
        </button>
      </div>
    </div>
  );
}

function Satir({
  h,
  simdi,
  calistir,
  duzenle,
  ertele,
  sil,
}: {
  h: Hatirlatici;
  simdi: number;
  calistir: (p: Promise<unknown>) => void;
  duzenle: () => void;
  ertele: () => void;
  sil: () => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuKapat = useCallback(() => setMenu(null), []);
  const tamam = h.tamamlandi !== undefined;
  const vadesi = !tamam && siradaki(h) <= simdi;
  const menuAc = (e: MouseEvent) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY }));
  return (
    <div className={`hatirlatici ${h.onem}${vadesi ? ' vadesi' : ''}${tamam ? ' tamam' : ''}`} onContextMenu={menuAc}>
      <button
        className="hatirlatici-tamam"
        role="checkbox"
        aria-checked={tamam}
        aria-label={`Tamamlandı: ${h.baslik}`}
        title={tamam ? 'Geri al' : h.tekrar ? 'Tamamla (sıradaki tekrara geçer)' : 'Tamamla'}
        onClick={() => calistir(api.hatirlaticiTamamla(h.id, tamam))}
      >
        {tamam && <Ikon ad="onay" boyut={14} />}
      </button>
      <button className="hatirlatici-govde" title="Düzenle" onClick={duzenle}>
        <span className="hatirlatici-baslik">{h.baslik}</span>
        <span className="alt-yazi">
          {h.onem !== 'normal' && (
            <>
              <b className={`onem-yazi ${h.onem}`}>
                <Ikon ad="bayrak" boyut={11} dolu /> {ONEM_ADLARI[h.onem]}
              </b>
              {' · '}
            </>
          )}
          {tamam ? `Tamamlandı: ${etiket(h.tamamlandi!, simdi)}` : etiket(siradaki(h), simdi)}
          {!tamam && h.ertelendi !== undefined && ' · ertelendi'}
          {h.tekrar && (
            <>
              {' · '}
              <Ikon ad="tekrar" boyut={11} /> {tekrarMetni({ baslangic: h.baslangic, tekrar: h.tekrar })}
            </>
          )}
        </span>
      </button>
      {vadesi && (
        <button className="dugme kucuk ikincil" onClick={ertele}>
          Ertele
        </button>
      )}
      <button className="ikon-dugme kucuk" aria-label={`Diğer işlemler: ${h.baslik}`} title="Diğer işlemler" aria-haspopup="menu" onClick={menuAc}>
        <Ikon ad="diger" boyut={16} />
      </button>
      {menu && (
        <BaglamMenusu x={menu.x} y={menu.y} kapat={menuKapat}>
          <button role="menuitem" className="menu-oge" onClick={duzenle}>
            <Ikon ad="kalem" boyut={17} />
            Düzenle
          </button>
          {!tamam && (
            <button role="menuitem" className="menu-oge" onClick={ertele}>
              <Ikon ad="saat" boyut={17} />
              Ertele
            </button>
          )}
          <button role="menuitem" className="menu-oge tehlike" onClick={sil}>
            <Ikon ad="cop" boyut={17} />
            Sil
          </button>
        </BaglamMenusu>
      )}
    </div>
  );
}

/** Hazır erteleme süreleri ya da seçilen bir zaman. */
function ErtelePenceresi({ h, kapat }: { h: Hatirlatici; kapat: () => void }) {
  const simdi = Date.now();
  const yarimSaat = new Date(simdi + 30 * 60_000);
  const [baska, setBaska] = useState(`${tarihGirdisi(yarimSaat)}T${saatGirdisi(yarimSaat)}`);
  const { bekle, hata, gonder } = useGonderim(kapat);
  const baskaZaman = girdidenZaman(baska.slice(0, 10), baska.slice(11));
  const ertele = (zaman: number) => void gonder(() => api.hatirlaticiErtele(h.id, zaman));
  return (
    <Pencerecik baslik="Ertele" kapat={kapat}>
      <p className="not">{h.baslik}</p>
      <div className="liste-kart">
        {ertelemeSecenekleri(simdi).map((s) => (
          <button key={s.ad} className="satir-dugme" disabled={bekle} onClick={() => ertele(s.zaman)}>
            <span className="metin-alani">{s.ad}</span>
            <span className="sayi">{etiket(s.zaman, simdi)}</span>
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
    </Pencerecik>
  );
}

/* ---------- Ayrıntı formu ---------- */

type Birim = 'yok' | 'dakika' | 'saat' | 'gun' | 'hafta' | 'ay' | 'yil';
/** Seçim kutusundaki ad ve sayı alanının etiketi. */
const BIRIMLER: Record<Birim, [string, string]> = {
  yok: ['Tekrarlanmaz', ''],
  dakika: ['Dakika', 'Kaç dakikada bir'],
  saat: ['Saat', 'Kaç saatte bir'],
  gun: ['Gün', 'Kaç günde bir'],
  hafta: ['Hafta', 'Kaç haftada bir'],
  ay: ['Ay', 'Kaç ayda bir'],
  yil: ['Yıl', 'Kaç yılda bir'],
};
type Sira = 1 | 2 | 3 | 4 | -1;
const SIRALAR: Sira[] = [1, 2, 3, 4, -1];

/** Formun durumu: girdiler metin olarak tutulur, kaydederken `girdiKur` ile hatırlatıcıya çevrilir. */
interface Taslak {
  baslik: string;
  not: string;
  tarih: string;
  saat: string;
  onem: Onem;
  birim: Birim;
  her: string;
  gunler: number[];
  /** Ay ve yılda: ayın belirli günü mü, sıralı bir haftanın günü mü. */
  ayTuru: 'gun' | 'sira';
  ayGunu: number;
  sira: Sira;
  siraGunu: number | 'isgunu';
  bitis: 'yok' | 'tarih' | 'kez';
  bitisTarih: string;
  bitisKez: string;
}

const haftaGunu = (t: Date) => ((t.getDay() + 6) % 7) + 1;

function taslakKur(simdi: number, h?: Hatirlatici, baslik = ''): Taslak {
  // Yeni hatırlatıcı bir sonraki saat başına kurulur.
  const b = new Date(h?.baslangic ?? Math.ceil((simdi + 60_000) / 3_600_000) * 3_600_000);
  const t = h?.tekrar;
  let birim: Birim = 'yok';
  let her = 1;
  if (t?.t === 'aralik') [birim, her] = t.dk % 60 === 0 ? ['saat', t.dk / 60] : ['dakika', t.dk];
  else if (t?.t === 'gun' || t?.t === 'hafta') [birim, her] = [t.t, t.her];
  else if (t) [birim, her] = t.her % 12 === 0 ? ['yil', t.her / 12] : ['ay', t.her];
  return {
    baslik: h?.baslik ?? baslik,
    not: h?.not ?? '',
    tarih: tarihGirdisi(b),
    saat: saatGirdisi(b),
    onem: h?.onem ?? 'normal',
    birim,
    her: String(her),
    gunler: t?.t === 'hafta' ? t.gunler : [haftaGunu(b)],
    ayTuru: t?.t === 'ayGunu' ? 'sira' : 'gun',
    ayGunu: t?.t === 'ay' ? t.gun : b.getDate(),
    sira: t?.t === 'ayGunu' ? t.sira : (Math.min(4, Math.ceil(b.getDate() / 7)) as Sira),
    siraGunu: t?.t === 'ayGunu' ? t.gun : haftaGunu(b),
    bitis: !h?.bitis ? 'yok' : 'kez' in h.bitis ? 'kez' : 'tarih',
    bitisTarih: h?.bitis && 'tarih' in h.bitis ? h.bitis.tarih : '',
    bitisKez: String(h?.bitis && 'kez' in h.bitis ? h.bitis.kez : 10),
  };
}

const tamSayi = (s: string, ust: number) => {
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= ust ? n : null;
};

/** Formdan hatırlatıcı; eksik ya da geçersiz alan varsa null. */
function girdiKur(t: Taslak, ilk?: Hatirlatici): HatirlaticiGirdi | null {
  const baslik = t.baslik.trim();
  // Tarih ve saat değişmediyse başlangıç olduğu gibi kalır: saniyesi yuvarlanıp zamanlama "değişmiş" sayılmasın.
  const eski = ilk && new Date(ilk.baslangic);
  const baslangic = eski && tarihGirdisi(eski) === t.tarih && saatGirdisi(eski) === t.saat ? ilk.baslangic : girdidenZaman(t.tarih, t.saat);
  if (!baslik || baslangic === null) return null;
  const temel: HatirlaticiGirdi = {
    baslik,
    ...(t.not.trim() ? { not: t.not.trim() } : {}),
    onem: t.onem,
    baslangic,
  };
  if (t.birim === 'yok') return temel;
  const her = tamSayi(t.her, t.birim === 'yil' ? 80 : 1000);
  if (her === null) return null;
  let tekrar: Tekrar;
  if (t.birim === 'dakika' || t.birim === 'saat') tekrar = { t: 'aralik', dk: t.birim === 'saat' ? her * 60 : her };
  else if (t.birim === 'gun') tekrar = { t: 'gun', her };
  else if (t.birim === 'hafta') {
    if (t.gunler.length === 0) return null;
    tekrar = { t: 'hafta', her, gunler: [...t.gunler].sort((a, b) => a - b) };
  } else {
    const ay = t.birim === 'yil' ? her * 12 : her;
    tekrar = t.ayTuru === 'gun' ? { t: 'ay', her: ay, gun: t.ayGunu } : { t: 'ayGunu', her: ay, sira: t.sira, gun: t.siraGunu };
  }
  let bitis: Bitis | undefined;
  if (t.bitis === 'tarih') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.bitisTarih)) return null;
    bitis = { tarih: t.bitisTarih };
  } else if (t.bitis === 'kez') {
    const kez = tamSayi(t.bitisKez, 10_000);
    if (kez === null) return null;
    bitis = { kez };
  }
  return { ...temel, tekrar, ...(bitis ? { bitis } : {}) };
}

const planAyni = (a: HatirlaticiGirdi, b: HatirlaticiGirdi) =>
  a.baslangic === b.baslangic && JSON.stringify([a.tekrar ?? null, a.bitis ?? null]) === JSON.stringify([b.tekrar ?? null, b.bitis ?? null]);

function HatirlaticiFormu({ ilk, baslik, kapat }: { ilk?: Hatirlatici; baslik?: string; kapat: () => void }) {
  const simdi = Date.now();
  const [t, setT] = useState(() => taslakKur(simdi, ilk, baslik));
  const { bekle, hata, gonder } = useGonderim(kapat);
  const ayarla = (d: Partial<Taslak>) => setT((e) => ({ ...e, ...d }));
  const g = girdiKur(t, ilk);
  // Zamanlaması değişmeyen kayıtta bekleyen uyarı ve erteleme korunur; değişende sıradaki zaman yeniden hesaplanır.
  const dokunulmadi = !!ilk && !!g && planAyni(g, ilk);
  const sirada = !g ? null : dokunulmadi ? (ilk.tamamlandi === undefined ? siradaki(ilk) : null) : ilkZaman(g, simdi);
  const tekrarli = t.birim !== 'yok';
  const aylik = t.birim === 'ay' || t.birim === 'yil';

  /** Tarih değişince, tarihten türetilmiş tekrar günü (haftanın ya da ayın günü) de onu izler. */
  const tarihDegisti = (tarih: string) => {
    const [eski, yeni] = [girdidenZaman(t.tarih, '00:00'), girdidenZaman(tarih, '00:00')];
    if (eski === null || yeni === null) return ayarla({ tarih });
    const [e, y] = [new Date(eski), new Date(yeni)];
    ayarla({
      tarih,
      ...(t.gunler.length === 1 && t.gunler[0] === haftaGunu(e) ? { gunler: [haftaGunu(y)] } : {}),
      ...(t.ayGunu === e.getDate() ? { ayGunu: y.getDate() } : {}),
      ...(t.siraGunu === haftaGunu(e) ? { siraGunu: haftaGunu(y) } : {}),
    });
  };

  return (
    <Pencerecik baslik={ilk ? 'Hatırlatıcıyı düzenle' : 'Yeni hatırlatıcı'} kapat={kapat}>
      <label className="alan">
        Başlık
        <input className="girdi" maxLength={200} value={t.baslik} onChange={(e) => ayarla({ baslik: e.target.value })} autoFocus />
      </label>
      <label className="alan">
        Not (isteğe bağlı)
        <textarea className="girdi cok-satir" rows={2} maxLength={2000} value={t.not} onChange={(e) => ayarla({ not: e.target.value })} />
      </label>
      <div className="iki-alan">
        <label className="alan">
          {tekrarli ? 'Başlangıç' : 'Tarih'}
          <input className="girdi" type="date" value={t.tarih} onChange={(e) => tarihDegisti(e.target.value)} />
        </label>
        <label className="alan">
          Saat
          <input className="girdi" type="time" value={t.saat} onChange={(e) => ayarla({ saat: e.target.value })} />
        </label>
      </div>

      <div className="iki-alan">
        <label className="alan">
          Tekrar
          <select className="girdi" value={t.birim} onChange={(e) => ayarla({ birim: e.target.value as Birim })}>
            {(Object.keys(BIRIMLER) as Birim[]).map((b) => (
              <option key={b} value={b}>
                {BIRIMLER[b][0]}
              </option>
            ))}
          </select>
        </label>
        {tekrarli && (
          <label className="alan">
            {BIRIMLER[t.birim][1]}
            <input
              className="girdi"
              type="number"
              min={1}
              max={t.birim === 'yil' ? 80 : 1000}
              value={t.her}
              onChange={(e) => ayarla({ her: e.target.value })}
            />
          </label>
        )}
      </div>

      {t.birim === 'hafta' && (
        <div className="duyuru-kime" role="group" aria-label="Haftanın günleri">
          {GUN_KISA.map((ad, i) => {
            const gun = i + 1;
            const secili = t.gunler.includes(gun);
            return (
              <button
                key={ad}
                className="kime-cip"
                aria-pressed={secili}
                aria-label={GUN_ADLARI[i]}
                onClick={() =>
                  ayarla({
                    gunler: secili ? t.gunler.filter((x) => x !== gun) : [...t.gunler, gun],
                  })
                }
              >
                {ad}
              </button>
            );
          })}
        </div>
      )}

      {aylik && (
        <>
          <div className="duyuru-kime" role="group" aria-label="Gün türü">
            <button className="kime-cip" aria-pressed={t.ayTuru === 'gun'} onClick={() => ayarla({ ayTuru: 'gun' })}>
              Ayın günü
            </button>
            <button className="kime-cip" aria-pressed={t.ayTuru === 'sira'} onClick={() => ayarla({ ayTuru: 'sira' })}>
              Haftanın günü
            </button>
          </div>
          {t.ayTuru === 'gun' ? (
            <label className="alan">
              Ayın kaçıncı günü
              <select className="girdi" value={t.ayGunu} onChange={(e) => ayarla({ ayGunu: Number(e.target.value) })}>
                {Array.from({ length: 30 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {`${i + 1}. gün`}
                  </option>
                ))}
                <option value={31}>Son gün</option>
              </select>
            </label>
          ) : (
            <div className="iki-alan">
              <label className="alan">
                Kaçıncı
                <select className="girdi" value={t.sira} onChange={(e) => ayarla({ sira: Number(e.target.value) as Sira })}>
                  {SIRALAR.map((s) => (
                    <option key={s} value={s}>
                      {SIRA_ADLARI[s][0]!.toLocaleUpperCase('tr-TR') + SIRA_ADLARI[s].slice(1)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="alan">
                Hangi gün
                <select
                  className="girdi"
                  value={t.siraGunu}
                  onChange={(e) =>
                    ayarla({
                      siraGunu: e.target.value === 'isgunu' ? 'isgunu' : Number(e.target.value),
                    })
                  }
                >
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

      {tekrarli && (
        <div className="iki-alan">
          <label className="alan">
            Bitiş
            <select className="girdi" value={t.bitis} onChange={(e) => ayarla({ bitis: e.target.value as Taslak['bitis'] })}>
              <option value="yok">Süresiz</option>
              <option value="tarih">Tarihe kadar</option>
              <option value="kez">Belirli sayıda</option>
            </select>
          </label>
          {t.bitis === 'tarih' && (
            <label className="alan">
              Son gün (dahil)
              <input className="girdi" type="date" value={t.bitisTarih} onChange={(e) => ayarla({ bitisTarih: e.target.value })} />
            </label>
          )}
          {t.bitis === 'kez' && (
            <label className="alan">
              Kaç kez
              <input className="girdi" type="number" min={1} max={10000} value={t.bitisKez} onChange={(e) => ayarla({ bitisKez: e.target.value })} />
            </label>
          )}
        </div>
      )}

      <div className="alan">
        <span id="onem-etiketi">Önem</span>
        <div className="duyuru-kime" role="group" aria-labelledby="onem-etiketi">
          {ONEMLER.map((o) => (
            <button key={o} className={`kime-cip onem ${o}`} aria-pressed={t.onem === o} onClick={() => ayarla({ onem: o })}>
              {o !== 'normal' && <Ikon ad="bayrak" boyut={12} dolu />}
              {ONEM_ADLARI[o]}
            </button>
          ))}
        </div>
        {t.onem === 'acil' && <span className="not">Acil hatırlatıcı, tamamlanana ya da ertelenene dek 5 dakikada bir yeniden uyarır.</span>}
      </div>

      <div className="form-alt">
        {g && (
          <div className={`ozet-kutu${sirada === null && !dokunulmadi ? ' uyari' : ''}`} role="status">
            {g.tekrar && (
              <b>
                {tekrarMetni({ baslangic: g.baslangic, tekrar: g.tekrar })}
                {g.tekrar.t !== 'aralik' && `, ${saatYaz(new Date(g.baslangic))}`}
              </b>
            )}
            {sirada !== null ? (
              <span>
                {g.tekrar ? 'Sıradaki hatırlatma: ' : 'Hatırlatma: '}
                {etiket(sirada, simdi)}
                {sirada <= simdi && ' (zamanı geçti; kaydedince hemen hatırlatır)'}
              </span>
            ) : dokunulmadi ? (
              <span>Bu hatırlatıcı tamamlandı. Yeniden kurmak için zamanını değiştirin.</span>
            ) : (
              <span>Bu tekrarın ileride kalan zamanı yok. Başlangıcı ya da bitişi değiştirin.</span>
            )}
          </div>
        )}
        {hata && <HataKutusu metin={hata} />}
        <div className="dugmeler">
          <button className="dugme ikincil" onClick={kapat}>
            Vazgeç
          </button>
          <button
            className="dugme"
            disabled={bekle || !g || (!dokunulmadi && sirada === null)}
            onClick={() => g && void gonder(() => api.hatirlaticiKaydet(g, ilk?.id))}
          >
            Kaydet
          </button>
        </div>
      </div>
    </Pencerecik>
  );
}

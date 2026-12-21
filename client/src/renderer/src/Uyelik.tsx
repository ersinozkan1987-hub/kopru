import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { kodNormal, KOD_UZUNLUGU, MUDUR_UNVANI, UNVANLAR, type Basvurum, type Unvan, type VakifSecenegi } from '@sydv/shared';
import type { Ben } from '../../ortak';
import { api, hataMetni } from './api';
import { Ikon } from './Ikon';
import { HataKutusu, Pencerecik, sydv, useGonderim } from './ortak';

/* Üyelikle ilgili ortak parçalar: giriş ekranı, ayarlar ve vakıf yönetimi bunları kullanır. */

/**
 * Davet kodu alanı: kod 4-4 bölünmüş sekiz kutuda görünür, kaç karakter kaldığı bir bakışta anlaşılır. Yazılan yer
 * kutuların üstünde duran tek bir girdidir (yazısı görünmez): yapıştırma, silme ve ekran okuyucu tek alan gibi
 * çalışır. `deger` tiresiz, büyük harfli koddur.
 */
export function KodAlani({ deger, setDeger, autoFocus = false }: { deger: string; setDeger: (k: string) => void; autoFocus?: boolean }) {
  return (
    <div className="kod-alani">
      <input
        className="kod-girdi"
        value={deger}
        onChange={(e) => setDeger(kodNormal(e.target.value).slice(0, KOD_UZUNLUGU))}
        // Yazı görünmediği için imleç hep sonda durur; tümünü seçmek (Ctrl+A) serbesttir.
        onSelect={(e) => {
          const g = e.currentTarget;
          if (g.selectionStart === g.selectionEnd && g.selectionStart !== g.value.length) g.setSelectionRange(g.value.length, g.value.length);
        }}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        aria-label="Davet kodu"
      />
      <div className="kod-kutular" aria-hidden="true">
        {Array.from({ length: KOD_UZUNLUGU }, (_, i) => (
          <Fragment key={i}>
            {i === KOD_UZUNLUGU / 2 && <span className="kod-tire" />}
            <span className={i === Math.min(deger.length, KOD_UZUNLUGU - 1) ? 'kod-kutu sirada' : 'kod-kutu'}>{deger[i]}</span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

export const kodTam = (kod: string) => kod.length === KOD_UZUNLUGU;

export function UnvanSecimi<T extends Unvan>({ deger, setDeger, secenekler }: { deger: T | ''; setDeger: (u: T) => void; secenekler: readonly T[] }) {
  return (
    <select className="girdi" value={deger} onChange={(e) => setDeger(e.target.value as T)} required>
      <option value="" disabled>
        Seçin
      </option>
      {secenekler.map((u) => (
        <option key={u} value={u}>
          {u}
        </option>
      ))}
    </select>
  );
}

export const vakifYazi = (v: { ad: string; ilce: string; il: string }) => sydv(v.ad);
const vakifYeri = (v: { ilce: string; il: string }) => [v.ilce, v.il].filter(Boolean).join(' · ');

/** Vakıf arama ve seçme. Seçilince arama kutusunun yerine seçilen vakıf görünür. */
export function VakifSecici({ secili, setSecili }: { secili: VakifSecenegi | null; setSecili: (v: VakifSecenegi | null) => void }) {
  const [q, setQ] = useState('');
  const [sonuc, setSonuc] = useState<VakifSecenegi[] | null>(null);
  const [hata, setHata] = useState('');

  useEffect(() => {
    if (q.trim().length < 2) return setSonuc(null);
    let gecerli = true;
    const z = setTimeout(() => {
      api
        .vakifAra(q)
        .then((l) => gecerli && (setSonuc(l), setHata('')))
        .catch((e) => gecerli && setHata(hataMetni(e)));
    }, 250);
    return () => {
      gecerli = false;
      clearTimeout(z);
    };
  }, [q]);

  if (secili)
    return (
      <div className="vakif-secili">
        <span className="bilgi-ikon renk-vurgu">
          <Ikon ad="bina" boyut={18} />
        </span>
        <div className="satir-orta">
          <div className="satir-ad">{vakifYazi(secili)}</div>
          <div className="alt-yazi">{vakifYeri(secili)}</div>
        </div>
        <button type="button" className="baglanti-dugme" onClick={() => setSecili(null)}>
          Değiştir
        </button>
      </div>
    );

  return (
    <div className="vakif-secici">
      <label className="arama-alani cerceveli">
        <Ikon ad="ara" />
        <span className="gizli-etiket">Vakıf ara</span>
        <input placeholder="Vakıf, ilçe ya da il yazın" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </label>
      {hata && <HataKutusu metin={hata} />}
      {sonuc && (
        <div className="vakif-liste" role="listbox" aria-label="Vakıflar">
          {sonuc.length === 0 && (
            <div className="not" style={{ padding: 10 }}>
              Bu adla vakıf bulunamadı. Vakfınız listede yoksa müdürünüzden davet kodu isteyin.
            </div>
          )}
          {sonuc.map((v) => (
            <button type="button" key={v.id} className="vakif-secenek" role="option" aria-selected={false} onClick={() => setSecili(v)}>
              <b>{vakifYazi(v)}</b>
              <span>{vakifYeri(v)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Seçilen vakfın müdürü ve vakıf sorumlusu yoksa başvuru yöneticiye düşer; kişi beklemesi gerektiğini bilsin. */
function MudursuzUyarisi({ vakif }: { vakif: VakifSecenegi | null }) {
  if (!vakif || vakif.mudur_var) return null;
  return (
    <div className="kutu uyari" style={{ alignItems: 'flex-start', lineHeight: 1.5 }}>
      <Ikon ad="bilgi" boyut={16} />
      <span>Bu vakfın müdürü henüz Köprü’de değil. Başvurunuz Köprü yöneticisine iletilir; onay gecikebilir.</span>
    </div>
  );
}

/** Ayarlar → "Davet kodu gir": kod başka bir vakfa aitse hesap o vakfa taşınır. */
export function KodGir({ kapat }: { kapat: () => void }) {
  const [kod, setKod] = useState('');
  const { bekle, hata, gonder } = useGonderim(kapat);
  function formGonder(e: FormEvent) {
    e.preventDefault();
    void gonder(() => api.kodKullan(kod));
  }
  return (
    <Pencerecik baslik="Davet kodu gir" kapat={kapat}>
      <form onSubmit={formGonder} style={{ display: 'contents' }}>
        <p className="not">Başka bir vakfa geçtiyseniz yeni vakfınızın müdüründen aldığınız kodu girin. Hesabınız ve yazışmalarınız aynı kalır.</p>
        <KodAlani deger={kod} setDeger={setKod} autoFocus />
        {hata && <HataKutusu metin={hata} />}
        <div className="dugmeler">
          <button type="button" className="dugme ikincil kucuk" onClick={kapat}>
            Vazgeç
          </button>
          <button type="submit" className="dugme kucuk" disabled={bekle || !kodTam(kod)}>
            Kodu kullan
          </button>
        </div>
      </form>
    </Pencerecik>
  );
}

/**
 * Ayarlar → "Vakıf ya da ünvan değiştir": davet kodu olmadan başvuru. Vakfın müdürü onaylayınca hesap taşınır ya da
 * ünvan değişir; müdürlük başvurusunu (başka vakfa müdür olarak gitme, kendi vakfında müdürlüğe geçme) Köprü yönetimi onaylar.
 */
export function VakifDegistir({ ben, kapat }: { ben: Ben; kapat: () => void }) {
  const [basvurum, setBasvurum] = useState<Basvurum | null | undefined>(undefined);
  const [vakif, setVakif] = useState<VakifSecenegi | null>(null);
  const [unvan, setUnvan] = useState<Unvan | ''>((UNVANLAR as readonly string[]).includes(ben.unvan) ? (ben.unvan as Unvan) : '');
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');

  const yukle = () =>
    api
      .basvurum()
      .then(setBasvurum)
      .catch((e) => (setBasvurum(null), setHata(hataMetni(e))));
  useEffect(() => void yukle(), []);
  // Şimdiki vakıf seçili gelir: yalnızca ünvan değişecekse vakfa dokunulmaz.
  useEffect(() => {
    void api
      .vakifAra(`${ben.vakif.ad} ${ben.vakif.il}`)
      .then((l) => setVakif((v) => v ?? l.find((x) => x.id === ben.vakif.id) ?? null))
      .catch(() => {});
  }, [ben.vakif.id, ben.vakif.ad, ben.vakif.il]);

  const calistir = (f: () => Promise<void>) => async () => {
    setHata('');
    setBekle(true);
    try {
      await f();
      await yukle();
    } catch (h) {
      setHata(hataMetni(h));
    } finally {
      setBekle(false);
    }
  };
  const mudurluk = unvan === MUDUR_UNVANI;
  const degisiklikYok = vakif?.id === ben.vakif.id && unvan === ben.unvan;

  return (
    <Pencerecik baslik="Vakıf ya da ünvan değiştir" kapat={kapat}>
      {basvurum === undefined ? null : basvurum ? (
        <>
          <div className="kutu uyari" style={{ alignItems: 'flex-start', lineHeight: 1.5 }}>
            <Ikon ad="saat" boyut={16} />
            <span>
              <b>
                {vakifYazi(basvurum.vakif)} · {basvurum.unvan}
              </b>{' '}
              başvurunuz {basvurum.onaylayan === 'yonetici' ? 'Köprü yönetiminin' : 'vakıf müdürünün ya da vakıf sorumlusunun'} onayını bekliyor. Onaylanana kadar şimdiki
              vakfınız ve ünvanınızla görünürsünüz.
            </span>
          </div>
          {hata && <HataKutusu metin={hata} />}
          <div className="dugmeler">
            <button className="dugme ikincil kucuk" disabled={bekle} onClick={calistir(() => api.basvurudanVazgec())}>
              Başvurudan vazgeç
            </button>
            <button className="dugme kucuk" onClick={kapat}>
              Kapat
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="not">
            Başka bir vakfa geçtiyseniz ya da ünvanınız değiştiyse buradan başvurun. Onaylanınca hesabınız güncellenir; yazışmalarınız ve kişileriniz
            aynı kalır. Davet kodunuz varsa <b>Davet kodu gir</b>’i kullanın.
          </p>
          <VakifSecici secili={vakif} setSecili={setVakif} />
          <label className="alan">
            Ünvan
            <UnvanSecimi deger={unvan} setDeger={setUnvan} secenekler={UNVANLAR} />
          </label>
          {mudurluk && !degisiklikYok ? (
            <div className="kutu uyari" style={{ alignItems: 'flex-start', lineHeight: 1.5 }}>
              <Ikon ad="bilgi" boyut={16} />
              <span>Vakıf müdürlüğü başvurularını Köprü yönetimi onaylar.</span>
            </div>
          ) : (
            <MudursuzUyarisi vakif={vakif} />
          )}
          {hata && <HataKutusu metin={hata} />}
          <div className="dugmeler">
            <button className="dugme ikincil kucuk" onClick={kapat}>
              Vazgeç
            </button>
            <button
              className="dugme kucuk"
              disabled={bekle || !vakif || !unvan || degisiklikYok}
              onClick={calistir(() => api.vakifDegistir(vakif!.id, unvan as Unvan))}
            >
              Başvur
            </button>
          </div>
        </>
      )}
    </Pencerecik>
  );
}

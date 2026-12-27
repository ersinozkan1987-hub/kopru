import { useEffect, useState } from 'react';
import { ertelemeSecenekleri, ONEM_ADLARI, siradaki, tekrarMetni, vadesiGelenler, type Hatirlatici } from '../../hatirlatma';
import { hatirlatmaApi as api, hataMetni } from './api';
import { girdidenZaman, saatGirdisi, tarihGirdisi, zamanEtiketi } from './bicim';
import { Ikon } from './Ikon';
import { HataKutusu, tekTik, useDakika } from './ortak';

/**
 * Zamanı gelen hatırlatıcıların küçük penceresi: her biri Tamamla ya da Ertele denene kadar burada durur.
 * Pencereyi ana süreç açar, bekleyen kalmayınca kapatır ve sayıya göre boylar (kart yüksekliği sabittir).
 * En çok seçilen iki erteleme düğmedir (tek tık); gerisi "Diğer…" kutusundadır.
 */
export function HatirlatmaPenceresi() {
  const [liste, setListe] = useState<Hatirlatici[] | null>(null);
  const [hata, setHata] = useState('');
  // Erteleme seçenekleri ("Öğleden sonra", "Yarın") saate bağlıdır: pencere açık kaldıkça tazelenir.
  useDakika();

  useEffect(() => {
    document.title = 'Hatırlatıcılar';
    const yenile = () => void api.hatirlaticilar().then(setListe, (e) => setHata(hataMetni(e)));
    yenile();
    return api.olay((o) => o.t === 'hatirlaticilar' && yenile());
  }, []);

  if (!liste) return hata ? <HataKutusu metin={hata} /> : null;
  const simdi = Date.now();
  const calistir = (p: Promise<unknown>) => (setHata(''), void p.catch((e) => setHata(hataMetni(e))));
  return (
    <main className="hatirlatma" aria-label="Zamanı gelen hatırlatıcılar">
      {hata && <HataKutusu metin={hata} />}
      {vadesiGelenler(liste, simdi).map((h) => (
        <Kart key={h.id} h={h} simdi={simdi} calistir={calistir} />
      ))}
    </main>
  );
}

/** Kartta düğme olarak duran ertelemeler; ertelemeSecenekleri'ndeki adlarıyla. */
const TEK_TIK: Record<string, string> = { '15 dakika': '15 dk', '1 saat': '1 saat' };

function Kart({ h, simdi, calistir }: { h: Hatirlatici; simdi: number; calistir: (p: Promise<unknown>) => void }) {
  /** "Başka zaman…" seçilince seçim kutusunun yerini tarih ve saat girdisi alır. */
  const [baska, setBaska] = useState<string | null>(null);
  const baskaZaman = baska === null ? null : girdidenZaman(baska.slice(0, 10), baska.slice(11));
  const secenekler = ertelemeSecenekleri(simdi);
  return (
    <section className="hatirlatma-kart" aria-label={h.baslik}>
      <div className="hatirlatma-baslik" title={h.not ? `${h.baslik}\n${h.not}` : h.baslik}>
        {h.baslik}
      </div>
      <div className="alt-yazi hatirlatma-alt">
        {h.onem !== 'normal' && (
          <b className={`hatirlatma-onem ${h.onem}`}>
            <Ikon ad="bayrak" boyut={11} dolu />
            {ONEM_ADLARI[h.onem]}
          </b>
        )}
        <span>
          {zamanEtiketi(new Date(siradaki(h)), new Date(simdi))}
          {h.tekrar && ` · ${tekrarMetni({ baslangic: h.baslangic, tekrar: h.tekrar })}`}
        </span>
      </div>
      <div className="hatirlatma-dugmeler">
        {baska === null ? (
          <>
            <button className="dugme kucuk" {...tekTik(() => calistir(api.hatirlaticiTamamla(h.id, h.zaman)))}>
              <Ikon ad="onay" boyut={15} />
              Tamamla
            </button>
            {secenekler
              .filter((s) => s.ad in TEK_TIK)
              .map((s) => (
                <button key={s.ad} className="dugme kucuk ikincil" aria-label={`${s.ad} ertele`} title={`${s.ad} ertele`} {...tekTik(() => calistir(api.hatirlaticiErtele(h.id, s.zaman)))}>
                  {TEK_TIK[s.ad]}
                </button>
              ))}
            <label className="hatirlatma-ertele">
              <span className="gizli-etiket">Başka zamana ertele</span>
              <select
                className="girdi"
                value=""
                onChange={(e) => {
                  if (e.target.value !== 'baska') return calistir(api.hatirlaticiErtele(h.id, Number(e.target.value)));
                  const yarimSaat = new Date(simdi + 30 * 60_000);
                  setBaska(`${tarihGirdisi(yarimSaat)}T${saatGirdisi(yarimSaat)}`);
                }}
              >
                <option value="" disabled hidden>
                  Diğer…
                </option>
                {secenekler
                  .filter((s) => !(s.ad in TEK_TIK))
                  .map((s) => (
                    <option key={s.ad} value={s.zaman}>
                      {s.ad}
                    </option>
                  ))}
                <option value="baska">Başka zaman…</option>
              </select>
            </label>
          </>
        ) : (
          <>
            <label className="hatirlatma-ertele">
              <span className="gizli-etiket">Ertelenecek zaman</span>
              <input className="girdi" type="datetime-local" value={baska} onChange={(e) => setBaska(e.target.value)} autoFocus />
            </label>
            <button
              className="dugme kucuk ikincil"
              disabled={baskaZaman === null || baskaZaman <= simdi}
              onClick={() => baskaZaman !== null && calistir(api.hatirlaticiErtele(h.id, baskaZaman))}
            >
              Ertele
            </button>
            <button className="ikon-dugme kucuk" aria-label="Vazgeç" title="Vazgeç" onClick={() => setBaska(null)}>
              <Ikon ad="kapat" boyut={15} />
            </button>
          </>
        )}
      </div>
    </section>
  );
}

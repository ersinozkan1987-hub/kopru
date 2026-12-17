import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { goruntuTuru, type GecmisKayit } from '../../ortak';
import { fotoApi as api, hataMetni } from './api';
import { gunEtiketi, saatYaz } from './bicim';
import { Ikon } from './Ikon';
import { boyutYaz } from './ortak';

/** Pencereye sığan boyuta göre yakınlaştırma (1 = sığdır), kaydırma (piksel) ve döndürme (derece). */
interface Gorunum {
  z: number;
  x: number;
  y: number;
  aci: number;
}
const BASTA: Gorunum = { z: 1, x: 0, y: 0, aci: 0 };
const sinirla = (deger: number, alt: number, ust: number) => Math.min(ust, Math.max(alt, deger));
/** Sohbetin fotoğraf penceresinde gezilebilen mesajları: silinmemiş, bilinen türde fotoğraflar. */
const fotografMi = (m: GecmisKayit) => !!m.dosya && !m.silindi && !!goruntuTuru(m.dosya.ad);

/**
 * Köprü'nün fotoğraf penceresi: sohbetteki fotoğraf büyütülebilen ayrı bir pencerede açılır. Fotoğraf burada, korumalı
 * pencere sürecinde, bellekte çözülür; diske yazılmaz ve pencere kapanınca bırakılır. Tekerlek yakınlaştırır (imlecin
 * olduğu yere), sürüklemek kaydırır, çift tıklama sığdırma ile gerçek boyut arasında geçer; ok tuşları sohbetteki
 * önceki / sonraki fotoğrafa götürür. Köprü kilitlenince ana süreç pencereyi kapatır.
 */
export function FotografPenceresi({ sohbetId: ilkSohbet, mesajId: ilkMesaj }: { sohbetId: number; mesajId: string }) {
  const [hedef, setHedef] = useState({ sohbetId: ilkSohbet, mesajId: ilkMesaj });
  const { sohbetId, mesajId } = hedef;
  const [liste, setListe] = useState<GecmisKayit[]>([]);
  const [resim, setResim] = useState<{ adres: string; en: number; boy: number } | null>(null);
  const [hata, setHata] = useState('');
  /** Kaydetme ya da Windows'ta açma hatası; fotoğrafın kendisi görünmeye devam eder. */
  const [islemHatasi, setIslemHatasi] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const [g, setG] = useState(BASTA);
  const [alan, setAlan] = useState({ en: 0, boy: 0 });
  const kutu = useRef<HTMLDivElement>(null);
  const surukleme = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    document.title = 'Fotoğraf — Köprü';
  }, []);

  // Sohbetin fotoğrafları: önceki / sonraki için. Yeni fotoğraf gelince ya da biri silinince liste yenilenir.
  useEffect(() => {
    const yukle = () => void api.gecmis(sohbetId).then((l) => setListe(l.filter(fotografMi)), () => {});
    yukle();
    return api.olay((o) => {
      if (o.t === 'foto_ac') setHedef({ sohbetId: o.kisi_id, mesajId: o.mesaj_id });
      if ((o.t === 'mesaj' || o.t === 'mesaj_silindi') && o.kisi_id === sohbetId) yukle();
    });
  }, [sohbetId]);

  // Fotoğraf indirilip bellekte çözülür; başka fotoğrafa geçilince ya da pencere kapanınca bırakılır.
  useEffect(() => {
    let birakildi = false;
    let adres: string | null = null;
    setResim(null);
    setHata('');
    setIslemHatasi('');
    setG(BASTA);
    api.fotografOku(sohbetId, mesajId).then(
      (d) => {
        if (birakildi) return;
        const a = (adres = URL.createObjectURL(new Blob([d.veri as BlobPart], { type: d.tur })));
        const im = new Image();
        im.onload = () => !birakildi && setResim({ adres: a, en: im.naturalWidth, boy: im.naturalHeight });
        im.onerror = () => !birakildi && setHata('Fotoğraf gösterilemiyor; dosya bozuk olabilir. Kaydedip başka bir programla deneyin.');
        im.src = a;
      },
      (e) => !birakildi && setHata(hataMetni(e)),
    );
    return () => {
      birakildi = true;
      if (adres) URL.revokeObjectURL(adres);
    };
  }, [sohbetId, mesajId]);

  useEffect(() => {
    const el = kutu.current;
    if (!el) return;
    const olc = () => setAlan({ en: el.clientWidth, boy: el.clientHeight });
    olc();
    const izleyici = new ResizeObserver(olc);
    izleyici.observe(el);
    return () => izleyici.disconnect();
  }, []);

  // Döndürülmüş fotoğrafın eni ve boyu yer değiştirir. Sığdırma küçük fotoğrafı büyütmez (bulanıklaşmasın).
  const yan = g.aci % 180 !== 0;
  const [en, boy] = resim ? (yan ? [resim.boy, resim.en] : [resim.en, resim.boy]) : [1, 1];
  const taban = alan.en > 0 && alan.boy > 0 ? Math.min(1, alan.en / en, alan.boy / boy) : 1;
  const enCok = Math.max(8, 4 / taban);
  const olcek = taban * g.z;

  /** Kaydırma, fotoğrafın kenarı alanın kenarını geçmeyecek kadar; fotoğraf alana sığıyorsa ortada durur. */
  const kaydir = useCallback(
    (x: number, y: number, z: number) => {
      const [mx, my] = [Math.max(0, (en * taban * z - alan.en) / 2), Math.max(0, (boy * taban * z - alan.boy) / 2)];
      return { x: sinirla(x, -mx, mx), y: sinirla(y, -my, my) };
    },
    [en, boy, taban, alan],
  );

  /** `cx`, `cy`: yakınlaştırmanın sabit kalacak noktası (alanın ortasına göre); verilmezse orta. */
  const yakinlastir = useCallback(
    (kat: number, cx = 0, cy = 0) =>
      setG((o) => {
        const z = sinirla(o.z * kat, 1, enCok);
        const oran = z / o.z;
        return { ...o, z, ...kaydir(cx - (cx - o.x) * oran, cy - (cy - o.y) * oran, z) };
      }),
    [enCok, kaydir],
  );
  const sigdir = () => setG((o) => ({ ...BASTA, aci: o.aci }));
  const dondur = () => setG((o) => ({ ...BASTA, aci: (o.aci + 90) % 360 }));

  const sira = liste.findIndex((m) => m.mesaj_id === mesajId);
  const git = useCallback(
    (adim: number) => {
      const m = liste[sira + adim];
      if (sira >= 0 && m) setHedef({ sohbetId, mesajId: m.mesaj_id });
    },
    [liste, sira, sohbetId],
  );

  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === 'Escape') window.close();
      else if (e.key === 'ArrowLeft') git(-1);
      else if (e.key === 'ArrowRight') git(1);
      else if (e.key === '+' || e.key === '=') yakinlastir(1.25);
      else if (e.key === '-') yakinlastir(0.8);
      else if (e.key === '0') sigdir();
      else if (e.key.toLowerCase() === 'r') dondur();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [git, yakinlastir]);

  const ortayaGore = (e: { clientX: number; clientY: number }) => {
    const k = kutu.current!.getBoundingClientRect();
    return [e.clientX - k.left - k.width / 2, e.clientY - k.top - k.height / 2] as const;
  };
  const teker = (e: WheelEvent) => yakinlastir(Math.exp(-e.deltaY * 0.0015), ...ortayaGore(e));
  const bas = (e: PointerEvent) => {
    if (g.z <= 1 || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    surukleme.current = { x: e.clientX - g.x, y: e.clientY - g.y };
  };
  const surukle = (e: PointerEvent) => {
    const s = surukleme.current;
    if (s) setG((o) => ({ ...o, ...kaydir(e.clientX - s.x, e.clientY - s.y, o.z) }));
  };
  const birak = () => (surukleme.current = null);
  /** Çift tıklama: sığdırılmışsa gerçek boyuta (küçük fotoğrafta iki katına), yakınlaştırılmışsa sığdırmaya. */
  const ciftTik = (e: { clientX: number; clientY: number }) => (g.z > 1 ? sigdir() : yakinlastir(taban < 1 ? 1 / taban : 2, ...ortayaGore(e)));

  const calistir = (is: () => Promise<unknown>) => {
    setIslemHatasi('');
    setMesgul(true);
    is()
      .catch((e) => setIslemHatasi(hataMetni(e)))
      .finally(() => setMesgul(false));
  };

  const kayit = useMemo(() => liste.find((m) => m.mesaj_id === mesajId), [liste, mesajId]);
  const zaman = kayit ? new Date(kayit.zaman) : null;
  return (
    <div className="fg">
      <div className="fg-ust">
        <div className="fg-bilgi">
          <b title={kayit?.dosya?.ad}>{kayit?.dosya?.ad ?? 'Fotoğraf'}</b>
          <span>
            {zaman && kayit?.dosya ? `${gunEtiketi(zaman, new Date())} ${saatYaz(zaman)} · ${boyutYaz(kayit.dosya.boyut)}` : ' '}
            {sira >= 0 && liste.length > 1 && ` · ${sira + 1} / ${liste.length}`}
          </span>
        </div>
        <div className="fg-araclar" role="toolbar" aria-label="Fotoğraf araçları">
          <button className="fg-dugme kare" aria-label="Uzaklaştır" title="Uzaklaştır (−)" disabled={!resim || g.z <= 1} onClick={() => yakinlastir(0.8)}>
            −
          </button>
          <button className="fg-dugme oran" aria-label="Pencereye sığdır" title="Pencereye sığdır (0)" disabled={!resim} onClick={sigdir}>
            %{Math.round(olcek * 100)}
          </button>
          <button className="fg-dugme kare" aria-label="Yakınlaştır" title="Yakınlaştır (+)" disabled={!resim || g.z >= enCok} onClick={() => yakinlastir(1.25)}>
            +
          </button>
          <button className="fg-dugme kare" aria-label="Sağa döndür" title="Sağa döndür (R)" disabled={!resim} onClick={dondur}>
            <Ikon ad="dondur" boyut={18} />
          </button>
          <span className="fg-ayrac" />
          <button className="fg-dugme" disabled={mesgul} onClick={() => calistir(() => api.dosyaKaydet(sohbetId, mesajId))}>
            <Ikon ad="indir" boyut={18} />
            Kaydet
          </button>
          <button
            className="fg-dugme"
            title="Windows’un fotoğraf görüntüleyicisinde açar (yazdırmak ya da düzenlemek için). Fotoğrafın bir kopyası geçici olarak bilgisayara çıkar; Köprü kilitlenince ve kapanırken silinir."
            disabled={mesgul}
            onClick={() => calistir(() => api.dosyaAc(sohbetId, mesajId))}
          >
            <Ikon ad="disari" boyut={18} />
            Windows’ta aç
          </button>
        </div>
      </div>
      {islemHatasi && (
        <div className="fg-serit" role="alert">
          <Ikon ad="uyari" boyut={15} />
          {islemHatasi}
        </div>
      )}
      <div
        ref={kutu}
        className={`fg-alan ${g.z > 1 ? 'kaydirilir' : ''}`}
        onWheel={teker}
        onPointerDown={bas}
        onPointerMove={surukle}
        onPointerUp={birak}
        onPointerCancel={birak}
        onDoubleClick={ciftTik}
      >
        {resim ? (
          <img
            src={resim.adres}
            alt={kayit?.dosya?.ad ?? 'Fotoğraf'}
            draggable={false}
            style={{ width: resim.en, height: resim.boy, transform: `translate(-50%, -50%) translate(${g.x}px, ${g.y}px) rotate(${g.aci}deg) scale(${olcek})` }}
          />
        ) : hata ? (
          <div className="fg-hata" role="alert">
            {hata}
          </div>
        ) : (
          <div className="donen" role="status" aria-label="Fotoğraf açılıyor" />
        )}
        {sira > 0 && (
          <button className="fg-gec onceki" aria-label="Önceki fotoğraf" title="Önceki fotoğraf (←)" onClick={() => git(-1)} onDoubleClick={(e) => e.stopPropagation()}>
            <Ikon ad="geri" boyut={22} />
          </button>
        )}
        {sira >= 0 && sira < liste.length - 1 && (
          <button className="fg-gec sonraki" aria-label="Sonraki fotoğraf" title="Sonraki fotoğraf (→)" onClick={() => git(1)} onDoubleClick={(e) => e.stopPropagation()}>
            <Ikon ad="ileri" boyut={22} />
          </button>
        )}
      </div>
      <div className="fg-alt">Tekerlek yakınlaştırır · sürükleyerek gezinin · çift tıklama gerçek boyut · ← → önceki ve sonraki · Esc kapatır</div>
    </div>
  );
}

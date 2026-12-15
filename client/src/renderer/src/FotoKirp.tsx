import { useCallback, useEffect, useRef, useState } from 'react';

/** Önizleme karesinin kenarı (CSS pikseli) ve yüklenecek karenin kenarı (ana süreç 256'ya küçültür). */
const KARE = 260;
const CIKTI = 512;
const EN_YAKIN = 4;

/** Görünen kare: merkezi resim üzerinde (x, y), yakınlaştırma (1 = kısa kenar kareyi doldurur), çeyrek dönüş sayısı. */
interface Kadraj {
  x: number;
  y: number;
  yakin: number;
  donus: number;
}

/** Karenin kenarı resmin kaç pikseline denk geliyor. */
const kapsam = (r: HTMLImageElement, k: Kadraj) => Math.min(r.naturalWidth, r.naturalHeight) / k.yakin;

/** Merkezi, kare resmin dışına taşmayacak biçimde sınırlar. */
function sinirla(r: HTMLImageElement, k: Kadraj): Kadraj {
  const yari = kapsam(r, k) / 2;
  const arada = (v: number, ust: number) => Math.min(Math.max(v, yari), ust - yari);
  return { ...k, x: arada(k.x, r.naturalWidth), y: arada(k.y, r.naturalHeight) };
}

/** Kadrajı `boyut` kenarlı tuvale çizer; önizleme ve yüklenen kare aynı çizimden çıkar. */
function ciz(tuval: HTMLCanvasElement, r: HTMLImageElement, k: Kadraj, boyut: number) {
  tuval.width = tuval.height = boyut;
  const c = tuval.getContext('2d')!;
  // Saydam resimler (PNG) JPEG'e çevrilince siyah kalmasın.
  c.fillStyle = '#fff';
  c.fillRect(0, 0, boyut, boyut);
  const olcek = boyut / kapsam(r, k);
  c.translate(boyut / 2, boyut / 2);
  c.rotate((k.donus * Math.PI) / 2);
  c.scale(olcek, olcek);
  c.imageSmoothingQuality = 'high';
  c.drawImage(r, -k.x, -k.y);
}

/**
 * Profil fotoğrafını yüklemeden önce kadrajlar: sürükleyerek görünen kısım seçilir, tekerlek ya da kaydırıcıyla
 * yakınlaştırılır, düğmeyle 90° döndürülür. Tarayıcı resmi içindeki yön bilgisine (EXIF) göre açar: telefonla
 * çekilen fotoğraf kendiliğinden düz gelir.
 */
export function FotoKirp({ dosya, kaydet, kapat }: { dosya: File; kaydet: (jpeg: Uint8Array) => Promise<void>; kapat: () => void }) {
  const tuval = useRef<HTMLCanvasElement>(null);
  const [resim, setResim] = useState<HTMLImageElement | null>(null);
  const [kadraj, setKadraj] = useState<Kadraj>({ x: 0, y: 0, yakin: 1, donus: 0 });
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);

  useEffect(() => {
    // Resim veri adresiyle açılır: sayfanın içerik güvenlik kuralı yalnızca bunu ve kendi dosyalarını kabul eder.
    const okuyucu = new FileReader();
    const acilamadi = () => setHata('Resim açılamadı; JPEG ya da PNG deneyin');
    okuyucu.onerror = acilamadi;
    okuyucu.onload = () => {
      const r = new Image();
      r.onerror = acilamadi;
      r.onload = () => {
        setKadraj({ x: r.naturalWidth / 2, y: r.naturalHeight / 2, yakin: 1, donus: 0 });
        setResim(r);
      };
      r.src = String(okuyucu.result);
    };
    okuyucu.readAsDataURL(dosya);
    return () => okuyucu.abort();
  }, [dosya]);

  useEffect(() => {
    if (resim && tuval.current) ciz(tuval.current, resim, kadraj, KARE * Math.ceil(window.devicePixelRatio || 1));
  }, [resim, kadraj]);

  const degistir = useCallback((f: (k: Kadraj) => Kadraj) => resim && setKadraj((k) => sinirla(resim, f(k))), [resim]);

  /** Ekrandaki sürükleme, dönüş geri alınarak resim üzerindeki kaymaya çevrilir. */
  const surukle = (dx: number, dy: number) =>
    degistir((k) => {
      const a = (-k.donus * Math.PI) / 2;
      const birim = kapsam(resim!, k) / KARE;
      return { ...k, x: k.x - (dx * Math.cos(a) - dy * Math.sin(a)) * birim, y: k.y - (dx * Math.sin(a) + dy * Math.cos(a)) * birim };
    });
  const yakinlas = (yakin: number) => degistir((k) => ({ ...k, yakin: Math.min(Math.max(yakin, 1), EN_YAKIN) }));

  useEffect(() => {
    const tus = (e: KeyboardEvent) => e.key === 'Escape' && kapat();
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [kapat]);

  async function bitir() {
    if (!resim) return;
    setBekle(true);
    setHata('');
    try {
      const cikti = document.createElement('canvas');
      ciz(cikti, resim, kadraj, CIKTI);
      const blob = await new Promise<Blob | null>((ok) => cikti.toBlob(ok, 'image/jpeg', 0.92));
      if (!blob) throw new Error('Fotoğraf hazırlanamadı');
      await kaydet(new Uint8Array(await blob.arrayBuffer()));
      kapat();
    } catch (e) {
      setHata(e instanceof Error ? e.message : String(e));
      setBekle(false);
    }
  }

  return (
    <div className="perde" onClick={(e) => (e.stopPropagation(), kapat())}>
      <div className="pencerecik" role="dialog" aria-label="Profil fotoğrafı" onClick={(e) => e.stopPropagation()}>
        <div className="ortala">
          <h3>Profil fotoğrafı</h3>
          <div
            className="foto-kirp"
            style={{ width: KARE, height: KARE }}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => e.buttons === 1 && surukle(e.movementX, e.movementY)}
            onWheel={(e) => yakinlas(kadraj.yakin * (e.deltaY < 0 ? 1.1 : 1 / 1.1))}
          >
            <canvas ref={tuval} style={{ width: KARE, height: KARE }} />
            <div className="foto-kirp-cerceve" />
          </div>
          <div className="foto-kirp-ayar">
            <input
              type="range"
              aria-label="Yakınlaştır"
              min={1}
              max={EN_YAKIN}
              step={0.01}
              value={kadraj.yakin}
              disabled={!resim}
              onChange={(e) => yakinlas(Number(e.target.value))}
            />
            <button className="dugme ikincil kucuk" disabled={!resim} onClick={() => degistir((k) => ({ ...k, donus: (k.donus + 1) % 4 }))}>
              90° döndür
            </button>
          </div>
          {hata ? <div className="kutu hata" role="alert">{hata}</div> : <p className="not">Sürükleyerek konumlandırın, yakınlaştırmak için kaydırın.</p>}
        </div>
        <div className="dugmeler">
          <button className="dugme ikincil" onClick={kapat}>
            Vazgeç
          </button>
          <button className="dugme" disabled={!resim || bekle} onClick={() => void bitir()}>
            {bekle ? 'Yükleniyor' : 'Kaydet'}
          </button>
        </div>
      </div>
    </div>
  );
}

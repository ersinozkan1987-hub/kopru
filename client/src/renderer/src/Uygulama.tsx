import { useEffect, useRef, useState } from 'react';
import type { Asama } from '../../ortak';
import { api } from './api';
import { Ana } from './Ana';
import { FotografPenceresi } from './Fotograf';
import { Giris, OnayBekleniyor } from './Giris';
import { CokluKapatOnayi } from './Grup';
import { Guncelleme } from './Guncelleme';
import { HatirlaticiPenceresi } from './Hatirlaticilar';
import { HatirlatmaPenceresi } from './Hatirlatma';
import { PinGir, PinOlustur } from './Pin';
import { Sohbet } from './Sohbet';

export function Uygulama() {
  const sohbet = /^#\/sohbet\/(-?\d+)$/.exec(location.hash);
  /** Zamanı gelen hatırlatıcıların küçük penceresi. */
  const hatirlatma = location.hash === '#/hatirlatma';
  /** Hatırlatıcıların kendi penceresi (listeler, liste, ayrıntı). */
  const hatirlaticilar = location.hash === '#/hatirlaticilar';
  /** Sohbetteki fotoğrafın ayrı penceresi: sohbet ve mesaj kimliği. */
  const foto = /^#\/foto\/(-?\d+)\/([0-9a-f-]{36})$/i.exec(location.hash);
  const [asama, setAsama] = useState<Asama | null>(null);
  /** Kilit her açıldığında artar: kilitliyken gizli duran pencere (sohbet, hatırlatıcılar) kaçırdığı değişiklikleri yeniden okur. */
  const [acilis, setAcilis] = useState(0);
  const acildi = useRef(false);

  useEffect(() => {
    // Geciken yanıt, o arada olayla gelen aşamanın üstüne yazmaz (ekran eski aşamada takılırdı; bkz. Ana.tsx).
    void api.asama().then((a) => setAsama((v) => v ?? a));
    return api.olay((o) => {
      if (o.t !== 'asama') return;
      setAsama(o.asama);
      if (o.asama === 'hazir') setAcilis((n) => n + 1);
    });
  }, []);

  if (asama === null) return null;
  if (asama === 'denetleniyor') return sohbet || hatirlatma || hatirlaticilar || foto ? null : <Guncelleme />;
  // Köprü kilitlenince ana süreç bu pencereleri kapatır; o ana dek de içerik göstermez.
  if (hatirlatma) return asama === 'hazir' ? <HatirlatmaPenceresi /> : null;
  if (foto) return asama === 'hazir' ? <FotografPenceresi sohbetId={Number(foto[1])} mesajId={foto[2]!} /> : null;
  if (sohbet || hatirlaticilar) {
    if (asama === 'hazir') acildi.current = true;
    // Kilitlenince ana süreç bu pencereleri gizler; içerik yerinde kalır ki yarım yazılmış mesaj ve hatırlatıcı kaybolmasın.
    if (!acildi.current || (asama !== 'hazir' && asama !== 'kilitli')) return null;
    if (!sohbet) return <HatirlaticiPenceresi tazele={acilis} />;
    const sohbetId = Number(sohbet[1]);
    return (
      <>
        <Sohbet sohbetId={sohbetId} tazele={acilis} />
        <CokluKapatOnayi sohbetId={sohbetId} />
      </>
    );
  }
  if (asama === 'giris') return <Giris />;
  if (asama === 'onay_bekliyor') return <OnayBekleniyor />;
  if (asama === 'pin_olustur') return <PinOlustur />;
  if (asama === 'kilitli') return <PinGir />;
  return <Ana />;
}

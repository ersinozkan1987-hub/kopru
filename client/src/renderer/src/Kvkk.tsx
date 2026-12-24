import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  KVKK_CEVAP_GUN,
  KVKK_CEVAP_UST,
  KVKK_METIN_ALT,
  KVKK_METIN_UST,
  KVKK_TUR_ADI,
  KVKK_TURLERI,
  type KvkkBasvuru,
  type KvkkBasvuruKaydi,
  type KvkkTur,
} from '@sydv/shared';
import { api, hataMetni } from './api';
import { gunAyYilYaz, gunFarki, gunSonra } from './bicim';
import { HataKutusu, Pencerecik } from './ortak';

const tarih = (iso: string) => gunAyYilYaz(new Date(iso));
/** Cevabın en geç verileceği gün (Başvuru Tebliği m.6/5). */
const sonGun = (b: KvkkBasvuru) => gunSonra(new Date(b.zaman), KVKK_CEVAP_GUN);

/** Listeyi yükler; başvuru gelince ya da cevaplanınca (olay) yeniler. */
function useListe<T>(getir: () => Promise<T[]>) {
  const [liste, setListe] = useState<T[] | null>(null);
  const [hata, setHata] = useState('');
  const yukle = useCallback(
    () =>
      getir()
        .then((l) => (setListe(l), setHata('')))
        .catch((e) => setHata(hataMetni(e))),
    [getir],
  );
  useEffect(() => void yukle(), [yukle]);
  useEffect(() => api.olay((o) => o.t === 'kvkk' && void yukle()), [yukle]);
  return { liste, hata, yukle };
}

function Basvuru({ b, durum, kim, children }: { b: KvkkBasvuru; durum: { metin: string; ton: '' | 'uyari' | 'etkin' }; kim?: string; children?: ReactNode }) {
  return (
    <div className="kvkk-basvuru">
      <div className="kvkk-ust">
        <div className="satir-orta">
          {kim && <div className="satir-ad">{kim}</div>}
          <div className="alt-yazi">{`${KVKK_TUR_ADI[b.tur]} · ${tarih(b.zaman)}`}</div>
        </div>
        <span className={`etiket ${durum.ton}`}>{durum.metin}</span>
      </div>
      <p className="kvkk-metin">{b.metin}</p>
      {b.cevap !== null && (
        <div className="kvkk-cevap">
          <div className="alt-yazi">{`Cevap · ${tarih(b.cevap_zaman!)}`}</div>
          <p className="kvkk-metin">{b.cevap}</p>
        </div>
      )}
      {children}
    </div>
  );
}

const basvurularim = () => api.kvkkBasvurularim();

/** Ayarlar → "Kişisel veri başvurusu": üye talebini yazar, başvurularını ve gelen cevabı burada görür. */
export function KvkkBasvurum({ kapat }: { kapat: () => void }) {
  const { liste, hata, yukle } = useListe(basvurularim);
  const [yaz, setYaz] = useState(false);
  const [tur, setTur] = useState<KvkkTur>('bilgi');
  const [metin, setMetin] = useState('');
  const [bekle, setBekle] = useState(false);
  const [gonderimHatasi, setGonderimHatasi] = useState('');
  const formAcik = yaz || liste?.length === 0;

  function gonder(e: FormEvent) {
    e.preventDefault();
    setBekle(true);
    setGonderimHatasi('');
    api
      .kvkkBasvur(tur, metin)
      .then(() => (setMetin(''), setYaz(false), yukle()))
      .catch((h) => setGonderimHatasi(hataMetni(h)))
      .finally(() => setBekle(false));
  }

  return (
    <Pencerecik baslik="Kişisel veri başvurusu" kapat={kapat}>
      <p className="not">
        Kişisel verilerinizle ilgili talebinizi buradan iletin: hangi verilerinizin tutulduğunu öğrenmek, düzeltilmesini ya da silinmesini istemek,
        itiraz etmek. Başvurunuzu yalnızca veri sorumlusu görür ve en geç {KVKK_CEVAP_GUN} gün içinde cevaplar. Cevap bu pencereye gelir.
      </p>
      {hata && <HataKutusu metin={hata} />}
      {liste?.map((b) => (
        <Basvuru
          key={b.id}
          b={b}
          durum={b.cevap === null ? { metin: `En geç ${tarih(sonGun(b).toISOString())}`, ton: '' } : { metin: 'Cevaplandı', ton: 'etkin' }}
        />
      ))}
      {formAcik ? (
        <form onSubmit={gonder} style={{ display: 'contents' }}>
          <label className="alan-etiketi" htmlFor="kvkk-tur">
            Konu
          </label>
          <select id="kvkk-tur" className="girdi" value={tur} onChange={(e) => setTur(e.target.value as KvkkTur)}>
            {KVKK_TURLERI.map((t) => (
              <option key={t} value={t}>
                {KVKK_TUR_ADI[t]}
              </option>
            ))}
          </select>
          <label className="alan-etiketi" htmlFor="kvkk-metin">
            Talebiniz
          </label>
          <textarea
            id="kvkk-metin"
            className="girdi cok-satir"
            rows={4}
            maxLength={KVKK_METIN_UST}
            placeholder="Ne istediğinizi kısaca yazın"
            value={metin}
            onChange={(e) => setMetin(e.target.value)}
          />
          {gonderimHatasi && <HataKutusu metin={gonderimHatasi} />}
          <div className="dugmeler">
            <button type="button" className="dugme ikincil kucuk" onClick={liste?.length ? () => setYaz(false) : kapat}>
              Vazgeç
            </button>
            <button type="submit" className="dugme kucuk" disabled={bekle || metin.trim().length < KVKK_METIN_ALT}>
              Başvuruyu gönder
            </button>
          </div>
        </form>
      ) : (
        <div className="dugmeler">
          <button className="dugme ikincil kucuk" onClick={() => setYaz(true)}>
            Yeni başvuru
          </button>
          <button className="dugme kucuk" onClick={kapat}>
            Kapat
          </button>
        </div>
      )}
    </Pencerecik>
  );
}

const hepsi = () => api.kvkkListe();

/** Bekleyen başvurunun süresi: kalan gün, son haftada uyarı rengiyle. */
function kalan(b: KvkkBasvuru): { metin: string; ton: '' | 'uyari' } {
  const gun = gunFarki(new Date(), sonGun(b));
  if (gun < 0) return { metin: 'Süresi geçti', ton: 'uyari' };
  if (gun === 0) return { metin: 'Son gün', ton: 'uyari' };
  return { metin: `${gun} gün kaldı`, ton: gun <= 7 ? 'uyari' : '' };
}

/** Ayarlar → Yönetim → "Kişisel veri başvuruları": yalnızca kurucu (veri sorumlusu) görür ve cevaplar. */
export function KvkkYonetim({ kapat }: { kapat: () => void }) {
  const { liste, hata, yukle } = useListe(hepsi);
  const [acik, setAcik] = useState<number | null>(null);
  const [cevap, setCevap] = useState('');
  const [bekle, setBekle] = useState(false);
  const [gonderimHatasi, setGonderimHatasi] = useState('');

  function ac(id: number | null) {
    setAcik(id);
    setCevap('');
    setGonderimHatasi('');
  }
  function gonder(e: FormEvent, id: number) {
    e.preventDefault();
    setBekle(true);
    setGonderimHatasi('');
    api
      .kvkkCevapla(id, cevap)
      .then(() => (ac(null), yukle()))
      .catch((h) => setGonderimHatasi(hataMetni(h)))
      .finally(() => setBekle(false));
  }

  return (
    <Pencerecik baslik="Kişisel veri başvuruları" kapat={kapat}>
      <p className="not">
        Üyelerin kişisel verileriyle ilgili başvuruları. Yalnızca siz görürsünüz. Her başvuru en geç {KVKK_CEVAP_GUN} gün içinde cevaplanmalı; cevap
        başvurana Köprü’den iletilir.
      </p>
      {hata && <HataKutusu metin={hata} />}
      {liste?.length === 0 && (
        <div className="bos" style={{ padding: 16 }}>
          Başvuru yok.
        </div>
      )}
      {liste?.map((b: KvkkBasvuruKaydi) => (
        <Basvuru key={b.id} b={b} kim={`${b.ad} ${b.soyad} · ${b.vakif}`} durum={b.cevap === null ? kalan(b) : { metin: 'Cevaplandı', ton: 'etkin' }}>
          {b.cevap === null &&
            (acik === b.id ? (
              <form onSubmit={(e) => gonder(e, b.id)} style={{ display: 'contents' }}>
                <textarea
                  className="girdi cok-satir"
                  rows={4}
                  maxLength={KVKK_CEVAP_UST}
                  aria-label={`${b.ad} ${b.soyad} için cevap`}
                  placeholder="Cevabınız"
                  autoFocus
                  value={cevap}
                  onChange={(e) => setCevap(e.target.value)}
                />
                <p className="not">Cevap gönderildikten sonra değiştirilemez.</p>
                {gonderimHatasi && <HataKutusu metin={gonderimHatasi} />}
                <div className="dugmeler">
                  <button type="button" className="dugme ikincil kucuk" onClick={() => ac(null)}>
                    Vazgeç
                  </button>
                  <button type="submit" className="dugme kucuk" disabled={bekle || !cevap.trim()}>
                    Cevabı gönder
                  </button>
                </div>
              </form>
            ) : (
              <div className="dugmeler">
                <button className="dugme ikincil kucuk" onClick={() => ac(b.id)}>
                  Cevapla
                </button>
              </div>
            ))}
        </Basvuru>
      ))}
      <div className="dugmeler">
        <button className="dugme kucuk" onClick={kapat}>
          Kapat
        </button>
      </div>
    </Pencerecik>
  );
}

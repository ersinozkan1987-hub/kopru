import { useCallback, useEffect, useState } from 'react';
import {
  DERECE,
  SABLON_ADI,
  YONETICI_SABLONLARI,
  sablonu,
  yetkiDerecesi,
  type YoneticiKaydi,
  type YoneticiKisi,
  type YoneticiSablonu,
  type YoneticilerOzeti,
} from '@sydv/shared';
import { api, hataMetni } from './api';
import { KisiSec } from './Grup';
import { Ikon } from './Ikon';
import { IlSecici, Pencerecik, zamanKisa, useEsc, PanelBasligi, HataKutusu, tamAd, sydv } from './ortak';
import { PinPenceresi } from './Pin';

const SABLON_ACIKLAMA: Record<YoneticiSablonu, string> = {
  genel:
    'Bütün Türkiye’de duyuru yazar; müdür belirler, başvuruları ve üyeleri yönetir. İl ve duyuru sorumlusu atar, il merkezlerinin müdürünü belirler.',
  il: 'Yalnızca seçilen illerde duyuru yazar; o illerin vakıflarında müdür belirler, başvuruları ve üyeleri yönetir. İl merkezi vakfının müdürü kendi ilinin il sorumlusudur.',
  duyuru: 'Yalnızca duyuru yazar ve kaldırır; müdür ya da yönetici belirleyemez. İl seçilmezse bütün Türkiye’ye yazar.',
};

const ISLEM_ADI: Record<string, string> = {
  yetki_verildi: 'Yetki verdi',
  yetki_alindi: 'Yetkiyi kaldırdı',
  mudur_yapildi: 'Müdür yaptı',
  mudurluk_alindi: 'Müdürlüğü aldı',
  sorumlu_yapildi: 'Vakıf sorumlusu yaptı',
  sorumluluk_alindi: 'Vakıf sorumluluğunu kaldırdı',
  mudur_daveti: 'Müdür daveti üretti',
  basvuru_onay: 'Başvuruyu onayladı',
  basvuru_ret: 'Başvuruyu reddetti',
  uye_cikarildi: 'Üyeyi çıkardı',
  uye_duzeltildi: 'Üye bilgisini düzeltti',
  vakif_eklendi: 'Vakıf ekledi',
  duyuru_yazildi: 'Duyuru yazdı',
  duyuru_silindi: 'Duyuruyu kaldırdı',
};

const kayitYazi = (k: YoneticiKaydi) => [ISLEM_ADI[k.islem] ?? k.islem, k.kisi, k.vakif && sydv(k.vakif), k.ayrinti].filter(Boolean).join(' · ');

/**
 * Yöneticiler (kurucu ve genel yönetici): üyeye şablona göre yönetici yetkisi verir, değiştirir, kaldırır; yöneticilerin
 * yaptığı işlerin kaydını gösterir. Her yetki değişikliği PIN ister. `derece`: açanın derecesi; yalnızca kendisininkinden
 * küçük dereceli kişinin yetkisini değiştirir, kendisininkinden küçük yetki verir (bkz. DERECE).
 */
export function Yoneticiler({ derece, kapat }: { derece: number; kapat: () => void }) {
  const [ozet, setOzet] = useState<YoneticilerOzeti | null>(null);
  const [hata, setHata] = useState('');
  const [duzenlenen, setDuzenlenen] = useState<YoneticiKisi | 'yeni' | null>(null);
  const yukle = useCallback(
    () =>
      api
        .yoneticiler()
        .then((o) => (setOzet(o), setHata('')))
        .catch((e) => setHata(hataMetni(e))),
    [],
  );
  useEffect(() => void yukle(), [yukle]);
  useEsc(kapat, !duzenlenen);

  return (
    <div className="perde alt" onClick={kapat}>
      <div className="panel yonetim" role="dialog" aria-label="Yöneticiler" onClick={(e) => e.stopPropagation()}>
        <PanelBasligi ikon="kalkan" baslik="Yöneticiler" altBaslik="Yetki verin, değiştirin, kaldırın" kapat={kapat} />
        {hata && <HataKutusu metin={hata} />}

        <div className="yonetim-govde">
          <h4>Yöneticiler</h4>
          {ozet?.yoneticiler.map((y) => {
            const s = sablonu(y.yetki);
            const satir = (
              <>
                <div className="satir-orta">
                  <div className="satir-ad">{tamAd(y)}</div>
                  <div className="alt-yazi">
                    {[y.merkez ? 'İl merkezi müdürü' : y.unvan, sydv(y.vakif), y.yetki.iller?.join(', ')].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <span className={`etiket${y.yetki.kurucu ? ' uyari' : ''}`}>{s ? SABLON_ADI[s] : ''}</span>
              </>
            );
            return yetkiDerecesi(y.yetki) >= derece ? (
              <div key={y.id} className="satir uye-satir">
                {satir}
              </div>
            ) : (
              <button key={y.id} className="satir uye-satir vakif-satir" onClick={() => setDuzenlenen(y)}>
                {satir}
                <Ikon ad="sag" boyut={15} />
              </button>
            );
          })}
          <button className="dugme ikincil kucuk" onClick={() => setDuzenlenen('yeni')}>
            Yönetici ekle
          </button>

          <p className="not">
            {derece >= DERECE.kurucu
              ? 'Kurucunun yetkisi buradan değişmez.'
              : 'Kurucunun ve genel yöneticilerin yetkisini yalnızca kurucu değiştirir.'}{' '}
            Kimse kendi derecesindeki ya da üstündeki birinin yetkisine, müdürlüğüne, üyeliğine dokunamaz.
          </p>

          <h4>İşlem kaydı</h4>
          {derece < DERECE.kurucu && <p className="not">Sizin ve sizden aşağı derecedeki yöneticilerin işlemleri.</p>}
          {ozet?.kayit.length === 0 && <p className="not">Henüz kayıt yok.</p>}
          {ozet?.kayit.map((k) => (
            <div key={k.id} className="kayit-satir">
              <div className="kayit-ust">
                <b>{k.yapan}</b>
                <span className="satir-zaman">{zamanKisa(k.zaman)}</span>
              </div>
              <div className="alt-yazi">{kayitYazi(k)}</div>
            </div>
          ))}
          <p className="not">Yöneticiler mesajları okuyamaz; yetkiler yalnızca duyuru ve üyelik işleri içindir.</p>
        </div>
      </div>
      {duzenlenen && ozet && (
        <YetkiFormu
          kisi={duzenlenen === 'yeni' ? null : duzenlenen}
          sablonlar={YONETICI_SABLONLARI.filter((s) => DERECE[s] < derece)}
          ozet={ozet}
          kapat={() => setDuzenlenen(null)}
          bitti={() => (setDuzenlenen(null), void yukle())}
        />
      )}
    </div>
  );
}

/** `sablonlar`: açanın verebildiği yetkiler. Form kişiye verilmiş yetkiyi (`atanan`) değiştirir; müdürlükle gelen değişmez. */
function YetkiFormu({
  kisi,
  sablonlar,
  ozet,
  kapat,
  bitti,
}: {
  kisi: YoneticiKisi | null;
  sablonlar: YoneticiSablonu[];
  ozet: YoneticilerOzeti;
  kapat: () => void;
  bitti: () => void;
}) {
  const [secilen, setSecilen] = useState<{ id: number; ad: string } | null>(kisi && { id: kisi.id, ad: tamAd(kisi) });
  const ilk = kisi ? sablonu(kisi.atanan) : null;
  const [sablon, setSablon] = useState<YoneticiSablonu>(ilk && ilk !== 'kurucu' && sablonlar.includes(ilk) ? ilk : 'duyuru');
  const [iller, setIller] = useState<string[]>(kisi?.atanan.iller ?? []);
  // PIN sorulurken yapılacak iş: şablonu kaydetmek ya da (null) yetkiyi kaldırmak.
  const [pinIcin, setPinIcin] = useState<{ sablon: YoneticiSablonu | null } | null>(null);
  const ilGerek = sablon !== 'genel';

  return (
    <Pencerecik baslik={kisi ? 'Yetkiyi düzenle' : 'Yönetici ekle'} kapat={pinIcin ? () => {} : kapat}>
      {secilen ? (
        <div className="vakif-secili">
          <span className="bilgi-ikon renk-vurgu">
            <Ikon ad="kalkan" boyut={18} />
          </span>
          <div className="satir-orta">
            <div className="satir-ad">{secilen.ad}</div>
          </div>
          {!kisi && (
            <button type="button" className="baglanti-dugme" onClick={() => setSecilen(null)}>
              Değiştir
            </button>
          )}
        </div>
      ) : (
        <KisiSec haric={new Set(ozet.yoneticiler.map((y) => y.id))} oneri={[]} sec={(k) => setSecilen({ id: k.id, ad: tamAd(k) })} />
      )}

      {kisi?.merkez && (
        <p className="not">
          {sydv(kisi.vakif)} müdürü olduğu için {kisi.merkez} il sorumlusudur; bu yetki müdürlükle gelir, buradan kaldırılmaz. Burada ek
          yetki verebilirsiniz.
        </p>
      )}

      <div className="duyuru-kime" role="group" aria-label="Yetki">
        {sablonlar.map((s) => (
          <button type="button" key={s} className="kime-cip" aria-pressed={sablon === s} onClick={() => setSablon(s)}>
            {SABLON_ADI[s]}
          </button>
        ))}
      </div>
      <p className="not">{SABLON_ACIKLAMA[sablon]}</p>

      {ilGerek && <IlSecici iller={ozet.iller} secili={iller} setSecili={setIller} />}

      <div className="dugmeler">
        {ilk ? (
          <button className="dugme tehlike" onClick={() => setPinIcin({ sablon: null })}>
            Yetkiyi kaldır
          </button>
        ) : (
          <button className="dugme ikincil" onClick={kapat}>
            Vazgeç
          </button>
        )}
        <button className="dugme" disabled={!secilen || (sablon === 'il' && iller.length === 0)} onClick={() => setPinIcin({ sablon })}>
          Kaydet
        </button>
      </div>
      {pinIcin && secilen && (
        <PinPenceresi
          baslik="Yetki değişikliği için PIN"
          islem={async (pin) => {
            const r = await api.yoneticiAyarla(secilen.id, pinIcin.sablon, pinIcin.sablon && ilGerek ? iller : [], pin);
            if (r.ok) bitti();
            return r;
          }}
          kapat={() => setPinIcin(null)}
        />
      )}
    </Pencerecik>
  );
}

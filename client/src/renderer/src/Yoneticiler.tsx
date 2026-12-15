import { useCallback, useEffect, useState } from 'react';
import {
  SABLON_ADI,
  YONETICI_SABLONLARI,
  sablonu,
  type YoneticiKaydi,
  type YoneticiKisi,
  type YoneticiSablonu,
  type YoneticilerOzeti,
} from '@sydv/shared';
import { api, hataMetni } from './api';
import { KisiSec } from './Grup';
import { Ikon } from './Ikon';
import { Pencerecik, zamanKisa, useEsc, PanelBasligi, HataKutusu, tamAd, sydv } from './ortak';
import { PinPenceresi } from './Pin';

const SABLON_ACIKLAMA: Record<YoneticiSablonu, string> = {
  genel: 'Bütün Türkiye’de duyuru yazar; müdür belirler, başvuruları ve üyeleri yönetir.',
  il: 'Yalnızca seçilen illerde duyuru yazar; o illerin vakıflarında müdür belirler, başvuruları ve üyeleri yönetir.',
  duyuru: 'Yalnızca duyuru yazar ve kaldırır. İl seçilmezse bütün Türkiye’ye yazar.',
};

const ISLEM_ADI: Record<string, string> = {
  yetki_verildi: 'Yetki verdi',
  yetki_alindi: 'Yetkiyi kaldırdı',
  mudur_yapildi: 'Müdür yaptı',
  mudurluk_alindi: 'Müdürlüğü aldı',
  mudur_daveti: 'Müdür daveti üretti',
  basvuru_onay: 'Başvuruyu onayladı',
  basvuru_ret: 'Başvuruyu reddetti',
  uye_cikarildi: 'Üyeyi çıkardı',
  vakif_eklendi: 'Vakıf ekledi',
  duyuru_yazildi: 'Duyuru yazdı',
  duyuru_silindi: 'Duyuruyu kaldırdı',
};

const kayitYazi = (k: YoneticiKaydi) => [ISLEM_ADI[k.islem] ?? k.islem, k.kisi, k.vakif && sydv(k.vakif), k.ayrinti].filter(Boolean).join(' · ');

/**
 * Yöneticiler (yalnızca kurucu): üyeye şablona göre yönetici yetkisi verir, değiştirir, kaldırır;
 * yöneticilerin yaptığı işlerin kaydını gösterir. Her yetki değişikliği PIN ister.
 */
export function Yoneticiler({ kapat }: { kapat: () => void }) {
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
                  <div className="alt-yazi">{[y.unvan, sydv(y.vakif), y.yetki.iller?.join(', ')].filter(Boolean).join(' · ')}</div>
                </div>
                <span className={`etiket${y.yetki.kurucu ? ' uyari' : ''}`}>{s ? SABLON_ADI[s] : ''}</span>
              </>
            );
            return y.yetki.kurucu ? (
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

          <h4>İşlem kaydı</h4>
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
          ozet={ozet}
          kapat={() => setDuzenlenen(null)}
          bitti={() => (setDuzenlenen(null), void yukle())}
        />
      )}
    </div>
  );
}

function YetkiFormu({ kisi, ozet, kapat, bitti }: { kisi: YoneticiKisi | null; ozet: YoneticilerOzeti; kapat: () => void; bitti: () => void }) {
  const [secilen, setSecilen] = useState<{ id: number; ad: string } | null>(kisi && { id: kisi.id, ad: tamAd(kisi) });
  const ilk = kisi ? sablonu(kisi.yetki) : null;
  const [sablon, setSablon] = useState<YoneticiSablonu>(ilk && ilk !== 'kurucu' ? ilk : 'duyuru');
  const [iller, setIller] = useState<string[]>(kisi?.yetki.iller ?? []);
  const [ilQ, setIlQ] = useState('');
  // PIN sorulurken yapılacak iş: şablonu kaydetmek ya da (null) yetkiyi kaldırmak.
  const [pinIcin, setPinIcin] = useState<{ sablon: YoneticiSablonu | null } | null>(null);
  const ilGerek = sablon !== 'genel';
  const ilDegistir = (il: string) => setIller((l) => (l.includes(il) ? l.filter((x) => x !== il) : [...l, il]));
  const q = ilQ.trim().toLocaleUpperCase('tr-TR');
  const gorunen = ozet.iller.filter((il) => iller.includes(il) || (q && il.toLocaleUpperCase('tr-TR').includes(q)));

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

      <div className="duyuru-kime" role="group" aria-label="Yetki">
        {YONETICI_SABLONLARI.map((s) => (
          <button type="button" key={s} className="kime-cip" aria-pressed={sablon === s} onClick={() => setSablon(s)}>
            {SABLON_ADI[s]}
          </button>
        ))}
      </div>
      <p className="not">{SABLON_ACIKLAMA[sablon]}</p>

      {ilGerek && (
        <>
          <label className="arama-alani cerceveli">
            <Ikon ad="ara" />
            <span className="gizli-etiket">İl ara</span>
            <input placeholder="İl yazın" value={ilQ} onChange={(e) => setIlQ(e.target.value)} />
          </label>
          <div className="duyuru-kime" role="group" aria-label="İller">
            {gorunen.map((il) => (
              <button type="button" key={il} className="kime-cip" aria-pressed={iller.includes(il)} onClick={() => (ilDegistir(il), setIlQ(''))}>
                {il}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="dugmeler">
        {kisi ? (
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

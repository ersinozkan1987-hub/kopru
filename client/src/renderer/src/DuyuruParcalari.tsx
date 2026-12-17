import { createElement, useRef, type ReactNode } from 'react';
import { DUYURU_EN_UZUN_GUN, DUYURU_HATIRLATMA_SAAT, DUYURU_UST, DUYURU_VARSAYILAN_GUN, type Duyuru, type Unvan } from '@sydv/shared';
import {
  baslikAyir,
  bicimle,
  duyuruSonGunu,
  duzMetin,
  gunAyYaz,
  gunAyYilYaz,
  gunFarki,
  gunSonra,
  kalinYap,
  listeYap,
  tarihGirdisi,
  tarihten,
  zamanEtiketi,
  type Parca,
} from './bicim';
import { Ikon, type IkonAdi } from './Ikon';
import { AdresBaglantisi, Avatar, boyutYaz, sydv, tamAd, zamanKisa } from './ortak';

/** Duyuru ekranlarının ortak parçaları: liste satırı, duyurunun içeriği, metin kutusu, anket, süre seçimi. */

export const UNVAN_KISA: Record<Unvan, string> = {
  'Vakıf Müdürü': 'Müdürler',
  'Sosyal Yardım ve İnceleme Görevlisi': 'İnceleme',
  'Büro Görevlisi': 'Büro',
  'Yardımcı Hizmet Görevlisi': 'Yardımcı hizmet',
  'Geçici Personel': 'Geçici',
  'FRIT Personeli': 'FRIT',
};

/** Duyurunun kendiliğinden kalkacağı süre seçenekleri (gün); ayrıca takvimden son gün seçilir. Süresiz duyuru yoktur. */
const SURELER: [number, string][] = [
  [1, '1 gün'],
  [7, '1 hafta'],
  [30, '1 ay'],
  [90, '3 ay'],
  [365, '1 yıl'],
];
/** Süre: hazır seçeneklerden biri (gün) ya da takvimden seçilen son gün ("2026-12-31"). */
export type Sure = { gun: number } | { tarih: string };
/** Süreyi sunucunun beklediği gün sayısına çevirir: `baz` (yayın) gününden son güne kadar; geçersizse null. */
export const sureGunu = (s: Sure, baz: Date): number | null => {
  if ('gun' in s) return s.gun;
  const t = tarihten(s.tarih);
  const gun = t === null ? 0 : gunFarki(baz, new Date(t));
  return gun >= 1 && gun <= DUYURU_EN_UZUN_GUN ? gun : null;
};

export const sayiYaz = (n: number) => n.toLocaleString('tr-TR');
/** Gün: bu yıl içindeyse "18 Aralık", değilse "18 Aralık 2027". */
export const gunYaz = (t: Date) => (t.getFullYear() === new Date().getFullYear() ? gunAyYaz(t) : gunAyYilYaz(t));
/** Uzun il listesi kısalır: "Artvin, Bayburt +13 il". */
export const illerYazi = (iller: string[] | null) =>
  !iller ? '' : iller.length <= 3 ? iller.join(', ') : `${iller.slice(0, 2).join(', ')} +${iller.length - 2} il`;
const hedefYazi = (d: Duyuru) =>
  d.hedef === 'vakif'
    ? sydv(d.hedef_vakif ?? '')
    : d.hedef === 'mudurler'
      ? 'Vakıf müdürleri'
      : d.hedef === 'unvan'
        ? (d.hedef_unvanlar ?? []).map((u) => UNVAN_KISA[u as Unvan] ?? u).join(', ')
        : 'Herkes';
/** Kime gittiği: "Herkes · Kocaeli, Sakarya", "DERİNCE SYDV". */
export const kimeYazi = (d: Duyuru) => [hedefYazi(d), illerYazi(d.hedef_iller)].filter(Boolean).join(' · ');

/** Son güne kaç gün var: 0 bugün son gün. */
export const kalanGun = (d: Duyuru) => gunFarki(new Date(), duyuruSonGunu(d.bitis));
export const kalanYazi = (gun: number) => (gun <= 0 ? 'Son gün bugün' : gun === 1 ? 'Son gün yarın' : `${gun} gün kaldı`);

/** Okumayanlara hatırlatma şimdi gönderilebilir mi (yayında, okumayan var, son hatırlatmadan beri süre geçti). */
export const hatirlatilabilir = (d: Duyuru) =>
  !d.yayin &&
  (d.okuyan ?? 0) < (d.hedef_sayisi ?? 0) &&
  !(d.hatirlatildi && Date.now() - Date.parse(d.hatirlatildi) < DUYURU_HATIRLATMA_SAAT * 3_600_000);
/** Son hatırlatma ve bir sonrakinin ne zaman gönderilebileceği. */
export const hatirlatmaYazi = (d: Duyuru) => {
  if (!d.hatirlatildi) return '';
  const simdi = new Date();
  const son = new Date(d.hatirlatildi);
  const sonraki = new Date(son.getTime() + DUYURU_HATIRLATMA_SAAT * 3_600_000);
  return `Hatırlatıldı: ${zamanEtiketi(son, simdi)}.${sonraki > simdi ? ` Yeniden hatırlatma: ${zamanEtiketi(sonraki, simdi)} sonrasında.` : ''}`;
};

/** Küçük bilgi çipi: ek sayısı, kalan gün, anket... */
export function Cip({ ikon, tur, children }: { ikon?: IkonAdi; tur?: 'uyari' | 'zamanli' | 'onemli'; children: ReactNode }) {
  return (
    <span className={`duyuru-cip ${tur ?? ''}`}>
      {ikon && <Ikon ad={ikon} boyut={13} />}
      {children}
    </span>
  );
}

/** Listedeki çipler: zamanlandı, anket, ekler, onay bekliyor, kalan gün. */
function DuyuruCipleri({ d }: { d: Duyuru }) {
  const kalan = kalanGun(d);
  return (
    <span className="duyuru-ciplar">
      {d.yayin && (
        <Cip ikon="saat" tur="zamanli">
          {`Zamanlandı: ${zamanEtiketi(new Date(d.yayin), new Date())}`}
        </Cip>
      )}
      {d.anket && <Cip ikon="anket">Anket</Cip>}
      {d.dosyalar.length > 0 && <Cip ikon="atac">{`${d.dosyalar.length} ek`}</Cip>}
      {d.onay && !d.benim && !d.okundu && (
        <Cip ikon="onay" tur="uyari">
          Okudum onayı bekleniyor
        </Cip>
      )}
      {!d.yayin && (
        <Cip ikon="saat" tur={kalan <= 1 ? 'uyari' : undefined}>
          {kalanYazi(kalan)}
        </Cip>
      )}
    </span>
  );
}

/**
 * Gelen duyurunun liste satırı: yazan, ünvanı ve vakfı, başlık, bir iki satırlık önizleme, çipler. Okunmamışta nokta
 * durur, okunmuş satır soluk yazılır. Basınca duyuru açılır.
 */
export function DuyuruSatiri({ d, ac }: { d: Duyuru; ac: () => void }) {
  const { baslik, govde } = baslikAyir(d.metin);
  const ozet = duzMetin(govde);
  return (
    <button type="button" className={`duyuru-satir ${d.okundu ? 'okundu' : 'yeni'} ${d.sabit ? 'sabit' : ''}`} onClick={ac}>
      <Avatar kisi={d.yazan} boyut={40} />
      <span className="duyuru-satir-orta">
        <span className="duyuru-satir-ust">
          {d.sabit && <Ikon ad="raptiye" boyut={14} />}
          <span className="duyuru-satir-ad">{d.benim ? 'Siz' : tamAd(d.yazan)}</span>
          {d.onemli && <span className="duyuru-onemli">Önemli</span>}
          <span className="satir-zaman">{zamanKisa(d.zaman)}</span>
          {!d.okundu && <span className="okunmadi-nokta" title="Okunmadı" />}
        </span>
        <span className="satir-bilgi">{`${d.yazan.unvan} · ${sydv(d.yazan.vakif)}`}</span>
        {baslik && <span className="duyuru-satir-baslik">{baslik}</span>}
        {ozet && <span className={`duyuru-satir-ozet ${baslik ? '' : 'uzun'}`}>{ozet}</span>}
        <DuyuruCipleri d={d} />
      </span>
    </button>
  );
}

/**
 * Duyurunun tamamı (açılınca ve yazarken önizlemede): yazan, zaman, kime, son gün, başlık, metin, ekler, anket.
 * `govde` verilirse başlık ve metnin yerine çizilir (düzenleme).
 */
export function DuyuruIcerik({
  d,
  dosyaKaydet,
  oyla,
  govde,
}: {
  d: Duyuru;
  dosyaKaydet: (f: Duyuru['dosyalar'][number]) => void;
  oyla: (secenekler: number[]) => void;
  govde?: ReactNode;
}) {
  const { baslik, govde: metin } = baslikAyir(d.metin);
  const kalan = kalanGun(d);
  return (
    <article className="duyuru-icerik">
      <div className="duyuru-yazan">
        <Avatar kisi={d.yazan} boyut={44} />
        <span className="satir-orta">
          <span className="satir-ad">{d.benim ? `${tamAd(d.yazan)} (siz)` : tamAd(d.yazan)}</span>
          <span className="satir-bilgi">{`${d.yazan.unvan} · ${sydv(d.yazan.vakif)}`}</span>
        </span>
      </div>
      <div className="duyuru-ciplar">
        {d.onemli && <Cip tur="onemli">Önemli</Cip>}
        {d.yayin ? (
          <Cip ikon="saat" tur="zamanli">{`Zamanlandı: ${zamanEtiketi(new Date(d.yayin), new Date())}`}</Cip>
        ) : (
          <Cip ikon="saat">{zamanEtiketi(new Date(d.zaman), new Date())}</Cip>
        )}
        <Cip ikon="kisiler">{`Kime: ${kimeYazi(d)}`}</Cip>
        <Cip ikon="bayrak" tur={!d.yayin && kalan <= 1 ? 'uyari' : undefined}>
          {`Son gün: ${gunYaz(duyuruSonGunu(d.bitis))}`}
        </Cip>
        {d.sabit && <Cip ikon="raptiye">Sabit</Cip>}
      </div>
      {govde ?? (
        <>
          {baslik && <h2 className="duyuru-baslik">{baslik}</h2>}
          {metin && <BicimliMetin metin={metin} />}
        </>
      )}
      {d.duzenlendi && <span className="satir-bilgi">{`Düzenlendi: ${zamanKisa(d.duzenlendi)}`}</span>}

      {d.dosyalar.length > 0 && (
        <div className="duyuru-ekler">
          {d.dosyalar.map((f) => (
            <button key={f.id} type="button" className="duyuru-dosya" title="Kaydet" onClick={() => dosyaKaydet(f)}>
              <span className="duyuru-dosya-tur">
                <Ikon ad="belge" boyut={18} />
              </span>
              <span className="satir-orta">
                <span className="duyuru-dosya-ad">{f.ad}</span>
                <span className="satir-bilgi">{boyutYaz(f.boyut)}</span>
              </span>
              <Ikon ad="indir" boyut={17} />
            </button>
          ))}
        </div>
      )}

      {d.anket && <Anket d={d} oyla={oyla} />}
      {d.onay && !d.benim && d.okundu && (
        <span className="duyuru-onaylandi">
          <Ikon ad="onay" boyut={15} />
          Okudum olarak işaretlediniz
        </span>
      )}
    </article>
  );
}

/** Duyuru metnini sade biçimiyle çizer: kalın, listeler ve tarayıcıda açılan bağlantılar. HTML'e çevrilmez. */
function BicimliMetin({ metin }: { metin: string }) {
  const parca = (p: Parca, i: number) => {
    const ic = p.bag ? <AdresBaglantisi adres={p.m} /> : p.m;
    return p.kalin ? <b key={i}>{ic}</b> : <span key={i}>{ic}</span>;
  };
  return (
    <div className="duyuru-metin">
      {bicimle(metin).map((b, i) =>
        b.t === 'p' ? (
          <p key={i}>
            {b.satirlar.map((s, j) => (
              <span key={j}>
                {s.map(parca)}
                {j < b.satirlar.length - 1 && '\n'}
              </span>
            ))}
          </p>
        ) : (
          createElement(
            b.t,
            { key: i },
            b.maddeler.map((m, j) => <li key={j}>{m.map(parca)}</li>),
          )
        ),
      )}
    </div>
  );
}

/**
 * Metin kutusu ve biçim düğmeleri: kalın (Ctrl+B) ve madde listesi. Yeni duyuruda ve düzenlemede ortak. `uzunluk`:
 * saklanacak metnin (başlıkla birlikte) uzunluğu; sayaç onu gösterir.
 */
export function MetinAlani({
  deger,
  setDeger,
  yerTutucu,
  satir = 3,
  uzunluk,
  id,
}: {
  deger: string;
  setDeger: (m: string) => void;
  yerTutucu: string;
  satir?: number;
  uzunluk: number;
  id?: string;
}) {
  const alan = useRef<HTMLTextAreaElement>(null);
  const uygula = (f: typeof kalinYap) => {
    const a = alan.current;
    if (!a) return;
    const y = f(deger, a.selectionStart, a.selectionEnd);
    if (y.metin.length > DUYURU_UST) return;
    setDeger(y.metin);
    requestAnimationFrame(() => {
      a.focus();
      a.setSelectionRange(y.bas, y.son);
    });
  };
  return (
    <div className="duyuru-yazi-alani">
      <div className="bicim-cubuk">
        <button type="button" className="bicim-dugme" title="Kalın (Ctrl+B)" aria-label="Kalın" onClick={() => uygula(kalinYap)}>
          <b>K</b>
        </button>
        <button type="button" className="bicim-dugme" title="Seçili satırları maddeye çevir" onClick={() => uygula(listeYap)}>
          • Liste
        </button>
        <span className="alt-yazi">Bağlantılar kendiliğinden tanınır</span>
      </div>
      <textarea
        ref={alan}
        id={id}
        rows={satir}
        maxLength={DUYURU_UST}
        placeholder={yerTutucu}
        value={deger}
        onChange={(e) => setDeger(e.target.value)}
        onKeyDown={(e) => {
          if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'b') {
            e.preventDefault();
            uygula(kalinYap);
          }
        }}
      />
      <span className={`metin-sayac ${uzunluk > DUYURU_UST ? 'asti' : ''}`}>{`${sayiYaz(uzunluk)} / ${sayiYaz(DUYURU_UST)}`}</span>
    </div>
  );
}

/**
 * Anket: seçeneğe basınca oy verilir ya da geri alınır; sonuçlar oy verince (yazana her zaman) görünür. `salt`: yalnızca
 * sonuçlar (okuma durumunda).
 */
export function Anket({ d, oyla, salt }: { d: Duyuru; oyla: (secenekler: number[]) => void; salt?: boolean }) {
  const a = d.anket!;
  const enCok = Math.max(1, ...a.secenekler.map((s) => s.oy ?? 0));
  const sec = (id: number) => oyla(a.oyum.includes(id) ? a.oyum.filter((x) => x !== id) : a.coklu ? [...a.oyum, id] : [id]);
  return (
    <div className="anket" role="group" aria-label="Anket">
      {a.secenekler.map((s) => (
        <button
          key={s.id}
          type="button"
          className="anket-secenek"
          disabled={salt || d.benim}
          aria-pressed={a.oyum.includes(s.id)}
          onClick={() => sec(s.id)}
        >
          {s.oy !== null && <span className="anket-cubuk" style={{ width: `${(s.oy / enCok) * 100}%` }} />}
          <span className="anket-metin">{s.metin}</span>
          {s.oy !== null && <span className="anket-oy">{s.oy}</span>}
        </button>
      ))}
      <span className="alt-yazi">
        {[a.katilan !== null ? `${a.katilan} kişi oy verdi` : a.coklu ? 'Birden çok seçebilirsiniz' : 'Bir seçenek seçin', 'oylar gizlidir'].join(
          ' · ',
        )}
      </span>
    </div>
  );
}

/** Süre seçimi: hazır süreler ya da takvimden son gün; altında son günün tarihi yazar. `baz`: yayın günü. */
export function SureSecici({ sure, setSure, baz }: { sure: Sure; setSure: (s: Sure) => void; baz: Date }) {
  const gun = sureGunu(sure, baz);
  return (
    <div className="sure-secici">
      <div className="duyuru-kime" role="radiogroup" aria-label="Süre">
        {SURELER.map(([g, ad]) => (
          <button
            key={g}
            type="button"
            role="radio"
            className="kime-cip"
            aria-checked={'gun' in sure && sure.gun === g}
            onClick={() => setSure({ gun: g })}
          >
            {ad}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          className="kime-cip"
          aria-checked={'tarih' in sure}
          onClick={() =>
            'gun' in sure &&
            setSure({
              tarih: tarihGirdisi(gunSonra(baz, gun ?? DUYURU_VARSAYILAN_GUN)),
            })
          }
        >
          Tarih seç…
        </button>
      </div>
      {'tarih' in sure && (
        <input
          type="date"
          className="girdi"
          aria-label="Son gün"
          value={sure.tarih}
          min={tarihGirdisi(gunSonra(baz, 1))}
          max={tarihGirdisi(gunSonra(baz, DUYURU_EN_UZUN_GUN))}
          onChange={(e) => setSure({ tarih: e.target.value })}
        />
      )}
      <span className="sure-son">
        {gun === null
          ? 'Bir yıl içinden bir gün seçin.'
          : `Son gün: ${gunYaz(gunSonra(baz, gun))}. O gün bitince duyuru ekleri ve anketiyle silinir.`}
      </span>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { COKLU_SOHBET_GUN, GRUP_AD_UST, GRUP_UYE_UST, grupSohbeti, type GrupAyrinti, type GrupUyesi, type ListeKisi } from '@sydv/shared';
import type { UyeDurumlari } from '../../ortak';
import { api, sohbetApi, hataMetni } from './api';
import { konusuzSohbetAdi } from './bicim';
import { Ikon } from './Ikon';
import { Avatar, AvatarRozeti, Onay, Pencerecik, vakifSatiri, HataKutusu, tamAd, useGonderim } from './ortak';

export function GrupAvatar({
  boyut = 44,
  coklu = false,
  okunmamis,
  sessiz,
}: {
  boyut?: number;
  coklu?: boolean;
  /** Liste satırında: okunmamış mesaj sayısı simgenin sol üstünde. */
  okunmamis?: number | undefined;
  sessiz?: boolean | undefined;
}) {
  return (
    <span className="avatar" style={{ width: boyut, height: boyut }}>
      <span className={`avatar-yuz grup-yuz ${coklu ? 'coklu' : ''}`}>
        <Ikon ad={coklu ? 'mesaj' : 'kisiler'} boyut={Math.round(boyut * 0.5)} />
      </span>
      <AvatarRozeti sayi={okunmamis} sessiz={sessiz} />
    </span>
  );
}

/** Ad ya da vakıf yazarak kişi bulur; `haric` kimlikleri (zaten seçilenler, üyeler) listelenmez. `odak`: açılınca imleç arama kutusunda durur. */
export function KisiSec({
  haric,
  oneri,
  sec,
  odak = false,
}: {
  haric: Set<number>;
  oneri: ListeKisi[];
  sec: (k: ListeKisi) => void;
  odak?: boolean;
}) {
  const [q, setQ] = useState('');
  const [bulunan, setBulunan] = useState<ListeKisi[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setBulunan(null);
    let guncel = true;
    const z = setTimeout(
      () =>
        void sohbetApi
          .ara(q)
          .then((s) => guncel && setBulunan(s.kisiler))
          .catch(() => {}),
      250,
    );
    return () => {
      guncel = false;
      clearTimeout(z);
    };
  }, [q]);
  const liste = (bulunan ?? oneri).filter((k) => !haric.has(k.id) && !k.engelli).slice(0, 30);
  return (
    <>
      <label className="arama-alani cerceveli">
        <Ikon ad="ara" />
        <span className="gizli-etiket">Kişi ara</span>
        <input placeholder="Ad, ünvan ya da vakıf yazın" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={odak} />
      </label>
      <div className="grup-kisi-liste">
        {liste.map((k) => (
          <button key={k.id} className="satir tiklanir" onClick={() => (setQ(''), sec(k))}>
            <Avatar kisi={k} boyut={34} />
            <div className="satir-orta">
              <span className="satir-ad">{tamAd(k)}</span>
              <span className="satir-bilgi">{`${k.unvan} · ${vakifSatiri(k)}`}</span>
            </div>
            <Ikon ad="arti" boyut={16} />
          </button>
        ))}
        {liste.length === 0 && (
          <p className="not">
            {!bulunan
              ? 'Eklemek istediğiniz kişinin adını yazın.'
              : bulunan.some((k) => haric.has(k.id))
                ? 'Aradığınız kişi zaten ekli.'
                : 'Bu adla kimse bulunamadı.'}
          </p>
        )}
      </div>
    </>
  );
}

/** Seçilen kişiler; adına basılan seçimden çıkar. */
function Secilenler({ secilen, setSecilen, kilitli = false }: { secilen: ListeKisi[]; setSecilen: (l: ListeKisi[]) => void; kilitli?: boolean }) {
  if (secilen.length === 0) return null;
  return (
    <div className="grup-secilen">
      {secilen.map((k) => (
        <button key={k.id} className="etiket" title="Çıkar" disabled={kilitli} onClick={() => setSecilen(secilen.filter((x) => x.id !== k.id))}>
          {tamAd(k)} <Ikon ad="kapat" boyut={11} />
        </button>
      ))}
    </div>
  );
}

/**
 * Vakıf ekranında bir ünvanın başlığındaki "Hepsine yaz": o ünvandaki kişilerle (kendisi ve engelliler hariç)
 * tek seferlik çoklu sohbet açar. Adı kendiliğinden konur, yöneticisi yoktur; penceresini kapatan çıkar.
 */
export function HepsineYaz({ vakif, unvan, kisiler, benId }: { vakif: string; unvan: string; kisiler: ListeKisi[]; benId: number }) {
  const [sor, setSor] = useState(false);
  const kapat = useCallback(() => setSor(false), []);
  const alicilar = kisiler.filter((k) => k.id !== benId && !k.engelli);
  if (alicilar.length < 2) return null;
  const secilen = alicilar.slice(0, GRUP_UYE_UST - 1);
  const ad = `${vakif} · ${unvan}`.slice(0, GRUP_AD_UST);
  const ac = async () => {
    const g = await api.grupOlustur(
      ad,
      secilen.map((k) => k.id),
      true,
    );
    await api.sohbetAc(grupSohbeti(g.id));
  };
  return (
    <>
      <button className="dugme ikincil kucuk" title={`${unvan} ünvanındaki herkesle çoklu sohbet açar`} onClick={() => setSor(true)}>
        <Ikon ad="mesaj" boyut={14} /> Hepsine yaz
      </button>
      {sor && (
        <Onay
          ikon="mesaj"
          baslik="Çoklu sohbet açılsın mı?"
          onayMetni="Sohbeti aç"
          onayla={ac}
          kapat={kapat}
          not={`Herkes birbirinin yazdığını görür. Pencereyi kapatan sohbetten çıkar.${
            alicilar.length > secilen.length ? ` Bir sohbette en çok ${GRUP_UYE_UST} kişi olabildiği için ilk ${secilen.length} kişi eklenir.` : ''
          }`}
        >
          <b>{ad}</b>: {secilen.map(tamAd).join(', ')}
        </Onay>
      )}
    </>
  );
}

/**
 * Kişisel sohbetin "Kişi ekle" düğmesi: karşıdaki kişi ve seçilenlerle çoklu sohbet açar. Kişisel sohbet olduğu
 * gibi kalır; eklenenler oradaki yazışmayı görmez. Konu yazılmazsa ad, sohbetin açıldığı tarih ve saattir.
 */
export function CokluSohbetAc({ benId, kisi, oneri, kapat }: { benId: number; kisi: ListeKisi; oneri: ListeKisi[]; kapat: () => void }) {
  const [konu, setKonu] = useState('');
  const [secilen, setSecilen] = useState<ListeKisi[]>([]);
  const { bekle, hata, gonder } = useGonderim(kapat);
  // Ben ve karşıdaki kişi de üyedir.
  const dolu = secilen.length >= GRUP_UYE_UST - 2;

  const ac = () =>
    gonder(async () => {
      const g = await sohbetApi.grupOlustur(konu.trim() || konusuzSohbetAdi(new Date()), [kisi.id, ...secilen.map((k) => k.id)], true);
      await sohbetApi.sohbetAc(grupSohbeti(g.id));
    });

  return (
    <Pencerecik baslik="Kişi ekle" kapat={kapat}>
      <label className="alan">
        Konu (isteğe bağlı)
        <input className="girdi" value={konu} maxLength={GRUP_AD_UST} placeholder="Örn. Yakacak yardımı listesi" onChange={(e) => setKonu(e.target.value)} />
      </label>
      <Secilenler secilen={secilen} setSecilen={setSecilen} />
      {dolu ? (
        <p className="not">Bir sohbette en çok {GRUP_UYE_UST} kişi olabilir.</p>
      ) : (
        <KisiSec odak haric={new Set([benId, kisi.id, ...secilen.map((k) => k.id)])} oneri={oneri} sec={(k) => setSecilen([...secilen, k])} />
      )}
      {hata && <HataKutusu metin={hata} />}
      <p className="not">
        Seçtiklerinizle ve {kisi.ad} ile yeni bir çoklu sohbet açılır. Buradaki yazışmayı görmezler. Pencereyi kapatan çoklu sohbetten çıkar.
      </p>
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Vazgeç
        </button>
        <button className="dugme" disabled={bekle || secilen.length === 0} onClick={() => void ac()}>
          Sohbeti aç
        </button>
      </div>
    </Pencerecik>
  );
}

/** Ana penceredeki "Yeni grup kur": ad ve üyeler seçilir; kuran kişi grubun yöneticisi olur. */
export function YeniGrup({ benId, oneri, kapat }: { benId: number; oneri: ListeKisi[]; kapat: () => void }) {
  const [ad, setAd] = useState('');
  const [secilen, setSecilen] = useState<ListeKisi[]>([]);
  const { bekle, hata, gonder } = useGonderim(kapat);
  const dolu = secilen.length >= GRUP_UYE_UST - 1;

  const kur = () =>
    gonder(async () => {
      const g = await api.grupOlustur(
        ad,
        secilen.map((k) => k.id),
      );
      await api.sohbetAc(grupSohbeti(g.id));
    });

  return (
    <Pencerecik baslik="Yeni grup" kapat={kapat}>
      <label className="alan">
        Grup adı
        <input className="girdi" value={ad} maxLength={60} placeholder="Örn. İl müdürleri" onChange={(e) => setAd(e.target.value)} autoFocus />
      </label>
      <Secilenler secilen={secilen} setSecilen={setSecilen} />
      {dolu ? (
        <p className="not">Bir grupta en çok {GRUP_UYE_UST} kişi olabilir.</p>
      ) : (
        <KisiSec haric={new Set([benId, ...secilen.map((k) => k.id)])} oneri={oneri} sec={(k) => setSecilen([...secilen, k])} />
      )}
      {hata && <HataKutusu metin={hata} />}
      <p className="not">Grup mesajları da uçtan uca şifrelidir. Sonradan eklenen üyeler eski mesajları göremez.</p>
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Vazgeç
        </button>
        <button className="dugme" disabled={bekle || !ad.trim() || secilen.length === 0} onClick={() => void kur()}>
          Grubu kur
        </button>
      </div>
    </Pencerecik>
  );
}

/**
 * Var olan gruba ya da çoklu sohbete kişi ekleme: önce seçilir, düğmeye basılınca eklenir. Listede bir ada basmak tek
 * başına kimseyi eklemez; çoklu sohbete eklenen kişi geri çıkarılamaz.
 */
function UyeEkle({ grup, kapat }: { grup: GrupAyrinti; kapat: () => void }) {
  const [secilen, setSecilen] = useState<ListeKisi[]>([]);
  const { bekle, hata, gonder } = useGonderim(kapat);
  const ekle = () =>
    gonder(async () => {
      for (const k of secilen) {
        await sohbetApi.grupUyeEkle(grup.id, k.id);
        // Eklenen seçimden düşer: biri eklenemezse yeniden deneme yalnızca kalanları ekler.
        setSecilen((l) => l.filter((x) => x.id !== k.id));
      }
    });
  return (
    <Pencerecik baslik={grup.coklu ? 'Kişi ekle' : 'Üye ekle'} kapat={kapat}>
      <Secilenler secilen={secilen} setSecilen={setSecilen} kilitli={bekle} />
      {grup.uye_sayisi + secilen.length >= GRUP_UYE_UST ? (
        <p className="not">Bir {grup.coklu ? 'sohbette' : 'grupta'} en çok {GRUP_UYE_UST} kişi olabilir.</p>
      ) : (
        <KisiSec
          odak
          haric={new Set([...grup.uyeler, ...secilen].map((k) => k.id))}
          oneri={[]}
          sec={(k) => !bekle && setSecilen([...secilen, k])}
        />
      )}
      {hata && <HataKutusu metin={hata} />}
      <p className="not">Eklenen kişi önceki mesajları göremez.{grup.coklu && ' Çoklu sohbetten geri çıkarılamaz.'}</p>
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Vazgeç
        </button>
        <button className="dugme" disabled={bekle || secilen.length === 0} onClick={() => void ekle()}>
          {secilen.length > 0 ? `${secilen.length} kişiyi ekle` : 'Ekle'}
        </button>
      </div>
    </Pencerecik>
  );
}

/**
 * Grup penceresindeki üye listesi. Serbest grupta yönetici üye ekler, çıkarır, adı değiştirir; herkes
 * ayrılabilir. Çoklu sohbette her üye kişi ekler, kimse çıkarılamaz. Vakıf ve il grubunun üyeleri görevlerine
 * göre belirlenir, burada değiştirilemez. `ekleAcik`: pencere kişi seçici açık gelir (üst şeritteki "Kişi ekle").
 */
export function GrupUyeleri({ grup, benId, ekleAcik = false, kapat }: { grup: GrupAyrinti; benId: number; ekleAcik?: boolean; kapat: () => void }) {
  const [hata, setHata] = useState('');
  const [ad, setAd] = useState(grup.ad);
  const [ekle, setEkle] = useState(ekleAcik);
  const yonetir = grup.yonetici && !grup.vakif;
  const ekleyebilir = yonetir || grup.coklu;
  const dolu = grup.uye_sayisi >= GRUP_UYE_UST;
  const calistir = (p: Promise<unknown>) => {
    setHata('');
    return p.catch((e) => setHata(hataMetni(e)));
  };
  // Üst şeritteki "Kişi ekle" ile açılan pencere iş bitince kapanır; üye listesinden açılan listeye döner.
  if (ekleyebilir && ekle && !dolu) return <UyeEkle grup={grup} kapat={ekleAcik ? kapat : () => setEkle(false)} />;
  return (
    <Pencerecik baslik={grup.vakif ? grup.ad : grup.coklu ? 'Çoklu sohbet' : 'Grup bilgisi'} kapat={kapat}>
      {yonetir && (
        <label className="alan">
          Grup adı
          <div className="grup-ad-satiri">
            <input className="girdi" value={ad} maxLength={60} onChange={(e) => setAd(e.target.value)} />
            <button
              className="dugme kucuk"
              disabled={!ad.trim() || ad.trim() === grup.ad}
              onClick={() => void calistir(sohbetApi.grupAdDegistir(grup.id, ad))}
            >
              Kaydet
            </button>
          </div>
        </label>
      )}
      <p className="not">
        {grup.mudurler
          ? `${grup.uye_sayisi} üye. İl grubunun üyeleri ildeki vakıfların Köprü’deki müdürleridir. Müdür olan kendiliğinden eklenir, müdürlüğü biten çıkar.`
          : grup.vakif
            ? 'Vakıf grubunun üyeleri vakfın Köprü’deki personelidir; vakfa katılan kendiliğinden eklenir.'
            : grup.coklu
              ? `${grup.uye_sayisi} üye. Çoklu sohbetin yöneticisi yoktur; herkes kişi ekleyebilir, kimse çıkarılamaz. Pencereyi kapatan sohbetten çıkar. ${COKLU_SOHBET_GUN} gün yazılmazsa sohbet kapanır.`
              : `${grup.uye_sayisi} üye. ${yonetir ? 'Yönetici olarak üye ekleyip çıkarabilirsiniz.' : 'Üyeleri grubun yöneticisi ekler ve çıkarır.'}`}
      </p>
      <div className="grup-kisi-liste uzun">
        {grup.uyeler.map((k) => (
          <div key={k.id} className="satir">
            <Avatar kisi={k} durum={k.id === benId ? undefined : k.durum} boyut={34} vurgu={k.id === benId} />
            <div className="satir-orta">
              <span className="satir-ad">
                {tamAd(k)} {k.id === benId && <small>(siz)</small>}
              </span>
              <span className="satir-bilgi">{grup.vakif && !grup.mudurler ? k.unvan : `${k.unvan} · ${vakifSatiri(k)}`}</span>
            </div>
            {k.yonetici && <span className="etiket">Yönetici</span>}
            {yonetir && k.id !== benId && (
              <button
                className="ikon-dugme kucuk"
                aria-label={`${tamAd(k)} gruptan çıkar`}
                title="Gruptan çıkar"
                onClick={() => void calistir(sohbetApi.grupUyeCikar(grup.id, k.id))}
              >
                <Ikon ad="kapat" boyut={15} />
              </button>
            )}
          </div>
        ))}
      </div>
      {ekleyebilir && (
        <button className="dugme ikincil kucuk" disabled={dolu} onClick={() => setEkle(true)}>
          <Ikon ad="arti" boyut={15} /> {grup.coklu ? 'Kişi ekle' : 'Üye ekle'}
        </button>
      )}
      {hata && <HataKutusu metin={hata} />}
      <div className="dugmeler">
        {!grup.vakif && (
          <button className="dugme tehlike" onClick={() => void calistir(sohbetApi.grupUyeCikar(grup.id, benId).then(kapat))}>
            {grup.coklu ? 'Sohbetten çık' : 'Gruptan ayrıl'}
          </button>
        )}
        <button className="dugme ikincil" onClick={kapat}>
          Kapat
        </button>
      </div>
    </Pencerecik>
  );
}

/**
 * Çoklu sohbetin penceresi kapatılmak istenince sorar: kapatan sohbetten çıkar. Sohbetten ayrı durur, çünkü sohbet daha
 * yüklenmemişken de sorulmalıdır (ana süreç yanıt gelene dek pencereyi kapatmaz). Onaylanınca pencereyi ana süreç kapatır.
 */
export function CokluKapatOnayi({ sohbetId }: { sohbetId: number }) {
  const [sor, setSor] = useState(false);
  const kapat = useCallback(() => setSor(false), []);
  useEffect(() => sohbetApi.olay((o) => o.t === 'sohbet_kapat_sor' && setSor(true)), []);
  if (!sor) return null;
  return (
    <Onay
      ikon="cikis"
      tehlike
      baslik="Sohbetten çıkılsın mı?"
      not="Sohbette kalmak için pencereyi kapatmayın, küçültün."
      onayMetni="Sohbetten çık"
      onayla={() => sohbetApi.cokluSohbettenCik(sohbetId)}
      kapat={kapat}
    >
      Pencereyi kapatınca bu sohbetten çıkarsınız ve yeni mesajları almazsınız. Yazışma bu bilgisayarda okunur kalır. Geri dönmek için
      sohbettekilerden birinin sizi yeniden eklemesi gerekir.
    </Onay>
  );
}

/** Gruba gönderdiğim bir mesaj kime ulaştı, kim okudu. */
export function MesajBilgisi({ uyeler, durumlar, kapat }: { uyeler: GrupUyesi[]; durumlar: UyeDurumlari; kapat: () => void }) {
  const bolumler = [
    { ad: 'Okuyanlar', kisiler: uyeler.filter((u) => durumlar[u.id] === 'okundu') },
    { ad: 'Ulaşan, henüz okumayanlar', kisiler: uyeler.filter((u) => durumlar[u.id] === 'teslim') },
    { ad: 'Henüz ulaşmayanlar', kisiler: uyeler.filter((u) => !durumlar[u.id]) },
  ];
  return (
    <Pencerecik baslik="Mesaj bilgisi" kapat={kapat}>
      <div className="grup-kisi-liste uzun">
        {bolumler.map(
          (b) =>
            b.kisiler.length > 0 && (
              <div key={b.ad}>
                <div className="mesaj-bilgi-baslik">{`${b.ad} · ${b.kisiler.length}`}</div>
                {b.kisiler.map((k) => (
                  <div key={k.id} className="satir">
                    <Avatar kisi={k} boyut={34} />
                    <div className="satir-orta">
                      <span className="satir-ad">{tamAd(k)}</span>
                      <span className="satir-bilgi">{k.unvan}</span>
                    </div>
                  </div>
                ))}
              </div>
            ),
        )}
      </div>
      <p className="not">Bilgisayarı kapalı olan üyelere mesaj, programı açtıklarında ulaşır.</p>
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Kapat
        </button>
      </div>
    </Pencerecik>
  );
}

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { DOSYA_UST_SINIR, DUZENLEME_SURESI_MS, grupMu, SILME_SURESI_MS, sohbetGrubu, type GrupAyrinti, type ListeKisi } from '@sydv/shared';
import { ALICI_BEKLEME_GUN, DOSYA_ADET_UST, ilkOkunmamis, type GecmisKayit, type KisiListesi, type Yukleme } from '../../ortak';
import { sohbetApi as api, hataMetni } from './api';
import { gunAnahtari, gunEtiketi, katla, saatYaz } from './bicim';
import { Ikon } from './Ikon';
import { CokluSohbetAc, GrupAvatar, GrupUyeleri, MesajBilgisi } from './Grup';
import { IletPenceresi, type IletHedefi } from './Ilet';
import { onizlemeUret } from './onizleme';
import { Avatar, BaglamMenusu, boyutYaz, Onay, useDakika, useTaslak, tamAd } from './ortak';
import {
  AramaCubugu,
  BekleyenDosyalar,
  DosyaKarti,
  DurumNotu,
  EMOJILER,
  ESKI_UYE,
  IfadeRozet,
  IfadeSecici,
  Isaret,
  KisiKarti,
  MesajMetni,
  SohbetUstu,
  Yazan,
  Yazma,
  YuklemeBalonu,
  type Adli,
  type Bekleyen,
} from './SohbetParcalari';

const saat = (z: string) => saatYaz(new Date(z));

const ozetMetni = (m: GecmisKayit) => (m.dosya ? `📎 ${m.dosya.ad}` : (m.metin ?? ''));

/** Kendi metin mesajım, gönderildikten sonraki 15 dakika içinde düzenlenebilir. */
const duzenlenebilir = (m: GecmisKayit) =>
  m.yon === 'giden' && !m.silindi && m.metin !== undefined && Date.now() - Date.parse(m.zaman) <= DUZENLEME_SURESI_MS;

/** Kendi mesajım, gönderildikten sonraki 24 saat içinde herkesten silinebilir; gönderilemeyen mesaj kimseye ulaşmamıştır. */
const herkestenSilinebilir = (m: GecmisKayit) =>
  m.yon === 'giden' && !m.silindi && m.durum !== 'hata' && Date.now() - Date.parse(m.zaman) <= SILME_SURESI_MS;

/** Kişisel sohbette `sohbetId` karşıdaki kişinin kimliğidir; grup sohbetinde grubun kimliğinin eksilisi. */
/** `tazele`: Köprü kilidi her açıldığında artar; kilitliyken kaçırılan değişiklikler yeniden okunur (yazılan taslak durur). */
export function Sohbet({ sohbetId, tazele = 0 }: { sohbetId: number; tazele?: number }) {
  const grupta = grupMu(sohbetId);
  /** Yalnızca grup sohbetinde anlamlı. */
  const grupId = sohbetGrubu(sohbetId);
  const [kisi, setKisi] = useState<ListeKisi | null>(null);
  const [grup, setGrup] = useState<GrupAyrinti | null>(null);
  /** Gruptan çıkarıldım ya da ayrıldım: geçmiş okunur, yazılamaz. */
  const [uyeDegil, setUyeDegil] = useState(false);
  const [uyelerAcik, setUyelerAcik] = useState(false);
  /** Üst şeritteki "Kişi ekle": kişisel sohbette çoklu sohbet açma penceresi, çoklu sohbette kişi seçici açık üye penceresi. */
  const [ekleAcik, setEkleAcik] = useState(false);
  /** Mesajı ya da ifadesi duran ama artık üye olmayanlar (sohbetten çıkanlar): adları yine görünsün diye tek tek sorulur. */
  const [cikanlar, setCikanlar] = useState<ReadonlyMap<number, ListeKisi>>(new Map());
  const sorulanlar = useRef(new Set<number>());
  const [benId, setBenId] = useState(0);
  const [mesajlar, setMesajlar] = useState<GecmisKayit[]>([]);
  const [metin, setMetin] = useState('');
  const [yaziyor, setYaziyor] = useState(false);
  /** Grupta yazan üye. */
  const [yazan, setYazan] = useState<number | undefined>();
  const [bilgiMesaji, setBilgiMesaji] = useState<string | null>(null);
  const [hata, setHata] = useState('');
  const [numara, setNumara] = useState<string | null>(null);
  const [surukle, setSurukle] = useState(false);
  const [yanit, setYanit] = useState<GecmisKayit | null>(null);
  const [duzenlenen, setDuzenlenen] = useState<GecmisKayit | null>(null);
  /** Düzenlemeye geçmeden önce kutuda yazılı olan taslak; düzenleme bitince geri gelir. */
  const taslak = useRef('');
  const [ifadeSecici, setIfadeSecici] = useState<string | null>(null);
  const [ifadeGenis, setIfadeGenis] = useState(false);
  const [ifadeAsagi, setIfadeAsagi] = useState(false);
  const [ifadeKart, setIfadeKart] = useState<string | null>(null);
  const [emojiAcik, setEmojiAcik] = useState(false);
  const [vurgu, setVurgu] = useState<string | null>(null);
  /** Kişi listesi: sessize alma durumu ve iletme penceresi için. */
  const [liste, setListe] = useState<KisiListesi | null>(null);
  /** Mesajın "Diğer işlemler" menüsü (⋯ düğmesi ya da sağ tık). */
  const [menu, setMenu] = useState<{ m: GecmisKayit; x: number; y: number } | null>(null);
  const menuKapat = useCallback(() => setMenu(null), []);
  const [silinecek, setSilinecek] = useState<GecmisKayit | null>(null);
  const [iletilecek, setIletilecek] = useState<GecmisKayit | null>(null);
  /** Son iletmenin gittiği sohbetler: şeritte adları görünür, ada tıklayınca o sohbet açılır. */
  const [iletilen, setIletilen] = useState<IletHedefi[]>([]);
  const [aramaAcik, setAramaAcik] = useState(false);
  const [arama, setArama] = useState('');
  /** Seçili arama sonucunun sondan sırası (0: en yeni). */
  const [bulunanSira, setBulunanSira] = useState(0);
  const aramaAlani = useRef<HTMLInputElement>(null);
  const kutu = useRef<HTMLDivElement>(null);
  /** Mesaj kutusu en altta (ya da ona yakın) mı; ilk açılışta ve kendi gönderimimde alta inilir. */
  const altta = useRef(true);
  /** Kutunun son kaydırma konumu: kullanıcının yukarı kaydırması, içeriğin uzamasından bununla ayırt edilir. */
  const sonKonum = useRef(0);
  /**
   * Kutunun kaydırma konumunu işler: kullanıcı altta mı? Alttan ancak yukarı kaydırılarak ayrılınır: içerik uzadığı için
   * (yeni mesaj, yüklenen fotoğraf önizlemesi) altta açılan boşluk kullanıcıyı "yukarıda" saydırmaz.
   * Kaydırma olayı bir sonraki çizimde gelir. Ondan önce karar veren yerler (gelen mesaj, yerles) önce bunu çağırır:
   * yoksa az önce yukarı kaydırmış kullanıcı hâlâ "altta" sayılır; gelen mesaj sayılmaz, "yazıyor" onu alta çeker.
   */
  const konumuIsle = useCallback(() => {
    const k = kutu.current;
    if (!k) return;
    if (k.scrollHeight - k.scrollTop - k.clientHeight < 80) altta.current = true;
    else if (k.scrollTop < sonKonum.current) altta.current = false;
    sonKonum.current = k.scrollTop;
  }, []);
  /**
   * "Yeni mesajlar" çizgisinin üstünde durduğu mesaj: pencere açılırken okunmamış olanların ya da pencere arkadayken
   * gelenlerin ilki. Pencereden çıkılınca ve mesaj gönderilince kalkar.
   */
  const [cizgi, setCizgi] = useState<string | null>(null);
  /** Çizgi pencere açılırken kondu: mesaj kutusu ona kaydırılır (fotoğraf önizlemeleri yüklenene dek, bkz. yerles). */
  const cizgiyeGit = useRef(false);
  /** Kullanıcı yukarıda eski mesajları okurken gelen mesajların sayısı ("2 yeni mesaj" düğmesi). */
  const [asagida, setAsagida] = useState(0);
  /** Eklenen dosyalar: yazma alanının üstünde bekler, Gönder'e basılınca (yazılan açıklamayla) gider. */
  const [bekleyen, setBekleyen] = useState<Bekleyen[]>([]);
  /** Gönderilmeyi bekleyen ve yüklenen dosyalar (sıra ana süreçtedir). */
  const [yuklemeler, setYuklemeler] = useState<Yukleme[]>([]);
  /** Gönderime verilen fotoğrafların küçük önizlemeleri (yükleme kimliği → base64): yüklenirken balonda görünür. */
  const kucukler = useRef(new Map<string, string>());
  /** Grup mesajında adına tıklanan üyenin kartı. */
  const [kart, setKart] = useState<{ id: number; x: number; y: number } | null>(null);
  const kartKapat = useCallback(() => setKart(null), []);
  /** Kendi vakfım: grupta başka vakıftan yazanın vakfı da gösterilir. */
  const [benVakif, setBenVakif] = useState(0);
  const dosyaSecici = useRef<HTMLInputElement>(null);
  const alan = useRef<HTMLTextAreaElement>(null);
  const sonYaziyor = useRef(0);
  /** Güncel taslak; ezberlenmiş mesaj listesindeki işleyiciler eski bir kopyayı görmesin diye. */
  const metinRef = useRef(metin);
  metinRef.current = metin;
  /** Dakikada bir artar: "düzenlenebilir" süresi dolan mesajın düğmesi kendiliğinden kalkar. */
  const dakika = useDakika();

  useEffect(() => {
    /** Üyesi olmadığım grup: bu bilgisayarda duran yazışma, grubun son bilinen adıyla okunur. */
    const eskiYukle = () =>
      api.eskiGrup(grupId).then(
        (e) => e && (setGrup((g) => g ?? e), setUyeDegil(true)),
        () => {},
      );
    const grupYukle = () =>
      api.grup(grupId).then(
        (g) => {
          if (!g) return void (setUyeDegil(true), setUyelerAcik(false), setEkleAcik(false), eskiYukle());
          setGrup(g);
          setUyeDegil(false);
        },
        // Ağ ya da sunucu hatası üyeliğin bittiği anlamına gelmez: durum değişmez, bağlantı gelince yeniden sorulur.
        // Üyeliğin bittiği önceden biliniyorsa yazışma bağlantı olmadan da okunur.
        () => void eskiYukle(),
      );
    if (grupta) void grupYukle();
    else void api.kisi(sohbetId).then(setKisi);
    void api.ben().then((b) => (setBenId(b?.id ?? 0), setBenVakif(b?.vakif.id ?? 0)));
    void api.yuklemeler(sohbetId).then(setYuklemeler, () => {});
    // Liste "okundu"dan önce istenir: bu sohbetin okunmamış sayısı "Yeni mesajlar" çizgisinin yerini verir.
    const listeIstegi = api.kisiler();
    void listeIstegi.then(setListe, () => {});
    const okunmamisIstegi = listeIstegi.then(
      (l) => l.okunmamis[sohbetId] ?? 0,
      () => 0,
    );
    void Promise.all([api.gecmis(sohbetId), okunmamisIstegi]).then(([m, okunmamis]) => {
      const ilk = ilkOkunmamis(m, okunmamis);
      cizgiyeGit.current = !!ilk;
      setMesajlar(m);
      setCizgi(ilk);
    });
    const okundu = () => document.hasFocus() && void api.okundu(sohbetId);
    okundu();
    window.addEventListener('focus', okundu);
    // Pencereden çıkılınca çizgi kalkar: görülen mesajlar artık yeni değildir. Pencere arkadayken gelen ilk mesaj yeniden koyar.
    const cizgiyiKaldir = () => setCizgi(null);
    window.addEventListener('blur', cizgiyiKaldir);
    let yaziyorZaman: ReturnType<typeof setTimeout>;
    /** Tek mesajın değişen alanlarını yerinde günceller. */
    const yamala = (mesajId: string, yama: Partial<GecmisKayit>) =>
      setMesajlar((m) => m.map((x) => (x.mesaj_id === mesajId ? { ...x, ...yama } : x)));
    const kaldir = api.olay((o) => {
      if (o.t === 'kisiler') {
        setListe(o);
        const k = o.kisiler.find((x) => x.id === sohbetId);
        // Liste her olayda baştan gelir. Kişi değişmediyse eski nesne kalır; yoksa mesaj listesi boşuna yeniden kurulur.
        if (k) setKisi((eski) => (eski && JSON.stringify(eski) === JSON.stringify(k) ? eski : k));
      }
      // Silinen mesaj geçmişten yeniden okunur (herkesten silinende yerinde "silindi" kaydı ve temizlenen alıntılar gelir).
      if (o.t === 'mesaj_silindi' && o.kisi_id === sohbetId) void api.gecmis(sohbetId).then(setMesajlar);
      // Bağlantı yokken adı alınamayan kişi, bağlanınca yeniden sorulur.
      if (o.t === 'baglanti' && o.bagli) sorulanlar.current.clear();
      if (grupta && ((o.t === 'grup' && o.grup_id === grupId) || (o.t === 'baglanti' && o.bagli))) void grupYukle();
      if (o.t === 'mesaj' && o.kisi_id === sohbetId) {
        setMesajlar((m) => (m.some((x) => x.mesaj_id === o.kayit.mesaj_id) ? m : [...m, o.kayit]));
        if (o.kayit.yon === 'gelen') {
          setYaziyor(false);
          // Pencere arkadayken gelen ilk mesajın üstüne "Yeni mesajlar" çizgisi konur.
          if (!document.hasFocus()) setCizgi((c) => c ?? o.kayit.mesaj_id);
          // Yukarıda eski mesajları okuyan kullanıcı alta çekilmez; kaç mesaj geldiğini düğme yazar.
          konumuIsle();
          if (!altta.current) setAsagida((n) => n + 1);
          okundu();
        }
      }
      if (o.t === 'yuklemeler' && o.kisi_id === sohbetId) {
        setYuklemeler(o.liste);
        // Giden ya da iptal edilen yüklemenin önizlemesi bırakılır.
        for (const id of kucukler.current.keys()) if (!o.liste.some((y) => y.id === id)) kucukler.current.delete(id);
      }
      if (o.t === 'mesaj_ifade' && o.kisi_id === sohbetId) yamala(o.mesaj_id, { ifadeler: Object.keys(o.ifadeler).length ? o.ifadeler : undefined });
      if (o.t === 'mesaj_duzenle' && o.kisi_id === sohbetId) yamala(o.mesaj_id, { metin: o.metin, duzenlendi: o.duzenlendi });
      if (o.t === 'mesaj_durum' && o.kisi_id === sohbetId) yamala(o.mesaj_id, { durum: o.durum });
      if (o.t === 'mesaj_uyeler' && o.kisi_id === sohbetId) yamala(o.mesaj_id, { uyeler: o.uyeler });
      if (o.t === 'yaziyor' && o.kisi_id === sohbetId) {
        setYazan(o.yazan);
        setYaziyor(true);
        clearTimeout(yaziyorZaman);
        yaziyorZaman = setTimeout(() => setYaziyor(false), 5000);
      }
    });
    return () => {
      kaldir();
      window.removeEventListener('focus', okundu);
      window.removeEventListener('blur', cizgiyiKaldir);
    };
  }, [sohbetId, grupta, tazele, konumuIsle]);

  useEffect(() => {
    const ad = grup ? grup.ad : kisi ? tamAd(kisi) : '';
    document.title = ad ? `${ad} — Köprü` : 'Köprü';
  }, [kisi, grup]);

  // Kişinin Köprü'ye girmiş bilgisayarı yoksa şerit sohbet açılınca çıkar: yazan, mesajı göndermeden önce bilir.
  // Bilinemiyorsa (bağlantı yok, kişi engelledi) şerit çıkmaz; bağlantı gelince yeniden sorulur.
  const [bilgisayarYok, setBilgisayarYok] = useState(false);
  useEffect(() => {
    if (grupta) return;
    let gecerli = true;
    const sor = () =>
      void api.bilgisayariVar(sohbetId).then(
        (v) => gecerli && setBilgisayarYok(v === false),
        () => {},
      );
    sor();
    const birak = api.olay((o) => {
      if (o.t === 'bilgisayar' && o.kisi_id === sohbetId) setBilgisayarYok(!o.var);
      if (o.t === 'baglanti' && o.bagli) sor();
    });
    return () => {
      gecerli = false;
      birak();
    };
    // `tazele`: Köprü kilitliyken "bilgisayar" olayı pencereye gelmez, kilit açılınca yeniden sorulur.
  }, [sohbetId, grupta, tazele]);

  useTaslak(!!metin.trim() || bekleyen.length > 0, metin, bekleyen);

  // Silinen mesaj yanıtlanmaz ve düzenlenmez: ona açık yanıt ya da düzenleme kapanır.
  useEffect(() => {
    const gitti = (x: GecmisKayit | null) => !!x && !mesajlar.some((m) => m.mesaj_id === x.mesaj_id && !m.silindi);
    if (gitti(yanit)) setYanit(null);
    if (gitti(duzenlenen)) duzenlemeyiBitir();
  }, [mesajlar, yanit, duzenlenen]);

  // Ctrl+F sohbette aramayı açar; arama açıksa kutudaki yazıyı seçer.
  useEffect(() => {
    const ac = (e: globalThis.KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return;
      e.preventDefault();
      setAramaAcik(true);
      aramaAlani.current?.focus();
      aramaAlani.current?.select();
    };
    window.addEventListener('keydown', ac);
    return () => window.removeEventListener('keydown', ac);
  }, []);

  useEffect(() => {
    if (!iletilen.length) return;
    const z = setTimeout(() => setIletilen([]), 10_000);
    return () => clearTimeout(z);
  }, [iletilen]);

  /** Sohbet başlığı (kişi ya da grup) geldi: mesaj kutusu ancak o zaman çizilir, ilk kaydırma da o zaman yapılır. */
  const yuklendi = grupta ? !!grup : !!kisi;

  /**
   * Mesaj kutusunu olması gereken yere getirir: okunmamışla açılan sohbette "Yeni mesajlar" çizgisine, en alttaki
   * kullanıcıda en alta. Yalnızca kutu kaydırılır; scrollIntoView bütün pencereyi kaydırıp içeriği gizleyebiliyordu.
   */
  const yerles = useCallback(() => {
    const k = kutu.current;
    if (!k) return;
    // Okunmamışlar bir ekrandan uzunsa çizgi üstte kalır, kısaysa kutu yine en alttadır.
    const hedef = cizgiyeGit.current ? k.querySelector('.yeni-cizgi') : null;
    if (hedef) {
      // Fotoğraf önizlemeleri ilk çizimden sonra yüklenir ve balonlarını uzatır: hepsi yüklenene dek çizgiye yeniden gidilir.
      cizgiyeGit.current = [...k.querySelectorAll<HTMLImageElement>('.foto img')].some((r) => !r.complete);
      k.scrollTop += hedef.getBoundingClientRect().top - k.getBoundingClientRect().top - 8;
      altta.current = k.scrollHeight - k.scrollTop - k.clientHeight < 80;
      return;
    }
    // Kullanıcı yukarıda eski mesajları okuyorsa yeni mesaj ya da "yazıyor" onu alta çekmez.
    konumuIsle();
    if (altta.current) k.scrollTop = k.scrollHeight;
    sonKonum.current = k.scrollTop;
  }, [konumuIsle]);

  useLayoutEffect(() => yerles(), [yerles, mesajlar.length, yaziyor, yuklendi, cizgi, yuklemeler.length]);

  // Kutu küçülünce (altına şerit, yanıt ya da düzenleme gelince, pencere daralınca) ya da içindeki bir fotoğrafın
  // önizlemesi yüklenip balonu uzayınca da yerleştirilir: en alttaki kullanıcı altta kalır.
  useEffect(() => {
    const k = kutu.current;
    if (!k) return;
    const izle = new ResizeObserver(yerles);
    izle.observe(k);
    // "load" ve "error" (çözülemeyen önizleme) yukarı çıkmaz: yakalama aşamasında dinlenir.
    k.addEventListener('load', yerles, true);
    k.addEventListener('error', yerles, true);
    return () => {
      izle.disconnect();
      k.removeEventListener('load', yerles, true);
      k.removeEventListener('error', yerles, true);
    };
  }, [yuklendi, yerles]);

  // Yazı alanı içeriğe göre büyür (en çok 140 px).
  useLayoutEffect(() => {
    const a = alan.current;
    if (!a) return;
    a.style.height = '44px';
    a.style.height = `${Math.min(a.scrollHeight + 3, 140)}px`;
  }, [metin]);

  const engelli = !!kisi?.engelli;
  /** Yazılamayan sohbet (engellediğim kişi ya da üyesi olmadığım grup): yanıt, düzenleme, ifade ve dosya kapalıdır. */
  const kapali = engelli || uyeDegil;
  /** Alıcısının giriş yapmasını bekleyen mesaj var: saat işaretinin nedeni yazma alanının üstünde yazar. */
  const aliciBekleniyor = mesajlar.some((m) => m.yon === 'giden' && m.durum === 'bekliyor' && !m.silindi);
  const sessiz = !!liste?.sessiz.includes(sohbetId);
  const calistir = (p: Promise<unknown>) => {
    setHata('');
    p.catch((e) => setHata(hataMetni(e)));
  };
  /** Fotoğrafı Köprü'nün fotoğraf penceresinde açar; açılamazsa nedeni şeritte yazar. Biten işi döndürür (düğme bekler). */
  const fotografAc = (m: GecmisKayit) => {
    const is = api.fotografAc(sohbetId, m.mesaj_id);
    calistir(is);
    return is.catch(() => {});
  };

  // Açık ifade seçicisi / emoji paneli dışarı tıklanınca ya da Esc ile kapanır.
  useEffect(() => {
    if (!ifadeSecici && !emojiAcik && !ifadeKart) return;
    const kapat = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest('.ifade-secici, .emoji-panel, .emoji-dugme, .ifade-alan')
      ) {
        setIfadeSecici(null);
        setEmojiAcik(false);
        setIfadeKart(null);
      }
    };
    document.addEventListener('mousedown', kapat);
    document.addEventListener('keydown', kapat);
    return () => {
      document.removeEventListener('mousedown', kapat);
      document.removeEventListener('keydown', kapat);
    };
  }, [ifadeSecici, emojiAcik, ifadeKart]);

  function gonder() {
    if (duzenlenen) {
      if (!metin.trim()) return;
      if (metin.trim() !== duzenlenen.metin) calistir(api.mesajDuzenle(sohbetId, duzenlenen.mesaj_id, metin));
      duzenlemeyiBitir();
      return;
    }
    if (!metin.trim() && bekleyen.length === 0) return;
    altta.current = true;
    setCizgi(null);
    if (bekleyen.length > 0) {
      // Dosyalar sırayla, ardından yazılan açıklama gider; sıra ana süreçtedir (pencere kapansa da sürer).
      const [liste, aciklama, yanitId] = [bekleyen, metin.trim() || undefined, yanit?.mesaj_id];
      for (const b of liste) if (b.kucuk) kucukler.current.set(b.id, b.kucuk);
      calistir(
        Promise.all(liste.map(async (b) => ({ id: b.id, dosya: b.dosya, onizleme: await b.onizleme }))).then((dosyalar) =>
          api.dosyalariGonder(sohbetId, dosyalar, aciklama, yanitId),
        ),
      );
      setBekleyen([]);
    } else calistir(api.mesajGonder(sohbetId, metin, yanit?.mesaj_id));
    setMetin('');
    setYanit(null);
    alan.current?.focus();
  }

  function duzenle(m: GecmisKayit) {
    if (!duzenlenen) taslak.current = metinRef.current;
    setYanit(null);
    setIfadeSecici(null);
    setEmojiAcik(false);
    setDuzenlenen(m);
    setMetin(m.metin ?? '');
    requestAnimationFrame(() => {
      const a = alan.current;
      a?.focus();
      a?.setSelectionRange(a.value.length, a.value.length);
    });
  }

  function duzenlemeyiBitir() {
    setDuzenlenen(null);
    setMetin(taslak.current);
    taslak.current = '';
    alan.current?.focus();
  }

  function yanitla(m: GecmisKayit) {
    if (duzenlenen) duzenlemeyiBitir();
    setYanit(m);
    setIfadeSecici(null);
    alan.current?.focus();
  }

  // Açılan seçici görünür alanın dışında kalmasın.
  useEffect(() => {
    if (ifadeSecici) document.querySelector('.ifade-secici')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [ifadeSecici, ifadeGenis]);

  /** Seçicinin üstte yeri yoksa (sohbetin başındaki mesajlar) aşağı açılır. */
  function seciciYonu(dugme: Element, gereken: number) {
    const satir = dugme.closest('.balon-satir')?.getBoundingClientRect();
    const ust = kutu.current?.getBoundingClientRect().top ?? 0;
    setIfadeAsagi(!!satir && satir.top - ust < gereken);
  }

  function ifadeSec(m: GecmisKayit, ifade: string) {
    setIfadeSecici(null);
    setIfadeKart(null);
    // Aynı ifadeye yeniden basmak onu kaldırır.
    calistir(api.ifadeBirak(sohbetId, m.mesaj_id, m.ifadeler?.ben === ifade ? '' : ifade));
  }

  /** Alıntıya tıklanınca asıl mesaja gidilir ve kısa süre vurgulanır. */
  function mesajaGit(id: string) {
    const el = document.getElementById(`m-${id}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setVurgu(id);
    setTimeout(() => setVurgu((v) => (v === id ? null : v)), 1600);
  }

  function aramayiKapat() {
    setAramaAcik(false);
    setArama('');
    setBulunanSira(0);
    alan.current?.focus();
  }

  function emojiEkle(e: string) {
    const a = alan.current;
    const bas = a?.selectionStart ?? metin.length;
    const son = a?.selectionEnd ?? metin.length;
    setMetin(metin.slice(0, bas) + e + metin.slice(son));
    requestAnimationFrame(() => {
      a?.focus();
      a?.setSelectionRange(bas + e.length, bas + e.length);
    });
  }

  /**
   * Sürüklenip bırakılan, ataşla seçilen ya da yapıştırılan dosyaları bekleyenlere ekler; hiçbiri kendiliğinden gitmez.
   * `yapistirma`: panodan gelen adsız ekran görüntüsüne ("image.png") tarihli bir ad verilir.
   */
  function dosyaEkle(liste: FileList, yapistirma = false) {
    const an = new Date();
    const damga = `${an.toLocaleDateString('tr-TR').replaceAll('.', '-')} ${saatYaz(an).replace(':', '.')}`;
    const yeni = Array.from(liste).map((f) => (yapistirma && f.name === 'image.png' ? new File([f], `Ekran görüntüsü ${damga}.png`, { type: f.type }) : f));
    const buyuk = yeni.find((f) => f.size > DOSYA_UST_SINIR);
    if (buyuk) return setHata(`${buyuk.name} eklenemedi: dosya ${boyutYaz(DOSYA_UST_SINIR)} sınırını aşıyor`);
    if (bekleyen.length + yeni.length > DOSYA_ADET_UST) return setHata(`Bir seferde en çok ${DOSYA_ADET_UST} dosya gönderilebilir`);
    setHata('');
    const eklenen = yeni.map((dosya): Bekleyen => ({ id: crypto.randomUUID(), dosya, onizleme: onizlemeUret(dosya) }));
    // Fotoğrafın küçük önizlemesi hazır olunca kartında görünür.
    for (const b of eklenen) void b.onizleme.then((kucuk) => kucuk && setBekleyen((l) => l.map((x) => (x.id === b.id ? { ...x, kucuk } : x))));
    setBekleyen((l) => [...l, ...eklenen]);
    alan.current?.focus();
  }

  function metniYaz(yeni: string) {
    setMetin(yeni);
    if (Date.now() - sonYaziyor.current > 3000) {
      sonYaziyor.current = Date.now();
      api.yaziyor(sohbetId);
    }
  }

  function tus(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape' && duzenlenen) duzenlemeyiBitir();
    else if (e.key === 'Escape' && yanit) setYanit(null);
    // Boş kutuda yukarı ok: son mesajımı düzenle (Telegram, Slack gibi).
    if (e.key === 'ArrowUp' && !metin && !duzenlenen) {
      const son = [...mesajlar].reverse().find((x) => x.yon === 'giden');
      if (son && duzenlenebilir(son)) {
        e.preventDefault();
        duzenle(son);
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      gonder();
    }
  }

  useEffect(() => {
    if (!grup) return;
    const uyeIdleri = new Set(grup.uyeler.map((u) => u.id));
    const gecenler = mesajlar.flatMap((m) => [m.gonderen, m.yanit?.kimden_id, ...Object.keys(m.ifadeler ?? {}).map(Number)]);
    for (const id of new Set(gecenler)) {
      if (!id || uyeIdleri.has(id) || sorulanlar.current.has(id)) continue;
      sorulanlar.current.add(id);
      void api.kisi(id).then(
        (k) => k && setCikanlar((c) => new Map(c).set(id, k)),
        () => {},
      );
    }
  }, [grup, mesajlar]);

  const uyeler = new Map<number, ListeKisi>([...cikanlar, ...(grup?.uyeler ?? []).map((u) => [u.id, u] as const)]);
  const uye = (id?: number): Adli => (id !== undefined && uyeler.get(id)) || ESKI_UYE;
  const baslik = grup ? grup.ad : kisi ? tamAd(kisi) : '';
  /** Bir mesajı yazanın adı: ben, kişisel sohbette karşı kişi, grupta o üye. */
  const yazanAdi = (ben: boolean, id?: number) => (ben ? 'Siz' : grup ? `${uye(id).ad} ${uye(id).soyad}` : baslik);
  /** Kartı açılan üye: durumu güncel olsun diye önce kişi listesinden, yoksa grubun üye listesinden. */
  const kartKisi = kart ? (liste?.kisiler.find((k) => k.id === kart.id) ?? uyeler.get(kart.id)) : undefined;

  /** Aranan yazı (katlanmış); arama kapalıyken boş. */
  const aranan = aramaAcik ? katla(arama.trim()) : '';
  /** Arananı içeren mesajlar, eskiden yeniye. Pencereye yüklenen mesajlarda aranır. */
  const bulunanlar = useMemo(
    () =>
      aranan
        ? mesajlar.filter((m) => m.yon !== 'bilgi' && !m.silindi && [m.metin, m.dosya?.ad].some((s) => s !== undefined && katla(s).includes(aranan)))
        : [],
    [mesajlar, aranan],
  );
  const sira = Math.max(0, Math.min(bulunanSira, bulunanlar.length - 1));
  const secili = bulunanlar[bulunanlar.length - 1 - sira]?.mesaj_id;

  // Seçilen sonuç mesaj kutusunun ortasına kaydırılır.
  useEffect(() => {
    if (secili) document.getElementById(`m-${secili}`)?.scrollIntoView({ block: 'center' });
  }, [secili]);

  /**
   * Mesaj listesi yalnızca görünümünü etkileyen durum değişince yeniden kurulur; yazı kutusuna basılan her tuşta
   * yüzlerce balon yeniden çizilmez. İçindeki işleyiciler güncel taslağı `metinRef` üzerinden okur.
   */
  const mesajListesi = useMemo(
    () =>
      mesajlar.map((m, i) => {
        const t = new Date(m.zaman);
        // Gün değişince araya tarih çipi girer.
        const ayrac = i === 0 || gunAnahtari(new Date(mesajlar[i - 1]!.zaman)) !== gunAnahtari(t) ? gunEtiketi(t, new Date()) : null;
        // Grupta yazanın fotoğrafı, adı, ünvanı (ve başka vakıftansa vakfı) art arda mesajlarının başında bir kez durur.
        const grupGelen = !!grup && m.yon === 'gelen';
        const onceki = mesajlar[i - 1];
        const yazanBasi = grupGelen && (!!ayrac || cizgi === m.mesaj_id || onceki?.yon !== 'gelen' || onceki.gonderen !== m.gonderen);
        const yazan = grupGelen && m.gonderen !== undefined ? uyeler.get(m.gonderen) : undefined;
        return (
          <div key={m.mesaj_id} style={{ display: 'contents' }}>
            {ayrac && <div className="cip gun">{ayrac}</div>}
            {cizgi === m.mesaj_id && (
              <div className="yeni-cizgi" role="separator">
                <span>Yeni mesajlar</span>
              </div>
            )}
            {yazanBasi && (
              <Yazan
                kisi={yazan ?? ESKI_UYE}
                vakifGoster={!!yazan && yazan.vakif.id !== benVakif}
                ac={yazan ? (e) => setKart({ id: yazan.id, x: e.clientX, y: e.clientY }) : undefined}
              />
            )}
            {m.yon === 'bilgi' ? (
              <div className="cip bilgi">{m.metin}</div>
            ) : (
              <div
                id={`m-${m.mesaj_id}`}
                className={`balon-satir ${m.yon} ${grupGelen ? 'grupta' : ''} ${m.ifadeler ? 'ifadeli' : ''} ${vurgu === m.mesaj_id ? 'vurgu' : ''} ${secili === m.mesaj_id ? 'bulunan' : ''}`}
                onContextMenu={(e) => (e.preventDefault(), setMenu({ m, x: e.clientX, y: e.clientY }))}
              >
                <div className={`balon ${m.yon} ${m.dosya?.onizleme && !m.silindi ? 'fotolu' : ''} ${m.durum === 'hata' && !m.silindi ? 'hata' : ''}`}>
                  {m.silindi ? (
                    <div className="metin silinmis">
                      <Ikon ad="engel" boyut={14} />
                      {m.yon === 'giden' ? 'Bu mesajı sildiniz' : 'Bu mesaj silindi'}
                    </div>
                  ) : (
                    <>
                      {m.iletildi && (
                        <span className="iletildi">
                          <Ikon ad="ilet" boyut={13} />
                          İletildi
                        </span>
                      )}
                      {m.yanit && (
                        <button className="alinti" title="Yanıtlanan mesaja git" onClick={() => mesajaGit(m.yanit!.mesaj_id)}>
                          <b>{yazanAdi(m.yanit.kimden === 'ben', m.yanit.kimden_id)}</b>
                          {/* Yanıtlanan mesaj herkesten silinince özeti boşaltılır. */}
                          {m.yanit.ozet ? <span>{m.yanit.ozet}</span> : <span className="silinmis">Bu mesaj silindi</span>}
                          {/* Asıl mesaj bu bilgisayarda yok: alıntı, yanıtı gönderenin bildirdiğidir. */}
                          {m.yanit.yok && <span className="silinmis">Asıl mesaj bu bilgisayarda yok; alıntı doğrulanamadı</span>}
                        </button>
                      )}
                      {m.dosya && (
                        <DosyaKarti dosya={m.dosya} aranan={aranan} kaydet={() => calistir(api.dosyaKaydet(sohbetId, m.mesaj_id))} ac={() => fotografAc(m)} />
                      )}
                      {m.metin !== undefined && (
                        <div className="metin">
                          <MesajMetni metin={m.metin} aranan={aranan} />
                        </div>
                      )}
                    </>
                  )}
                  <div className="balon-alt">
                    {m.duzenlendi && (
                      <span className="duzenlendi" title={`Düzenlendi: ${saat(m.duzenlendi)}`}>
                        düzenlendi
                      </span>
                    )}
                    {saat(m.zaman)}
                    {m.yon === 'giden' && !m.silindi && <Isaret durum={m.durum} grupta={grupta} />}
                    {m.yon === 'giden' && !m.silindi && m.durum === 'hata' && (
                      <button className="yeniden" onClick={() => calistir(api.yenidenGonder(sohbetId, m.mesaj_id))}>
                        Yeniden dene
                      </button>
                    )}
                  </div>
                  {m.ifadeler && (
                    <IfadeRozet
                      ben={m.ifadeler.ben}
                      digerleri={Object.entries(m.ifadeler)
                        .filter(([kim]) => kim !== 'ben')
                        .map(([kim, ifade]) => ({ kim, ifade, kisi: kim === 'karsi' ? (kisi ?? ESKI_UYE) : uye(Number(kim)) }))}
                      acik={ifadeKart === m.mesaj_id}
                      ac={() => {
                        setIfadeSecici(null);
                        setIfadeKart(ifadeKart === m.mesaj_id ? null : m.mesaj_id);
                      }}
                      kaldir={() => ifadeSec(m, m.ifadeler!.ben!)}
                    />
                  )}
                </div>
                <div className={`balon-eylem ${ifadeSecici === m.mesaj_id ? 'acik' : ''}`}>
                  {!kapali && !m.silindi && (
                    <>
                      <button
                        className="ikon-dugme kucuk"
                        aria-label="İfade bırak"
                        title="İfade bırak"
                        onClick={(e) => {
                          seciciYonu(e.currentTarget, 70);
                          setIfadeGenis(false);
                          setIfadeKart(null);
                          setIfadeSecici(ifadeSecici === m.mesaj_id ? null : m.mesaj_id);
                        }}
                      >
                        <Ikon ad="gulen" boyut={16} />
                      </button>
                      <button className="ikon-dugme kucuk" aria-label="Yanıtla" title="Yanıtla" onClick={() => yanitla(m)}>
                        <Ikon ad="yanitla" boyut={16} />
                      </button>
                      {duzenlenebilir(m) && (
                        <button
                          className="ikon-dugme kucuk"
                          aria-label="Düzenle"
                          title="Düzenle (gönderdikten sonra 15 dakika)"
                          onClick={() => duzenle(m)}
                        >
                          <Ikon ad="kalem" boyut={16} />
                        </button>
                      )}
                    </>
                  )}
                  <button
                    className="ikon-dugme kucuk"
                    aria-label="Diğer işlemler"
                    aria-haspopup="menu"
                    title="Diğer işlemler: ilet, sil"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setMenu({ m, x: r.left, y: r.bottom + 4 });
                    }}
                  >
                    <Ikon ad="diger" boyut={16} />
                  </button>
                  {ifadeSecici === m.mesaj_id && (
                    <IfadeSecici
                      benim={m.ifadeler?.ben}
                      asagi={ifadeAsagi}
                      genis={ifadeGenis}
                      sec={(ifade) => ifadeSec(m, ifade)}
                      genislet={(dugme) => {
                        if (!ifadeGenis) seciciYonu(dugme, 280);
                        setIfadeGenis(!ifadeGenis);
                      }}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        );
      }),
    [mesajlar, vurgu, grup, cikanlar, kisi, ifadeKart, ifadeSecici, ifadeGenis, ifadeAsagi, kapali, grupta, sohbetId, duzenlenen, dakika, aranan, secili, cizgi, benVakif],
  );

  if (grupta ? !grup : !kisi)
    return (
      <div className="bos" style={{ height: '100%', justifyContent: 'center' }}>
        {uyeDegil ? 'Bu sohbetin üyesi değilsiniz ya da sohbet kapandı.' : <div className="donen" />}
      </div>
    );

  return (
    <div
      className={`sohbet ${surukle ? 'surukle' : ''}`}
      onDragOver={(e) => (e.preventDefault(), !kapali && setSurukle(true))}
      onDragLeave={(e) => e.currentTarget === e.target && setSurukle(false)}
      onDrop={(e) => {
        e.preventDefault();
        setSurukle(false);
        if (!kapali && e.dataTransfer.files.length) dosyaEkle(e.dataTransfer.files);
      }}
    >
      <SohbetUstu
        grup={grup}
        kisi={kisi}
        uyeDegil={uyeDegil}
        uyelerAcik={uyelerAcik}
        uyeleriAc={() => setUyelerAcik(true)}
        kisiEkle={() => setEkleAcik(true)}
        numaraAcik={!!numara}
        favoriDegistir={() => kisi && calistir(kisi.favori ? api.favoriCikar(sohbetId) : api.favoriEkle(sohbetId))}
        numaraDegistir={() => (numara ? setNumara(null) : calistir(api.guvenlikNumarasi(sohbetId).then(setNumara)))}
        aramaAcik={aramaAcik}
        aramaDegistir={() => (aramaAcik ? aramayiKapat() : setAramaAcik(true))}
        sessiz={sessiz}
        sessizDegistir={() => calistir(api.sessizeAl(sohbetId, !sessiz))}
      />

      {aramaAcik && (
        <AramaCubugu
          alan={aramaAlani}
          metin={arama}
          yaz={(s) => (setArama(s), setBulunanSira(0))}
          sira={sira}
          toplam={bulunanlar.length}
          eskiye={() => setBulunanSira(Math.max(0, Math.min(sira + 1, bulunanlar.length - 1)))}
          yeniye={() => setBulunanSira(Math.max(sira - 1, 0))}
          kapat={aramayiKapat}
        />
      )}

      {numara && kisi && (
        <div className="guvenlik">
          <b>Güvenlik numarası</b>
          <code>{numara}</code>
          <span>Bu numarayı {kisi.ad} ile telefonda ya da yüz yüze karşılaştırın; aynıysa yazışmanıza kimse aracı olamaz.</span>
        </div>
      )}

      <div
        className="mesajlar"
        ref={kutu}
        onScroll={() => {
          konumuIsle();
          if (altta.current) setAsagida(0);
        }}
      >
        <div className="cip sifre">
          <Ikon ad="kilit" boyut={13} />
          Mesajlar uçtan uca şifreli
        </div>
        {mesajlar.length === 0 && (
          <div className="bos">
            {grup ? <GrupAvatar boyut={64} /> : kisi && <Avatar kisi={kisi} boyut={64} />}
            <div>
              <b style={{ color: 'var(--yazi)' }}>{baslik}</b>
              <br />
              İlk mesajı siz gönderin. Mesajlar yalnızca bu bilgisayarda saklanır.
            </div>
          </div>
        )}
        {mesajListesi}
        {yuklemeler.map((y) => (
          <YuklemeBalonu key={y.id} y={y} kucuk={kucukler.current.get(y.id)} iptal={() => calistir(api.yuklemeIptal(sohbetId, y.id))} />
        ))}
        {yaziyor && grup && <div className="yaziyor-ad">{`${uye(yazan).ad} yazıyor…`}</div>}
        {yaziyor && kisi && (
          <div className="yaziyor" aria-label={`${kisi.ad} yazıyor`} title={`${kisi.ad} yazıyor`}>
            <span />
            <span />
            <span />
          </div>
        )}
        {asagida > 0 && (
          <button
            className="asagi-dugme"
            onClick={() => {
              const k = kutu.current;
              if (k) k.scrollTop = k.scrollHeight;
            }}
          >
            <Ikon ad="asagi" boyut={18} />
            {asagida} yeni mesaj
          </button>
        )}
      </div>

      {hata && (
        <div className="serit hata" role="alert">
          <Ikon ad="uyari" boyut={15} />
          {hata}
        </div>
      )}
      {(aliciBekleniyor || (!grupta && bilgisayarYok)) && (
        <div className="serit uyari" role="status">
          <Ikon ad="saat" boyut={15} />
          <span className="serit-metin">
            {grupta
              ? `Bu sohbette Köprü’ye girmiş bilgisayarı olan başka üye yok. Saat işaretli mesajlarınız bu bilgisayarda bekliyor; biri giriş yapınca kendiliğinden gönderilir. ${ALICI_BEKLEME_GUN} gün içinde giren olmazsa gönderilmez.`
              : aliciBekleniyor
                ? `Bu kişinin Köprü’ye girmiş bilgisayarı yok. Saat işaretli mesajlarınız bu bilgisayarda bekliyor; kişi giriş yapınca kendiliğinden gönderilir. ${ALICI_BEKLEME_GUN} gün içinde giriş yapmazsa gönderilmez.`
                : `Bu kişinin Köprü’ye girmiş bilgisayarı yok. Yazdıklarınız bu bilgisayarda bekler; kişi giriş yapınca kendiliğinden gönderilir. ${ALICI_BEKLEME_GUN} gün içinde giriş yapmazsa gönderilmez.`}
          </span>
        </div>
      )}
      {iletilen.length > 0 && (
        <div className="serit basari" role="status">
          <Ikon ad="ilet" boyut={15} />
          <span className="serit-metin">
            Mesaj iletildi:{' '}
            {iletilen.map((h, i) => (
              <Fragment key={h.id}>
                {i > 0 && ', '}
                <button className="serit-ad" title="Sohbeti aç" onClick={() => void api.sohbetAc(h.id)}>
                  {h.ad}
                </button>
              </Fragment>
            ))}
          </span>
          <button className="serit-kapat" aria-label="Kapat" title="Kapat" onClick={() => setIletilen([])}>
            <Ikon ad="kapat" boyut={14} />
          </button>
        </div>
      )}

      {!kapali && duzenlenen && (
        <div className="yanit-serit duzenleme">
          <Ikon ad="kalem" boyut={16} />
          <div className="alinti">
            <b>Mesajı düzenle</b>
            <span>{duzenlenen.metin}</span>
          </div>
          <button className="ikon-dugme kucuk" aria-label="Düzenlemeyi iptal et" title="Düzenlemeyi iptal et (Esc)" onClick={duzenlemeyiBitir}>
            <Ikon ad="kapat" boyut={16} />
          </button>
        </div>
      )}

      {!kapali && yanit && (
        <div className="yanit-serit">
          <div className="alinti">
            <b>{yazanAdi(yanit.yon === 'giden', yanit.gonderen)}</b>
            <span>{ozetMetni(yanit)}</span>
          </div>
          <button className="ikon-dugme kucuk" aria-label="Yanıtı iptal et" title="Yanıtı iptal et (Esc)" onClick={() => setYanit(null)}>
            <Ikon ad="kapat" boyut={16} />
          </button>
        </div>
      )}

      {!kapali && emojiAcik && (
        <div className="emoji-panel" role="menu" aria-label="İfadeler">
          {EMOJILER.map((e) => (
            <button key={e} role="menuitem" onClick={() => emojiEkle(e)}>
              {e}
            </button>
          ))}
        </div>
      )}

      {bilgiMesaji && grup && (
        <MesajBilgisi
          uyeler={grup.uyeler.filter((u) => u.id !== benId)}
          durumlar={mesajlar.find((m) => m.mesaj_id === bilgiMesaji)?.uyeler ?? {}}
          kapat={() => setBilgiMesaji(null)}
        />
      )}
      {(uyelerAcik || ekleAcik) && grup && (
        <GrupUyeleri grup={grup} benId={benId} ekleAcik={ekleAcik} kapat={() => (setUyelerAcik(false), setEkleAcik(false))} />
      )}
      {ekleAcik && kisi && <CokluSohbetAc benId={benId} kisi={kisi} oneri={liste?.kisiler ?? []} kapat={() => setEkleAcik(false)} />}
      {menu && (
        <BaglamMenusu x={menu.x} y={menu.y} kapat={menuKapat}>
          {!kapali && !menu.m.silindi && (
            <button role="menuitem" className="menu-oge" onClick={() => yanitla(menu.m)}>
              <Ikon ad="yanitla" boyut={17} />
              Yanıtla
            </button>
          )}
          {!kapali && duzenlenebilir(menu.m) && (
            <button role="menuitem" className="menu-oge" onClick={() => duzenle(menu.m)}>
              <Ikon ad="kalem" boyut={17} />
              Düzenle
            </button>
          )}
          {grup && !uyeDegil && menu.m.yon === 'giden' && !menu.m.silindi && (
            <button role="menuitem" className="menu-oge" onClick={() => setBilgiMesaji(menu.m.mesaj_id)}>
              <Ikon ad="bilgi" boyut={17} />
              Mesaj bilgisi
            </button>
          )}
          {menu.m.dosya && !menu.m.silindi && (
            <button role="menuitem" className="menu-oge" onClick={() => calistir(api.dosyaKaydet(sohbetId, menu.m.mesaj_id))}>
              <Ikon ad="indir" boyut={17} />
              Kaydet
            </button>
          )}
          {!menu.m.silindi && (
            <button role="menuitem" className="menu-oge" onClick={() => setIletilecek(menu.m)}>
              <Ikon ad="ilet" boyut={17} />
              İlet
            </button>
          )}
          <button role="menuitem" className="menu-oge tehlike" onClick={() => setSilinecek(menu.m)}>
            <Ikon ad="cop" boyut={17} />
            Sil
          </button>
        </BaglamMenusu>
      )}
      {silinecek && (
        <SilmeOnayi
          mesaj={silinecek}
          grupta={grupta}
          herkesten={!kapali && herkestenSilinebilir(silinecek)}
          benden={() => api.mesajSil(sohbetId, silinecek.mesaj_id)}
          herkestenSil={() => api.herkestenSil(sohbetId, silinecek.mesaj_id)}
          kapat={() => setSilinecek(null)}
        />
      )}
      {iletilecek && liste && (
        <IletPenceresi
          mesaj={iletilecek}
          liste={liste}
          haric={sohbetId}
          benId={benId}
          ilet={(hedefler) => api.mesajIlet(sohbetId, iletilecek.mesaj_id, hedefler.map((h) => h.id)).then(() => setIletilen(hedefler))}
          kapat={() => setIletilecek(null)}
        />
      )}

      {kart && kartKisi && (
        <KisiKarti
          kisi={kartKisi}
          x={kart.x}
          y={kart.y}
          kapat={kartKapat}
          mesajYaz={() => void api.sohbetAc(kartKisi.id)}
          favoriDegistir={() => calistir(kartKisi.favori ? api.favoriCikar(kartKisi.id) : api.favoriEkle(kartKisi.id))}
        />
      )}

      {!kapali && !duzenlenen && bekleyen.length > 0 && (
        <BekleyenDosyalar dosyalar={bekleyen} cikar={(id) => setBekleyen((l) => l.filter((b) => b.id !== id))} ekle={() => dosyaSecici.current?.click()} />
      )}

      {uyeDegil ? (
        <div className="engel-serit">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Ikon ad="bilgi" boyut={16} />
            {grup?.coklu ? 'Bu sohbetten çıktınız; yeni mesaj gönderemezsiniz.' : 'Artık bu grubun üyesi değilsiniz; yeni mesaj gönderemezsiniz.'}
          </span>
        </div>
      ) : !engelli ? (
        <>
          {!grup && kisi && <DurumNotu kisi={kisi} />}
          <Yazma
          alan={alan}
          secici={dosyaSecici}
          metin={metin}
          yaz={metniYaz}
          tus={tus}
          gonder={gonder}
          gonderilebilir={!!metin.trim() || (!duzenlenen && bekleyen.length > 0)}
          duzenleniyor={!!duzenlenen}
          emojiAcik={emojiAcik}
          emojiDegistir={() => setEmojiAcik(!emojiAcik)}
          dosyaEkle={dosyaEkle}
          />
        </>
      ) : (
        <div className="engel-serit">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Ikon ad="engel" boyut={16} />
            Bu kişiyi engellediniz; mesajlaşamazsınız.
          </span>
          <button className="dugme ikincil kucuk" onClick={() => calistir(api.engelKaldir(sohbetId))}>
            Engeli kaldır
          </button>
        </div>
      )}
    </div>
  );
}

/** Silme onayı: kendi mesajım 24 saat içinde herkesten de silinebilir; her mesaj bu bilgisayardan silinebilir. */
function SilmeOnayi({
  mesaj,
  grupta,
  herkesten,
  benden,
  herkestenSil,
  kapat,
}: {
  mesaj: GecmisKayit;
  grupta: boolean;
  /** "Herkesten sil" seçeneği sunulur mu. */
  herkesten: boolean;
  benden: () => Promise<unknown>;
  herkestenSil: () => Promise<unknown>;
  kapat: () => void;
}) {
  if (herkesten)
    return (
      <Onay
        ikon="cop"
        tehlike
        baslik="Mesaj silinsin mi?"
        not={
          <>
            Alıcı mesajı okuduysa ya da dosyayı kaydettiyse silmek bunu geri almaz.
            {mesaj.dosya && ' Köprü dosyanın sunucudaki şifreli kopyasını hemen siler; dosyayı henüz kaydetmeyen alıcı artık kaydedemez.'}
          </>
        }
        notUyari
        onayMetni="Herkesten sil"
        onayla={herkestenSil}
        ikinci={{ metin: 'Benden sil', yap: benden }}
        kapat={kapat}
      >
        <b>Herkesten sil</b> mesajı sizden ve alıcılardan kaldırır; yerinde “Bu mesaj silindi” yazar. <b>Benden sil</b> yalnızca bu bilgisayardaki
        kopyayı siler.
      </Onay>
    );
  const gonderilemedi = mesaj.yon === 'giden' && mesaj.durum === 'hata';
  const suresiDoldu = mesaj.yon === 'giden' && !mesaj.silindi && !gonderilemedi && Date.now() - Date.parse(mesaj.zaman) > SILME_SURESI_MS;
  return (
    <Onay
      ikon="cop"
      tehlike
      baslik="Mesaj silinsin mi?"
      not={suresiDoldu ? 'Kendi mesajınızı gönderdikten sonra 24 saat içinde herkesten silebilirsiniz; bu mesajın süresi doldu.' : undefined}
      onayMetni={mesaj.silindi || gonderilemedi ? 'Sil' : 'Benden sil'}
      onayla={benden}
      kapat={kapat}
    >
      {mesaj.silindi
        ? '“Bu mesaj silindi” yazısı bu bilgisayardan kalkar.'
        : gonderilemedi
          ? 'Gönderilemeyen mesaj bu bilgisayardan silinir.'
          : `Mesaj yalnızca bu bilgisayardan silinir; ${grupta ? 'diğer üyelerdeki kopyalar' : 'karşı taraftaki kopya'} kalır.`}
    </Onay>
  );
}

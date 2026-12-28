import { grupMu, sohbetGrubu, type Durum, type Grup, type Kisi, type ListeKisi } from '@sydv/shared';
import type { GecmisKayit, KisiListesi, SohbetOzeti } from '../ortak';
import { zamanSirasi, type SohbetSonu } from './gecmis';

const mesajYazisi = (m: GecmisKayit) =>
  m.silindi ? 'Bu mesaj silindi' : m.dosya ? `Dosya: ${m.dosya.ad}` : (m.metin ?? '').replace(/\s+/g, ' ').slice(0, 120);

/** Listedeki satırın kaynağı: son mesaj ve ondan sonra bırakılmış ifade. İfadeyi bırakanın adı liste verilirken yazılır. */
type Ozet = SohbetOzeti & { ifade?: { kim: string; ifade: string; metin: string } };

/** Çoklu sohbetlerin son bilinen üyeleri: [grup kimliği, [kişi kimliği, adı soyadı][]][]. */
export type SakliUyeler = [number, [number, string][]][];

/**
 * Ana penceredeki listenin durumu: bilinen kişiler (favoriler, sohbet edilenler, "Tüm kullanıcılar"),
 * sohbet sırası, son mesaj özetleri ve okunmamış sayıları. Ağa ve diske dokunmaz; değişiklikleri
 * pencerelere duyurmak çağıranın işidir.
 */
export class KisiDeposu {
  private kisiler = new Map<number, ListeKisi>();
  private gruplar = new Map<number, Grup>();
  /** Bugüne dek görülen grupların son bilinen bilgisi: üyeliği biten grubun adı sunucudan alınamaz, buradan okunur. */
  private bilinenGruplar = new Map<number, Grup>();
  /** Çoklu sohbetlerin son bilinen üyeleri (kişi kimliği → adı soyadı): kimin katıldığı ve ayrıldığı bununla anlaşılır. */
  private cokluUyeler = new Map<number, Map<number, string>>();
  /** Grup listesi en az bir kez alındı (saklı listeden ya da sunucudan); alınmadan hiçbir grup "eski" sayılmaz. */
  private gruplarAlindi = false;
  /** Yerel geçmişi olan sohbetler, en yeni önce. */
  private sohbetler: number[] = [];
  /** Geçici "Tüm kullanıcılar" listesi. */
  private tumu: number[] = [];
  private ozetler = new Map<number, Ozet>();
  private okunmamis = new Map<number, number>();

  liste(): Omit<KisiListesi, 'sessiz'> {
    return {
      kisiler: [...this.kisiler.values()],
      gruplar: [...this.gruplar.values()],
      eskiGruplar: this.eskiGruplar(),
      sohbetler: this.sohbetler,
      // Engellenen kişinin satırı listede yoktur: okunmamışı da sayılmaz (görev çubuğu, tepsi, kilit ekranı), yoksa sayı
      // hiç sönmezdi. Engel kalkınca satırıyla birlikte geri gelir.
      okunmamis: Object.fromEntries([...this.okunmamis].filter(([id]) => !this.kisiler.get(id)?.engelli)),
      ozetler: Object.fromEntries([...this.ozetler].map(([id, o]) => [id, this.satir(id, o)])),
      tumu: this.tumu,
    };
  }

  get(id: number) {
    return this.kisiler.get(id);
  }

  has(id: number) {
    return this.kisiler.has(id);
  }

  /** `eski`: saklı listeden gelen, üyeliği bitmiş grupların son bilinen bilgisi. */
  gruplariAyarla(liste: Grup[], eski: Grup[] = []) {
    for (const g of [...eski, ...liste]) this.bilinenGruplar.set(g.id, g);
    this.gruplar = new Map(liste.map((g) => [g.id, g]));
    this.gruplarAlindi = true;
    // Çıkılan sohbete yeniden eklenen kişiye, yokken olan değişiklikler o an olmuş gibi yazılmaz.
    for (const id of this.cokluUyeler.keys()) if (!this.gruplar.has(id)) this.cokluUyeler.delete(id);
  }

  /** Saklı listeye yazılan ve oradan okunan biçim. */
  cokluUyeleriVer(): SakliUyeler {
    return [...this.cokluUyeler].map(([id, uyeler]) => [id, [...uyeler]]);
  }

  cokluUyeleriAl(liste: SakliUyeler) {
    this.cokluUyeler = new Map(liste.filter(([id]) => this.gruplar.has(id)).map(([id, uyeler]) => [id, new Map(uyeler)]));
  }

  /** Üyeleri henüz öğrenilmemiş ya da sayısı değişmiş çoklu sohbetler: bağlantı yokken katılan ya da ayrılan olmuştur. */
  uyesiDegisenCoklular(): number[] {
    return [...this.gruplar.values()].filter((g) => g.coklu && this.cokluUyeler.get(g.id)?.size !== g.uye_sayisi).map((g) => g.id);
  }

  /**
   * Çoklu sohbetin güncel üyelerini işler; son bilinenlere göre katılanların ve ayrılanların adlarını döner. Üyeler ilk
   * kez öğreniliyorsa (sohbet yeni açıldı, ben yeni eklendim) ikisi de boştur.
   */
  cokluUyeleriAyarla(grupId: number, uyeler: Pick<Kisi, 'id' | 'ad' | 'soyad'>[]): { katilan: string[]; ayrilan: string[] } {
    const onceki = this.cokluUyeler.get(grupId);
    const simdi = new Map(uyeler.map((u) => [u.id, `${u.ad} ${u.soyad}`]));
    this.cokluUyeler.set(grupId, simdi);
    if (!onceki) return { katilan: [], ayrilan: [] };
    const olmayan = (a: Map<number, string>, b: Map<number, string>) => [...a].filter(([id]) => !b.has(id)).map(([, ad]) => ad);
    return { katilan: olmayan(simdi, onceki), ayrilan: olmayan(onceki, simdi) };
  }

  grup(id: number) {
    return this.gruplar.get(id);
  }

  /**
   * Üyesi olmadığım ama bu bilgisayarda yazışması duran gruplar (ayrıldım, çıkarıldım ya da sohbet kapandı), son
   * yazışılan önce. Yazışma okunur kalır; kullanıcı sohbeti silince buradan da düşer. Adı hiç bilinmeyen (bu kural
   * gelmeden önce çıkılmış ya da geçmişi başka bilgisayardan aktarılmış) grup adsız listelenir ki silinebilsin.
   */
  eskiGruplar(): Grup[] {
    if (!this.gruplarAlindi) return [];
    return this.sohbetler
      .filter((id) => grupMu(id) && !this.gruplar.has(sohbetGrubu(id)))
      .map((id) => this.bilinenGruplar.get(sohbetGrubu(id)) ?? { id: sohbetGrubu(id), ad: 'Eski sohbet', vakif: false, coklu: false, yonetici: false, uye_sayisi: 0 });
  }

  /** Durumu izlenecek kişiler (sunucu en çok 2000 kabul eder). */
  izlenecekler() {
    return [...this.kisiler.keys()].slice(0, 2000);
  }

  ayarla(k: ListeKisi) {
    this.kisiler.set(k.id, k);
  }

  /** Oturum açılınca: kişiler favorilerle, sohbetler yerel geçmişle yeniden kurulur. */
  yenidenKur(favoriler: ListeKisi[], sohbetler: number[]) {
    this.kisiler = new Map(favoriler.map((k) => [k.id, k]));
    this.sohbetler = sohbetler;
  }

  tumunuAyarla(liste: ListeKisi[]) {
    for (const k of liste) this.kisiler.set(k.id, k);
    this.tumu = liste.map((k) => k.id);
  }

  /**
   * Sohbetleri son mesajın zamanına göre, yeniden eskiye sıralar ve sırayı döndürür. Diskten gelen sıra dosyanın değişme
   * zamanınadır: eski bir mesaja gelen ifade ya da okundu bilgisi sohbeti öne geçirirdi. Özeti olmayanlar sonda, kendi
   * sırasıyla kalır.
   */
  sohbetleriSirala(): number[] {
    const zaman = (id: number) => ({ zaman: this.ozetler.get(id)?.zaman ?? '' });
    return (this.sohbetler = [...this.sohbetler].sort((a, b) => zamanSirasi(zaman(b), zaman(a))));
  }

  /** Bilinen bir kişinin durumu değişti; bilinmiyorsa false. */
  durumDegisti(id: number, durum: Durum, mesaj: string, son_gorulme: string | null) {
    const k = this.kisiler.get(id);
    if (!k) return false;
    this.kisiler.set(id, { ...k, durum, durum_mesaji: mesaj, son_gorulme });
    return true;
  }

  /** Bilinen bir kişinin profili (ad, ünvan, fotoğraf) değişti; bilinmiyorsa false. */
  profilDegisti(kisi: Kisi) {
    const k = this.kisiler.get(kisi.id);
    if (!k) return false;
    this.kisiler.set(kisi.id, { ...k, ...kisi });
    return true;
  }

  /** Son mesaj yoksa (hepsi silindi) özet kalkar. Zaman hep son mesajındır: ifade sohbetin listedeki sırasını değiştirmez. */
  ozetAyarla(id: number, son: SohbetSonu | undefined) {
    if (!son) return void this.ozetler.delete(id);
    const { mesaj, ifade } = son;
    this.ozetler.set(id, {
      metin: mesajYazisi(mesaj),
      zaman: mesaj.zaman,
      giden: mesaj.yon === 'giden',
      ...(ifade && { ifade: { kim: ifade.kim, ifade: ifade.ifade, metin: mesajYazisi(ifade.mesaj) } }),
    });
  }

  private satir(id: number, { ifade, ...son }: Ozet): SohbetOzeti {
    if (!ifade) return son;
    const birakan = ifade.kim === 'ben' ? undefined : (this.kisiler.get(ifade.kim === 'karsi' ? id : Number(ifade.kim))?.ad ?? 'Bir üye');
    return { metin: `${birakan ? `${birakan} ${ifade.ifade} bıraktı` : `Siz ${ifade.ifade} bıraktınız`}: ${ifade.metin}`, zaman: son.zaman, giden: false };
  }

  /** Satırında ifadesi yazan ama adı henüz bilinmeyen grup üyeleri. */
  adsizlar(): number[] {
    return [...this.ozetler.values()].map((o) => Number(o.ifade?.kim)).filter((id) => id > 0 && !this.kisiler.has(id));
  }

  /** Sohbet en üste alınır (son mesaj verilirse özeti de güncellenir). */
  sohbeteEkle(id: number, son?: GecmisKayit) {
    if (son) this.ozetAyarla(id, { mesaj: son });
    if (this.sohbetler[0] !== id) this.sohbetler = [id, ...this.sohbetler.filter((x) => x !== id)];
  }

  sohbetSil(id: number) {
    this.sohbetler = this.sohbetler.filter((x) => x !== id);
    this.okunmamis.delete(id);
    this.ozetler.delete(id);
  }

  okunmamisArtir(id: number) {
    this.okunmamis.set(id, (this.okunmamis.get(id) ?? 0) + 1);
  }

  /** Sohbetin okunmamış sayısı geçmişten kurulur: oturum açılırken bir kez (bkz. Cekirdek.okunmamislariKur). */
  okunmamisAyarla(id: number, sayi: number) {
    if (sayi > 0) this.okunmamis.set(id, sayi);
    else this.okunmamis.delete(id);
  }

  /** Okunmamış mesajı olan sohbetler. */
  okunmamisOlanlar(): number[] {
    return [...this.okunmamis.keys()];
  }

  okunmamisSayisi(id: number) {
    return this.okunmamis.get(id) ?? 0;
  }

  okundu(id: number) {
    this.okunmamis.delete(id);
  }

  /**
   * Sohbetin okunmamış sayısı en çok `kalan` olur: öteki bilgisayarımda okunan mesajlar düşer, o arada gelip orada
   * henüz okunmamış olanlar kalır. Yalnızca azaltır (geçmişten gelen eski kayıtlar sayıyı artırmaz).
   */
  okunmamisSinirla(id: number, kalan: number) {
    const n = Math.min(this.okunmamisSayisi(id), kalan);
    if (n > 0) this.okunmamis.set(id, n);
    else this.okunmamis.delete(id);
  }

  temizle() {
    this.kisiler.clear();
    this.gruplar.clear();
    this.bilinenGruplar.clear();
    this.cokluUyeler.clear();
    this.gruplarAlindi = false;
    this.sohbetler = [];
    this.tumu = [];
    this.ozetler.clear();
    this.okunmamis.clear();
  }
}

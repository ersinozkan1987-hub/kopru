import { basename } from 'node:path';
import type {
  AramaSonucu,
  BasvuruBilgi,
  Basvurum,
  CihazIstegi,
  Cihazim,
  Duyuru,
  DuyuruEk,
  DuyuruHedefi,
  DuyuruOkuma,
  Grup,
  GrupAyrinti,
  KisiBilgi,
  ListeKisi,
  Unvan,
  UnvanGrubu,
  KopruYonetimOzeti,
  KvkkBasvuru,
  KvkkBasvuruKaydi,
  KvkkTur,
  YoneticiOzeti,
  YoneticilerOzeti,
  YonetimOzeti,
} from '@sydv/shared';
import { AgHatasi, type Ag } from './ag';

/**
 * Sunucuya doğrudan geçen istekler: yerel durum (kimlik, geçmiş, kişi listesi) tutmaz, yalnızca yolu ve gövdeyi kurar.
 * Yerel durumu değiştiren işler (mesaj, favori, engel, PIN isteyenler) Cekirdek'tedir.
 */
export class SunucuIstekleri {
  /** `ag` her çağrıda sorulur: oturum açık değilse anlaşılır bir hata fırlatır. */
  constructor(private readonly ag: () => Pick<Ag, 'istek' | 'ikiliGonder' | 'duyuruDosyaYukle' | 'duyuruDosyaIndir'>) {}

  /* ---------- Kişiler ---------- */

  ara(q: string) {
    return this.ag().istek<AramaSonucu>(`/api/ara?q=${encodeURIComponent(q)}`);
  }

  vakifPersonel(id: number) {
    return this.ag().istek<UnvanGrubu[]>(`/api/vakif/${id}/personel`);
  }

  engellenenler() {
    return this.ag().istek<ListeKisi[]>('/api/engellenenler');
  }

  async fotoYukle(jpeg: Buffer) {
    await this.ag().ikiliGonder('/api/foto', 'PUT', jpeg, 'image/jpeg');
  }

  async fotoKaldir() {
    await this.ag().istek('/api/foto', 'DELETE');
  }

  /* ---------- Cihazlar ---------- */

  cihazIstekleri() {
    return this.ag().istek<CihazIstegi[]>('/api/cihaz/istekler');
  }

  cihazlarim() {
    return this.ag().istek<Cihazim[]>('/api/cihazlarim');
  }

  cihazKapat(id: number) {
    return this.ag().istek(`/api/cihaz/${id}`, 'DELETE');
  }

  /* ---------- Vakıf değişikliği ve müdür işlemleri ---------- */

  async vakifDegistir(vakifId: number, unvan: Unvan) {
    await this.ag().istek('/api/vakif-degistir', 'POST', { vakif_id: vakifId, unvan });
  }

  basvurum() {
    return this.ag().istek<Basvurum | null>('/api/basvurum');
  }

  async basvurudanVazgec() {
    await this.ag().istek('/api/basvurum', 'DELETE');
  }

  /** Yönetim ucu; `vakifId` verilirse (Köprü yöneticisi) işlem o vakıf için yapılır. */
  private yonetimYolu(yol: string, vakifId?: number) {
    return vakifId === undefined ? yol : `${yol}?vakif=${vakifId}`;
  }

  yonetim(vakifId?: number) {
    return this.ag().istek<YonetimOzeti>(this.yonetimYolu('/api/yonetim', vakifId));
  }

  async basvuruOnayla(id: number, bilgi: BasvuruBilgi, vakifId?: number) {
    await this.ag().istek(this.yonetimYolu(`/api/basvuru/${id}/onay`, vakifId), 'POST', bilgi);
  }

  async basvuruReddet(id: number, vakifId?: number) {
    await this.ag().istek(this.yonetimYolu(`/api/basvuru/${id}/ret`, vakifId), 'POST');
  }

  async davetUret(vakifId?: number, mudur = false) {
    return (await this.ag().istek<{ kod: string }>(this.yonetimYolu('/api/davet', vakifId), 'POST', { mudur })).kod;
  }

  async davetIptal(id: number, vakifId?: number) {
    await this.ag().istek(this.yonetimYolu(`/api/davet/${id}`, vakifId), 'DELETE');
  }

  async uyeDuzelt(id: number, bilgi: KisiBilgi, vakifId?: number) {
    await this.ag().istek(this.yonetimYolu(`/api/uye/${id}`, vakifId), 'PUT', bilgi);
  }

  async uyeCikar(id: number, vakifId?: number) {
    await this.ag().istek(this.yonetimYolu(`/api/uye/${id}/cikar`, vakifId), 'POST');
  }

  async mudurAyarla(vakifId: number, uyeId: number, mudur: boolean, unvan?: Unvan) {
    await this.ag().istek(this.yonetimYolu(`/api/uye/${uyeId}/mudur`, vakifId), 'POST', { mudur, unvan });
  }

  async sorumluAyarla(uyeId: number, sorumlu: boolean, vakifId?: number) {
    await this.ag().istek(this.yonetimYolu(`/api/uye/${uyeId}/sorumlu`, vakifId), 'PUT', { sorumlu });
  }

  yoneticiVakiflar(q: string, il?: string) {
    const ilde = il === undefined ? '' : `&il=${encodeURIComponent(il)}`;
    return this.ag().istek<YoneticiOzeti>(`/api/yonetici/vakiflar?q=${encodeURIComponent(q)}${ilde}`);
  }

  yoneticiOzet() {
    return this.ag().istek<KopruYonetimOzeti>('/api/yonetici/ozet');
  }

  /* Kişisel veri başvurusu (KVKK m.13). */
  kvkkBasvurularim() {
    return this.ag().istek<KvkkBasvuru[]>('/api/kvkk/basvurularim');
  }

  kvkkBasvur(tur: KvkkTur, metin: string) {
    return this.ag().istek<KvkkBasvuru>('/api/kvkk/basvuru', 'POST', { tur, metin });
  }

  async kvkkGoruldu() {
    await this.ag().istek('/api/kvkk/goruldu', 'POST');
  }

  /** Kurucu (veri sorumlusu): bütün başvurular. */
  kvkkListe() {
    return this.ag().istek<KvkkBasvuruKaydi[]>('/api/kurucu/kvkk');
  }

  async kvkkCevapla(id: number, cevap: string) {
    await this.ag().istek(`/api/kurucu/kvkk/${id}/cevap`, 'POST', { cevap });
  }

  /** Kurucu: yöneticiler ve işlem kaydı. */
  yoneticiler() {
    return this.ag().istek<YoneticilerOzeti>('/api/kurucu/yoneticiler');
  }

  /* ---------- Duyurular (şifresiz; sunucuda saklanır) ---------- */

  duyurular() {
    return this.ag().istek<Duyuru[]>('/api/duyurular');
  }

  /** Önce ekler yüklenir, sonra duyuru yazılır; yarım kalan ekleri sunucu bir gün sonra siler. */
  async duyuruYaz(hedef: DuyuruHedefi, metin: string, ek: DuyuruEk = {}, yollar: string[] = []) {
    const dosyalar: string[] = [];
    for (const y of yollar) dosyalar.push(await this.ag().duyuruDosyaYukle(y, basename(y)));
    await this.ag().istek('/api/duyuru', 'POST', { hedef, metin, ...ek, dosyalar });
  }

  duyuruDosyaIndir(dosyaId: string, hedef: string) {
    return this.ag().duyuruDosyaIndir(dosyaId, hedef);
  }

  async duyuruOkudum(id: number) {
    await this.ag().istek(`/api/duyuru/${id}/okudum`, 'POST');
  }

  async duyuruOy(id: number, secenekler: number[]) {
    await this.ag().istek(`/api/duyuru/${id}/oy`, 'POST', { secenekler });
  }

  async duyuruDuzenle(id: number, metin: string) {
    await this.ag().istek(`/api/duyuru/${id}`, 'PUT', { metin });
  }

  async duyuruSabitle(id: number, sabit: boolean) {
    await this.ag().istek(`/api/duyuru/${id}/sabit`, 'PUT', { sabit });
  }

  duyuruOkuma(id: number) {
    return this.ag().istek<DuyuruOkuma>(`/api/duyuru/${id}/okuma`);
  }

  async duyuruOkundu() {
    await this.ag().istek('/api/duyurular/okundu', 'POST');
  }

  async duyuruSil(id: number) {
    await this.ag().istek(`/api/duyuru/${id}`, 'DELETE');
  }

  duyuruIller() {
    return this.ag().istek<string[]>('/api/duyuru/iller');
  }

  async duyuruKitle(hedef: DuyuruHedefi, ek: Pick<DuyuruEk, 'vakif_id' | 'unvanlar' | 'iller'> = {}) {
    return (await this.ag().istek<{ sayi: number }>('/api/duyuru/kitle', 'POST', { hedef, ...ek })).sayi;
  }

  async duyuruBitis(id: number, gun: number) {
    await this.ag().istek(`/api/duyuru/${id}/bitis`, 'PUT', { gun });
  }

  async duyuruHatirlat(id: number) {
    return (await this.ag().istek<{ sayi: number }>(`/api/duyuru/${id}/hatirlat`, 'POST')).sayi;
  }

  /* ---------- Gruplar ---------- */

  /** Grup ayrıntısı; üyesi değilsem (ya da grup yoksa) null. Ağ ve sunucu hataları olduğu gibi fırlatılır. */
  async grup(grupId: number): Promise<GrupAyrinti | null> {
    try {
      return await this.ag().istek<GrupAyrinti>(`/api/grup/${grupId}`);
    } catch (e) {
      if (e instanceof AgHatasi && e.kod === 404) return null;
      throw e;
    }
  }

  grupOlustur(ad: string, uyeler: number[], coklu = false) {
    return this.ag().istek<Grup>('/api/grup', 'POST', { ad, uyeler, ...(coklu ? { coklu } : {}) });
  }

  async grupAdDegistir(grupId: number, ad: string) {
    await this.ag().istek(`/api/grup/${grupId}`, 'PUT', { ad });
  }

  async grupUyeEkle(grupId: number, kisiId: number) {
    await this.ag().istek(`/api/grup/${grupId}/uye`, 'POST', { kullanici_id: kisiId });
  }

  async grupUyeCikar(grupId: number, kisiId: number) {
    await this.ag().istek(`/api/grup/${grupId}/uye/${kisiId}`, 'DELETE');
  }
}

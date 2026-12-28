import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import {
  ACK_UST,
  grupMu,
  grupSohbeti,
  sohbetGrubu,
  type CihazIstegi,
  type Durum,
  type Duyuru,
  KOSUL_SURUM,
  KVKK_CEVAP_GUN,
  type Grup,
  type GrupAyrinti,
  type KayitYanit,
  type ListeKisi,
  type SunucuMesaj,
  type VakifSecenegi,
  type YoneticiSablonu,
} from '@sydv/shared';
import type { Hatirlatici } from '../hatirlatma';
import { kaldirmaBilgisi } from '../kaldirma';
import { DUYURU_GECIKME_UST, okunmamisDuyurular, okunmamisToplami, okunmamisUygula, PIN_HAK, type Asama, type Bekleme, type Ben, type GirisIstegi, type KilitBilgisi, type KilitNedeni, type KisiListesi, type Olay, type PinSonucu } from '../ortak';
import { Ag, AgHatasi, onbellegiTemizle } from './ag';
import { atomikYaz } from './atomik';
import { anahtariHazirla, emanetOku, emanetSil, emanetVar, emanetYaz, gecmisDizini, hatirlaticiYolu, kimlikOku, kimlikSil, kimlikYaz, listeYolu, signalYolu, type Emanet, type Kimlik } from './depo';
import { Gecmis, type DepoKayit } from './gecmis';
import { Hatirlaticilar } from './hatirlatici';
import { hazir, yerelAnahtarUret, yerelCoz, yerelSifrele } from './kripto';
import { gunluk, hataMetni, yutVeKaydet } from './gunluk';
import { pinDene, pinOzeti, pinUygunsuz } from './pin';
import { KisiDeposu, type SakliUyeler } from './kisiDeposu';
import { DepoOkunamadi, SignalDepo } from './signal';
import { IsSirasi } from './sira';
import { Mesajlasma, SOHBETSIZ, type Bildirim, type Zarf } from './mesajlasma';
import { SunucuIstekleri } from './sunucu';

/**
 * Programın beyni: kimlik, şifreleme, ağ ve yerel geçmiş burada; pencereler yalnızca bu sınıfın
 * olaylarını gösterir. Gizli anahtarlar hiçbir zaman pencere sürecine geçmez.
 */
export class Cekirdek extends EventEmitter<{
  olay: [Olay];
  bildirim: [Bildirim];
  /** Zamanı gelen hatırlatıcıların bildirimi (kilitliyken içeriksiz); kilit açıksa uyarı penceresi de açılır. */
  hatirlatma: [{ baslik: string; metin: string }];
  /** Sunucunun bildirdiği yayındaki program sürümü. */
  surum: [string];
}> {
  private kimlik: Kimlik | null = null;
  /**
   * Açık oturum: sunucu bağlantısı, şifreli yerel geçmiş, mesajlaşma ve hatırlatıcılar birlikte kurulur, birlikte
   * bırakılır. Köprü kilitliyken de açıktır.
   */
  private oturum: { ag: Ag; gecmis: Gecmis; mesaj: Mesajlasma; hatirlatici: Hatirlaticilar } | null = null;
  /** Signal oturum durumu her mesajda ilerler: şifreleme, çözme ve sunucu mesajları sırayla işlenir. */
  private readonly sira = new IsSirasi();
  /** Art arda gelen zarfların toplandığı, işlenmeye henüz başlamamış parti. */
  private zarfPartisi: Zarf[] | null = null;
  private sirala<T>(ad: string, f: () => Promise<T>): Promise<T> {
    // Araya giren iş partiyi kapatır: işler, zarflar kuyruğa tek tek girseydi hangi sırayla yürüyecekse o sırayla yürür.
    this.zarfPartisi = null;
    return this.sira.ekle(ad, f);
  }
  ben: Ben | null = null;
  /** Kişi listesi durumu; durumları sunucudan izlenir. */
  private kisiler = new KisiDeposu();
  private tumuZamanlayici: NodeJS.Timeout | null = null;
  /** Yerel durum tutmayan sunucu istekleri (yönetim, duyuru, grup, arama...). */
  readonly sunucu = new SunucuIstekleri(() => this.bagliAg);
  /** Sohbet penceresi şu an önde olan kişi: bildirimi ve okunmamış sayacını atlar. */
  ondekiSohbet: number | null = null;

  constructor(private readonly adres: string) {
    super();
  }

  /** Sunucu bağlantısı; oturum açık değilse null. */
  private get ag(): Ag | null {
    return this.oturum?.ag ?? null;
  }

  /** Sunucu bağlantısı; oturum açık değilse anlaşılır bir hata verir. */
  private get bagliAg(): Ag {
    if (!this.oturum) throw new Error('Sunucuya bağlı değilsiniz');
    return this.oturum.ag;
  }

  /** Bu cihazın kimliği; hesap bu bilgisayardan kaldırıldıysa anlaşılır bir hata verir. */
  private get acikKimlik(): Kimlik {
    if (!this.kimlik) throw new Error('Bu bilgisayarda açık bir Köprü hesabı yok');
    return this.kimlik;
  }

  /** Şifreli yerel geçmiş; oturum (PIN) açık değilse anlaşılır bir hata verir. */
  private get gecmis(): Gecmis {
    if (!this.oturum) throw new Error('Oturum açık değil');
    return this.oturum.gecmis;
  }

  /** Mesajlaşma; oturum (PIN) açık değilse anlaşılır bir hata verir. */
  get mesaj(): Mesajlasma {
    if (!this.oturum) throw new Error('Oturum açık değil');
    return this.oturum.mesaj;
  }

  /** Bu bilgisayarın hatırlatıcıları; oturum (PIN) açık değilse anlaşılır bir hata verir. */
  get hatirlatici(): Hatirlaticilar {
    if (!this.oturum) throw new Error('Oturum açık değil');
    return this.oturum.hatirlatici;
  }

  /** Zamanı gelmiş, bekleyen hatırlatıcıların sayısı: uyarı penceresi buna göre açılır, boyutlanır ve kapanır. */
  get bekleyenHatirlatici(): number {
    return this.oturum?.hatirlatici.vadesiGelenSayisi() ?? 0;
  }

  /**
   * Zamanı gelen hatırlatıcılar. Köprü kilitliyken bildirim içerik göstermez ve acil hatırlatıcılar ısrar etmez
   * (kimse yokken bildirim birikmesin); kilit açılınca bekleyenler uyarı penceresinde görünür.
   */
  private hatirlat(liste: Hatirlatici[], israr: boolean) {
    this.yay({ t: 'hatirlaticilar' });
    // Köprü başka bilgisayarda kullanılıyor: uyarı orada çıkar (bkz. etkinAyarla).
    if (this.etkinBaska !== null) return;
    if (!this.kilitAcik) {
      if (!israr) this.emit('hatirlatma', { baslik: 'Hatırlatıcı', metin: 'Zamanı gelen hatırlatıcınız var' });
      return;
    }
    const [ilk, ...diger] = liste;
    if (!ilk) return;
    if (diger.length === 0) return void this.emit('hatirlatma', { baslik: ilk.onem === 'acil' ? 'Acil hatırlatıcı' : 'Hatırlatıcı', metin: ilk.baslik });
    const adlar = liste.slice(0, 3).map((h) => h.baslik).join(', ');
    this.emit('hatirlatma', { baslik: `${liste.length} hatırlatıcının zamanı geldi`, metin: liste.length > 3 ? `${adlar}…` : adlar });
  }

  private yay(o: Olay) {
    if (o.t === 'mesaj') {
      const { dosya_gizli: _, ...kayit } = o.kayit as DepoKayit;
      o = { ...o, kayit };
    }
    this.emit('olay', o);
  }

  private benAyarla(ben: Ben) {
    this.ben = ben;
    this.yay({ t: 'ben', ben });
  }

  /**
   * Köprü kilitliyken bildirim mesaj içeriği göstermez (bkz. Bildirim.kilitliyken). Köprü başka bilgisayarda
   * kullanılıyorsa bildirim, ses ve yanıp sönme orada olur; burada yalnızca hesabın güvenliğiyle ilgili olanlar çıkar.
   */
  private bildir(b: Bildirim) {
    if (this.etkinBaska !== null && !b.onemli) return;
    this.emit('bildirim', !this.kilitAcik && b.kilitliyken ? { ...b, metin: b.kilitliyken } : b);
  }

  /* ---------- Hatırlatıcı eşitleme ---------- */

  private esitlemeZamani: NodeJS.Timeout | null = null;

  /**
   * Hatırlatıcılarda bu bilgisayarda yapılan değişiklikler öteki bilgisayarlara gider. Kısa bir beklemeyle toplanır:
   * başlık yazılırken her duraklamadaki kayıt ayrı mesaj olmaz. `hemen`: bağlantı kuruldu ya da dosya okundu.
   * Bağlantı yoksa beklenir; değişiklik dosyada işaretli kalır, bağlanınca gider.
   */
  private hatirlaticiEsitle(hemen: boolean) {
    if (this.esitlemeZamani) clearTimeout(this.esitlemeZamani);
    this.esitlemeZamani = setTimeout(
      () => {
        this.esitlemeZamani = null;
        const o = this.oturum;
        const d = o?.hatirlatici.bekleyenDegisim();
        if (!o || !d || !o.ag.bagli) return;
        o.mesaj.hatirlaticiGonder(d).catch(yutVeKaydet('hatırlatıcı eşitleme'));
      },
      hemen ? 0 : HATIRLATICI_ESITLEME_MS,
    );
  }

  /* ---------- Etkin bilgisayar ---------- */

  /**
   * Hesabın etkin bilgisayarı en son PIN girilendir. Öteki bilgisayarlar kilitlenir ve bildirim göstermez; mesajları
   * almayı sürdürür. Bu alan, Köprü'nün şu an kullanıldığı başka bilgisayarın adıdır; bu bilgisayar etkinse null.
   */
  get etkinBaska(): string | null {
    return this.kimlik?.etkin_baska ?? null;
  }

  /** PIN girildi ama sunucu bu bilgisayarı henüz etkin bildirmedi: bağlanınca (yeniden) bildirilir. */
  private etkinIstegi = false;

  /** Köprü bu bilgisayarda kullanılmaya başlandı (PIN girildi): bağlantı yoksa da hemen etkin sayılır. */
  private async buradaKullan() {
    this.etkinIstegi = true;
    this.etkinBildir();
    await this.etkinAyarla(null);
  }

  private etkinBildir() {
    if (this.etkinIstegi) this.oturum?.ag.gonder({ t: 'etkin' });
  }

  /** Sunucu etkin bilgisayarı bildirdi. `null`: hiçbiri seçilmemiş (ya da oturumu kapanmış); o zaman bu da etkin davranır. */
  private async etkinCihaz(cihazId: number | null, ad: string | null) {
    const bu = cihazId === null || cihazId === this.kimlik?.cihaz_id;
    // PIN'den sonra gönderilen istek sunucuda işlenmeden önceki bilgi (bağlanırken gelir) bu bilgisayarı kilitlemez.
    if (this.etkinIstegi) {
      if (cihazId === this.kimlik?.cihaz_id) this.etkinIstegi = false;
      return;
    }
    await this.etkinAyarla(bu ? null : ad || 'başka bir bilgisayar');
  }

  private async etkinAyarla(baska: string | null) {
    const kimlik = this.kimlik;
    if (!kimlik || (kimlik.etkin_baska ?? null) === baska) return;
    const etkinOldu = baska === null;
    if (baska === null) delete kimlik.etkin_baska;
    else kimlik.etkin_baska = baska;
    await kimlikYaz(kimlik);
    if (baska !== null) this.kilitle('baska');
    this.yay({ t: 'etkin', baska });
    // Bu bilgisayar pasifken uyarmayan hatırlatıcılar şimdi uyarır.
    if (etkinOldu) this.oturum?.hatirlatici.uyarilariYenile();
  }

  /** Bir sohbete bağlı olmayan bildirim: tıklanınca ana pencere açılır. */
  private genelBildirim(baslik: string, metin: string, kilitliyken?: string, onemli?: true) {
    this.bildir({ sohbetId: SOHBETSIZ, baslik, metin, kilitliyken, onemli });
  }

  /**
   * Köprü kilidi: PIN girilene kadar pencereler içerik göstermez. Oturum kilitliyken de açıktır: mesajlar alınır,
   * geçmişe yazılır ve içeriksiz bildirimle haber verilir.
   */
  private kilitAcik = false;
  /** Kilit ekranı yazar; program PIN'le açılırken 'acilis'. */
  private kilitNedeni: KilitNedeni = 'acilis';
  /**
   * Okunmamış duyurular: liste her alındığında (bkz. duyurular) yenilenir, arada gelen duyuru olayları uygulanır (olay
   * değişikliği taşır). Kilit ekranı sayıyı buradan gösterir; her olayda listeyi sunucudan istemez.
   */
  private okunmamisDuyuruKumesi: ReadonlySet<number> = new Set();
  get okunmamisDuyuru(): number {
    return this.okunmamisDuyuruKumesi.size;
  }

  /** Duyuru listesi; okunmamışlar buradan yenilenir. Pencereler listeyi bununla ister. */
  async duyurular(): Promise<Duyuru[]> {
    const liste = await this.sunucu.duyurular();
    this.okunmamisDuyuruKumesi = okunmamisDuyurular(liste);
    return liste;
  }

  private duyuruZamanlayici: NodeJS.Timeout | null = null;
  /**
   * Kilitliyken pencere duyuru listesini istemez (kilit ekranı yalnızca sayıyı gösterir). Bağlantı kurulunca, kopukken
   * kaçan olaylar için sayı bir kez buradan tazelenir; sunucu yeniden başladığında kilitli bütün programlar aynı anda
   * istemesin diye rastgele bir süre beklenir.
   */
  private kilitliykenDuyurulariTazele() {
    if (this.asama !== 'kilitli' || this.duyuruZamanlayici) return;
    this.duyuruZamanlayici = setTimeout(() => {
      this.duyuruZamanlayici = null;
      if (this.asama !== 'kilitli') return;
      this.duyurular().then(() => this.yay({ t: 'duyuru' }), yutVeKaydet('duyuru sayısı'));
    }, Math.random() * DUYURU_GECIKME_UST);
  }

  /**
   * Kilit ekranının gösterdikleri. Hesabın öteki bilgisayarları sunucudan sorulur (bağlantı yoksa bilinmiyor); okunmamış
   * duyuru sayısı bellekteki sayıdır (bkz. okunmamisDuyuruKumesi); ad, vakıf ve fotoğraf son bilinen profilden. Yalnızca
   * sayılar gider: kimden geldiği, metni, hatırlatıcının başlığı PIN'den sonra görünür.
   */
  async kilitBilgisi(bostaDk: number): Promise<KilitBilgisi> {
    const ben = this.ben;
    const bagli = this.oturum?.ag.bagli ?? false;
    const dene = async <T>(f: () => Promise<T>): Promise<T | null> => {
      try {
        return await f();
      } catch {
        return null;
      }
    };
    const [cihazlar, foto] = await Promise.all([bagli ? dene(() => this.sunucu.cihazlarim()) : null, ben ? this.foto(ben.id, ben.foto) : null]);
    return {
      ben: ben ? { ad: ben.ad, soyad: ben.soyad, vakif: ben.vakif.ad, foto } : null,
      neden: this.kilitNedeni,
      bostaDk,
      mesaj: okunmamisToplami(this.kisiListesi()),
      duyuru: this.okunmamisDuyuru,
      hatirlatici: this.bekleyenHatirlatici,
      kalanHak: Math.max(0, PIN_HAK - (this.kimlik?.pin_hata ?? 0)),
      baska: this.etkinBaska,
      kaldirma: kaldirmaBilgisi(ben, cihazlar),
    };
  }

  get asama(): Asama {
    if (!this.kimlik) return 'giris';
    if (this.kimlik.onay_bekliyor) return 'onay_bekliyor';
    if (!this.kimlik.pin) return 'pin_olustur';
    return this.kilitAcik ? 'hazir' : 'kilitli';
  }

  /* ---------- PIN ---------- */

  /** 4 haneli PIN belirlenir (ilk girişten sonra bir kez). */
  async pinOlustur(pin: string) {
    const kimlik = this.kimlik;
    if (!kimlik || kimlik.pin) throw new Error('PIN zaten belirlenmiş');
    // Giriş onaylanmadan PIN belirlenmez: oturum (ve bu bilgisayarda saklanan geçmiş; bkz. emanetiSonuclandir) ancak onaydan sonra açılır.
    if (kimlik.onay_bekliyor) throw new Error('Giriş henüz onaylanmadı');
    const hata = pinUygunsuz(pin);
    if (hata) throw new Error(hata);
    kimlik.pin = pinOzeti(pin);
    kimlik.pin_hata = 0;
    await kimlikYaz(kimlik);
    try {
      await this.kilidiAc();
    } catch (e) {
      // PIN belirlendi ama oturum şu an açılamadı: kilit ekranına geçilir, PIN girilince yeniden denenir.
      this.yay({ t: 'asama', asama: this.asama });
      throw e;
    }
  }

  /** PIN doğrulaması (kurallar: pin.ts → pinDene). 5. yanlışta bu bilgisayardaki kullanıcı kaldırılır. */
  private async pinDenetle(pin: string): Promise<PinSonucu> {
    const kimlik = this.kimlik;
    if (!kimlik?.pin) return { ok: false, kalan: 0, kaldirildi: true };
    const r = pinDene(kimlik, pin);
    if (!r.ok && r.kaldir) {
      await this.kaldir();
      return { ok: false, kalan: 0, kaldirildi: true };
    }
    if (r.kaydet) await kimlikYaz(kimlik);
    return r.ok ? { ok: true } : { ok: false, kalan: r.kalan, kaldirildi: false };
  }

  async pinGir(pin: string): Promise<PinSonucu> {
    const r = await this.pinDenetle(pin);
    if (r.ok) await this.kilidiAc();
    return r;
  }

  /** PIN'i değiştirir: mevcut PIN doğrulanır (yanlışı hakka sayılır). `yeni` verilmezse yalnızca doğrulama yapılır. */
  async pinDegistir(eski: string, yeni?: string): Promise<PinSonucu> {
    // Yeni PIN kurala uymuyorsa mevcut PIN hiç denenmez: hak boşa gitmez.
    const hata = yeni === undefined ? null : pinUygunsuz(yeni);
    if (hata) throw new Error(hata);
    const r = await this.pinDenetle(eski);
    if (!r.ok || yeni === undefined) return r;
    const kimlik = this.kimlik!;
    kimlik.pin = pinOzeti(yeni);
    await kimlikYaz(kimlik);
    return r;
  }

  /** Köprü'yü kilitler (boşta kalınca, Windows kilitlenince ya da elle): oturum açık kalır, pencereler PIN ister. */
  kilitle(neden: KilitNedeni = 'elle') {
    if (this.asama !== 'hazir') return;
    this.kilitNedeni = neden;
    this.kilitAcik = false;
    this.ondekiSohbet = null;
    this.yay({ t: 'asama', asama: this.asama });
  }

  private async kilidiAc() {
    this.kilitAcik = true;
    // Kilit açılınca duyuru listesini pencere kendisi ister: kilitliyken kurulan tazeleme beklemez.
    if (this.duyuruZamanlayici) clearTimeout(this.duyuruZamanlayici);
    this.duyuruZamanlayici = null;
    try {
      if (!this.oturum) await this.oturumuAc();
    } catch (e) {
      this.kilitAcik = false;
      throw e;
    }
    // Açılırken hesap bu bilgisayardan kalktı (ör. şifreleme dosyası bozuk): giriş ekranı duyuruldu, yinelenmez.
    if (!this.oturum) return;
    await this.buradaKullan();
    this.yay({ t: 'asama', asama: this.asama });
  }

  /* ---------- Başlatma ve giriş ---------- */

  async baslat() {
    await hazir;
    this.kimlik = await kimlikOku();
    if (!this.kimlik) await anahtariHazirla().catch(() => {});
    if (this.kimlik?.onay_bekliyor) this.onayiBekle();
    // PIN beklenirken de bağlanılır: mesajlar alınır, bildirim gelir. Oturum şimdi açılamazsa PIN girilince yeniden denenir.
    if (this.asama === 'kilitli') await this.oturumuAc().catch(yutVeKaydet('açılışta oturum'));
  }

  /* ---------- Giriş onayı (kendi cihazından ya da müdürden) ---------- */

  private onayZamanlayici: NodeJS.Timeout | null = null;

  /**
   * Hesabın başka bir cihazı ya da vakıf müdürü bu girişi onaylayana kadar birkaç saniyede bir sorulur.
   * Onaylanınca PIN belirlenir; reddedilir ya da süresi dolarsa (token geçersizleşir) giriş ekranına dönülür.
   */
  private onayiBekle() {
    if (this.onayZamanlayici) return;
    const dene = async () => {
      const kimlik = this.kimlik;
      if (!kimlik?.onay_bekliyor) return this.onayBeklemeyiBitir();
      try {
        const { onayli } = await new Ag(kimlik.sunucu, kimlik.token).istek<{ onayli: boolean }>('/api/cihaz/durum');
        if (!onayli || this.kimlik !== kimlik) return;
        delete kimlik.onay_bekliyor;
        delete kimlik.bekleyen;
        delete kimlik.onay_kodu;
        await kimlikYaz(kimlik);
        this.onayBeklemeyiBitir();
        this.yay({ t: 'asama', asama: this.asama });
      } catch (e) {
        if (!(e instanceof AgHatasi && e.kod === 401)) return; // ağ hatası: sonra yeniden denenir
        this.onayBeklemeyiBitir();
        if (kimlik.bekleyen === 'mudur' || kimlik.bekleyen === 'yonetici')
          this.genelBildirim('Başvuru onaylanmadı', 'Başvurunuz reddedildi ya da süresi doldu.');
        else this.genelBildirim('Giriş onaylanmadı', 'Giriş isteğiniz diğer cihazdan reddedildi ya da süresi doldu.');
        await this.yerelTemizle();
      }
    };
    this.onayZamanlayici = setInterval(() => void dene(), 4000);
  }

  private onayBeklemeyiBitir() {
    if (this.onayZamanlayici) clearInterval(this.onayZamanlayici);
    this.onayZamanlayici = null;
  }

  bekleme(): Bekleme | null {
    const k = this.kimlik;
    return k?.onay_bekliyor ? { tur: k.bekleyen ?? 'cihaz', kod: k.onay_kodu ?? null } : null;
  }

  /** Onaylı cihazda: hesaba eklenmek isteyen cihazları pencereye bildirir. */
  private async istekleriYay() {
    const liste = await this.bagliAg.istek<CihazIstegi[]>('/api/cihaz/istekler');
    this.yay({ t: 'cihaz_istekleri', liste });
    // Bilgisayar adını isteği yapan taraf bildirir: kilitliyken (başkası da görebilir) bildirimde yer almaz.
    if (liste.length > 0)
      this.genelBildirim(
        'Yeni giriş isteği',
        `${liste.at(-1)!.ad} adlı bilgisayardan hesabınıza giriş yapılmak isteniyor.`,
        'Hesabınıza yeni bir bilgisayardan giriş yapılmak isteniyor.',
        true,
      );
  }

  /**
   * Yeni cihazımı onaylar ve bu cihazdaki mesaj geçmişini ona aktarır. Önce PIN doğrulanır: onaylanan bilgisayar hesabın
   * bütün mesajlarını alır, açık bırakılmış bilgisayardan başkası onaylayamasın. `tasin`: bu bilgisayar artık
   * kullanılmayacak; yeni bilgisayar geçmişi içe alınca buradaki oturumu kapatır (bkz. Mesajlasma.gecmisIceAl).
   */
  async cihazOnayla(id: number, tasin: boolean, pin: string): Promise<PinSonucu> {
    const r = await this.pinDenetle(pin);
    if (!r.ok) return r;
    // Bu bilgisayardan PIN ile onaylanan cihaz için "yeni bilgisayar eklendi" uyarısı gösterilmez.
    await this.mesaj.anahtarlar.onaylarken(id, () => this.bagliAg.istek(`/api/cihaz/${id}/onay`, 'POST'));
    await this.istekleriYay();
    if (tasin) {
      this.acikKimlik.tasinma = id;
      await kimlikYaz(this.acikKimlik);
    }
    await this.gecmisAktar(id);
    return { ok: true };
  }

  /** Bu bilgisayardaki mesaj geçmişini öteki bilgisayarıma gönderir; taşındığım bilgisayara taşınma işaretiyle. */
  gecmisAktar(cihazId: number): Promise<number> {
    return this.mesaj.gecmisAktar(cihazId, { tasinma: this.kimlik?.tasinma === cihazId });
  }

  /**
   * Hesabıma başka yerden eklenen bilgisayarları tanıdığımı bildirir: uyarı kalkar, bu bilgisayardaki geçmiş onlara da
   * gider. Tanınmamış bilgisayara geçmiş kendiliğinden gönderilmez: hesabı ele geçirmiş biri olabilir.
   */
  async cihazlariTanidim() {
    const yeniler = this.mesaj.anahtarlar.yeniCihazlar();
    await this.mesaj.anahtarlar.tanindi();
    for (const id of yeniler) await this.gecmisAktar(id).catch(yutVeKaydet('geçmiş aktarımı'));
  }

  async cihazReddet(id: number) {
    await this.bagliAg.istek(`/api/cihaz/${id}/ret`, 'POST');
    await this.istekleriYay();
  }

  /**
   * İlk giriş: T.C., ad, soyad, ünvan ve davet kodu (ya da başvurulan vakıf). Sunucu kişiyi hemen üye yapar ya da
   * girişi onaya bırakır (hesabın çalışan cihazı varsa o cihaz, yoksa vakıf müdürü).
   */
  katil(istek: GirisIstegi) {
    // Giriş ekranı metinler kabul edilmeden bu isteği göndermez (Giris.tsx).
    return this.girisYap('/api/katil', { ...istek, kosul: KOSUL_SURUM });
  }

  /**
   * Hesabım var, bu bilgisayarı ekle: yalnızca T.C. sorulur. Giriş, hesabın açık olduğu öteki bilgisayardan onay bekler;
   * öyle bir bilgisayar yoksa sunucu geri çevirir ve kişi üyelik formuyla devam eder.
   */
  bilgisayarEkle(tc: string) {
    return this.girisYap('/api/cihaz/ekle', { tc });
  }

  /** Bu bilgisayarda Signal kimliği üretir, isteği gönderir ve dönen hesabı (onay bekliyor olabilir) kaydeder. */
  private async girisYap(yol: string, istek: object) {
    // Giriş yalnızca bu bilgisayarda hesap yokken yapılır. Hesap varken (Köprü kilitliyken de) gelen giriş isteği
    // kimliği PIN'siz yenisiyle değiştirir, açık duran oturumu da ("onay bekliyor" aşamasında kilit denetimi
    // olmadığından) PIN sorulmadan kullanılır kılardı. Süren bir giriş varken ikincisi de başlamaz.
    if (this.kimlik || this.girisSuruyor) throw new Error('Bu bilgisayarda zaten bir hesap var');
    this.girisSuruyor = true;
    try {
      await hazir;
      // Az önce kaldırılan hesabın dosyaları silinirken yenisi yazılmasın; onun yarıda kalan oturum açılışı da bitsin,
      // yoksa yeni hesap kendi oturumunu açmak yerine o açılışı beklerdi.
      await this.temizlik;
      await this.oturumAcilisi?.catch(() => {});
      // Bu bilgisayarda oturumu kapanmış bir hesabın geçmişi duruyorsa (emanet) onun anahtarı kullanılır: giriş yapan
      // aynı kişiyse geçmişi bu anahtarla geri açılır. Kim olduğu ancak sunucunun yanıtıyla belli olur, karar giriş
      // onaylanıp oturum ilk açıldığında verilir (bkz. emanetiSonuclandir).
      const yerel_anahtar = (await emanetOku())?.yerel_anahtar ?? yerelAnahtarUret();
      // Signal kimliği bu cihazda üretilir; sunucuya yalnızca açık anahtarlar gider.
      const { paket } = await SignalDepo.yeni(signalYolu(), yerel_anahtar);
      const y = await Ag.acik<KayitYanit>(this.adres, yol, { ...istek, cihaz_adi: hostname().slice(0, 100), paket });
      this.kimlik = {
        sunucu: this.adres,
        token: y.token,
        kullanici_id: y.kullanici_id,
        cihaz_id: y.cihaz_id,
        yerel_anahtar,
        bilinen: {},
        ...(y.onay_bekliyor ? { onay_bekliyor: true, bekleyen: y.bekleyen ?? 'cihaz', onay_kodu: y.onay_kodu } : {}),
      };
      await kimlikYaz(this.kimlik);
      this.kilitAcik = false;
      if (this.kimlik.onay_bekliyor) this.onayiBekle();
      this.yay({ t: 'asama', asama: this.asama });
    } finally {
      this.girisSuruyor = false;
    }
  }

  private girisSuruyor = false;

  vakifAra(q: string) {
    return Ag.acik<VakifSecenegi[]>(this.adres, `/api/vakiflar?q=${encodeURIComponent(q)}`);
  }

  /* ---------- Vakıf değişikliği ve müdür işlemleri ---------- */

  private async benYenile() {
    this.benAyarla(await this.bagliAg.istek<Ben>('/api/ben'));
    // Vakıf değiştiyse vakıf grubu da değişmiştir.
    await this.gruplariGetir().catch(yutVeKaydet('gruplar'));
    this.kisileriYay();
  }

  async kodKullan(kod: string) {
    await this.bagliAg.istek('/api/kod', 'POST', { kod });
    await this.benYenile();
  }

  /** Hesabımın başka bir bilgisayarındaki oturumu kapatır. Önce PIN doğrulanır: açık bırakılmış bilgisayardan başkası yapamasın. */
  async cihazKapat(id: number, pin: string): Promise<PinSonucu> {
    const r = await this.pinDenetle(pin);
    if (!r.ok) return r;
    await this.sunucu.cihazKapat(id);
    return { ok: true };
  }

  /** Kurucu: üyeye yetki verir ya da (sablon null) kaldırır. Önce PIN doğrulanır. */
  async yoneticiAyarla(id: number, sablon: YoneticiSablonu | null, iller: string[], pin: string): Promise<PinSonucu> {
    const r = await this.pinDenetle(pin);
    if (!r.ok) return r;
    await this.bagliAg.istek(`/api/kurucu/yonetici/${id}`, 'PUT', { sablon, iller });
    return { ok: true };
  }

  /** Vakıf sorumlusu atar ya da sorumluluğu kaldırır. Önce PIN doğrulanır. */
  async sorumluAyarla(uyeId: number, sorumlu: boolean, pin: string, vakifId?: number): Promise<PinSonucu> {
    const r = await this.pinDenetle(pin);
    if (!r.ok) return r;
    await this.sunucu.sorumluAyarla(uyeId, sorumlu, vakifId);
    return { ok: true };
  }

  async kosulKabul() {
    await this.bagliAg.istek('/api/kosul', 'POST');
    await this.benYenile();
  }

  /** Kişisel veri başvurularım. Pencere açılınca gelen cevaplar görülmüş sayılır: ana ekrandaki şerit kalkar. */
  async kvkkBasvurularim() {
    const liste = await this.sunucu.kvkkBasvurularim();
    if (this.ben?.kvkk_yanit) {
      await this.sunucu.kvkkGoruldu();
      await this.benYenile();
    }
    return liste;
  }

  /** Veri sorumlusunun cevabı; bekleyen başvuru sayısı (rozet) yenilenir. */
  async kvkkCevapla(id: number, cevap: string) {
    await this.sunucu.kvkkCevapla(id, cevap);
    await this.benYenile();
  }

  /** Hesabı sunucudan siler; bu bilgisayardaki kimlik ve geçmiş de silinir. Önce PIN doğrulanır. */
  async hesapSil(pin: string): Promise<PinSonucu> {
    const r = await this.pinDenetle(pin);
    if (!r.ok) return r;
    await this.bagliAg.istek('/api/hesap', 'DELETE');
    await this.yerelTemizle();
    return { ok: true };
  }

  /** "Hesabımı bu bilgisayardan kaldır": sunucudaki cihaz kaydı iptal edilir, yerel kimlik ve geçmiş silinir. */
  async kaldir() {
    const kimlik = this.kimlik;
    // Oturum açılamamışsa da (ör. onay beklerken) cihaz kaydı sunucuda iptal edilir.
    const ag = this.ag ?? (kimlik ? new Ag(kimlik.sunucu, kimlik.token) : null);
    if (ag) await ag.istek('/api/cihaz', 'DELETE').catch(yutVeKaydet('cihaz iptali'));
    await this.yerelTemizle();
  }

  /** Süren (ya da biten) yerel temizlik; bkz. yerelTemizle. */
  private temizlik: Promise<void> = Promise.resolve();

  /**
   * Bu bilgisayardaki hesabı ve verisini siler. Kaldırma isteği sürerken sunucu soketi "cihaz iptal" koduyla kapatır:
   * iki yol da buraya gelir, hangisinin önce geleceği belli değildir. İkincisi yeni temizlik başlatmaz, süreni bekler.
   */
  private yerelTemizle(emanet?: Emanet): Promise<void> {
    if (this.kimlik) this.temizlik = this.yereliSil(emanet);
    return this.temizlik;
  }

  /**
   * `emanet`: oturum, geçmişe dokunulmadan kapanıyor (süresi doldu ya da Signal durumu kayboldu); geçmiş silinmez,
   * anahtarı emanete yazılır (bkz. depo.ts → Emanet).
   */
  private async yereliSil(emanet?: Emanet) {
    const kimlik = this.kimlik;
    this.onayBeklemeyiBitir();
    const hatirlatici = this.oturum?.hatirlatici;
    this.oturum?.ag.kapat();
    this.oturum?.mesaj.kapat();
    this.oturum = null;
    this.zarfPartisi = null;
    this.kimlik = null;
    this.kilitAcik = false;
    this.etkinIstegi = false;
    if (this.esitlemeZamani) clearTimeout(this.esitlemeZamani);
    this.esitlemeZamani = null;
    this.ben = null;
    this.kisiler.temizle();
    if (this.tumuZamanlayici) clearInterval(this.tumuZamanlayici);
    this.tumuZamanlayici = null;
    this.fotolar.clear();
    // Süren hatırlatıcı yazması biter, yenisi başlamaz: dosya silindikten sonra yeniden oluşmasın.
    await hatirlatici?.kapat();
    try {
      // Emanet varken kimlikSil geçmişe, hatırlatıcılara ve saklı listeye dokunmaz. Önce emanet yazılır: yazılamazsa
      // (disk dolu) hiçbir şey silinmez, hesap yerinde kalır; PIN girilince ya da program açılınca yeniden denenir.
      if (emanet)
        await emanetYaz(emanet).catch((e: unknown) => {
          this.kimlik = kimlik;
          throw e;
        });
      await kimlikSil();
      // Önbellekteki fotoğraflar da bu kullanıcının verisidir. Silinemezse kimlik yine silinmiş kalır.
      await onbellegiTemizle().catch(yutVeKaydet('önbellek temizliği'));
    } finally {
      this.yay({ t: 'asama', asama: this.asama });
    }
  }

  /**
   * Emanet (bkz. depo.ts → Emanet), girişten sonra oturum ilk açılırken sonuçlanır: giriş onaylanmış, hesabın kimin
   * olduğu kesinleşmiştir. Aynı kişiyse geçmişi, hatırlatıcıları ve saklı listesi olduğu gibi kalır (anahtarı girişte
   * alındı); başkasıysa önceki kişinin verisi silinir. Onay beklerken vazgeçilen ya da reddedilen giriş buraya gelmez:
   * emanet durur, sahibi sonra yeniden giriş yapabilir. Dosyalar okunmadan önce çalışır: başkası öncekinin verisini açamaz.
   */
  private async emanetiSonuclandir(kimlik: Kimlik) {
    if (!emanetVar()) return;
    const e = await emanetOku();
    await emanetSil(e?.kullanici_id !== kimlik.kullanici_id || e.yerel_anahtar !== kimlik.yerel_anahtar);
  }

  /**
   * Bu bilgisayarda oturumu kapanmış bir hesabın saklanan geçmişi var mı (giriş ekranı haber verir). `sil`: kullanıcı
   * yeniden giriş yapmayacak, saklananlar silinsin. Yalnızca bu bilgisayarda hesap yokken silinir.
   */
  async saklanan(sil?: boolean): Promise<boolean> {
    // Oturum az önce kapandıysa emanet yazılırken sorulmuş olabilir: süren temizlik beklenir.
    await this.temizlik;
    if (sil) {
      if (this.kimlik || this.girisSuruyor) throw new Error('Bu bilgisayarda zaten bir hesap var');
      await emanetSil(true);
    }
    return emanetVar();
  }

  private oturumAcilisi: Promise<void> | null = null;
  /**
   * Oturumu açar; açılış sürerken gelen ikinci istek aynı açılışı bekler. Açılış birkaç saniye sürebilir (Signal durumu ve
   * bütün sohbet dosyaları okunur) ve program açılırken başlar: kullanıcı o sırada PIN girerse ikinci bir oturum (ikinci
   * bağlantı, ikinci Signal deposu, ikinci geçmiş önbelleği) açılırdı; iki bağlantı birbirini düşürür, iki depo aynı
   * dosyalara yazardı.
   */
  private oturumuAc(): Promise<void> {
    return (this.oturumAcilisi ??= this.oturumuKur().finally(() => (this.oturumAcilisi = null)));
  }

  /**
   * Signal durumu yok ya da bozuk: bu cihaz kimliğiyle artık mesajlaşılamaz, yeniden giriş gerekir. Geçmiş ve
   * hatırlatıcılar ondan bağımsızdır, silinmez; aynı kişi girişi onaylanınca geri alır (bkz. depo.ts → Emanet). Önce
   * sunucudaki cihaz kaydı kapatılır: açık kalsaydı yeni giriş, artık açılamayan bu bilgisayarın onayını beklerdi. Sunucuya
   * ulaşılamazsa hiçbir şey değişmez, PIN girilince yeniden denenir.
   */
  private async signalKayboldu(kimlik: Kimlik) {
    try {
      await new Ag(kimlik.sunucu, kimlik.token).istek('/api/cihaz', 'DELETE');
    } catch (e) {
      // 401: kayıt zaten kapalı (ör. önceki denemenin yanıtı gelmeden bağlantı koptu).
      if (!(e instanceof AgHatasi && e.kod === 401))
        throw new Error('Şifreleme dosyası bozulmuş; yeniden giriş yapmanız gerekiyor ama şu an sunucuya ulaşılamıyor. Bağlantınızı denetleyip yeniden deneyin.', { cause: e });
    }
    if (this.kimlik !== kimlik) return;
    await this.yerelTemizle({ kullanici_id: kimlik.kullanici_id, yerel_anahtar: kimlik.yerel_anahtar });
    // Temizlikten sonra: giriş ekranına geçilince açık bildirimler kapatılır.
    this.genelBildirim(
      'Oturumunuz kapandı',
      'Bu bilgisayardaki şifreleme dosyası bozulduğu için oturumunuz kapandı. Yeniden giriş yapın; mesaj geçmişiniz ve hatırlatıcılarınız korunur.',
      undefined,
      true,
    );
  }

  private async oturumuKur(): Promise<void> {
    const kimlik = this.acikKimlik;
    await this.emanetiSonuclandir(kimlik);
    const gecmis = new Gecmis(gecmisDizini(), kimlik.yerel_anahtar);
    let signal: SignalDepo;
    try {
      signal = await SignalDepo.ac(signalYolu(), kimlik.yerel_anahtar);
    } catch (e) {
      // Dosya yalnızca şu an okunamıyorsa (kilitli) hiçbir şey silinmez; kullanıcı yeniden dener.
      if (e instanceof DepoOkunamadi) {
        gunluk(e.message);
        throw new Error('Şifreleme verisi şu an okunamıyor. Birkaç saniye sonra yeniden deneyin.', { cause: e });
      }
      gunluk(`signal durumu açılamadı, yeniden giriş gerekiyor: ${hataMetni(e)}`);
      return this.signalKayboldu(kimlik);
    }
    const ag = new Ag(kimlik.sunucu, kimlik.token);
    const mesaj = new Mesajlasma({
      kimlik,
      ag,
      gecmis,
      signal,
      kisiler: this.kisiler,
      sirala: (ad, f) => this.sirala(ad, f),
      yay: (o) => this.yay(o),
      bildirim: (b) => this.bildir(b),
      ondeki: () => this.ondekiSohbet,
      kisiyiTani: (id) => this.kisiyiTani(id),
      kisileriYay: () => this.kisileriYay(),
      gruplariGetir: () => this.gruplariGetir(),
      listeyiYenile: () => this.yenile(),
      // Hatırlatıcı servisi mesajlaşmadan sonra kurulur; aktarım ve eşitleme oturum açıkken yürür.
      hatirlaticilar: () => this.hatirlatici.hepsiniVer(),
      hatirlaticilariBirlestir: (d) => this.hatirlatici.birlestir(d),
      hatirlaticiGonderildi: (d) => void this.oturum?.hatirlatici.gonderildi(d).catch(yutVeKaydet('hatırlatıcı eşitleme')),
    });
    // Program kapanmadan önce sunucuya ulaşmamış mesajlar bağlanınca gönderilir.
    await mesaj.bekleyenleriYukle();
    const hatirlatici = new Hatirlaticilar(hatirlaticiYolu(), kimlik.yerel_anahtar, {
      uyar: (liste, israr) => this.hatirlat(liste, israr),
      degisti: () => this.yay({ t: 'hatirlaticilar' }),
      esitle: () => this.hatirlaticiEsitle(false),
    });
    // Dosyalar okunurken hesap bu bilgisayardan kaldırılmış olabilir (5. yanlış PIN, "PIN'imi unuttum"): silinen hesabın
    // oturumu kurulmaz. Kurulsaydı kapatanı kalmaz, sonra giriş yapanın oturumunun yerini tutardı.
    if (this.kimlik !== kimlik) return mesaj.kapat();
    this.oturum = { ag, gecmis, mesaj, hatirlatici };
    // Oturumu bekletmez: dosya şu an okunamıyorsa hatırlatıcı ekranı açılınca yeniden denenir. Program kapanmadan önce
    // öteki bilgisayarlara gidemeyen değişiklikler okununca gönderilir.
    hatirlatici.hazirla().then(() => this.hatirlaticiEsitle(true), yutVeKaydet('hatırlatıcılar'));
    // Sunucuya ulaşılamasa da sohbetler ve son bilinen kişiler görünür; bağlanınca liste sunucudan yenilenir.
    await this.sakliListeyiYukle().catch(yutVeKaydet('saklı liste'));
    await this.okunmamislariKur().catch(yutVeKaydet('okunmamışlar'));
    // Bu arada kaldırıldıysa oturum kapatılmıştır: yeniden bağlanılmaz, az önce yüklenen saklı liste de bırakılır.
    if (this.ag !== ag) {
      this.kisiler.temizle();
      this.ben = null;
      return;
    }
    ag.on('mesaj', (m) => this.sunucudanGeldi(mesaj, m));
    ag.on('bagli', () => {
      this.yay({ t: 'baglanti', bagli: true });
      this.yenile().catch(yutVeKaydet('liste yenileme'));
      mesaj.baglandi();
      this.kilitliykenDuyurulariTazele();
      this.etkinBildir();
      this.hatirlaticiEsitle(true);
      // Yeni bağlantı sunucuda "kullanılıyor" sayılır; bu bilgisayar boştaysa yeniden bildirilir.
      if (this.bosta) ag.gonder({ t: 'bosta', bosta: true });
      this.baglantiAni(kimlik, mesaj).catch(yutVeKaydet('eksik geçmiş isteği'));
    });
    ag.on('koptu', () => {
      this.yay({ t: 'baglanti', bagli: false });
      this.baglantiAni(kimlik, null).catch(yutVeKaydet('bağlantı anı'));
    });
    ag.on('oturum_suresi', () => {
      // Bu bilgisayar uzun süredir açılmadığı için sunucu oturumunu kapattı (bakım temizliği). Yeniden giriş gerekir ama
      // buradaki geçmiş ve hatırlatıcılar silinmez: sunucuda yedekleri yoktur, tek bilgisayarı olan için geri gelmezdi.
      if (this.ag !== ag) return;
      this.yerelTemizle({ kullanici_id: kimlik.kullanici_id, yerel_anahtar: kimlik.yerel_anahtar })
        .then(() =>
          this.genelBildirim(
            'Oturumunuz kapandı',
            'Bu bilgisayarda Köprü uzun süredir açılmadığı için oturumunuz kapandı. Yeniden giriş yapın; mesaj geçmişiniz ve hatırlatıcılarınız korunur.',
            undefined,
            true,
          ),
        )
        .catch(yutVeKaydet('süresi dolan oturum'));
    });
    ag.on('oturum_gecersiz', () => {
      // Cihaz başka yerden kaldırıldı ya da kişi vakıftan çıkarıldı: yeniden giriş gerekir.
      if (this.ag !== ag) return;
      // Bu bilgisayardan "taşınıyorum" denmişti: oturumu, geçmişi içe alan yeni bilgisayar kapattı.
      if (kimlik.tasinma !== undefined) this.genelBildirim('Hesabınız taşındı', 'Hesabınız yeni bilgisayarınıza taşındı; bu bilgisayardaki oturum kapatıldı.', undefined, true);
      this.yerelTemizle().catch(yutVeKaydet('yerel temizlik'));
    });
    ag.baglan();
    if (TUM_KULLANICILAR && !this.tumuZamanlayici)
      this.tumuZamanlayici = setInterval(() => {
        void this.tumunuGetir()
          .then(() => this.gruplariGetir().catch(() => {}))
          .then(() => (this.kisileriYay(), this.izle()));
      }, 5 * 60 * 1000);
  }

  private bosta = false;

  /**
   * Bu bilgisayar bir süredir kullanılmıyor (ya da yeniden kullanılıyor). Hesabın seçili durumu değişmez: sunucu, hesabı
   * ancak bağlı bütün bilgisayarları boştaysa "Dışarıda" gösterir.
   */
  bostaBildir(bosta: boolean) {
    this.bosta = bosta;
    this.ag?.gonder({ t: 'bosta', bosta });
  }

  /**
   * Bağlantının kurulduğu ya da koptuğu anı kaydeder. Bağlantı kurulurken (`mesaj` verilir) önceki an EKSIK_ESIK_MS'ten
   * eskiyse sunucu o aradaki bekleyen mesajları silmiş olabilir: eksikler hesabın öteki bilgisayarlarından istenir.
   */
  private async baglantiAni(kimlik: Kimlik, mesaj: Mesajlasma | null) {
    if (this.kimlik !== kimlik) return;
    const onceki = kimlik.son_baglanti;
    kimlik.son_baglanti = new Date().toISOString();
    await kimlikYaz(kimlik);
    // Saatler bilgisayarlar arasında tam uyuşmayabilir: bir gün öncesinden istenir, olan mesaj yeniden yazılmaz.
    if (mesaj && onceki && Date.now() - Date.parse(onceki) > EKSIK_ESIK_MS) await mesaj.gecmisIste(new Date(Date.parse(onceki) - GUN_MS).toISOString());
  }

  /** Kişileri verilen listeyle, sohbetleri ve son mesaj özetlerini yerel geçmişle kurar. */
  private async listeyiKur(kisiler: ListeKisi[]): Promise<number[]> {
    const sohbetler = await this.gecmis.sohbetIdleri();
    this.kisiler.yenidenKur(kisiler, sohbetler);
    for (const id of sohbetler.slice(0, 200)) {
      // Dosyası şu an okunamayan sohbet listede özetsiz durur; ötekiler etkilenmez.
      const son = await this.gecmis.sonu(id).catch(yutVeKaydet(`geçmiş okunamadı (${id})`));
      if (son) this.kisiler.ozetAyarla(id, son);
    }
    return this.kisiler.sohbetleriSirala();
  }

  /**
   * Okunmamış sayılarını geçmişten kurar: hangi mesajın okunduğu geçmişte yazılıdır. Sayı yalnızca bellekte dururken
   * program her yeniden başladığında (her güncellemede, bütün bilgisayarlarda) "Okunmamış" işaretleri kayboluyordu.
   * Oturum açılırken, bağlanmadan önce bir kez çalışır; oturum boyunca sayı canlı güncellenir (gelen mesaj artırır,
   * okuma sıfırlar). Sonradan yeniden hesaplanmaz: süren bir okuma ya da o an gelen mesajla yarışırdı.
   */
  private async okunmamislariKur() {
    for (const id of (await this.gecmis.sohbetIdleri()).slice(0, 200)) {
      const okunmamis = await this.gecmis.okunmamislar(id).catch(yutVeKaydet(`geçmiş okunamadı (${id})`));
      if (okunmamis) this.kisiler.okunmamisAyarla(id, okunmamis.length);
    }
    this.kisileriYay();
  }

  /** Son başarılı yenilemede saklanan profil ve kişiler; kimsenin durumu bilinmediği için herkes çevrimdışı görünür. */
  private async sakliListeyiYukle() {
    const ham = await readFile(listeYolu(), 'utf8').catch(() => null);
    if (!ham) return;
    const s = JSON.parse(yerelCoz(ham.trim(), this.acikKimlik.yerel_anahtar)) as SakliListe;
    const kisiler = s.kisiler.map((k): ListeKisi => ({ ...k, durum: 'cevrimdisi' }));
    await this.listeyiKur(kisiler);
    const tumu = new Set(s.tumu);
    this.kisiler.tumunuAyarla(kisiler.filter((k) => tumu.has(k.id)));
    this.kisiler.gruplariAyarla(s.gruplar, s.eskiGruplar ?? []);
    this.kisiler.cokluUyeleriAl(s.cokluUyeler ?? []);
    this.benAyarla(s.ben);
    this.kisileriYay();
  }

  private listeSaklama: Promise<void> = Promise.resolve();

  /** Yazmalar sıraya girer: liste yenilenirken gelen grup haberi aynı dosyayı aynı anda yazmasın. */
  private listeyiSakla(): Promise<void> {
    return (this.listeSaklama = this.listeSaklama
      .catch(() => {})
      .then(async () => {
        if (!this.ben || !this.kimlik) return;
        const { kisiler, gruplar, eskiGruplar, tumu } = this.kisiler.liste();
        const s: SakliListe = { ben: this.ben, kisiler, gruplar, eskiGruplar, tumu, cokluUyeler: this.kisiler.cokluUyeleriVer() };
        await atomikYaz(listeYolu(), yerelSifrele(JSON.stringify(s), this.kimlik.yerel_anahtar));
      }));
  }

  private async yenile() {
    const ag = this.bagliAg;
    this.benAyarla(await ag.istek<Ben>('/api/ben'));
    const sohbetler = await this.listeyiKur(await ag.istek<ListeKisi[]>('/api/favoriler'));
    // Favori olmayan son sohbetlerin ve listede ifadesi yazan grup üyelerinin kişi bilgileri (en çok 100). Okunmamış
    // mesajı olanlar önce: bilgisi gelmeyen kişinin satırı çizilemez, sayısı ise görev çubuğunda kalırdı.
    const eksik = [...new Set([...this.kisiler.okunmamisOlanlar(), ...sohbetler.slice(0, 100), ...this.kisiler.adsizlar()])]
      .filter((id) => id > 0 && !this.kisiler.has(id))
      .slice(0, 100);
    if (eksik.length > 0)
      for (const kisi of await ag.istek<ListeKisi[]>(`/api/kisiler?id=${eksik.join(',')}`).catch(yutVeKaydet('sohbet kişileri')) ?? [])
        this.kisiler.ayarla(kisi);
    await this.tumunuGetir();
    await this.gruplariGetir().catch(yutVeKaydet('gruplar'));
    this.kisileriYay();
    this.izle();
    this.listeyiSakla().catch(yutVeKaydet('liste saklama'));
    this.cokluUyeleriTazele().catch(yutVeKaydet('çoklu sohbet üyeleri'));
    await this.istekleriYay().catch(yutVeKaydet('cihaz istekleri'));
    await this.mesaj.anahtarlar.getir(this.acikKimlik.kullanici_id);
  }

  /** Geçici: kayıtlı herkes listelenir ve durumları izlenir; 5 dakikada bir tazelenir. */
  private async tumunuGetir() {
    if (!TUM_KULLANICILAR || !this.ag) return;
    const liste = await this.ag.istek<ListeKisi[]>('/api/kullanicilar').catch(() => null);
    if (!liste) return;
    this.kisiler.tumunuAyarla(liste);
  }

  private kisiYayiniBekliyor = false;

  /**
   * Kişi listesini pencerelere gönderir. Art arda gelen istekler (her durum değişikliği, her gelen mesaj) kısa bir
   * süre içinde tek yayında birleşir: liste her seferinde baştan kurulup bütün pencerelere kopyalanmaz.
   */
  private kisileriYay() {
    if (this.kisiYayiniBekliyor) return;
    this.kisiYayiniBekliyor = true;
    setTimeout(() => {
      this.kisiYayiniBekliyor = false;
      this.yay({ t: 'kisiler', ...this.kisiListesi() });
    }, 50);
  }

  kisiListesi(): KisiListesi {
    return { ...this.kisiler.liste(), sessiz: this.kimlik?.sessiz ?? [] };
  }

  /** Sohbeti bu bilgisayarda sessize alır ya da sesini açar. */
  async sessizeAl(sohbetId: number, sessiz: boolean) {
    const k = this.acikKimlik;
    const diger = (k.sessiz ?? []).filter((x) => x !== sohbetId);
    k.sessiz = sessiz ? [...diger, sohbetId] : diger;
    await kimlikYaz(k);
    this.kisileriYay();
  }

  /** Bilinen kişilerin durum değişiklikleri sunucudan istenir. */
  private izle() {
    this.ag?.gonder({ t: 'izle', kullanici_idler: this.kisiler.izlenecekler() });
  }

  /** Bilinmeyen biriyle ilk sohbette kişi bilgisini alır ve listeye ekler. */
  private async kisiyiTani(id: number): Promise<ListeKisi | null> {
    const bilinen = this.kisiler.get(id);
    if (bilinen) return bilinen;
    const kisi = await this.ag?.istek<ListeKisi>(`/api/kisi/${id}`).catch(() => null);
    if (!kisi) return null;
    this.kisiGuncelle(kisi);
    return kisi;
  }

  private kisiGuncelle(k: ListeKisi) {
    this.kisiler.ayarla(k);
    this.kisileriYay();
    this.izle();
  }

  /* ---------- Sunucudan gelenler ---------- */

  /**
   * Sunucudan gelen mesaj kuyruğa girer. Art arda gelen zarflar (açılıştaki birikim, kalabalık gruptan dönen teslim
   * bilgileri) tek işte toplanır: Signal durumu zarf başına değil parti sonunda bir kez diske yazılır, onay tek mesajla
   * gider. Zamanlayıcı yoktur: parti, önceki iş sürerken gelenlerden kendiliğinden oluşur; kuyruk boşsa tek zarf beklemez.
   */
  private sunucudanGeldi(mesaj: Mesajlasma, m: SunucuMesaj) {
    if (m.t !== 'zarf') return void this.sirala(`sunucu mesajı (${m.t})`, () => this.sunucuMesaji(m)).catch(yutVeKaydet(`sunucu mesajı (${m.t})`));
    if (this.zarfPartisi && this.zarfPartisi.length < ACK_UST) return void this.zarfPartisi.push(m);
    const parti = [m];
    void this.sirala('zarflar', () => {
      // İşlenmeye başlayan parti kapanır; bu sırada gelen zarflar sonraki partide toplanır.
      if (this.zarfPartisi === parti) this.zarfPartisi = null;
      return mesaj.zarflariIsle(parti);
    }).catch(yutVeKaydet('sunucu mesajı (zarf)'));
    this.zarfPartisi = parti;
  }

  private async sunucuMesaji(m: Exclude<SunucuMesaj, Zarf>) {
    switch (m.t) {
      case 'gonderildi':
        return this.mesaj.gonderildi(m.mesaj_id);
      case 'hata':
        if (m.mesaj_id) await this.mesaj.reddedildi(m.mesaj_id, m.kod);
        return;
      case 'durum': {
        if (m.kullanici_id === this.ben?.id) {
          return this.benAyarla({ ...this.ben, durum: m.durum, durum_mesaji: m.mesaj });
        }
        if (this.kisiler.durumDegisti(m.kullanici_id, m.durum, m.mesaj, m.son_gorulme)) this.kisileriYay();
        return;
      }
      case 'durumlar': {
        for (const d of m.liste) this.kisiler.durumDegisti(d.kullanici_id, d.durum, d.mesaj, d.son_gorulme);
        this.kisileriYay();
        // Bu liste izleme isteğinin yanıtıdır: sunucu cihaz değişikliklerini ancak bundan sonra haber verir. Daha önce
        // giriş yapmış alıcının haberi kaçmış olabilir; onu bekleyen mesajlar bir kez daha denenir.
        this.mesaj.alicilariDene();
        return;
      }
      case 'yaziyor':
        if (m.kullanici_id === this.kimlik?.kullanici_id) return;
        return this.yay(m.grup_id ? { t: 'yaziyor', kisi_id: grupSohbeti(m.grup_id), yazan: m.kullanici_id } : { t: 'yaziyor', kisi_id: m.kullanici_id });
      case 'surum':
        return void this.emit('surum', m.surum);
      case 'etkin_cihaz':
        return this.etkinCihaz(m.cihaz_id, m.ad);
      case 'cihaz_onay_istegi':
        return this.istekleriYay();
      case 'yonetim':
        this.genelBildirim(...yonetimBildirimi(m));
        return this.yay({ t: 'yonetim' });
      case 'kvkk':
        // Bildirim içerik taşımaz: başvurunun konusu ve cevabı yalnızca pencerede görünür.
        if (m.olay === 'basvuru') this.genelBildirim('Kişisel veri başvurusu', `Yeni bir başvuru geldi. ${KVKK_CEVAP_GUN} gün içinde cevaplanmalı.`);
        else this.genelBildirim('Kişisel veri başvurunuz cevaplandı', 'Cevabı Ayarlar → Kişisel veri başvurusu’nda okuyabilirsiniz.');
        await this.benYenile();
        return this.yay({ t: 'kvkk' });
      case 'cihazlar_degisti':
        return this.mesaj.cihazlarDegisti(m.kullanici_id);
      case 'duyuru': {
        const { yeni, ...degisim } = m;
        if (yeni) {
          const tur = yeni.hatirlatma ? 'Duyuru hatırlatması' : yeni.onemli ? 'Önemli duyuru' : 'Duyuru';
          this.genelBildirim(`${tur}: ${yeni.yazan}`, yeni.metin, 'Yeni duyuru');
        }
        this.okunmamisDuyuruKumesi = okunmamisUygula(this.okunmamisDuyuruKumesi, degisim);
        return this.yay(degisim);
      }
      case 'grup_degisti':
        this.mesaj.anahtarlar.grupUnut(m.grup_id);
        await this.gruplariGetir();
        this.kisileriYay();
        await this.cokluUyeleriIsle(m.grup_id).catch(yutVeKaydet('çoklu sohbet üyeleri'));
        // Çıkılan grubun adı yalnızca bu listede durur: program yeniden bağlanmadan kapanırsa da kaybolmasın.
        await this.listeyiSakla().catch(yutVeKaydet('liste saklama'));
        return this.yay({ t: 'grup', grup_id: m.grup_id });
      case 'profil_degisti': {
        if (m.kisi.id === this.ben?.id) {
          this.benAyarla({ ...this.ben, ...m.kisi });
          // Vakıf değişikliği onaylandıysa müdürlük de değişmiş olabilir; profil olayında o bilgi yoktur.
          return this.benYenile();
        }
        if (this.kisiler.profilDegisti(m.kisi)) this.kisileriYay();
        return;
      }
    }
  }

  /* ---------- Gruplar ---------- */

  private async gruplariGetir() {
    this.kisiler.gruplariAyarla(await this.bagliAg.istek<Grup[]>('/api/gruplar'));
  }

  /**
   * Çoklu sohbetin üyelerini sunucudan alır; son bilinenlere göre katılan ve ayrılan, yazışmaya bilgi satırı olarak düşer.
   * Sunucu kimin ne zaman ayrıldığını tutmaz: bu bilgisayar kapalıyken olan değişiklik, bağlanınca öğrenildiği anla yazılır.
   */
  private async cokluUyeleriIsle(grupId: number) {
    if (!this.kisiler.grup(grupId)?.coklu) return;
    const g = await this.sunucu.grup(grupId);
    if (!g) return;
    const { katilan, ayrilan } = this.kisiler.cokluUyeleriAyarla(grupId, g.uyeler);
    for (const ad of katilan) await this.mesaj.bilgi(grupSohbeti(grupId), `${ad} sohbete katıldı`);
    for (const ad of ayrilan) await this.mesaj.bilgi(grupSohbeti(grupId), `${ad} sohbetten ayrıldı`);
  }

  /** Bağlanınca: bu bilgisayar kapalıyken ya da bağlantı yokken değişen çoklu sohbetler. Grup haberleriyle aynı sırada işlenir. */
  private async cokluUyeleriTazele() {
    const degisen = this.kisiler.uyesiDegisenCoklular();
    if (degisen.length === 0) return;
    await this.sirala('çoklu sohbet üyeleri', async () => {
      for (const id of degisen) await this.cokluUyeleriIsle(id);
    });
    await this.listeyiSakla();
  }

  /** Sohbet, şu an üyesi olduğum bir çoklu sohbet mi. */
  cokluSohbetUyesi(sohbetId: number): boolean {
    return grupMu(sohbetId) && !!this.kisiler.grup(sohbetGrubu(sohbetId))?.coklu;
  }

  /** Kullanıcı çoklu sohbetten çıkar; üyesi değilse (bu arada sohbet kapandıysa) hiçbir şey olmaz. */
  async cokluSohbettenCik(sohbetId: number) {
    if (!this.ben || !this.cokluSohbetUyesi(sohbetId)) return;
    if (!this.bagliAg.bagli) throw new Error('Sohbetten çıkmak için sunucuya bağlı olmalısınız');
    await this.sunucu.grupUyeCikar(sohbetGrubu(sohbetId), this.ben.id);
  }

  /**
   * Üyesi olmadığım ama bu bilgisayarda yazışması duran grup (ayrıldım, çıkarıldım ya da sohbet kapandı): son bilinen
   * adı ve yazışmada mesajı olanlar. Üye listesi artık sunucudan alınamaz; yazanlar kişi olarak sorulur ki mesajların
   * üstünde adları görünsün.
   */
  async eskiGrup(grupId: number): Promise<GrupAyrinti | null> {
    const g = this.kisiler.eskiGruplar().find((x) => x.id === grupId);
    if (!g) return null;
    const yazanlar = new Set((await this.mesaj.gecmis(grupSohbeti(grupId))).flatMap((m) => (m.gonderen === undefined ? [] : [m.gonderen])));
    const kisiler = await Promise.all([...yazanlar].map((id) => this.kisiyiTani(id)));
    return { ...g, yonetici: false, uyeler: kisiler.flatMap((k) => (k ? [{ ...k, yonetici: false }] : [])) };
  }

  yaziyor(sohbetId: number) {
    if (grupMu(sohbetId)) return void this.ag?.gonder({ t: 'grup_yaziyor', grup_id: sohbetGrubu(sohbetId) });
    this.ag?.gonder({ t: 'yaziyor', kullanici_id: sohbetId });
  }

  /* ---------- Profil fotoğrafı ---------- */

  /** Kişi + sürüm → data URL; fotoğraf değişince sürüm değişir, eski kayıt kullanılmaz. */
  private fotolar = new Map<string, Promise<string | null>>();

  foto(kisiId: number, surum: number): Promise<string | null> {
    if (!surum || !this.ag) return Promise.resolve(null);
    const anahtar = `${kisiId}:${surum}`;
    let p = this.fotolar.get(anahtar);
    if (!p) {
      p = this.ag
        .ikiliAl(`/api/foto/${kisiId}?v=${surum}`, true)
        .then((b) => (b ? `data:image/jpeg;base64,${b.toString('base64')}` : null))
        .catch(() => {
          this.fotolar.delete(anahtar);
          return null;
        });
      this.fotolar.set(anahtar, p);
      if (this.fotolar.size > 1000) this.fotolar.delete(this.fotolar.keys().next().value!);
    }
    return p;
  }

  /* ---------- Kişiler ---------- */

  kisiGetir(id: number): Promise<ListeKisi | null> {
    return this.kisiyiTani(id);
  }

  async favoriEkle(id: number) {
    this.kisiGuncelle(await this.bagliAg.istek<ListeKisi>(`/api/favori/${id}`, 'POST'));
  }

  async favoriCikar(id: number) {
    this.kisiGuncelle(await this.bagliAg.istek<ListeKisi>(`/api/favori/${id}`, 'DELETE'));
  }

  async engelle(id: number) {
    this.kisiGuncelle(await this.bagliAg.istek<ListeKisi>(`/api/engel/${id}`, 'POST'));
  }

  async engelKaldir(id: number) {
    this.kisiGuncelle(await this.bagliAg.istek<ListeKisi>(`/api/engel/${id}`, 'DELETE'));
  }

  /** Görünürlük durumu; Çevrimdışı yalnızca görünmezliktir, kilitle ilgisi yoktur. */
  durumAyarla(durum: Durum, mesaj: string) {
    if (!this.ben) return;
    this.benAyarla({ ...this.ben, durum, durum_mesaji: mesaj });
    this.ag?.gonder({ t: 'durum', durum, mesaj });
  }

  /** Sunucuya şu an bağlı mı (kilit açılınca yeniden kurulan pencere sorar). */
  get bagli(): boolean {
    return this.ag?.bagli ?? false;
  }

}

/** Üyelik olayının bildirimi; `vakif` doluysa olay Köprü yöneticisine, vakfın adıyla gelmiştir. */
function yonetimBildirimi(m: Extract<SunucuMesaj, { t: 'yonetim' }>): [baslik: string, metin: string] {
  const basvuru = m.olay === 'basvuru';
  if (m.vakif !== undefined)
    return basvuru
      ? ['Müdürsüz vakfa başvuru', `${m.ad}, ${m.vakif} SYDV’ye katılmak istiyor. Köprü yönetiminden bakabilirsiniz.`]
      : ['Yeni üye', `${m.ad} davet koduyla ${m.vakif} SYDV’ye katıldı.`];
  return basvuru
    ? ['Yeni üyelik başvurusu', `${m.ad} vakfınıza katılmak istiyor. Vakıf yönetiminden onaylayabilirsiniz.`]
    : ['Yeni üye', `${m.ad} davet koduyla vakfınıza katıldı.`];
}

/** Diskte saklanan son bilinen liste (bkz. listeYolu). */
interface SakliListe {
  ben: Ben;
  kisiler: ListeKisi[];
  gruplar: Grup[];
  /** Üyeliği biten, yazışması duran grupların son bilinen bilgisi; bu alanı bilmeyen eski kayıtlı listede yoktur. */
  eskiGruplar?: Grup[];
  tumu: number[];
  /** Çoklu sohbetlerin son bilinen üyeleri; 0.1.105 ve öncesinin kaydettiği listede yoktur. */
  cokluUyeler?: SakliUyeler;
}

/** Geçici "Tüm kullanıcılar" bölümü; kullanıcı sayısı artınca false yapılır. */
const TUM_KULLANICILAR = true;

const GUN_MS = 24 * 60 * 60 * 1000;
/** Hatırlatıcı değişiklikleri bu kadar beklenip toplu gönderilir (bkz. hatirlaticiEsitle). */
const HATIRLATICI_ESITLEME_MS = 2000;
/**
 * Sunucu, bilgisayara ulaşmayan mesajları 30 gün bekletip siler. Bundan uzun süre (pay bırakılarak 29 gün) bağlanmayan
 * bilgisayar aradaki mesajları kaçırmış olabilir; eksikleri hesabın öteki bilgisayarlarından ister.
 */
const EKSIK_ESIK_MS = 29 * GUN_MS;

import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  CiphertextMessageType,
  Direction,
  ErrorCode,
  IdentityChange,
  IdentityKeyPair,
  IdentityKeyStore,
  KEMKeyPair,
  KEMPublicKey,
  KyberPreKeyRecord,
  KyberPreKeyStore,
  PreKeyBundle,
  PreKeyRecord,
  PreKeySignalMessage,
  PreKeyStore,
  PrivateKey,
  processPreKeyBundle,
  ProtocolAddress,
  PublicKey,
  SessionRecord,
  SessionStore,
  SignalMessage,
  signalDecrypt,
  signalDecryptPreKey,
  signalEncrypt,
  SignedPreKeyRecord,
  SignedPreKeyStore,
} from '@signalapp/libsignal-client';
import type { AnahtarPaketi, CihazPaketi } from '@sydv/shared';
import { atomikYaz, kilitliyseYineDene } from './atomik';
import { yutVeKaydet } from './gunluk';
import { b64, ub, yerelCoz, yerelSifrele } from './kripto';

/** Signal durum dosyası var ama şu an okunamıyor (kilitli, erişim yok): içerik bozuk değildir, yeniden denenebilir. */
export class DepoOkunamadi extends Error {}

/**
 * Çözme hatası oturumun bozulduğunu mu gösteriyor? Aynı mesajın ikinci kez gelmesi ve kimliği tutmayan gönderen
 * (taklit) oturumla ilgili değildir: bunlarda oturum sıfırlanmaz.
 */
export function oturumBozuk(e: unknown): boolean {
  const kod = (e as { code?: unknown } | null)?.code;
  return kod !== ErrorCode.DuplicatedMessage && kod !== ErrorCode.UntrustedIdentity;
}

/**
 * Signal adresi. libsignal cihaz numarası olarak yalnızca 1–127'yi kabul eder; sunucudaki cihaz kimliği ise bütün
 * kullanıcılar için ortak bir sayaçtır ve 127'yi çabuk geçer. Bu yüzden kullanıcı ve cihaz adın içindedir
 * ("kullanıcı.cihaz"), libsignal cihaz numarası hep 1'dir.
 *
 * libsignal adresi yalnızca ad bir ServiceId (UUID) ise mesaja bağlar; buradaki adlar öyle değildir. Adres bu yüzden
 * yalnızca aşağıdaki depolarda anahtar olarak kullanılır. Depo anahtarı adın kendisidir. 0.1.61'e kadar ad
 * "kullanıcı", cihaz numarası cihaz kimliğiydi ve anahtar yine "kullanıcı.cihaz" olurdu. Kurulu oturumlar ve bilinen
 * kimlikler bu yüzden olduğu gibi sürer. 0.1.61 ile yazışma da iki cihazın numarası 127'yi geçmedikçe bozulmaz
 * (signal.test.ts). Depo anahtarının biçimi değiştirilmemelidir.
 */
const depoAnahtari = (kullaniciId: number, cihazId: number) => `${kullaniciId}.${cihazId}`;
const SIGNAL_CIHAZ_NO = 1;
const adres = (kullaniciId: number, cihazId: number) => ProtocolAddress.new(depoAnahtari(kullaniciId, cihazId), SIGNAL_CIHAZ_NO);
/** `adres`in tersi: libsignal'in depolara verdiği adresin kullanıcısı ve cihazı. */
function adresinCihazi(a: ProtocolAddress): { kullaniciId: number; cihazId: number } {
  const [k, c] = a.name().split('.').map(Number);
  return { kullaniciId: k!, cihazId: c! };
}

/** Diskte (yerel anahtarla şifreli) tutulan Signal durumu; değerler base64. */
interface Durum {
  kimlik: string;
  kayit_no: number;
  imzali: Record<string, string>;
  kyber: Record<string, string>;
  onanahtar: Record<string, string>;
  sonraki_onanahtar: number;
  oturum: Record<string, string>;
  kimlikler: Record<string, string>;
  /** Çözülmüş ama işi bitmemiş zarfların içeriği (zarf kimliği → metin); bkz. SignalDepo.yarimSakla. */
  yarim?: Record<string, string>;
}

/** Gönderilecek Signal mesajı: tür (PreKey / Whisper) ve gövde. */
export interface SignalZarfi {
  t: number;
  v: string;
}

/**
 * Signal Protokolü (X3DH/PQXDH + Double Ratchet) depoları. Cihazın kimliği ve oturumları yalnızca
 * bu cihazda, yerel anahtarla şifreli bir dosyada durur. Tüm işlemler sırayla yapılmalıdır
 * (oturum durumu her mesajda ilerler); çağıran taraf bunu sağlar.
 */
export class SignalDepo {
  private constructor(
    private d: Durum,
    private readonly yol: string,
    private readonly anahtar: string,
  ) {}

  private kaydediliyor: Promise<void> = Promise.resolve();

  /**
   * İlk temasta beklenen kimlik: sunucunun yayımladığı cihaz kimlik anahtarı (base64).
   * Çekirdek /api/anahtarlar listesinden doldurur.
   */
  beklenenKimlik: (kullaniciId: number, cihazId: number) => string | undefined = () => undefined;

  /** Yeni cihaz kimliği ve sunucuya yüklenecek açık anahtar paketi. */
  static async yeni(yol: string, yerelAnahtar: string): Promise<{ depo: SignalDepo; paket: AnahtarPaketi }> {
    const kimlik = IdentityKeyPair.generate();
    const imzaliOzel = PrivateKey.generate();
    const imzaliImza = kimlik.privateKey.sign(imzaliOzel.getPublicKey().serialize());
    const imzali = SignedPreKeyRecord.new(1, Date.now(), imzaliOzel.getPublicKey(), imzaliOzel, imzaliImza);
    const kem = KEMKeyPair.generate();
    const kyberImza = kimlik.privateKey.sign(kem.getPublicKey().serialize());
    const kyber = KyberPreKeyRecord.new(1, Date.now(), kem, kyberImza);
    const depo = new SignalDepo(
      {
        kimlik: b64(kimlik.serialize()),
        kayit_no: randomInt(1, 16381),
        imzali: { 1: b64(imzali.serialize()) },
        kyber: { 1: b64(kyber.serialize()) },
        onanahtar: {},
        sonraki_onanahtar: 1,
        oturum: {},
        kimlikler: {},
      },
      yol,
      yerelAnahtar,
    );
    const onanahtarlar = depo.onanahtarUret(100);
    await depo.kaydet();
    return {
      depo,
      paket: {
        kimlik_pub: b64(kimlik.publicKey.serialize()),
        kayit_no: depo.d.kayit_no,
        imzali: { id: 1, pub: b64(imzali.publicKey().serialize()), imza: b64(imzaliImza) },
        kyber: { id: 1, pub: b64(kyber.publicKey().serialize()), imza: b64(kyberImza) },
        onanahtarlar,
      },
    };
  }

  static async ac(yol: string, yerelAnahtar: string): Promise<SignalDepo> {
    const ham = await kilitliyseYineDene(() => readFile(yol, 'utf8')).catch((e: NodeJS.ErrnoException) => {
      // Dosya yoksa kimlik gerçekten kullanılamaz; başka okuma hatası geçicidir ve veri silmeye gerekçe olamaz.
      throw e.code === 'ENOENT' ? e : new DepoOkunamadi(`Signal durumu okunamadı (${e.code ?? e.message})`);
    });
    const d = JSON.parse(yerelCoz(ham.trim(), yerelAnahtar)) as Durum;
    return new SignalDepo(d, yol, yerelAnahtar);
  }

  /** `tekYazmayla` sürerken yazmalar ertelenir; `kirli` en az bir yazma istendiğini gösterir. */
  private ertelenen: { kirli: boolean } | null = null;
  /** Son yazma başarısız oldu: diskteki durum eskidir, sonraki parti değişiklik yapmasa da yeniden yazar. */
  private diskEski = false;

  /**
   * İçindeki işlemlerin (birçok cihaza şifreleme, oturum kurma) durumunu sonda bir kez diske yazar. Yazma başarısız
   * olursa hata fırlatılır: çağıran, durum diske işlenmeden şifreli mesajı göndermemelidir.
   */
  async tekYazmayla<T>(f: () => Promise<T>): Promise<T> {
    if (this.ertelenen) return f();
    const e = (this.ertelenen = { kirli: false });
    try {
      return await f();
    } finally {
      this.ertelenen = null;
      if (e.kirli || this.diskEski) await this.kaydet();
    }
  }

  private kaydet(): Promise<void> {
    if (this.ertelenen) {
      this.ertelenen.kirli = true;
      return Promise.resolve();
    }
    const veri = yerelSifrele(JSON.stringify(this.d), this.anahtar);
    // Başarısız bir yazma sonrakileri engellemez: her yazma tüm durumu taşır, sıradaki eksik kalanı da diske işler.
    this.kaydediliyor = this.kaydediliyor
      .catch(() => {})
      .then(() => atomikYaz(this.yol, veri))
      .then(
        () => void (this.diskEski = false),
        (e: unknown) => {
          this.diskEski = true;
          throw e;
        },
      );
    return this.kaydediliyor;
  }

  /** Tek kullanımlık ön anahtar üretir (gizlileri depoda kalır), açık kısımlarını döner. */
  onanahtarUret(adet: number): { id: number; pub: string }[] {
    const sonuc: { id: number; pub: string }[] = [];
    for (let i = 0; i < adet; i++) {
      const id = this.d.sonraki_onanahtar;
      this.d.sonraki_onanahtar = id >= 0xffffff ? 1 : id + 1;
      const ozel = PrivateKey.generate();
      this.d.onanahtar[id] = b64(PreKeyRecord.new(id, ozel.getPublicKey(), ozel).serialize());
      sonuc.push({ id, pub: b64(ozel.getPublicKey().serialize()) });
    }
    return sonuc;
  }

  async onanahtarEkle(adet: number) {
    const l = this.onanahtarUret(adet);
    await this.kaydet();
    return l;
  }

  /**
   * Çözülen içeriği işi bitene (`yarimSil`) dek saklar. Signal durumu ilerlediği için aynı zarf ikinci kez çözülemez;
   * içerik işlenemezse (ör. geçmiş dosyası kilitli, disk dolu) sonraki deneme buradan sürer. Durumla aynı dosyada, onunla
   * birlikte yazılır ki biri diskteyken öteki eksik kalmasın.
   */
  async yarimSakla(zarfId: number, icerik: string) {
    (this.d.yarim ??= {})[zarfId] = icerik;
    await this.kaydet();
  }

  yarimAl(zarfId: number): string | undefined {
    return this.d.yarim?.[zarfId];
  }

  async yarimSil(zarfId: number) {
    if (this.yarimAl(zarfId) === undefined) return;
    delete this.d.yarim![zarfId];
    await this.kaydet();
  }

  oturumVar(kullaniciId: number, cihazId: number): boolean {
    return !!this.d.oturum[depoAnahtari(kullaniciId, cihazId)];
  }

  /** Bozulan oturumu bırakır; sonraki gönderimde karşı cihazın paketiyle yenisi kurulur. Cihazın bilinen kimliği durur. */
  async oturumSil(kullaniciId: number, cihazId: number) {
    delete this.d.oturum[depoAnahtari(kullaniciId, cihazId)];
    await this.kaydet();
  }

  /** Sunucudan alınan paketle karşı cihazla oturum kurar (X3DH + Kyber). */
  async oturumKur(kullaniciId: number, p: CihazPaketi, benKullanici: number, benCihaz: number) {
    const paket = PreKeyBundle.new(
      p.kayit_no,
      SIGNAL_CIHAZ_NO,
      p.onanahtar?.id ?? null,
      p.onanahtar ? PublicKey.deserialize(ub(p.onanahtar.pub)) : null,
      p.imzali.id,
      PublicKey.deserialize(ub(p.imzali.pub)),
      ub(p.imzali.imza),
      PublicKey.deserialize(ub(p.kimlik_pub)),
      p.kyber.id,
      KEMPublicKey.deserialize(ub(p.kyber.pub)),
      ub(p.kyber.imza),
    );
    const d = this.depolar();
    await processPreKeyBundle(paket, adres(kullaniciId, p.cihaz_id), adres(benKullanici, benCihaz), d.oturum, d.kimlik);
    await this.kaydet();
  }

  async sifrele(metin: Uint8Array<ArrayBuffer>, kullaniciId: number, cihazId: number, benKullanici: number, benCihaz: number): Promise<SignalZarfi> {
    const d = this.depolar();
    const m = await signalEncrypt(metin, adres(kullaniciId, cihazId), adres(benKullanici, benCihaz), d.oturum, d.kimlik);
    await this.kaydet();
    return { t: m.type(), v: b64(m.serialize()) };
  }

  async coz(z: SignalZarfi, kullaniciId: number, cihazId: number, benKullanici: number, benCihaz: number): Promise<Uint8Array> {
    const d = this.depolar();
    const gonderen = adres(kullaniciId, cihazId);
    const ben = adres(benKullanici, benCihaz);
    let acik: Uint8Array;
    if (z.t === CiphertextMessageType.PreKey)
      acik = await signalDecryptPreKey(PreKeySignalMessage.deserialize(ub(z.v)), gonderen, ben, d.oturum, d.kimlik, d.onanahtar, d.imzali, d.kyber);
    else if (z.t === CiphertextMessageType.Whisper)
      acik = await signalDecrypt(SignalMessage.deserialize(ub(z.v)), gonderen, ben, d.oturum, d.kimlik);
    else throw new Error('Bilinmeyen mesaj türü');
    // Mesaj çözüldü: durum o an diske yazılamasa da içerik atılmaz, sonraki yazma durumu tamamlar.
    await this.kaydet().catch(yutVeKaydet('signal durumu yazılamadı'));
    return acik;
  }

  /** libsignal'in istediği depo arayüzleri, bu nesnenin durumu üzerinde. */
  private depolar() {
    const d = this.d;
    const beklenen = this.beklenenKimlik;
    const oturum = new (class extends SessionStore {
      async saveSession(a: ProtocolAddress, r: SessionRecord) {
        d.oturum[a.name()] = b64(r.serialize());
      }
      async getSession(a: ProtocolAddress) {
        const s = d.oturum[a.name()];
        return s ? SessionRecord.deserialize(ub(s)) : null;
      }
      async getExistingSessions(adresler: ProtocolAddress[]) {
        return adresler.map((a) => {
          const s = d.oturum[a.name()];
          if (!s) throw new Error(`Oturum yok: ${a.name()}`);
          return SessionRecord.deserialize(ub(s));
        });
      }
    })();
    const kimlik = new (class extends IdentityKeyStore {
      async getIdentityKey() {
        return IdentityKeyPair.deserialize(ub(d.kimlik)).privateKey;
      }
      async getLocalRegistrationId() {
        return d.kayit_no;
      }
      async saveIdentity(a: ProtocolAddress, k: PublicKey) {
        const ad = a.name();
        const yeni = b64(k.serialize());
        const eski = d.kimlikler[ad];
        d.kimlikler[ad] = yeni;
        return eski && eski !== yeni ? IdentityChange.ReplacedExisting : IdentityChange.NewOrUnchanged;
      }
      /**
       * Bir cihaz adresinin kimliği hiç değişmez (yeni cihaz = yeni adres). Bilinen kimlikten farklıysa
       * ya da ilk temasta sunucunun yayımladığından farklıysa reddedilir; bu, adres taklidini engeller.
       */
      async isTrustedIdentity(a: ProtocolAddress, k: PublicKey, _y: Direction) {
        const gelen = b64(k.serialize());
        const { kullaniciId, cihazId } = adresinCihazi(a);
        const bilinen = d.kimlikler[a.name()] ?? beklenen(kullaniciId, cihazId);
        return !bilinen || bilinen === gelen;
      }
      async getIdentity(a: ProtocolAddress) {
        const s = d.kimlikler[a.name()];
        return s ? PublicKey.deserialize(ub(s)) : null;
      }
    })();
    const onanahtar = new (class extends PreKeyStore {
      async savePreKey(id: number, r: PreKeyRecord) {
        d.onanahtar[id] = b64(r.serialize());
      }
      async getPreKey(id: number) {
        const s = d.onanahtar[id];
        if (!s) throw new Error(`Ön anahtar yok: ${id}`);
        return PreKeyRecord.deserialize(ub(s));
      }
      async removePreKey(id: number) {
        delete d.onanahtar[id];
      }
    })();
    const imzali = new (class extends SignedPreKeyStore {
      async saveSignedPreKey(id: number, r: SignedPreKeyRecord) {
        d.imzali[id] = b64(r.serialize());
      }
      async getSignedPreKey(id: number) {
        const s = d.imzali[id];
        if (!s) throw new Error(`İmzalı ön anahtar yok: ${id}`);
        return SignedPreKeyRecord.deserialize(ub(s));
      }
    })();
    const kyber = new (class extends KyberPreKeyStore {
      async saveKyberPreKey(id: number, r: KyberPreKeyRecord) {
        d.kyber[id] = b64(r.serialize());
      }
      async getKyberPreKey(id: number) {
        const s = d.kyber[id];
        if (!s) throw new Error(`Kyber ön anahtarı yok: ${id}`);
        return KyberPreKeyRecord.deserialize(ub(s));
      }
      /** Tek Kyber anahtarı "son çare" anahtarıdır; yeniden kullanılabilir. */
      async markKyberPreKeyUsed() {}
    })();
    return { oturum, kimlik, onanahtar, imzali, kyber };
  }
}

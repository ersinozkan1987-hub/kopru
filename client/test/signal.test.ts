import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CiphertextMessageType,
  ErrorCode,
  IdentityChange,
  IdentityKeyPair,
  IdentityKeyStore,
  KEMPublicKey,
  KyberPreKeyRecord,
  KyberPreKeyStore,
  PreKeyBundle,
  PreKeyRecord,
  PreKeySignalMessage,
  PreKeyStore,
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnahtarPaketi, CihazPaketi } from '@sydv/shared';
import { b64, hazir, ub, yerelAnahtarUret, yerelCoz, yerelSifrele } from '../src/main/kripto';
import { SignalDepo, type SignalZarfi } from '../src/main/signal';

let dizin = '';
beforeAll(async () => {
  await hazir;
  dizin = await mkdtemp(join(tmpdir(), 'sydv-signal-'));
});
afterAll(() => rm(dizin, { recursive: true, force: true }));

const te = new TextEncoder();
const td = new TextDecoder();

/** Sunucunun /api/paket yanıtını taklit eder: her istekte bir ön anahtar tüketilir. */
function sunucuPaketi(p: AnahtarPaketi, cihazId: number, kalan: { id: number; pub: string }[]): CihazPaketi {
  return { cihaz_id: cihazId, kayit_no: p.kayit_no, kimlik_pub: p.kimlik_pub, imzali: p.imzali, kyber: p.kyber, onanahtar: kalan.shift() ?? null };
}

/**
 * 0.1.61'in Signal kullanımı, yalnızca uyumluluk denemesi için: adres ("kullanıcı", cihaz kimliği), depo anahtarı
 * "kullanıcı.cihaz". SignalDepo'nun dosyasını okur, aynı dosyaya yazar.
 */
async function eskiSurum(yol: string, anahtar: string) {
  const d = JSON.parse(yerelCoz((await readFile(yol, 'utf8')).trim(), anahtar)) as {
    kimlik: string;
    kayit_no: number;
    imzali: Record<string, string>;
    kyber: Record<string, string>;
    onanahtar: Record<string, string>;
    oturum: Record<string, string>;
    kimlikler: Record<string, string>;
  };
  const adr = (k: number, c: number) => ProtocolAddress.new(String(k), c);
  const ad = (a: ProtocolAddress) => `${a.name()}.${a.deviceId()}`;
  const oturum = new (class extends SessionStore {
    async saveSession(a: ProtocolAddress, r: SessionRecord) {
      d.oturum[ad(a)] = b64(r.serialize());
    }
    async getSession(a: ProtocolAddress) {
      const s = d.oturum[ad(a)];
      return s ? SessionRecord.deserialize(ub(s)) : null;
    }
    async getExistingSessions(l: ProtocolAddress[]) {
      return l.map((a) => SessionRecord.deserialize(ub(d.oturum[ad(a)]!)));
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
      d.kimlikler[ad(a)] = b64(k.serialize());
      return IdentityChange.NewOrUnchanged;
    }
    async isTrustedIdentity(a: ProtocolAddress, k: PublicKey) {
      const s = d.kimlikler[ad(a)];
      return !s || s === b64(k.serialize());
    }
    async getIdentity(a: ProtocolAddress) {
      const s = d.kimlikler[ad(a)];
      return s ? PublicKey.deserialize(ub(s)) : null;
    }
  })();
  const onanahtar = new (class extends PreKeyStore {
    async savePreKey(id: number, r: PreKeyRecord) {
      d.onanahtar[id] = b64(r.serialize());
    }
    async getPreKey(id: number) {
      return PreKeyRecord.deserialize(ub(d.onanahtar[id]!));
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
      return SignedPreKeyRecord.deserialize(ub(d.imzali[id]!));
    }
  })();
  const kyber = new (class extends KyberPreKeyStore {
    async saveKyberPreKey(id: number, r: KyberPreKeyRecord) {
      d.kyber[id] = b64(r.serialize());
    }
    async getKyberPreKey(id: number) {
      return KyberPreKeyRecord.deserialize(ub(d.kyber[id]!));
    }
    async markKyberPreKeyUsed() {}
  })();
  return {
    oturumKur: (k: number, p: CihazPaketi, benK: number, benC: number) =>
      processPreKeyBundle(
        PreKeyBundle.new(
          p.kayit_no,
          p.cihaz_id,
          p.onanahtar?.id ?? null,
          p.onanahtar ? PublicKey.deserialize(ub(p.onanahtar.pub)) : null,
          p.imzali.id,
          PublicKey.deserialize(ub(p.imzali.pub)),
          ub(p.imzali.imza),
          PublicKey.deserialize(ub(p.kimlik_pub)),
          p.kyber.id,
          KEMPublicKey.deserialize(ub(p.kyber.pub)),
          ub(p.kyber.imza),
        ),
        adr(k, p.cihaz_id),
        adr(benK, benC),
        oturum,
        kimlik,
      ),
    sifrele: async (metin: string, k: number, c: number, benK: number, benC: number): Promise<SignalZarfi> => {
      const m = await signalEncrypt(te.encode(metin), adr(k, c), adr(benK, benC), oturum, kimlik);
      return { t: m.type(), v: b64(m.serialize()) };
    },
    coz: async (z: SignalZarfi, k: number, c: number, benK: number, benC: number) =>
      td.decode(
        z.t === CiphertextMessageType.PreKey
          ? await signalDecryptPreKey(PreKeySignalMessage.deserialize(ub(z.v)), adr(k, c), adr(benK, benC), oturum, kimlik, onanahtar, imzali, kyber)
          : await signalDecrypt(SignalMessage.deserialize(ub(z.v)), adr(k, c), adr(benK, benC), oturum, kimlik),
      ),
    kaydet: () => writeFile(yol, yerelSifrele(JSON.stringify(d), anahtar)),
  };
}

describe('Signal oturumu', () => {
  it('paketle oturum kurulur, iki yönde mesajlaşılır, anahtarlar her mesajda değişir, durum diske kalıcıdır', async () => {
    const ak = yerelAnahtarUret();
    const bk = yerelAnahtarUret();
    const A = await SignalDepo.yeni(join(dizin, 'a.bin'), ak);
    const B = await SignalDepo.yeni(join(dizin, 'b.bin'), bk);
    expect(A.paket.onanahtarlar).toHaveLength(100);
    const bKalan = [...B.paket.onanahtarlar];

    // A (kullanıcı 1, cihaz 10) → B (kullanıcı 2, cihaz 20)
    await A.depo.oturumKur(2, sunucuPaketi(B.paket, 20, bKalan), 1, 10);
    const z1 = await A.depo.sifrele(te.encode('merhaba ğüş'), 2, 20, 1, 10);
    const z2 = await A.depo.sifrele(te.encode('ikinci'), 2, 20, 1, 10);
    expect(z1.t).toBe(3); // ilk mesajlar PreKey türünde
    expect(z1.v).not.toBe(z2.v);
    expect(td.decode(await B.depo.coz(z1, 1, 10, 2, 20))).toBe('merhaba ğüş');
    expect(td.decode(await B.depo.coz(z2, 1, 10, 2, 20))).toBe('ikinci');

    // aynı mesaj ikinci kez çözülemez (tekrar saldırısı)
    await expect(B.depo.coz(z1, 1, 10, 2, 20)).rejects.toThrow();

    // B yanıt verir (oturum B'de PreKey mesajıyla kuruldu), A çözer; sonra A'nın mesajları Whisper türünde
    const y = await B.depo.sifrele(te.encode('yanıt'), 1, 10, 2, 20);
    expect(td.decode(await A.depo.coz(y, 2, 20, 1, 10))).toBe('yanıt');
    const z3 = await A.depo.sifrele(te.encode('üçüncü'), 2, 20, 1, 10);
    expect(z3.t).toBe(2);

    // B diskten yeniden açılır, oturum devam eder
    const B2 = await SignalDepo.ac(join(dizin, 'b.bin'), bk);
    expect(td.decode(await B2.coz(z3, 1, 10, 2, 20))).toBe('üçüncü');

    // başka biri (C) A'nın adresini taklit ederek B'ye yazamaz
    const C = await SignalDepo.yeni(join(dizin, 'c.bin'), yerelAnahtarUret());
    await C.depo.oturumKur(2, sunucuPaketi(B.paket, 20, bKalan), 1, 10);
    const sahte = await C.depo.sifrele(te.encode('sahte'), 2, 20, 1, 10);
    await expect(B2.coz(sahte, 1, 10, 2, 20)).rejects.toThrow();
  });

  it('ilk temasta sunucunun yayımladığından farklı kimlik reddedilir', async () => {
    const A = await SignalDepo.yeni(join(dizin, 'a4.bin'), yerelAnahtarUret());
    const B = await SignalDepo.yeni(join(dizin, 'b4.bin'), yerelAnahtarUret());
    const C = await SignalDepo.yeni(join(dizin, 'c4.bin'), yerelAnahtarUret());
    B.depo.beklenenKimlik = (k, c) => (k === 1 && c === 10 ? A.paket.kimlik_pub : undefined);
    // gönderen tarafında da paketteki kimlik, beklenenle uyuşmalı
    A.depo.beklenenKimlik = (k, c) => (k === 2 && c === 20 ? C.paket.kimlik_pub : undefined);
    await expect(A.depo.oturumKur(2, sunucuPaketi(B.paket, 20, []), 1, 10)).rejects.toThrow();
    await C.depo.oturumKur(2, sunucuPaketi(B.paket, 20, []), 1, 10);
    const sahte = await C.depo.sifrele(te.encode('sahte'), 2, 20, 1, 10);
    await expect(B.depo.coz(sahte, 1, 10, 2, 20)).rejects.toThrow();
  });

  it('tek kullanımlık ön anahtar bitse de oturum kurulur', async () => {
    const A = await SignalDepo.yeni(join(dizin, 'a2.bin'), yerelAnahtarUret());
    const B = await SignalDepo.yeni(join(dizin, 'b2.bin'), yerelAnahtarUret());
    await A.depo.oturumKur(2, sunucuPaketi(B.paket, 20, []), 1, 10);
    const z = await A.depo.sifrele(te.encode('onanahtarsız'), 2, 20, 1, 10);
    expect(td.decode(await B.depo.coz(z, 1, 10, 2, 20))).toBe('onanahtarsız');
  });

  it("127'yi aşan cihaz kimlikleriyle oturum kurulur; aynı kişinin cihazları karışmaz, kimlik denetimi sürer", async () => {
    const A = await SignalDepo.yeni(join(dizin, 'buyuk-a.bin'), yerelAnahtarUret());
    const B = await SignalDepo.yeni(join(dizin, 'buyuk-b.bin'), yerelAnahtarUret());
    const B2 = await SignalDepo.yeni(join(dizin, 'buyuk-b2.bin'), yerelAnahtarUret());
    const C = await SignalDepo.yeni(join(dizin, 'buyuk-c.bin'), yerelAnahtarUret());
    // Sunucunun yayımladığı kimlikler (çekirdek /api/anahtarlar'dan doldurur).
    const yayimlanan: Record<string, string> = {
      '1.500': A.paket.kimlik_pub,
      '2.40000': B.paket.kimlik_pub,
      '2.40127': B2.paket.kimlik_pub,
    };
    for (const x of [A, B, B2]) x.depo.beklenenKimlik = (k, c) => yayimlanan[`${k}.${c}`];

    // A (kullanıcı 1, cihaz 500) → B'nin iki cihazı, 40000 ve 40127: aralarında 127 var, numara katlansaydı çakışırlardı.
    await A.depo.oturumKur(2, sunucuPaketi(B.paket, 40000, [...B.paket.onanahtarlar]), 1, 500);
    expect(A.depo.oturumVar(2, 40000)).toBe(true);
    expect(A.depo.oturumVar(2, 40127)).toBe(false);
    // Sunucunun 40127 için yayımladığından başka bir kimlikle oturum kurulmaz.
    await expect(A.depo.oturumKur(2, sunucuPaketi(C.paket, 40127, []), 1, 500)).rejects.toThrow();
    await A.depo.oturumKur(2, sunucuPaketi(B2.paket, 40127, [...B2.paket.onanahtarlar]), 1, 500);

    const z = await A.depo.sifrele(te.encode('ilk cihaza'), 2, 40000, 1, 500);
    const z2 = await A.depo.sifrele(te.encode('ikinci cihaza'), 2, 40127, 1, 500);
    expect(td.decode(await B.depo.coz(z, 1, 500, 2, 40000))).toBe('ilk cihaza');
    expect(td.decode(await B2.depo.coz(z2, 1, 500, 2, 40127))).toBe('ikinci cihaza');
    // Bir cihaza şifrelenen öbüründe çözülmez.
    await expect(B2.depo.coz(z, 1, 500, 2, 40127)).rejects.toThrow();
    const y = await B.depo.sifrele(te.encode('yanıt'), 1, 500, 2, 40000);
    expect(td.decode(await A.depo.coz(y, 2, 40000, 1, 500))).toBe('yanıt');
  });

  it('güncel sürüm ile 0.1.61 birbirine ilk mesajı gönderir ve yazışır (cihaz numaraları 127 ve altı)', async () => {
    const A = await SignalDepo.yeni(join(dizin, 'karisik-a.bin'), yerelAnahtarUret());
    const bk = yerelAnahtarUret();
    const B = await SignalDepo.yeni(join(dizin, 'karisik-b.bin'), bk);
    const ck = yerelAnahtarUret();
    await SignalDepo.yeni(join(dizin, 'karisik-c.bin'), ck);
    const eskiB = await eskiSurum(join(dizin, 'karisik-b.bin'), bk);
    const eskiC = await eskiSurum(join(dizin, 'karisik-c.bin'), ck);

    // Güncel A (kullanıcı 1, cihaz 10) oturumu başlatır, 0.1.61'deki B (2, 20) ilk (PreKey) mesajı çözer.
    await A.depo.oturumKur(2, sunucuPaketi(B.paket, 20, [...B.paket.onanahtarlar]), 1, 10);
    const z1 = await A.depo.sifrele(te.encode('yeniden'), 2, 20, 1, 10);
    expect(z1.t).toBe(CiphertextMessageType.PreKey);
    expect(await eskiB.coz(z1, 1, 10, 2, 20)).toBe('yeniden');
    expect(td.decode(await A.depo.coz(await eskiB.sifrele('eskiden', 1, 10, 2, 20), 2, 20, 1, 10))).toBe('eskiden');
    const z2 = await A.depo.sifrele(te.encode('sonra'), 2, 20, 1, 10);
    expect(z2.t).toBe(CiphertextMessageType.Whisper);
    expect(await eskiB.coz(z2, 1, 10, 2, 20)).toBe('sonra');

    // 0.1.61'deki C (3, 30) oturumu başlatır, güncel A çözer.
    await eskiC.oturumKur(1, sunucuPaketi(A.paket, 10, [...A.paket.onanahtarlar]), 3, 30);
    expect(td.decode(await A.depo.coz(await eskiC.sifrele('merhaba', 1, 10, 3, 30), 3, 30, 1, 10))).toBe('merhaba');
    expect(await eskiC.coz(await A.depo.sifrele(te.encode('hoş geldin'), 3, 30, 1, 10), 1, 10, 3, 30)).toBe('hoş geldin');
  });

  it("0.1.61'in kaydettiği oturum ve bilinen kimlikler güncellemeden sonra sürer", async () => {
    const ak = yerelAnahtarUret();
    const yol = join(dizin, 'eski-a.bin');
    const A = await SignalDepo.yeni(yol, ak);
    const B = await SignalDepo.yeni(join(dizin, 'eski-b.bin'), yerelAnahtarUret());

    // A henüz 0.1.61 (kullanıcı 1, cihaz 10); B güncel (kullanıcı 2, cihaz 20).
    const eskiA = await eskiSurum(yol, ak);
    await eskiA.oturumKur(2, sunucuPaketi(B.paket, 20, [...B.paket.onanahtarlar]), 1, 10);
    expect(td.decode(await B.depo.coz(await eskiA.sifrele('eskiden', 2, 20, 1, 10), 1, 10, 2, 20))).toBe('eskiden');
    expect(await eskiA.coz(await B.depo.sifrele(te.encode('yeniden'), 1, 10, 2, 20), 2, 20, 1, 10)).toBe('yeniden');
    await eskiA.kaydet();

    // A güncellenir: aynı dosyayı yeni kod açar.
    const A2 = await SignalDepo.ac(yol, ak);
    expect(A2.oturumVar(2, 20)).toBe(true);
    // B'nin 0.1.61'in kaydettiği kimliği bulunur: B'nin adresini taklit eden cihaz reddedilir. A2 B'ye yazmadan önce
    // denenir; yazınca libsignal kimliği yeni kodla yeniden kaydeder ve denetim eski kaydı kanıtlamaz.
    const C = await SignalDepo.yeni(join(dizin, 'eski-c.bin'), yerelAnahtarUret());
    await C.depo.oturumKur(1, sunucuPaketi(A.paket, 10, []), 2, 20);
    await expect(A2.coz(await C.depo.sifrele(te.encode('sahte'), 1, 10, 2, 20), 2, 20, 1, 10)).rejects.toMatchObject({
      code: ErrorCode.UntrustedIdentity,
    });
    // Oturum aynen sürer: yeniden kurulsaydı mesaj PreKey türünde olurdu.
    const z = await A2.sifrele(te.encode('güncellemeden sonra'), 2, 20, 1, 10);
    expect(z.t).toBe(CiphertextMessageType.Whisper);
    expect(td.decode(await B.depo.coz(z, 1, 10, 2, 20))).toBe('güncellemeden sonra');
    expect(td.decode(await A2.coz(await B.depo.sifrele(te.encode('devam'), 1, 10, 2, 20), 2, 20, 1, 10))).toBe('devam');
  });

  it('yazılamayan durum, sonraki partide değişiklik olmasa da yeniden yazılır', async () => {
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-signal-'));
    const [yol, anahtar] = [join(dizin, 'signal.bin'), yerelAnahtarUret()];
    const { depo } = await SignalDepo.yeni(yol, anahtar);
    await depo.yarimSakla(5, 'içerik');
    // Geçici dosyanın yerinde aynı adlı klasör: yazma hata verir.
    await mkdir(`${yol}.yeni`);
    await expect(depo.tekYazmayla(() => depo.yarimSil(5))).rejects.toThrow();
    expect((await SignalDepo.ac(yol, anahtar)).yarimAl(5)).toBe('içerik');
    await rm(`${yol}.yeni`, { recursive: true });
    await depo.tekYazmayla(async () => {});
    expect((await SignalDepo.ac(yol, anahtar)).yarimAl(5)).toBeUndefined();
    await rm(dizin, { recursive: true, force: true });
  });

  it('bozulmuş mesaj reddedilir', async () => {
    const A = await SignalDepo.yeni(join(dizin, 'a3.bin'), yerelAnahtarUret());
    const B = await SignalDepo.yeni(join(dizin, 'b3.bin'), yerelAnahtarUret());
    await A.depo.oturumKur(2, sunucuPaketi(B.paket, 20, [...B.paket.onanahtarlar]), 1, 10);
    const z = await A.depo.sifrele(te.encode('x'), 2, 20, 1, 10);
    const bozuk = Buffer.from(z.v, 'base64');
    bozuk[bozuk.length - 5]! ^= 1;
    await expect(B.depo.coz({ t: z.t, v: bozuk.toString('base64') }, 1, 10, 2, 20)).rejects.toThrow();
  });
});

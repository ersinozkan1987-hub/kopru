import { EventEmitter } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { app, net, session } from 'electron';
import WebSocket from 'ws';
import { CIHAZ_IPTAL, CIHAZ_SURESI, SURUM_BASLIGI, WS_CIHAZ_IPTAL, WS_CIHAZ_SURESI, WS_SUNUCU_KAPANIYOR, type IstemciMesaj, type SunucuMesaj } from '@sydv/shared';

/** Yanıtı küçük olan isteklerin (JSON, fotoğraf) en uzun süresi; dosya yükleme ve indirme akışları bunun dışındadır. */
const ISTEK_SURESI_MS = 30_000;

export class AgHatasi extends Error {
  constructor(
    mesaj: string,
    readonly kod: number,
  ) {
    super(mesaj);
  }
}

/** Sunucu yeniden başlayınca programların geri dönüşünün yayıldığı süre. */
const TOPLU_DONUS_MS = 20_000;

/**
 * Yeniden bağlanmadan önceki bekleme: üstel sürenin %50–150'si. Sunucu kendisi kapattıysa (`sunucuKapandi`) bağlı bütün
 * programlar aynı anda kopmuştur: hepsi bir iki saniye içinde dönerse sunucu girişleri karşılayamaz, bağlantıları
 * reddeder. O durumda dönüş 1–20 saniyeye yayılır; tek kişinin ağ kesintisinde bekleme kısa kalır.
 */
export function yenidenBaglanmaSuresi(bekleme: number, rastgele = Math.random(), sunucuKapandi = false): number {
  if (sunucuKapandi) return Math.round(1000 + rastgele * (TOPLU_DONUS_MS - 1000));
  return Math.round(bekleme * (0.5 + rastgele));
}

/**
 * Chromium HTTP önbelleği diske şifresiz yazar. Yanıtlar kişisel veri taşır (kişi listeleri, duyurular, arama
 * terimleri), bu yüzden istekler önbelleğe yazılmaz (`cache: 'no-store'`). Tek istisna profil fotoğraflarıdır
 * (`ikiliAl`); onlar da kullanıcı bu bilgisayardan kaldırılırken silinir.
 */
export const onbellegiTemizle = () => session.defaultSession.clearCache();

/** REST için Chromium ağ katmanı (sistem vekil sunucu ayarlarını kullanır), anlık iletişim için WebSocket. */
export class Ag extends EventEmitter<{
  mesaj: [SunucuMesaj];
  bagli: [];
  koptu: [];
  oturum_gecersiz: [];
  /** Oturum uzun süre açılmadığı için kapandı (yerel veri silinmez; bkz. shared → CIHAZ_SURESI). */
  oturum_suresi: [];
}> {
  private ws: WebSocket | null = null;
  private bekleme = 1000;
  private zamanlayici: NodeJS.Timeout | null = null;
  private kapali = false;

  constructor(
    readonly sunucu: string,
    private readonly token: string,
  ) {
    super();
  }

  /** Oturumsuz istek: üyelik (POST /api/katil) ve giriş ekranındaki vakıf araması. */
  static async acik<T>(sunucu: string, yol: string, govde?: unknown): Promise<T> {
    const r = await net.fetch(`${sunucu}${yol}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(ISTEK_SURESI_MS),
      method: govde === undefined ? 'GET' : 'POST',
      headers: govde === undefined ? {} : { 'content-type': 'application/json' },
      body: govde === undefined ? undefined : JSON.stringify(govde),
    });
    const j = (await r.json().catch(() => ({}))) as T & { hata?: string };
    if (!r.ok) throw new AgHatasi(j.hata ?? `Sunucu hatası (${r.status})`, r.status);
    return j;
  }

  /** Oturumlu ham istek: sunucu adresi ve yetki başlığı tek yerde eklenir. `tur` gövdenin içerik türüdür. */
  private getir(yol: string, { tur, ...secenek }: RequestInit & { tur?: string } = {}) {
    return net.fetch(`${this.sunucu}${yol}`, {
      cache: 'no-store',
      ...secenek,
      headers: { authorization: `Bearer ${this.token}`, ...(tur ? { 'content-type': tur } : {}) },
    });
  }

  async istek<T>(yol: string, yontem = 'GET', govde?: unknown): Promise<T> {
    const r = await this.getir(yol, {
      signal: AbortSignal.timeout(ISTEK_SURESI_MS),
      method: yontem,
      tur: govde !== undefined ? 'application/json' : undefined,
      body: govde !== undefined ? JSON.stringify(govde) : undefined,
    });
    return this.yanit<T>(r);
  }

  private async yanit<T>(r: Response): Promise<T> {
    const j = (await r.json().catch(() => ({}))) as T & { hata?: string; kod?: string };
    // Yerel veri yalnızca sunucu cihazın iptal edildiğini açıkça söylediğinde silinir; başka 401 yalnızca hatadır.
    if (r.status === 401 && j.kod === CIHAZ_IPTAL) this.emit('oturum_gecersiz');
    // Oturum uzun süre açılmadığı için kapandı: yerel veri silinmez, yalnızca yeniden giriş gerekir.
    if (r.status === 401 && j.kod === CIHAZ_SURESI) this.emit('oturum_suresi');
    if (!r.ok) throw new AgHatasi(j.hata ?? `Sunucu hatası (${r.status})`, r.status);
    return j;
  }

  /** Ham baytları gönderir (ör. profil fotoğrafı). */
  async ikiliGonder<T>(yol: string, yontem: string, veri: Buffer, tur: string): Promise<T> {
    const r = await this.getir(yol, { method: yontem, tur, body: new Uint8Array(veri) });
    return this.yanit<T>(r);
  }

  /** Ham baytları alır; yoksa null. `onbellek`: yanıt Chromium önbelleğinde tutulabilir (yalnızca profil fotoğrafı). */
  async ikiliAl(yol: string, onbellek = false): Promise<Buffer | null> {
    const r = await this.getir(yol, { signal: AbortSignal.timeout(ISTEK_SURESI_MS), ...(onbellek && { cache: 'default' }) });
    if (r.status === 404) return null;
    if (!r.ok) throw new AgHatasi(`Sunucu hatası (${r.status})`, r.status);
    return Buffer.from(await r.arrayBuffer());
  }

  /** `ilerleme`: gövdeye verilen kısmın yüzdesi (0-100); `sinyal` durdurulursa yükleme kesilir ve istek hata verir. */
  yukle(yol: string, secenek: { sinyal?: AbortSignal | undefined; ilerleme?: ((yuzde: number) => void) | undefined } = {}): Promise<string> {
    return this.akisGonder<{ dosya_id: string }>('/api/dosya', yol, secenek).then((y) => y.dosya_id);
  }

  /** Duyuru ekini (şifresiz) yükler; dönen kimlik duyuru yazılırken verilir. */
  duyuruDosyaYukle(yol: string, ad: string): Promise<string> {
    return this.akisGonder<{ id: string }>(`/api/duyuru/dosya?ad=${encodeURIComponent(ad)}`, yol).then((y) => y.id);
  }

  duyuruDosyaIndir(dosyaId: string, hedef: string): Promise<void> {
    return this.akisAl(`/api/duyuru/dosya/${dosyaId}`, hedef, 'Ek indirilemedi (duyuru kaldırılmış olabilir)');
  }

  private async akisGonder<T>(
    uc: string,
    yol: string,
    { sinyal, ilerleme }: { sinyal?: AbortSignal | undefined; ilerleme?: ((yuzde: number) => void) | undefined } = {},
  ): Promise<T> {
    let akis: Readable = createReadStream(yol);
    if (ilerleme) {
      // İlerleme, diskten okunup isteğin gövdesine verilen kısımdır; ağdaki arabellek kadar önden gider.
      const toplam = (await stat(yol)).size;
      let giden = 0;
      akis = akis.pipe(
        new Transform({
          transform(parca: Buffer, _kodlama, bitti) {
            giden += parca.length;
            ilerleme(toplam ? Math.min(100, Math.floor((giden * 100) / toplam)) : 100);
            bitti(null, parca);
          },
        }),
      );
    }
    const r = await this.getir(uc, {
      method: 'POST',
      tur: 'application/octet-stream',
      body: Readable.toWeb(akis) as ReadableStream,
      duplex: 'half',
      ...(sinyal && { signal: sinyal }),
    } as RequestInit);
    return this.yanit<T>(r);
  }

  indir(dosyaId: string, hedef: string): Promise<void> {
    return this.akisAl(`/api/dosya/${dosyaId}`, hedef, 'Dosya indirilemedi; biraz sonra yeniden deneyin', 'Dosya sunucuda artık yok (30 gün dolmuş ya da gönderen silmiş)');
  }

  /** `yok`: sunucu dosyanın bulunmadığını söylerse (404) gösterilen metin. */
  private async akisAl(uc: string, hedef: string, hata: string, yok = hata): Promise<void> {
    const r = await this.getir(uc);
    if (!r.ok || !r.body) throw new AgHatasi(r.status === 404 ? yok : hata, r.status);
    await pipeline(Readable.fromWeb(r.body as import('node:stream/web').ReadableStream), createWriteStream(hedef));
  }

  get bagli() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  gonder(m: IstemciMesaj): boolean {
    if (!this.bagli) return false;
    this.ws!.send(JSON.stringify(m));
    return true;
  }

  baglan() {
    this.kapali = false;
    const ws = new WebSocket(`${this.sunucu.replace(/^http/, 'ws')}/ws`, {
      // Sürüm her bağlanışta bildirilir: sunucu hangi bilgisayarın güncellemeyi aldığını buradan bilir.
      headers: { authorization: `Bearer ${this.token}`, [SURUM_BASLIGI]: app.getVersion() },
      // El sıkışma takılırsa bağlantı kapanmış sayılır ve yeniden denenir.
      handshakeTimeout: ISTEK_SURESI_MS,
    });
    this.ws = ws;
    let canli: NodeJS.Timeout | null = null;
    let pongGeldi = true;
    ws.on('pong', () => (pongGeldi = true));
    ws.on('open', () => {
      this.bekleme = 1000;
      // Ping hem ara sunucuların boşta bağlantıyı kesmesini önler hem de bağlantıyı denetler:
      // önceki ping'e yanıt gelmediyse bağlantı kopmuştur (VPN kesildi vb.), hemen yeniden bağlanılır.
      canli = setInterval(() => {
        if (!pongGeldi) return ws.terminate();
        pongGeldi = false;
        ws.ping();
      }, 25_000);
      this.emit('bagli');
    });
    ws.on('message', (v) => {
      try {
        this.emit('mesaj', JSON.parse(String(v)) as SunucuMesaj);
      } catch {
        /* yok say */
      }
    });
    ws.on('error', () => {});
    ws.on('close', (kod) => {
      if (canli) clearInterval(canli);
      if (this.ws !== ws) return;
      this.ws = null;
      this.emit('koptu');
      if (kod === WS_CIHAZ_IPTAL) return this.emit('oturum_gecersiz');
      if (kod === WS_CIHAZ_SURESI) return this.emit('oturum_suresi');
      if (this.kapali) return;
      this.zamanlayici = setTimeout(() => this.baglan(), yenidenBaglanmaSuresi(this.bekleme, Math.random(), kod === WS_SUNUCU_KAPANIYOR));
      this.bekleme = Math.min(this.bekleme * 2, 30_000);
    });
  }

  kapat() {
    this.kapali = true;
    if (this.zamanlayici) clearTimeout(this.zamanlayici);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}

import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { KANALLAR, type Api, type Olay, type TasinanDosya } from '../ortak';

const cagir =
  (kanal: string) =>
  async (...a: unknown[]) => {
    const y = (await ipcRenderer.invoke(kanal, ...a)) as { ok: boolean; deger?: unknown; hata?: string };
    if (!y.ok) throw new Error(y.hata);
    return y.deger;
  };

// Her kanal aynı biçimde çağrılır: { ok, deger | hata } yanıtı açılır.
const istekler = Object.fromEntries(KANALLAR.map((k) => [k, cagir(k)])) as unknown as Pick<Api, (typeof KANALLAR)[number]>;

const api: Api = {
  ...istekler,
  giris: (istek) => ipcRenderer.invoke('giris', istek),
  bilgisayarEkle: (tc) => ipcRenderer.invoke('bilgisayarEkle', tc),
  // Dosyanın yolu burada, gerçek bir File nesnesinden çözülür: sayfa ana sürece dilediği yolu okutamaz. Yolu olmayan
  // içerik (panodan yapıştırılan ekran görüntüsü) baytlarıyla gider.
  dosyalariGonder: async (id, dosyalar, metin, yanitId) => {
    const tasinan = await Promise.all(
      dosyalar.map(async (d): Promise<TasinanDosya> => {
        const yol = webUtils.getPathForFile(d.dosya);
        return { id: d.id, onizleme: d.onizleme, ...(yol ? { yol } : { ad: d.dosya.name, veri: new Uint8Array(await d.dosya.arrayBuffer()) }) };
      }),
    );
    await cagir('dosyalariGonder')(id, tasinan, metin, yanitId);
  },
  yaziyor: (id) => ipcRenderer.send('yaziyor', id),
  taslakBildir: (dolu) => ipcRenderer.send('taslak', dolu),
  hataBildir: (metin) => ipcRenderer.send('hata', metin),
  olay: (f) => {
    const d = (_: unknown, o: Olay) => f(o);
    ipcRenderer.on('olay', d);
    return () => void ipcRenderer.removeListener('olay', d);
  },
};

contextBridge.exposeInMainWorld('api', api);

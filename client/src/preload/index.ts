import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { KANALLAR, type Api, type Olay } from '../ortak';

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
  // Dosyanın yolu burada, gerçek bir File nesnesinden çözülür: sayfa ana sürece dilediği yolu okutamaz.
  dosyaGonder: (id, dosya) => cagir('dosyaGonder')(id, dosya && webUtils.getPathForFile(dosya)) as Promise<void>,
  yaziyor: (id) => ipcRenderer.send('yaziyor', id),
  hataBildir: (metin) => ipcRenderer.send('hata', metin),
  olay: (f) => {
    const d = (_: unknown, o: Olay) => f(o);
    ipcRenderer.on('olay', d);
    return () => void ipcRenderer.removeListener('olay', d);
  },
};

contextBridge.exposeInMainWorld('api', api);

import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api';
import { Uygulama } from './Uygulama';
import '@fontsource-variable/inter';
import './noto-emoji.css';
import './stil.css';

const metinle = (e: unknown) => (e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e));

window.addEventListener('error', (e) => api.hataBildir(`${location.hash} ${metinle(e.error ?? e.message)}`));
window.addEventListener('unhandledrejection', (e) => api.hataBildir(`${location.hash} (promise) ${metinle(e.reason)}`));

/** Arayüz hatasında beyaz ekran yerine hatayı ve yeniden yükleme düğmesini gösterir. */
class HataSiniri extends Component<{ children: ReactNode }, { hata: string | null }> {
  state = { hata: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { hata: metinle(e) };
  }
  componentDidCatch(e: unknown, bilgi: { componentStack?: string | null }) {
    api.hataBildir(`${location.hash} ${metinle(e)}\n${bilgi.componentStack ?? ''}`);
  }
  render() {
    if (!this.state.hata) return this.props.children;
    return (
      <div className="hata-ekran">
        <h3>Bir hata oluştu</h3>
        <p className="not">Hata kaydedildi (hata.log). Yeniden yükleyerek devam edebilirsiniz.</p>
        <pre>{this.state.hata.slice(0, 1500)}</pre>
        <button className="dugme" onClick={() => location.reload()}>
          Yeniden yükle
        </button>
      </div>
    );
  }
}

createRoot(document.getElementById('kok')!).render(
  <HataSiniri>
    <Uygulama />
  </HataSiniri>,
);

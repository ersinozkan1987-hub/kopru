import type { Api, FotoApi, HatirlatmaApi, SohbetApi } from '../../ortak';

declare global {
  interface Window {
    api: Api;
  }
}

export const api = window.api;
/** Sohbet penceresinin görebildiği kısım (ana süreç de bunu zorlar). */
export const sohbetApi: SohbetApi = window.api;
/** Hatırlatıcı uyarı penceresinin görebildiği kısım (ana süreç de bunu zorlar). */
export const hatirlatmaApi: HatirlatmaApi = window.api;
/** Fotoğraf penceresinin görebildiği kısım (ana süreç de bunu zorlar). */
export const fotoApi: FotoApi = window.api;

export const hataMetni = (e: unknown) => (e instanceof Error ? e.message : String(e));

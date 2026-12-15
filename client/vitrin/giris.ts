// Kılavuz ekran görüntüleri için vitrin: arayüz, ana süreç yerine örnek veriyle (sahte.ts) çalışır.
// Sahne adres satırından seçilir: ?sahne=giris|bekleme|pin|ana & rol=uye|mudur|kurucu ; sohbet penceresi için #/sohbet/<id>.
import { sahteApi } from './sahte';

window.api = sahteApi(new URLSearchParams(location.search));
// api.ts pencere nesnesini içe aktarılırken okur: arayüz sahte api kurulduktan sonra yüklenir.
void import('../src/renderer/src/main');

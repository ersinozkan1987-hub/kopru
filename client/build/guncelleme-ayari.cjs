// electron-builder afterPack kancası: güncelleme ayar dosyasını (resources/app-update.yml) pakete yazar.
//
// Kurulu program yeni sürümü indirirken bu dosyayı okur (electron-updater: indirilen dosyaların önbellek klasörünün
// adı buradadır). Dosya yoksa indirme "ENOENT … app-update.yml" hatasıyla durur ve program kendini güncelleyemez.
// electron-builder dosyayı yalnızca hedefler arasında kurulum dosyası (nsis) varken yazar. Paket ise iki aşamada
// çıkar (package.json, "paket" ve "dist"): önce klasör (--dir), sonra o klasörden kurulum dosyası (--prepackaged);
// ilk aşamada nsis hedefi yoktur, ikincisinde klasöre dokunulmaz. 0.1.73 ve 0.1.74 bu yüzden dosyasız yayınlandı.
// İçeriği electron-builder'ın kendi işlevi üretir: tek aşamalı derlemenin yazacağıyla aynıdır (publish ayarı ve
// önceki sürümlerle aynı önbellek adı). Varlığı paket testinde sınanır (paket-test/paket.test.ts).
const { writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { serializeToYaml } = require('builder-util');
const { getAppUpdatePublishConfiguration } = require('app-builder-lib/out/publish/PublishManager');

exports.default = async function guncellemeAyari(baglam) {
  const ayar = await getAppUpdatePublishConfiguration(baglam.packager, null, baglam.arch, false);
  if (ayar == null) throw new Error('Güncelleme ayarı üretilemedi: electron-builder.yml içinde "publish" yok');
  await writeFile(join(baglam.packager.getResourcesDir(baglam.appOutDir), 'app-update.yml'), serializeToYaml(ayar));
  console.log(`güncelleme ayarı yazıldı: ${ayar.url}`);
};

// Programın Windows'ta görünen adını "Köprü" yapar (npm run paket içinde, paketlemeden hemen sonra çalışır).
//
// Görev Yöneticisi ve "Başlangıç uygulamaları" listesi programı, exe'nin sürüm bilgisindeki açıklamayla gösterir.
// electron-builder oraya iç adı (productName: SYDV Mesaj) yazar; ayrı bir ayarı yoktur. İç ad ise exe'nin, kurulum
// klasörünün ve veri klasörünün adıdır: değişirse kurulu programlar hesabını ve yazışma geçmişini bulamaz. Bu yüzden
// iç ada dokunulmaz, yalnızca sürüm bilgisindeki iki alan değiştirilir.
//
// electron-builder'ın kancalarıyla yapılamaz: sürüm bilgisini afterPack'ten sonra kendisi yazar, afterSign ise imza
// olmadığı için çalışmaz. Bu yüzden paket iki adımda çıkar: önce klasör (release/win-unpacked) hazırlanır, burada adı
// yazılır, sonra kurulum dosyası o klasörden (--prepackaged) üretilir. Paket testi (paket-test/) adı da programın bu
// hâliyle açıldığını da sınar.
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { NtExecutable, NtExecutableResource, Resource } = require('resedit');

const GORUNEN_AD = 'Köprü';
const exe = join(__dirname, '..', 'release', 'win-unpacked', 'SYDV Mesaj.exe');

const program = NtExecutable.from(readFileSync(exe));
const kaynak = NtExecutableResource.from(program);
const bilgiler = Resource.VersionInfo.fromEntries(kaynak.entries);
if (bilgiler.length !== 1) throw new Error(`Sürüm bilgisi okunamadı: ${exe}`);
const diller = bilgiler[0].getAllLanguagesForStringValues();
if (diller.length !== 1) throw new Error(`Sürüm bilgisinde tek dil bekleniyordu: ${exe}`);
bilgiler[0].setStringValues(diller[0], { FileDescription: GORUNEN_AD, ProductName: GORUNEN_AD });
bilgiler[0].outputToResourceEntries(kaynak.entries);
kaynak.outputResource(program);
writeFileSync(exe, Buffer.from(program.generate()));
console.log(`görünen ad yazıldı: ${GORUNEN_AD}`);

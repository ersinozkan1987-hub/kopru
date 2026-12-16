# Köprü: kaynak kodu

Bu, Köprü (iç ad: SYDV Mesaj) programının bilgisayara kurulan bölümünün kaynak kodudur. Yayınlanan her sürümün
kaynağı iki yerde durur; ikisi de aynı içeriği taşır:

- **Depo:** <https://github.com/ersinozkan1987-hub/kopru>. Her sürüm tek kayıt ve etikettir (`v0.1.78` gibi). Depo
  bir çıktıdır: geliştirme burada yapılmaz, yeni sürüm yayınlandığında kaynağı buraya eklenir.
- **Arşiv:** kurulum dosyasının yanında, <https://mesaj.ersinozkan.com/yardim/> sayfasındaki bağlantıda
  (`Kopru-Kaynak-<sürüm>.zip`).

Sürüm, bu kaynaktan derlenip yayınlanan programın sürümüdür (`client/package.json`).

## Lisans

Copyright (C) 2026 Ersin Özkan

Köprü özgür yazılımdır: Free Software Foundation'ın yayımladığı GNU Affero Genel Kamu Lisansı'nın 3. sürümünün
koşullarıyla (AGPL-3.0, metni `LICENSE` dosyasında) kullanabilir, inceleyebilir, değiştirebilir ve dağıtabilirsiniz.

Program yararlı olması umuduyla dağıtılır; ancak HİÇBİR GARANTİSİ YOKTUR: satılabilirlik ya da belirli bir amaca
uygunluk için örtülü garanti bile verilmez. Ayrıntılar lisans metnindedir.

Köprü, uçtan uca şifreleme için Signal'in AGPL-3.0 lisanslı `libsignal` kitaplığını kullanır; programın tamamının
aynı lisansla dağıtılması bundandır. İçine giren öteki kitaplıklar `client/package.json` ile `package-lock.json`
içinde, lisans metinleri kurulu programın klasöründeki `KITAPLIK-LISANSLARI.txt` dosyasındadır
(`client/build/lisanslar.cjs` üretir).

## İçindekiler

- `client/`: program (Electron ana süreci, arayüz, testler, paketleme ayarları)
- `shared/`: programla sunucunun ortak kullandığı tipler ve şemalar
- `guncelleme-penceresi/`: güncelleme sırasında görünen küçük pencere (C#)
- `package.json`, `package-lock.json`, `tsconfig.base.json`: çalışma alanı ve bağımlılıkların kilitli sürümleri

Sunucu yazılımı burada yoktur: programla birlikte dağıtılmaz ve `libsignal` içermez. Sunucuya ihtiyaç duyan
testler (`client/test/uctanuca.test.ts`, `client/program-test/`, `client/paket-test/`) ve onları da kapsayan tür
denetimi (`npm run typecheck`) bu yüzden burada çalışmaz; programın kendisi derlenir.

## Derleme

Windows 10 ya da 11 ve Node.js 26 gerekir.

1. `npm ci`
2. `guncelleme-penceresi\derle.bat` → `guncelleme-penceresi\dist\kopru-guncelleme.exe`
3. `cd client; $env:SUNUCU_ADRESI='https://sunucunuz'; npm run dist` → `client\release\SYDV Mesaj Setup x.y.z.exe`

- `SUNUCU_ADRESI`, programın bağlanacağı sunucudur. Verilmezse program `https://mesaj.ersinozkan.com` adresine
  bağlanır; o sunucuya yalnızca davet edilen ya da müdürü onaylayan SYD Vakfı personeli üye olabilir.
- Program açılışta `SUNUCU_ADRESI/indir/latest.yml` dosyasına bakar ve içine gömülü açık anahtarla imzası tutan
  yeni sürümü kendiliğinden kurar (`client/src/main/guncelleme.ts`, `client/src/main/imza.ts`). Kendi derlemenizi
  dağıtacaksanız kendi anahtar çiftinizi üretip açık anahtarı değiştirin; yoksa resmî sunucuya bakan bir derleme
  kendini resmî sürüme günceller.
- Paket Electron sigortalarıyla derlenir (`client/electron-builder.yml`): kurulu programın `app.asar` dosyası
  değiştirilirse program açılmaz. Değişiklik kaynakta yapılıp yeniden derlenir.

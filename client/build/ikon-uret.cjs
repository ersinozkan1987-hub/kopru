// Logo SVG'sinden çok boyutlu Windows simgesi (build/ikon.ico) üretir: npx electron build/ikon-uret.cjs
// Küçük boyutlarda (≤32) ince çizgiler kaybolmasın diye sadeleştirilmiş logo kullanılır.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const BOYUTLAR = [16, 20, 24, 32, 40, 48, 64, 128, 256];
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 256, height: 256, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const pngler = [];
  for (const b of BOYUTLAR) {
    const svg = fs.readFileSync(path.join(__dirname, b <= 32 ? 'logo-kucuk.svg' : 'logo.svg'), 'utf8');
    const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${b}" height="${b}" style="display:block"></body></html>`;
    w.setContentSize(b, b);
    await w.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
    await new Promise((r) => setTimeout(r, 150));
    const resim = await w.webContents.capturePage({ x: 0, y: 0, width: b, height: b });
    pngler.push({ b, veri: resim.resize({ width: b, height: b }).toPNG() });
  }
  // ICO: başlık + dizin + PNG kayıtları
  const bas = Buffer.alloc(6);
  bas.writeUInt16LE(0, 0); bas.writeUInt16LE(1, 2); bas.writeUInt16LE(pngler.length, 4);
  const dizin = Buffer.alloc(16 * pngler.length);
  let konum = 6 + dizin.length;
  pngler.forEach((p, i) => {
    const o = i * 16;
    dizin.writeUInt8(p.b >= 256 ? 0 : p.b, o); dizin.writeUInt8(p.b >= 256 ? 0 : p.b, o + 1);
    dizin.writeUInt8(0, o + 2); dizin.writeUInt8(0, o + 3);
    dizin.writeUInt16LE(1, o + 4); dizin.writeUInt16LE(32, o + 6);
    dizin.writeUInt32LE(p.veri.length, o + 8); dizin.writeUInt32LE(konum, o + 12);
    konum += p.veri.length;
  });
  fs.writeFileSync(path.join(__dirname, 'ikon.ico'), Buffer.concat([bas, dizin, ...pngler.map((p) => p.veri)]));
  fs.writeFileSync(path.join(__dirname, 'logo-256.png'), pngler.at(-1).veri);
  console.log('ikon.ico:', pngler.map((p) => `${p.b}px ${p.veri.length}B`).join(', '));
  app.quit();
});

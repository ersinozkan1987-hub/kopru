import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Köprü AGPL-3.0 ile dağıtılır: içindeki libsignal bu lisansı taşır ve programın tamamının aynı lisansla, kaynağıyla
 * birlikte dağıtılmasını ister (depo kökündeki LICENSE ve KAYNAK.md). Yayınlanan her sürümün kaynak arşivi kurulum
 * dosyasının yanına konur (deploy/kaynak-arsivi.sh, deploy/surum-yayinla.sh); kılavuzdaki bağlantı onu gösterir. Aynı
 * kaynak herkese açık depoya da gider (deploy/kaynak-deposu.sh).
 *
 * Kaynak arşivinde ve açık depoda deploy/ ile kilavuz/ yoktur; onlara bakan testler orada atlanır.
 */
const KOK = join(import.meta.dirname, '..', '..');
const oku = (...yol: string[]) => readFileSync(join(KOK, ...yol), 'utf8');
const depoda = existsSync(join(KOK, 'deploy'));

describe('lisans', () => {
  it('LICENSE, GNU AGPL 3 metninin değiştirilmemiş hâlidir', () => {
    // Lisans metni değiştirilerek dağıtılamaz. Özet, libsignal'in paketiyle gelen metnin özetidir.
    const metin = oku('LICENSE').replaceAll('\r\n', '\n');
    expect(metin).toMatch(/^\s+GNU AFFERO GENERAL PUBLIC LICENSE\n\s+Version 3, 19 November 2007\n/);
    expect(createHash('sha256').update(metin).digest('hex')).toBe('0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0');
  });

  it('programa giren iki paket AGPL-3.0-only olarak işaretlidir', () => {
    for (const paket of ['client', 'shared']) expect((JSON.parse(oku(paket, 'package.json')) as { license?: string }).license).toBe('AGPL-3.0-only');
  });

  it.skipIf(!depoda)('kılavuzdaki kaynak bağlantısı, yayın betiğinin yüklediği arşivin adını taşır', () => {
    expect(oku('deploy', 'kaynak-arsivi.sh')).toContain('CIKTI="client/release/Kopru-Kaynak-$SURUM.zip"');
    expect(oku('deploy', 'surum-yayinla.sh')).toContain('KAYNAK="Kopru-Kaynak-$SURUM.zip"');
    expect(oku('kilavuz', 'kilavuz.js')).toContain("kaynak.href = '/indir/Kopru-Kaynak-' + surum + '.zip';");
    // Programdaki "Kaynak kodu" bağlantısı kılavuzun bu yerini açar (Ayarlar.tsx, KAYNAK_ADRESI).
    expect(oku('kilavuz', 'index.html')).toMatch(/<p id="kaynak"[^>]*>.*<a id="kaynak-indir"/);
  });

  it.skipIf(!depoda)('açık depo kaynak arşiviyle aynı yollardan kurulur; yayın betiği gönderir, kılavuz ve KAYNAK.md adresini gösterir', () => {
    const betik = oku('deploy', 'kaynak-deposu.sh');
    expect(betik).toContain('YOLLAR=$(sh deploy/kaynak-arsivi.sh yollar)');
    expect(oku('deploy', 'surum-yayinla.sh')).toContain('sh deploy/kaynak-deposu.sh');
    const adres = /^ACIK="\$\{KOPRU_ACIK_DEPO:-(https:\/\/github\.com\/[^"}]+)\.git\}"$/m.exec(betik)![1]!;
    expect(oku('kilavuz', 'index.html')).toMatch(new RegExp(`<p id="kaynak"[^>]*>.*<a href="${adres}"[ >]`));
    expect(oku('KAYNAK.md')).toContain(adres);
    // İç geçmiş açık depoya gitmesin diye açık depo uzak depo olarak eklenmez (betiğin başındaki not).
    expect(execFileSync('git', ['remote', '-v'], { cwd: KOK, encoding: 'utf8' })).not.toContain(adres);
  });

  it.skipIf(!depoda)('depodaki her üst düzey yol ya kaynak arşivine girer ya da bilerek dışarıda tutulur', () => {
    // Yeni bir klasör eklenince karar verilsin: programı derlemek için gerekiyorsa arşive girmelidir.
    const arsivde = /^YOLLAR="([^"]+)"$/m.exec(oku('deploy', 'kaynak-arsivi.sh'))![1]!.split(' ');
    // denetim: denetim raporları güvenlik bulguları içerir; eslint/knip ayarları programı derlemek için gerekmez.
    const disarida = ['.github', 'README.md', 'denetim', 'deploy', 'eslint.config.mjs', 'hukuk', 'kilavuz', 'knip.json', 'performance_audit.md', 'server'];
    const izlenen = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: KOK, encoding: 'utf8' });
    // .claude: Claude Code'un bu bilgisayardaki proje ayarları; depoya girmez.
    const ustDuzey = [...new Set(izlenen.split('\n').filter(Boolean).map((yol) => yol.split('/')[0]!))].filter((ad) => ad !== '.claude');
    expect(ustDuzey.sort()).toEqual([...arsivde, ...disarida].sort());
  });
});

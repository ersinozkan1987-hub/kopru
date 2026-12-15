import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

/**
 * Pakete giren Electron sürümü electron-builder.yml'de yazılıdır; testler ise node_modules'taki Electron'la çalışır.
 * Biri yükseltilip öteki unutulursa denenmemiş bir Electron yayınlanır (ya da güvenlik güncellemesi pakete hiç girmez).
 */
it('pakete giren Electron, testlerin çalıştırdığı Electron ile aynı sürümdür', () => {
  const kok = resolve(import.meta.dirname, '..');
  const kurulu = (JSON.parse(readFileSync(require.resolve('electron/package.json'), 'utf8')) as { version: string }).version;
  const paketlenen = /^electronVersion: (\S+)\r?$/m.exec(readFileSync(resolve(kok, 'electron-builder.yml'), 'utf8'))?.[1];
  expect(paketlenen).toBe(kurulu);
});

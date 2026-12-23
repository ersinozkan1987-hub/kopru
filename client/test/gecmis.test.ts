import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ilerlerMi } from '../src/main/gecmis';

describe('mesaj durumu sırası', () => {
  it('yalnızca ileri gider', () => {
    expect(ilerlerMi('gonderiliyor', 'gonderildi')).toBe(true);
    expect(ilerlerMi('gonderildi', 'teslim')).toBe(true);
    expect(ilerlerMi('teslim', 'okundu')).toBe(true);
    expect(ilerlerMi('gonderildi', 'okundu')).toBe(true);
    // geç gelen bildirimler durumu geri almaz
    expect(ilerlerMi('okundu', 'teslim')).toBe(false);
    expect(ilerlerMi('teslim', 'gonderildi')).toBe(false);
    expect(ilerlerMi('okundu', 'okundu')).toBe(false);
  });

  it('gönderiliyor ile hata arasında yeniden deneme', () => {
    expect(ilerlerMi('gonderiliyor', 'hata')).toBe(true);
    expect(ilerlerMi('hata', 'gonderiliyor')).toBe(true);
    expect(ilerlerMi('gonderildi', 'hata')).toBe(false);
  });

  it('alıcısını bekleyen mesaj gönderime, hataya ve sunucuya ulaşmışa geçer; ulaşmış mesaj beklemeye dönmez', () => {
    expect(ilerlerMi('gonderiliyor', 'bekliyor')).toBe(true);
    expect(ilerlerMi('bekliyor', 'gonderiliyor')).toBe(true);
    expect(ilerlerMi('bekliyor', 'hata')).toBe(true);
    expect(ilerlerMi('bekliyor', 'gonderildi')).toBe(true);
    expect(ilerlerMi('bekliyor', 'bekliyor')).toBe(false);
    expect(ilerlerMi('gonderildi', 'bekliyor')).toBe(false);
  });
});

describe('geçmiş dosyası', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { Gecmis } = await import('../src/main/gecmis');
  const { hazir, yerelAnahtarUret } = await import('../src/main/kripto');

  it('aynı sohbet aynı anda ilk kez okunup yazılsa da mesaj kaybolmaz, durumu güncellenir', async () => {
    await hazir;
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const g = new Gecmis(dizin, yerelAnahtarUret());
    const m = { mesaj_id: 'x', yon: 'giden' as const, zaman: new Date().toISOString(), durum: 'gonderiliyor' as const, metin: 'x' };
    // Açılışta liste okunurken aynı sohbete mesaj gelmesi.
    await Promise.all([g.liste(9), g.kaydet(9, m), g.liste(9)]);
    expect((await g.liste(9)).map((k) => k.mesaj_id)).toEqual(['x']);
    expect(await g.durum(9, 'x', 'gonderildi')).toBe(true);
    // Yeni bir nesne diskten okuyunca da aynı sonuç.
    const g2 = new Gecmis(dizin, (g as unknown as { anahtar: string }).anahtar);
    expect((await g2.liste(9))[0]).toMatchObject({ mesaj_id: 'x', durum: 'gonderildi' });
    await rm(dizin, { recursive: true, force: true });
  });

  it('program yeniden açılınca gönderilmeyi ve alıcısını bekleyenler kuyruğa döner; gönderilemeyen ve ulaşmış olan dönmez, hiçbiri başka cihaza aktarılmaz', async () => {
    await hazir;
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const k = yerelAnahtarUret();
    const g = new Gecmis(dizin, k);
    const z = (dk: number) => new Date(Date.UTC(2026, 0, 1, 10, dk)).toISOString();
    await g.kaydet(3, { mesaj_id: 'yolda', yon: 'giden', zaman: z(0), durum: 'gonderiliyor', metin: 'a' });
    await g.kaydet(3, { mesaj_id: 'bekleyen', yon: 'giden', zaman: z(1), durum: 'gonderiliyor', metin: 'b' });
    await g.kaydet(3, { mesaj_id: 'hatali', yon: 'giden', zaman: z(2), durum: 'gonderiliyor', metin: 'c' });
    await g.kaydet(3, { mesaj_id: 'ulasan', yon: 'giden', zaman: z(3), durum: 'gonderiliyor', metin: 'd' });
    expect(await g.durum(3, 'bekleyen', 'bekliyor')).toBe(true);
    expect(await g.durum(3, 'hatali', 'hata')).toBe(true);
    expect(await g.durum(3, 'ulasan', 'gonderildi')).toBe(true);
    const yeni = new Gecmis(dizin, k);
    expect((await yeni.gonderilmeyenler()).map((x) => [x.sohbetId, x.kayit.mesaj_id, x.kayit.durum])).toEqual([
      [3, 'yolda', 'gonderiliyor'],
      [3, 'bekleyen', 'bekliyor'],
    ]);
    expect((await yeni.aktarilacak(3)).map((m) => m.mesaj_id)).toEqual(['ulasan']);
    await rm(dizin, { recursive: true, force: true });
  });

  it('ifadeler eklenir, değişir, kaldırılır ve yeniden açılınca korunur', async () => {
    await hazir;
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const k = yerelAnahtarUret();
    const g = new Gecmis(dizin, k);
    const z = (dk: number) => new Date(Date.UTC(2026, 0, 1, 10, dk)).toISOString();
    await g.kaydet(3, { mesaj_id: 'm', yon: 'gelen', zaman: z(0), durum: 'gonderildi', metin: 'a' });
    expect(await g.ifade(3, 'm', 'ben', '👍', z(1))).toEqual({ ben: '👍' });
    expect(await g.ifade(3, 'm', 'ben', '👍', z(1))).toBeUndefined(); // değişiklik yok
    expect(await g.ifade(3, 'm', 'karsi', '❤️', z(1))).toEqual({ ben: '👍', karsi: '❤️' });
    expect(await g.ifade(3, 'm', 'ben', '', z(1))).toEqual({ karsi: '❤️' });
    expect(await g.ifade(3, 'yok', 'ben', '👍', z(1))).toBeUndefined();
    expect((await new Gecmis(dizin, k).liste(3))[0].ifadeler).toEqual({ karsi: '❤️' });
    await g.ifade(3, 'm', 'karsi', '', z(1));
    expect((await new Gecmis(dizin, k).liste(3))[0].ifadeler).toBeUndefined();
    await rm(dizin, { recursive: true, force: true });
  });

  it('sohbetin sonu: son mesajdan sonra bırakılan son ifade; yeni mesaj, kaldırma ve silme onu düşürür, yeniden açılınca korunur', async () => {
    await hazir;
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const k = yerelAnahtarUret();
    const g = new Gecmis(dizin, k);
    const z = (dk: number) => new Date(Date.UTC(2026, 0, 1, 10, dk)).toISOString();
    const sonu = async (x = g) => {
      const s = await x.sonu(3);
      return s && [s.mesaj.mesaj_id, s.ifade && [s.ifade.mesaj.mesaj_id, s.ifade.kim, s.ifade.ifade]];
    };
    expect(await sonu()).toBeUndefined();
    await g.kaydet(3, { mesaj_id: 'bilgi', yon: 'bilgi', zaman: z(9), durum: 'gonderildi', metin: 'Grubu siz kurdunuz' });
    expect(await sonu()).toBeUndefined();
    await g.kaydet(3, { mesaj_id: 'a', yon: 'giden', zaman: z(10), durum: 'gonderildi', metin: 'ilk' });
    await g.kaydet(3, { mesaj_id: 'b', yon: 'gelen', zaman: z(20), durum: 'gonderildi', metin: 'ikinci' });
    expect(await sonu()).toEqual(['b', undefined]);
    // Bu bilgisayarın saati geri: ifade, görülen son mesajdan önce sayılmaz.
    await g.ifade(3, 'b', 'ben', '🙏', z(15));
    expect(await sonu()).toEqual(['b', ['b', 'ben', '🙏']]);
    // Eski bir mesaja sonradan bırakılan ifade de son harekettir; başka alan yeniden yazılırken (silme) korunur.
    await g.ifade(3, 'a', '7', '👍', z(25));
    expect(await sonu()).toEqual(['b', ['a', '7', '👍']]);
    expect(await sonu(new Gecmis(dizin, k))).toEqual(['b', ['a', '7', '👍']]);
    await g.kaydet(3, { mesaj_id: 'c', yon: 'gelen', zaman: z(26), durum: 'gonderildi', metin: 'üçüncü' });
    expect(await sonu()).toEqual(['c', undefined]);
    await g.mesajSil(3, 'c');
    expect(await sonu(new Gecmis(dizin, k))).toEqual(['b', ['a', '7', '👍']]);
    // Kaldırılınca bir önceki ifade, o da kaldırılınca son mesaj kalır.
    await g.ifade(3, 'a', '7', '', z(27));
    expect(await sonu()).toEqual(['b', ['b', 'ben', '🙏']]);
    await g.ifade(3, 'b', 'ben', '', z(28));
    expect(await sonu()).toEqual(['b', undefined]);
    expect((await g.liste(3)).some((m) => 'ifade_zaman' in m)).toBe(false);
    await rm(dizin, { recursive: true, force: true });
  });

  it('yalnızca kendi metin mesajı düzenlenir, eski düzenleme yenisini ezmez, yeniden açılınca korunur', async () => {
    await hazir;
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const k = yerelAnahtarUret();
    const g = new Gecmis(dizin, k);
    const z = (dk: number) => new Date(Date.UTC(2026, 0, 1, 10, dk)).toISOString();
    await g.kaydet(3, { mesaj_id: 'benim', yon: 'giden', zaman: z(0), durum: 'gonderildi', metin: 'merhba' });
    await g.kaydet(3, { mesaj_id: 'onun', yon: 'gelen', zaman: z(1), durum: 'gonderildi', metin: 'selam' });
    await g.kaydet(3, { mesaj_id: 'dosya', yon: 'giden', zaman: z(2), durum: 'gonderildi', dosya: { dosya_id: 'd', ad: 'a.pdf', boyut: 1 } });
    // Karşı taraf benim mesajımı ('giden') değiştiremez; ben de onunkini.
    expect(await g.duzenle(3, 'benim', 'gelen', 'x', z(3))).toBeUndefined();
    expect(await g.duzenle(3, 'onun', 'giden', 'x', z(3))).toBeUndefined();
    expect(await g.duzenle(3, 'dosya', 'giden', 'x', z(3))).toBeUndefined();
    expect(await g.duzenle(3, 'yok', 'giden', 'x', z(3))).toBeUndefined();
    expect((await g.duzenle(3, 'benim', 'giden', 'merhaba', z(4)))?.metin).toBe('merhaba');
    expect(await g.duzenle(3, 'benim', 'giden', 'merhaba', z(5))).toBeUndefined(); // değişiklik yok
    expect(await g.duzenle(3, 'benim', 'giden', 'eski', z(3))).toBeUndefined(); // geç gelen eski düzenleme
    expect((await g.duzenle(3, 'onun', 'gelen', 'selam!', z(6)))?.duzenlendi).toBe(z(6));
    expect((await g.sonu(3))?.mesaj.mesaj_id).toBe('dosya');
    const l = await new Gecmis(dizin, k).liste(3);
    expect(l.map((m) => [m.metin, m.duzenlendi])).toEqual([
      ['merhaba', z(4)],
      ['selam!', z(6)],
      [undefined, undefined],
    ]);
    await rm(dizin, { recursive: true, force: true });
  });

  it('bir mesaj en çok DUZENLEME_UST kez düzenlenir; sayı yeniden açılınca ve dosya baştan yazılınca da korunur', async () => {
    await hazir;
    const { DUZENLEME_UST } = await import('../src/main/gecmis');
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const anahtar = yerelAnahtarUret();
    const g = new Gecmis(dizin, anahtar);
    const an = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
    await g.kaydet(4, { mesaj_id: 'm', yon: 'gelen', zaman: an(0), durum: 'gonderildi', metin: 'ilk' });
    await g.kaydet(4, { mesaj_id: 'silinecek', yon: 'gelen', zaman: an(0), durum: 'gonderildi', metin: 'x' });
    for (let n = 1; n < DUZENLEME_UST; n++) expect(await g.duzenle(4, 'm', 'gelen', `metin ${n}`, an(n))).toBeDefined();
    // Sayı pencereye gitmez; diskte durur.
    expect((await g.liste(4))[0]).not.toHaveProperty('duzenleme');
    const g2 = new Gecmis(dizin, anahtar);
    expect(await g2.duzenle(4, 'm', 'gelen', 'son hak', an(DUZENLEME_UST))).toBeDefined();
    expect(await g2.duzenle(4, 'm', 'gelen', 'fazlası', an(DUZENLEME_UST + 1))).toBeUndefined();
    // Başka bir mesaj silinince dosya baştan yazılır: sayı sıfırlanmaz.
    await g2.mesajSil(4, 'silinecek');
    const g3 = new Gecmis(dizin, anahtar);
    expect(await g3.duzenle(4, 'm', 'gelen', 'yine fazlası', an(DUZENLEME_UST + 2))).toBeUndefined();
    expect((await g3.liste(4)).map((m) => m.metin)).toEqual(['son hak']);
    await rm(dizin, { recursive: true, force: true });
  });

  it('okunamayan dosya boş geçmiş sayılmaz: istek hata verir, yazışmanın üzerine yazılmaz; dosya okununca kaldığı yerden sürer', async () => {
    await hazir;
    const { mkdir, rename } = await import('node:fs/promises');
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const anahtar = yerelAnahtarUret();
    const m = (id: string) => ({ mesaj_id: id, yon: 'gelen' as const, zaman: new Date().toISOString(), durum: 'gonderildi' as const, metin: id });
    await new Gecmis(dizin, anahtar).kaydet(7, m('eski'));
    // Dosya şu an okunamıyor (yerinde bir klasör var: okuma "dosya yok" dışında bir hatayla biter).
    await rename(join(dizin, '7.log'), join(dizin, 'sakli'));
    await mkdir(join(dizin, '7.log'));
    const g = new Gecmis(dizin, anahtar);
    await expect(g.liste(7)).rejects.toThrow();
    await expect(g.kaydet(7, m('yeni'))).rejects.toThrow();
    await expect(g.mesajSil(7, 'eski')).rejects.toThrow();
    // Okunamayan sohbet, gönderilmeyenlerin taranmasını (oturumun açılmasını) durdurmaz.
    expect(await g.gonderilmeyenler()).toEqual([]);
    await rm(join(dizin, '7.log'), { recursive: true });
    await rename(join(dizin, 'sakli'), join(dizin, '7.log'));
    // Başarısız yükleme saklanmadı: aynı nesne dosyayı yeniden okur, eski mesaj yerindedir.
    expect(await g.kaydet(7, m('yeni'))).toBe(true);
    expect((await g.liste(7)).map((k) => k.mesaj_id)).toEqual(['eski', 'yeni']);
    // Hiç yazışılmamış sohbet (dosya yok) boş listedir.
    expect(await g.liste(8)).toEqual([]);
    await rm(dizin, { recursive: true, force: true });
  });

  it('yazılamayan mesaj kaydedilmiş sayılmaz: bellekte de kalmaz, ikinci denemede yazılır', async () => {
    await hazir;
    const { mkdir, rename } = await import('node:fs/promises');
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const anahtar = yerelAnahtarUret();
    const g = new Gecmis(dizin, anahtar);
    const m = (id: string) => ({ mesaj_id: id, yon: 'gelen' as const, zaman: new Date().toISOString(), durum: 'gonderildi' as const, metin: id });
    await g.kaydet(7, m('ilk'));
    // Dosyanın yerinde aynı adlı klasör: yazma hata verir.
    const [asil, yedek] = [join(dizin, '7.log'), join(dizin, 'yedek')];
    await rename(asil, yedek);
    await mkdir(asil);
    const yazma = g.kaydet(7, m('ikinci'));
    // Yazma sürerken okuyan (ör. "okundu" bilgisini gönderen) henüz diskte olmayan mesajı görmez.
    const okuma = g.okunmamislar(7);
    await expect(yazma).rejects.toThrow();
    expect(await okuma).toEqual(['ilk']);
    await expect(g.durum(7, 'ilk', 'okundu')).rejects.toThrow();
    await rm(asil, { recursive: true });
    await rename(yedek, asil);
    expect((await g.liste(7)).map((k) => [k.mesaj_id, k.durum])).toEqual([['ilk', 'gonderildi']]);
    expect(await g.kaydet(7, m('ikinci'))).toBe(true);
    expect(await g.durum(7, 'ilk', 'okundu')).toBe(true);
    await g.diskeIsle();
    expect((await new Gecmis(dizin, anahtar).liste(7)).map((k) => [k.mesaj_id, k.durum])).toEqual([
      ['ilk', 'okundu'],
      ['ikinci', 'gonderildi'],
    ]);
    await rm(dizin, { recursive: true, force: true });
  });

  it('elektrik kesintisinden kalan yarım satır yalnızca kendini götürür: sonraki kayıt ona yapışmaz', async () => {
    await hazir;
    const { readFile, truncate } = await import('node:fs/promises');
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const anahtar = yerelAnahtarUret();
    const m = (id: string) => ({ mesaj_id: id, yon: 'gelen' as const, zaman: new Date().toISOString(), durum: 'gonderildi' as const, metin: id });
    const g = new Gecmis(dizin, anahtar);
    for (const id of ['sağlam', 'yarım']) await g.kaydet(7, m(id));
    const yol = join(dizin, '7.log');
    await truncate(yol, (await readFile(yol)).length - 20);
    const g2 = new Gecmis(dizin, anahtar);
    expect((await g2.liste(7)).map((k) => k.mesaj_id)).toEqual(['sağlam']);
    await g2.kaydet(7, m('sonraki'));
    expect((await new Gecmis(dizin, anahtar).liste(7)).map((k) => k.mesaj_id)).toEqual(['sağlam', 'sonraki']);
    await rm(dizin, { recursive: true, force: true });
  });

  it('eklenen kayıtlar istenince diske işlenir; bu arada silinen sohbet engel olmaz', async () => {
    await hazir;
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const g = new Gecmis(dizin, yerelAnahtarUret());
    const bekleyen = (g as unknown as { islenmeyen: Set<number> }).islenmeyen;
    const m = { mesaj_id: 'x', yon: 'gelen' as const, zaman: new Date().toISOString(), durum: 'gonderildi' as const, metin: 'x' };
    await g.kaydet(3, m);
    await g.kaydet(-4, m);
    expect([...bekleyen]).toEqual([3, -4]);
    await g.sil(3);
    expect(await g.diskeIsle()).toEqual(new Set());
    expect([...bekleyen]).toEqual([]);
    await rm(dizin, { recursive: true, force: true });
  });

  it('diske işlenemeyen sohbet ötekileri bekletmez; dosyası dışarıdan kaldırılan sohbet bellekteki haliyle yeniden yazılır', async () => {
    await hazir;
    const { chmod } = await import('node:fs/promises');
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const anahtar = yerelAnahtarUret();
    const g = new Gecmis(dizin, anahtar);
    const bekleyen = (g as unknown as { islenmeyen: Set<number> }).islenmeyen;
    const m = (id: string) => ({ mesaj_id: id, yon: 'gelen' as const, zaman: new Date().toISOString(), durum: 'gonderildi' as const, metin: id });
    for (const id of ['x', 'y']) for (const sohbet of [3, 4, 5]) await g.kaydet(sohbet, m(id));
    // 3: salt okunur, yazmak için açılamaz. 4: dosya yok.
    await chmod(join(dizin, '3.log'), 0o444);
    await rm(join(dizin, '4.log'));
    expect(await g.diskeIsle()).toEqual(new Set([3]));
    expect([...bekleyen]).toEqual([3]);
    await chmod(join(dizin, '3.log'), 0o666);
    expect(await g.diskeIsle()).toEqual(new Set());
    // Dosya iki mesaj arasında kaldırılırsa da öncekiler gitmez.
    await rm(join(dizin, '5.log'));
    await g.kaydet(5, m('z'));
    const g2 = new Gecmis(dizin, anahtar);
    for (const sohbet of [3, 4]) expect((await g2.liste(sohbet)).map((k) => k.mesaj_id)).toEqual(['x', 'y']);
    expect((await g2.liste(5)).map((k) => k.mesaj_id)).toEqual(['x', 'y', 'z']);
    // Yeniden gelen (onaylanmamış) mesaj kayıtlıysa da dosyası diske işlenir.
    expect(await g2.kaydet(5, m('z'))).toBe(false);
    expect([...(g2 as unknown as { islenmeyen: Set<number> }).islenmeyen]).toEqual([5]);
    await rm(dizin, { recursive: true, force: true });
  });

  it('hesap kaldırılınca süren iş silinen geçmişi yeniden oluşturmaz', async () => {
    await hazir;
    const { chmod, rename } = await import('node:fs/promises');
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const g = new Gecmis(dizin, yerelAnahtarUret());
    const m = (id: string) => ({ mesaj_id: id, yon: 'gelen' as const, zaman: new Date().toISOString(), durum: 'gonderildi' as const, metin: id });
    await g.kaydet(3, m('x'));
    // Dosya açılamazken diske işleme bekler; o sırada hesap kaldırılır.
    await chmod(join(dizin, '3.log'), 0o444);
    const isleme = g.diskeIsle();
    await new Promise((r) => setTimeout(r, 60));
    g.kapat();
    // Klasör tek adımda ortadan kalkar: dosya önce yazılabilir yapılsaydı, silinmeden denenen işleme başarılı olurdu.
    const silinen = `${dizin}-silinen`;
    await rename(dizin, silinen);
    expect(await isleme).toEqual(new Set([3]));
    await expect(g.kaydet(3, m('y'))).rejects.toThrow();
    expect(existsSync(dizin)).toBe(false);
    await chmod(join(silinen, '3.log'), 0o666);
    await rm(silinen, { recursive: true, force: true });
  });

  it('mesaj silme: yalnızca kendi yönündeki mesaj herkesten silinir, silinen içerik diskte kalmaz, aynı mesaj geri gelmez', async () => {
    await hazir;
    const { readFile } = await import('node:fs/promises');
    const { yerelCoz } = await import('../src/main/kripto');
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const k = yerelAnahtarUret();
    const g = new Gecmis(dizin, k);
    const z = (dk: number) => new Date(Date.UTC(2026, 0, 1, 10, dk)).toISOString();
    await g.kaydet(3, {
      mesaj_id: 'a',
      yon: 'giden',
      zaman: z(0),
      durum: 'teslim',
      dosya: { dosya_id: 'd', ad: 'gizli.pdf', boyut: 1 },
      dosya_gizli: { anahtar: 'QUJDRA', sha256: 'f'.repeat(64) },
      ifadeler: { karsi: '👍' },
    });
    await g.kaydet(3, { mesaj_id: 'b', yon: 'gelen', zaman: z(1), durum: 'gonderildi', metin: 'tamam', yanit: { mesaj_id: 'a', ozet: '📎 gizli.pdf', kimden: 'ben' } });
    await g.kaydet(3, { mesaj_id: 'c', yon: 'gelen', zaman: z(2), durum: 'gonderildi', metin: 'bende kalmasın' });

    expect(await g.herkestenSil(3, 'a', 'gelen')).toBe(false); // karşı taraf benim mesajımı silemez
    expect(await g.herkestenSil(3, 'b', 'giden')).toBe(false); // ben onunkini
    expect(await g.herkestenSil(3, 'a', 'giden')).toBe(true);
    expect(await g.herkestenSil(3, 'a', 'giden')).toBe(false);
    // Silme sürerken gelen mesaj kaybolmaz.
    const [silindi] = await Promise.all([
      g.mesajSil(3, 'c'),
      g.kaydet(3, { mesaj_id: 'e', yon: 'gelen', zaman: z(3), durum: 'gonderildi', metin: 'yeni' }),
    ]);
    expect(silindi).toBe(true);
    expect(await g.mesajSil(3, 'c')).toBe(false);
    // Silinene ifade bırakılmaz; aynı mesaj yeniden gelse de kaydedilmez.
    expect(await g.ifade(3, 'a', 'karsi', '❤️', new Date().toISOString())).toBeUndefined();
    expect(await g.kaydet(3, { mesaj_id: 'a', yon: 'giden', zaman: z(0), durum: 'teslim', metin: 'geri geldi' })).toBe(false);

    expect(await new Gecmis(dizin, k).liste(3)).toEqual([
      { mesaj_id: 'a', yon: 'giden', zaman: z(0), durum: 'teslim', silindi: true },
      { mesaj_id: 'b', yon: 'gelen', zaman: z(1), durum: 'gonderildi', metin: 'tamam', yanit: { mesaj_id: 'a', ozet: '', kimden: 'ben' } },
      { mesaj_id: 'e', yon: 'gelen', zaman: z(3), durum: 'gonderildi', metin: 'yeni' },
    ]);
    const disk = (await readFile(join(dizin, '3.log'), 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((s) => yerelCoz(s, k))
      .join('\n');
    expect(disk).not.toMatch(/QUJDRA|gizli\.pdf|bende kalmasın|👍/);
    await rm(dizin, { recursive: true, force: true });
  });

  it('sohbet silinince mesajları ve sohbet listesindeki yeri kalkar, diğer sohbetler kalır', async () => {
    await hazir;
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-gecmis-'));
    const k = yerelAnahtarUret();
    const g = new Gecmis(dizin, k);
    const kayit = (id: string) => ({ mesaj_id: id, yon: 'gelen' as const, zaman: new Date().toISOString(), durum: 'gonderildi' as const, metin: id });
    await g.kaydet(5, kayit('a'));
    await g.kaydet(7, kayit('b'));
    expect((await g.sohbetIdleri()).sort()).toEqual([5, 7]);
    await g.sil(5);
    expect(await g.sohbetIdleri()).toEqual([7]);
    expect(await g.liste(5)).toEqual([]);
    // yeniden açılan depo da silinmiş görür
    const g2 = new Gecmis(dizin, k);
    expect(await g2.liste(5)).toEqual([]);
    expect((await g2.liste(7)).map((m) => m.metin)).toEqual(['b']);
    await rm(dizin, { recursive: true, force: true });
  });
});

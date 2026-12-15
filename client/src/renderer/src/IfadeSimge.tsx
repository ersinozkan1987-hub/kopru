// İfadeler programla gelen Noto Color Emoji ile gösterilir (noto-emoji.css): Windows 10 ve 11'de aynı görünür.
// Gönderilen veri emojinin kendisidir; burada yalnızca boyut ve hazır ifadelerin adları (ekran okuyucu, ipucu) verilir.

const ADLAR: Record<string, string> = { '👍': 'Beğen', '❤': 'Sevgi', '😂': 'Güldüm', '😮': 'Şaşırdım', '😢': 'Üzüldüm', '🙏': 'Teşekkürler' };

/** "❤️" ile "❤" aynı ifadedir (FE0F yalnızca görünüm seçicisi). */
export const ifadeAdi = (ifade: string) => ADLAR[ifade.replace(/️/g, '')] ?? ifade;

export function IfadeSimge({ ifade, boyut = 20 }: { ifade: string; boyut?: number }) {
  return (
    <span className="ifade-metin" style={{ width: boyut, height: boyut, fontSize: boyut * 0.86 }} aria-hidden="true">
      {ifade}
    </span>
  );
}

/** Çizgi ikonlar (emoji yerine). Rengi `currentColor`'dan alır. */
const YOLLAR = {
  ayarlar: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  ara: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  kapat: <path d="M18 6 6 18M6 6l12 12" />,
  // Megafon: hoparlöre (ses) benzemesin diye eğik, saplı ve ağzı açık çizilir.
  duyuru: (
    <g transform="rotate(-20 12 12)">
      <path d="M5.5 9.5 18 4M5.5 14.5 18 20" />
      <ellipse cx="18" cy="12" rx="2" ry="8" />
      <path d="M5.5 9.5h-2a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h2zM8.2 15.7l.7 4.5a1 1 0 0 0 1 .85h.5a1 1 0 0 0 1-1.15l-.5-3.1" />
    </g>
  ),
  arti: <path d="M12 5v14M5 12h14" />,
  // Sütun grafik: duyurudaki anket.
  anket: <path d="M6 20V11M12 20V5M18 20v-6" />,
  // Raptiye: sabitlenen duyuru.
  raptiye: (
    <>
      <path d="M12 17v5" />
      <path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z" />
    </>
  ),
  mesaj: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12z" />,
  yildiz: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" />,
  kilit: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  kalkan: (
    <>
      <path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  atac: <path d="m21 11-8.6 8.6a5 5 0 0 1-7-7l8.5-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" />,
  gonder: <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />,
  indir: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  geri: <path d="M15 18l-6-6 6-6" />,
  sag: <path d="m9 18 6-6-6-6" />,
  asagi: <path d="m6 9 6 6 6-6" />,
  cop: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />,
  engel: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m5.7 5.7 12.6 12.6" />
    </>
  ),
  cikis: <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />,
  kamera: (
    <>
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  resim: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="9" cy="10" r="2" />
      <path d="m21 16-5-5-9 9" />
    </>
  ),
  kullaniciSil: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="m17 8 5 5M22 8l-5 5" />
    </>
  ),
  kisiEkle: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M19 8v6M22 11h-6" />
    </>
  ),
  kisiler: (
    <>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
    </>
  ),
  guc: <path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0" />,
  bilgi: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4M12 8h.01" />
    </>
  ),
  uyari: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4M12 16h.01" />
    </>
  ),
  anahtar: <path d="M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4" />,
  silTus: (
    <>
      <path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z" />
      <path d="m17 9-5 6M12 9l5 6" />
    </>
  ),
  ileri: <path d="M5 12h14M13 6l6 6-6 6" />,
  kalem: <path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-4-4L4 16v4zM14 6l4 4" />,
  yanitla: <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  ilet: <path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />,
  yukari: <path d="m6 15 6-6 6 6" />,
  diger: (
    <>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </>
  ),
  gulen: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
    </>
  ),
  saat: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  ses: (
    <>
      <path d="M11 5 6 9H2v6h4l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </>
  ),
  sessiz: (
    <>
      <path d="M11 5 6 9H2v6h4l5 4z" />
      <path d="m23 9-6 6M17 9l6 6" />
    </>
  ),
  bina: <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 10h.01M15 10h.01" />,
  zil: <path d="M18 8.5a6 6 0 0 0-12 0c0 6.5-3 8.5-3 8.5h18s-3-2-3-8.5M10.3 20.5a2 2 0 0 0 3.4 0" />,
  bayrak: <path d="M5 21V4M5 4c5-2.5 8 2.5 14 0v10c-6 2.5-9-2.5-14 0" />,
  tekrar: <path d="m17 2 4 4-4 4M3 11V10a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3" />,
  onay: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  kod: <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12" />,
  kimlik: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6 16c.5-1.5 1.7-2 3-2s2.5.5 3 2M15 10h3M15 14h3" />
    </>
  ),
  bilgisayar: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  belge: <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" />,
  // Dışarı ok: satır programın dışında (tarayıcıda) açılır.
  disari: <path d="M14 5h5v5M19 5l-8 8M11 7H6v11h11v-5" />,
  dondur: <path d="M20 12a8 8 0 1 1-2.35-5.65L20 8.7M20 4v4.7h-4.7" />,
  takvim: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
    </>
  ),
  gunes: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4" />
    </>
  ),
  liste: <path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  klavye: (
    <>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
    </>
  ),
  // Tıklayan imleç: "pencereye tıklayın".
  imlec: <path d="m9 9 5 12 1.8-5.2L21 14zM7.2 2.2 8 5.1M5.1 8l-2.9-.8M14 4.1 12 6M6 12l-1.9 2" />,
} as const;

export type IkonAdi = keyof typeof YOLLAR;

export function Ikon({ ad, boyut = 18, dolu = false }: { ad: IkonAdi; boyut?: number; dolu?: boolean }) {
  return (
    <svg
      width={boyut}
      height={boyut}
      viewBox="0 0 24 24"
      fill={dolu ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="ikon"
    >
      {YOLLAR[ad]}
    </svg>
  );
}

/** Mesaj işaretleri: tek tik (sunucuda), çift tik (teslim / okundu). */
export function Tik({ cift, title }: { cift: boolean; title: string }) {
  return (
    <svg width={cift ? 17 : 12} height="11" viewBox={cift ? '0 0 18 11' : '0 0 12 11'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={title}>
      <title>{title}</title>
      {cift ? <path d="m1 6 3 3 6-7M8 8.5 9 9l7-7" /> : <path d="m1 6 3 3 6-7" />}
    </svg>
  );
}

/** Köprü logosu (build/logo.svg ile aynı). */
export function Logo({ boyut = 64 }: { boyut?: number }) {
  return (
    <svg width={boyut} height={boyut} viewBox="0 0 128 128" role="img" aria-label="Köprü" className="logo">
      <rect width="128" height="128" rx="30" fill="#0F766E" />
      <path d="M22 84c12-30 30-44 42-44s30 14 42 44" fill="none" stroke="#FFFFFF" strokeWidth="9" strokeLinecap="round" />
      <path d="M18 88h92" stroke="#FFFFFF" strokeWidth="9" strokeLinecap="round" />
      <path d="M44 88V64M64 88V52M84 88V64" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
      <circle cx="64" cy="30" r="8" fill="#FBBF24" />
    </svg>
  );
}

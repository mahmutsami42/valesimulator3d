// Veri odaklı oyun tanımları: istemci ve sunucu aynı dosyayı kullanır.

export const BUSINESS_NAME = "Yıldız Meydanı Vale & Otopark";
export const GAME_DATE_BASE = { day: 14, month: 6, year: 2025 };

// ---------- Tarife (yapılandırılabilir) ----------
export const TARIFF = {
  graceMin: 10, // ilk 10 dk ücretsiz
  firstHourTL: 100,
  blockMin: 30,
  blockTL: 50,
  dailyMaxTL: 600,
};

export const TARIFF_TEXT = [
  `İlk ${TARIFF.graceMin} dakika ücretsiz`,
  `İlk saat ${TARIFF.firstHourTL} TL`,
  `Sonrasında her başlayan ${TARIFF.blockMin} dk için ${TARIFF.blockTL} TL`,
  `Günlük azami ücret ${TARIFF.dailyMaxTL} TL`,
];

/** Faturalanabilir süreye (dk) göre tutar. Süre, müşterinin araç isteği anında biter. */
export function calcFee(minutes: number): number {
  if (minutes <= TARIFF.graceMin) return 0;
  let fee = TARIFF.firstHourTL;
  if (minutes > 60) {
    fee += Math.ceil((minutes - 60) / TARIFF.blockMin) * TARIFF.blockTL;
  }
  return Math.min(fee, TARIFF.dailyMaxTL);
}

/** Nakit ödemede müşterinin uzattığı tutar (sunucu ve istemci aynı değeri üretir). */
export function cashGiven(total: number): number {
  return (Math.floor(total / 50) + 1) * 50;
}

// ---------- Biçimlendirme ----------
export function fmtClock(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${String(h).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
export function fmtDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} dk.`;
  if (m === 0) return `${h} sa.`;
  return `${h} sa. ${m} dk.`;
}
export function fmtTL(n: number): string {
  return `${new Intl.NumberFormat("tr-TR").format(n)} TL`;
}
export function fmtDate(day: number): string {
  const d = GAME_DATE_BASE.day + day - 1;
  return `${String(d).padStart(2, "0")}.${String(GAME_DATE_BASE.month).padStart(2, "0")}.${GAME_DATE_BASE.year}`;
}

// ---------- Park yerleri (1–15) ----------
export const BAY_W = 3.2;
export const BAY_L = 5.4;
export type Space = { no: number; x: number; z: number; h: number; row: "A" | "B" };
export const SPACES: Space[] = [
  ...Array.from({ length: 8 }, (_, i) => ({
    no: i + 1,
    x: -11.2 + i * BAY_W,
    z: -9.5,
    h: Math.PI,
    row: "A" as const,
  })),
  ...Array.from({ length: 7 }, (_, i) => ({
    no: i + 9,
    x: -9.6 + i * BAY_W,
    z: 9.5,
    h: 0,
    row: "B" as const,
  })),
];
export const EDGE_SPACES = [1, 8, 9, 15];
export const EXIT_NEAR_SPACES = [6, 7, 8, 13, 14, 15];

export const DROP_PADS = [
  { x: -17, z: -3.6, h: Math.PI / 2 },
  { x: -17, z: 3.6, h: Math.PI / 2 },
];
export const HAND_PADS = [
  { x: 12, z: -3.6, h: -Math.PI / 2 },
  { x: 12, z: 3.6, h: -Math.PI / 2 },
];
export const WAIT_SPOTS = [
  { x: 15.8, z: -1.2 },
  { x: 15.8, z: 1.4 },
  { x: 16.6, z: 4.2 },
  { x: 16.6, z: -4.2 },
];

// ---------- Park yeri / kayıt durumları ----------
export const STATUS_LABEL: Record<string, string> = {
  queue: "Sırada",
  checkin: "Karşılama",
  reserved: "Rezerve",
  parking: "Park Ediliyor",
  occupied: "Dolu",
  requested: "Araç İstendi",
  retrieving: "Getiriliyor",
  ready: "Teslime Hazır",
  payment: "Ödeme Bekliyor",
  closed: "Tamamlandı",
  free: "Müsait",
};
export const STATUS_ICON: Record<string, string> = {
  queue: "⏳",
  checkin: "👋",
  reserved: "🔖",
  parking: "🚗",
  occupied: "🅿️",
  requested: "🔔",
  retrieving: "↩️",
  ready: "✅",
  payment: "💳",
  closed: "✔",
  free: "◻️",
};
export const KEY_LABEL: Record<string, string> = {
  customer: "Müşteride",
  hand: "Elinizde",
  hook: "Kancada",
  use: "Kullanımda",
};

// ---------- Araçlar (kurgusal markalar) ----------
export type VehicleSpec = {
  id: string;
  name: string;
  cls: string;
  desc: string;
  L: number;
  W: number;
  H: number;
  wheelbase: number;
  maxFwd: number; // m/s
  maxRev: number;
  accel: number;
  brake: number;
  steerMax: number;
  valueFactor: number; // hasar maliyeti çarpanı
  shape: "sedan" | "hatch" | "suv" | "van" | "super" | "classic" | "ev";
  sensors: boolean;
  camera: boolean;
  engine: { base: number; type: OscillatorType; gain: number };
  dash: number;
};

export const VEHICLES: Record<string, VehicleSpec> = {
  kartal: {
    id: "kartal", name: "Kartal 131 Klasik", cls: "Klasik sedan (Tofaş tarzı)",
    desc: "Eski, hafif ve direksiyonu ağır bir klasik. Aynalar küçük, görüş dar.",
    L: 4.3, W: 1.65, H: 1.4, wheelbase: 2.45, maxFwd: 15, maxRev: 4, accel: 3.6, brake: 8, steerMax: 0.62,
    valueFactor: 1, shape: "classic", sensors: false, camera: false, engine: { base: 48, type: "sawtooth", gain: 0.05 }, dash: 0x6b5a3a,
  },
  ferrano: {
    id: "ferrano", name: "Ferrano Fulmine", cls: "Süper spor (kurgusal)",
    desc: "Alçak, geniş ve çok güçlü. Hafif gaz bile fazla gelebilir; arka görüş sınırlı.",
    L: 4.6, W: 2.0, H: 1.15, wheelbase: 2.65, maxFwd: 26, maxRev: 4, accel: 8.5, brake: 12, steerMax: 0.5,
    valueFactor: 9, shape: "super", sensors: true, camera: true, engine: { base: 85, type: "sawtooth", gain: 0.09 }, dash: 0x8a1a1a,
  },
  bogaz: {
    id: "bogaz", name: "Boğaz L5", cls: "Lüks sedan",
    desc: "Uzun, ağır ve sessiz. Park sensörü ve geri görüş kamerası var.",
    L: 5.0, W: 1.9, H: 1.45, wheelbase: 3.0, maxFwd: 20, maxRev: 4.5, accel: 4.2, brake: 9, steerMax: 0.52,
    valueFactor: 5, shape: "sedan", sensors: true, camera: true, engine: { base: 40, type: "triangle", gain: 0.06 }, dash: 0x3a2a1a,
  },
  anadolu: {
    id: "anadolu", name: "Anadolu Kent", cls: "Şehir içi küçük araç",
    desc: "Kısa ve çevik. Dar yerlerde çok rahat, hızlanması sakin.",
    L: 3.6, W: 1.6, H: 1.5, wheelbase: 2.35, maxFwd: 14, maxRev: 4, accel: 3.4, brake: 8, steerMax: 0.7,
    valueFactor: 1.3, shape: "hatch", sensors: false, camera: false, engine: { base: 70, type: "square", gain: 0.03 }, dash: 0x333a44,
  },
  ege: {
    id: "ege", name: "Ege Hatch", cls: "Hatchback",
    desc: "Dengeli, kolay sürülen aile hatchback'i.",
    L: 4.1, W: 1.75, H: 1.45, wheelbase: 2.55, maxFwd: 17, maxRev: 4, accel: 4.0, brake: 8.5, steerMax: 0.6,
    valueFactor: 1.8, shape: "hatch", sensors: false, camera: true, engine: { base: 60, type: "sawtooth", gain: 0.04 }, dash: 0x2d3340,
  },
  toros: {
    id: "toros", name: "Toros SUV", cls: "SUV",
    desc: "Yüksek oturuş, geniş dönüş çapı; arka cam kamerası var.",
    L: 4.7, W: 1.95, H: 1.75, wheelbase: 2.8, maxFwd: 18, maxRev: 4, accel: 3.8, brake: 8.5, steerMax: 0.5,
    valueFactor: 3, shape: "suv", sensors: true, camera: true, engine: { base: 52, type: "sawtooth", gain: 0.05 }, dash: 0x222222,
  },
  marmara: {
    id: "marmara", name: "Marmara Aile", cls: "Minivan",
    desc: "Çok uzun ve yüksek. Bagaj dolu olabilir; köşelerde dikkat.",
    L: 5.1, W: 1.95, H: 1.95, wheelbase: 3.1, maxFwd: 16, maxRev: 4, accel: 3.0, brake: 7.5, steerMax: 0.5,
    valueFactor: 2.5, shape: "van", sensors: true, camera: true, engine: { base: 44, type: "sawtooth", gain: 0.05 }, dash: 0x4a4a52,
  },
  volta: {
    id: "volta", name: "Volta E1", cls: "Elektrikli",
    desc: "Sessiz ve anında tepki veren elektrikli araç. Motor sesi yerine hafif bir ıslık duyulur.",
    L: 4.4, W: 1.85, H: 1.5, wheelbase: 2.7, maxFwd: 20, maxRev: 4.5, accel: 6.0, brake: 9, steerMax: 0.55,
    valueFactor: 4, shape: "ev", sensors: true, camera: true, engine: { base: 180, type: "sine", gain: 0.03 }, dash: 0x1b2a3a,
  },
  simsek: {
    id: "simsek", name: "Şimşek GTi", cls: "Spor tuning hatchback",
    desc: "Sert ve hızlı, direksiyonu keskin. Gazı nazik kullanın.",
    L: 4.0, W: 1.8, H: 1.35, wheelbase: 2.5, maxFwd: 22, maxRev: 4, accel: 6.5, brake: 10, steerMax: 0.58,
    valueFactor: 3, shape: "hatch", sensors: false, camera: false, engine: { base: 75, type: "sawtooth", gain: 0.07 }, dash: 0x111111,
  },
};
export const PERSONAL_SPEC = "ege";

// ---------- Hasar bölgeleri ----------
export const ZONES: { id: string; label: string }[] = [
  { id: "on_tampon", label: "Ön tampon" },
  { id: "kaput", label: "Kaput" },
  { id: "sol_on", label: "Sol ön kapı / çamurluk" },
  { id: "sol_arka", label: "Sol arka kapı" },
  { id: "sag_on", label: "Sağ ön kapı / çamurluk" },
  { id: "sag_arka", label: "Sağ arka kapı" },
  { id: "bagaj", label: "Bagaj kapağı" },
  { id: "arka_tampon", label: "Arka tampon" },
];
export const zoneLabel = (id: string) => ZONES.find((z) => z.id === id)?.label ?? id;
export const DAMAGE_TYPES = ["Çizik", "Göçük", "Kırık far / stop", "Kir / çamur", "Jant sürtmesi"];
export const PHOTO_ANGLES = ["Ön", "Arka", "Sol", "Sağ"];
/** Hangi fotoğraf açısı hangi bölgeyi kapsar? */
export const PHOTO_COVERS: Record<string, string[]> = {
  Ön: ["on_tampon", "kaput"],
  Arka: ["arka_tampon", "bagaj"],
  Sol: ["sol_on", "sol_arka"],
  Sağ: ["sag_on", "sag_arka"],
};

// ---------- Kameralar ----------
export type CameraDef = {
  id: string;
  name: string;
  online: boolean;
  view: { x: number; z: number; w: number; d: number };
};
export const CAMERAS: CameraDef[] = [
  { id: "K1", name: "Kamera 1 – Giriş / Teslim Alma", online: true, view: { x: -17, z: 0, w: 16, d: 14 } },
  { id: "K2", name: "Kamera 2 – Ana Şerit", online: true, view: { x: 0, z: 0, w: 52, d: 16 } },
  { id: "K3", name: "Kamera 3 – Kuzey Sıra (1–8)", online: true, view: { x: 0, z: -9.5, w: 30, d: 11 } },
  { id: "K4", name: "Kamera 4 – Güney Sıra (9–15)", online: false, view: { x: 0, z: 9.5, w: 30, d: 11 } },
  { id: "K5", name: "Kamera 5 – Vale Kabini / Teslim", online: true, view: { x: 16, z: 0, w: 16, d: 14 } },
];
/** Bir olayın konumuna göre hangi kameralar kapsıyor (çevrimdışı olanlar dahil)? */
export function camerasFor(x: number, z: number): string[] {
  const out: string[] = [];
  if (x < -11) out.push("K1");
  if (Math.abs(z) < 8) out.push("K2");
  if (z < -4.5 && x > -16 && x < 16) out.push("K3");
  if (z > 4.5 && x > -16 && x < 16) out.push("K4");
  if (x > 9) out.push("K5");
  return out;
}

export const WEATHER_LABEL: Record<string, string> = {
  acik: "☀️ Açık",
  yagmur: "🌧️ Yağmurlu",
  sis: "🌫️ Sisli",
};

export function spaceCenterDist(no: number, x: number, z: number) {
  const s = SPACES[no - 1];
  return { dx: x - s.x, dz: z - s.z };
}

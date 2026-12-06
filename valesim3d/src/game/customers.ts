import type { DamageEntry } from "@/db/schema";
import { TARIFF } from "./data";

export const INSTRUCTIONS: Record<string, { text: string; ack: string }> = {
  koltuk_ayna: {
    text: "Koltuk ve ayna ayarlarına dokunulmayacak.",
    ack: "Not aldım. Koltuk ve ayna ayarlarına dokunmayacağım.",
  },
  kenar: {
    text: "Kapı çarpmaması için kenardaki bir yere park edilecek (1, 8, 9 veya 15).",
    ack: "Anlaşıldı. Aracınızı kenardaki bir yere park edeceğim.",
  },
  yakin: {
    text: "Çıkışa yakın bir yere park edilecek (6, 7, 8, 13, 14 veya 15).",
    ack: "Tamamdır. Çıkışa yakın bir yer seçeceğim.",
  },
  bagaj: {
    text: "Bagaj kapalı kalacak; bavullara dokunulmayacak.",
    ack: "Anladım. Bagajı açmayacağım, bavullarınıza dokunmayacağım.",
  },
  sessiz: {
    text: "Radyo ve müzik açılmayacak.",
    ack: "Tabii. Radyoyu ve müziği açmayacağım.",
  },
};

export type Look = {
  skin: string;
  hair: string;
  hairStyle: "short" | "long" | "bald" | "bun" | "cap" | "spiky";
  shirt: string;
  pants: string;
  height: number;
  build: number;
  beard?: boolean;
  idle: "phone" | "watch" | "sway" | "arms";
};

export type Template = {
  id: string;
  name: string;
  tag: string;
  age: number;
  look: Look;
  voice: { pitch: number; rate: number };
  vehicle: string;
  color: string;
  instruction: string;
  extra?: string;
  damages: DamageEntry[];
  claimZone?: string;
  item?: { name: string; where: string };
  urgency: number; // 0..1 (bekleme cezasını etkiler)
  generosity: number; // 0..1
  cardFailFirst?: boolean;
  lines: {
    open: string;
    ack: string;
    clarify: string;
    tariff: string;
    inspect: string;
    end: string;
    inform: string;
    thanks: string;
    claim: string;
  };
};

const d = (zone: string, type: string, note?: string): DamageEntry => ({
  zone, type, origin: "pre", minute: 0, note,
});

export const TEMPLATES: Record<string, Template> = {
  murat: {
    id: "murat", name: "Murat Bey", tag: "Aceleci iş insanı", age: 41,
    look: { skin: "#d9a982", hair: "#1c1a18", hairStyle: "short", shirt: "#1d2a44", pants: "#14161c", height: 1.02, build: 1.0, idle: "watch" },
    voice: { pitch: 0.85, rate: 1.18 },
    vehicle: "ege", color: "#9aa3ad", instruction: "koltuk_ayna",
    damages: [d("sag_on", "Çizik", "Sağ ön kapıda ince, eski bir çizik")],
    item: { name: "Şemsiye", where: "Arka koltukta, açıkta" },
    urgency: 0.9, generosity: 0.5,
    lines: {
      open: "Toplantım uzun sürecek. Lütfen koltuk ve ayna ayarlarını değiştirmeyin.",
      ack: "Teşekkürler, tam da bunu istiyordum. Ama hızlı olalım lütfen.",
      clarify: "Başka bir şey yok. Yalnız çıkarken beklemek istemem, bir telefon yeter.",
      tariff: "Makul. Ücreti çıkışta ödeyeceğim; kart geçiyor, değil mi?",
      inspect: "Peki, ama çabuk olalım. Sağ ön kapıda eski bir çizik var, onu not edin.",
      end: "Anahtar sizde. İyi çalışmalar.",
      inform: "Tamam, buradayım. Lütfen çok uzatmayın.",
      thanks: "Sağ olun, tam zamanında. Hesabı alayım.",
      claim: "",
    },
  },
  ayse: {
    id: "ayse", name: "Ayşe Hanım", tag: "Müdavim müşteri", age: 58,
    look: { skin: "#e3b999", hair: "#b9b9b9", hairStyle: "bun", shirt: "#4d7a5a", pants: "#3b3b46", height: 0.94, build: 1.05, idle: "sway" },
    voice: { pitch: 1.1, rate: 0.92 },
    vehicle: "anadolu", color: "#d6b84e", instruction: "kenar",
    damages: [d("kaput", "Kir / çamur", "Kaputta kuş pisliği ve toz")],
    urgency: 0.2, generosity: 0.85,
    lines: {
      open: "Merhaba evladım, yine ben geldim! Her zamanki gibi, kapı çarpmasın diye aracı kenarda bir yere bırakır mısın?",
      ack: "Sağ ol güzel evladım, hep böyle özenlisin.",
      clarify: "Yok yok, başka bir şeyim yok. Hava nasıl bugün, yağmur yağar mı dersin?",
      tariff: "Bilirim bilirim, her seferinde söylüyorsun ama iyi ki söylüyorsun.",
      inspect: "Bak, kaputta kuş pisliği var, onu da yaz ki sonradan sorun olmasın.",
      end: "Hadi bakalım, ben pazara gidiyorum. Kolay gelsin!",
      inform: "Acelem yok evladım, sen rahat ol.",
      thanks: "Elinize sağlık, aracım tertemiz. Al bakalım hesabı.",
      claim: "",
    },
  },
  kaya: {
    id: "kaya", name: "Zeynep Hanım (Kaya Ailesi)", tag: "Çocuklu aile, bavullu", age: 35,
    look: { skin: "#e8c2a0", hair: "#4a2e1d", hairStyle: "long", shirt: "#c76d5a", pants: "#2f3f5c", height: 0.97, build: 0.95, idle: "arms" },
    voice: { pitch: 1.2, rate: 1.0 },
    vehicle: "marmara", color: "#dcdcdc", instruction: "bagaj",
    damages: [d("sol_arka", "Göçük", "Sol arka kapıda küçük bir göçük")],
    item: { name: "Peluş ayı (çocuk oyuncağı)", where: "Arka koltukta, açıkta" },
    urgency: 0.5, generosity: 0.45,
    lines: {
      open: "Merhaba! Çocuklar çok yorgun. Bagajda bavullarımız var, siz açmayın lütfen; biz otelden dönünce alırız.",
      ack: "Çok sağ olun. Ece, kardeşinin elini bırakma!",
      clarify: "Bir de çocuk koltuklarına dokunmasanız iyi olur. Bir şey eksik olursa ağlarlar.",
      tariff: "Tamam, anladım. Otelde iki gün kalacağız ama bugün kısa süreliğine bırakıyoruz.",
      inspect: "Olur tabii. Sol arka kapıdaki göçük eski, tatilden önce de vardı.",
      end: "Teşekkürler, ellerinize sağlık.",
      inform: "Çocuklar sabırsızlanıyor ama sorun değil.",
      thanks: "Merhaba tekrar! Ece, teşekkür et. Hesap ne kadar?",
      claim: "",
    },
  },
  emily: {
    id: "emily", name: "Emily Carter", tag: "Yolu soran turist", age: 29,
    look: { skin: "#f1d1b5", hair: "#c58b4a", hairStyle: "long", shirt: "#e8e1d0", pants: "#4b6a8a", height: 1.03, build: 0.9, idle: "phone" },
    voice: { pitch: 1.25, rate: 0.9 },
    vehicle: "volta", color: "#e9edf0", instruction: "yakin",
    damages: [d("sag_arka", "Kir / çamur", "Sağ arka kapıda yol çamuru")],
    item: { name: "Güneş gözlüğü", where: "Ön konsolun üstünde, açıkta" },
    urgency: 0.35, generosity: 0.6,
    lines: {
      open: "Merhaba! Ben turistim. Çıkışa yakın bir yere park edebilir misiniz? Birazdan şehre yürüyeceğim.",
      ack: "Çok teşekkürler! Türkçem iyi değil ama anlaşıyoruz, değil mi?",
      clarify: "Bir sorum var: Kordon Kafe nerede? Çok güzel diyorlar. … Sokağın başında, sağda? Harika!",
      tariff: "Anladım, ilk saat yüz lira. Tamam, tamam.",
      inspect: "Evet, bakalım! Arka tarafta çamur var, yolda bulaştı.",
      end: "Mükemmel. Sağ olun!",
      inform: "Sorun değil, kafede kahve içiyorum.",
      thanks: "Aracım hazır, teşekkürler! Ödemeyi nasıl yapıyorum?",
      claim: "",
    },
  },
  berk: {
    id: "berk", name: "Berk", tag: "Araba tutkunu", age: 27,
    look: { skin: "#cf9d78", hair: "#101010", hairStyle: "spiky", shirt: "#d03a2f", pants: "#1e1e24", height: 1.05, build: 1.0, beard: true, idle: "arms" },
    voice: { pitch: 0.95, rate: 1.1 },
    vehicle: "ferrano", color: "#c1121f", instruction: "kenar",
    damages: [],
    urgency: 0.3, generosity: 0.6,
    lines: {
      open: "Abi dikkat et, çok hassas bir araç! Gaza nazik bas, direksiyon çok keskin. Kenarda bir yere bırak ki kimse kapıyı vurmasın.",
      ack: "Süper abi, sen anlamışsın bu işi.",
      clarify: "Rejim şu: Çift kavramalı şanzıman, start düğmesi sağ üstte. Alçak olduğu için tümseklerde yavaş git.",
      tariff: "Para meselesi değil, aracın sağlığı mesele. Ama tarife net, güzel.",
      inspect: "Çok iyi! Hasar yok ama sen yine de kontrol et, ben bile bakmak isterim.",
      end: "Anahtar emanet. İyi bak ona.",
      inform: "Tamam abi, acelem yok. Yeter ki çizilmesin.",
      thanks: "Vay be, hiç çizilmemiş! Eline sağlık usta.",
      claim: "",
    },
  },
  selma: {
    id: "selma", name: "Selma Hanım", tag: "Endişeli sahip", age: 49,
    look: { skin: "#e0b08f", hair: "#3a2a22", hairStyle: "short", shirt: "#7a4a6e", pants: "#2a2a30", height: 0.98, build: 0.9, idle: "watch" },
    voice: { pitch: 1.15, rate: 1.05 },
    vehicle: "kartal", color: "#7a1f1f", instruction: "koltuk_ayna",
    damages: [d("sol_arka", "Çizik", "Sol arka kapıda eski ve ince bir çizik"), d("kaput", "Kir / çamur")],
    claimZone: "sol_arka",
    item: { name: "Cüzdan", where: "Ön koltuğun altında, açıkta" },
    urgency: 0.6, generosity: 0.3,
    lines: {
      open: "Aman dikkat edin, bu araç babamdan kaldı. Koltuğa, aynalara hiç dokunmayın, ayarı bozulursa bulamam.",
      ack: "Allah razı olsun. Gerçekten dokunmayacaksınız, değil mi?",
      clarify: "Bir de lütfen yavaş sürün. Debriyajı biraz sert. Kaç dakikada gelir orası?",
      tariff: "Tamam tamam, yazın bir yere. Sonradan fark çıkmasın.",
      inspect: "Evet, birlikte bakalım. Her yeri tek tek kontrol edelim.",
      end: "Peki… Ben yine de arayıp soracağım, kusura bakmayın.",
      inform: "Ne zaman gelir? Aklım hep arabada kalıyor.",
      thanks: "Çok şükür geldi… Bir dakika, bakayım her yerine.",
      claim: "Dur bir dakika! Sol arka kapıdaki bu çizik daha önce yoktu. Bunu siz yaptınız!",
    },
  },
  nilufer: {
    id: "nilufer", name: "Nilüfer Hanım", tag: "VIP müşteri", age: 44,
    look: { skin: "#e5bf9f", hair: "#1b1411", hairStyle: "bun", shirt: "#111a24", pants: "#111a24", height: 1.04, build: 0.88, idle: "phone" },
    voice: { pitch: 1.05, rate: 1.0 },
    vehicle: "bogaz", color: "#15181c", instruction: "yakin", extra: "koltuk_ayna",
    damages: [],
    urgency: 0.75, generosity: 0.75,
    lines: {
      open: "Merhaba. Yarım saate çıkarım, aracımı çıkışa yakın bir yere alın. Beklemeyi sevmem.",
      ack: "Teşekkür ederim. Sizden bunu bekliyordum.",
      clarify: "Bir de koltuk ve aynalara dokunulmasın. Hafızalı ayarlar, bozulursa uğraşırım.",
      tariff: "Fiyatı net söylemeniz hoşuma gitti. Peki.",
      inspect: "Elbette, birlikte bakalım. Her şey kayıt altında olsun.",
      end: "Mükemmel. Beni bekletmeyin yeter.",
      inform: "Bu kadar beklememem gerekirdi. Ama anlıyorum.",
      thanks: "Teşekkür ederim. Hesabı alalım.",
      claim: "",
    },
  },
  hasan: {
    id: "hasan", name: "Hasan Amca", tag: "Bütçesine dikkat eden", age: 63,
    look: { skin: "#c9966f", hair: "#d0d0d0", hairStyle: "bald", shirt: "#8f8a78", pants: "#3a3a3a", height: 0.95, build: 1.1, beard: true, idle: "sway" },
    voice: { pitch: 0.75, rate: 0.9 },
    vehicle: "anadolu", color: "#7a3e2a", instruction: "sessiz",
    damages: [d("arka_tampon", "Göçük", "Arka tamponda eski bir göçük")],
    urgency: 0.4, generosity: 0.15, cardFailFirst: true,
    lines: {
      open: "Evladım, ücret ne kadar acaba? Bütçem biraz dar da. Bir de radyoyu açma, bozuk, ses yapıyor.",
      ack: "Sağ ol evladım, el kadar araç ama bana can.",
      clarify: "Yok başka bir şey. Yalnız hesabı baştan söyle, sonra şaşırmayayım.",
      tariff: "İyi, iyi, şimdi anladım. Yüz lira ilk saat. Kartım çalışmazsa nakit veririm.",
      inspect: "Bak, arka tamponda eski bir göçük var. Hep orada, kimse dokunmadı.",
      end: "Hadi Allah kolaylık versin.",
      inform: "Bekleriz evladım, bizim acelemiz yok.",
      thanks: "Hesabı söyle bakalım, cüzdanım yanımda.",
      claim: "",
    },
  },
  cengiz: {
    id: "cengiz", name: "Cengiz Abi", tag: "Sohbeti seven rahat müşteri", age: 52,
    look: { skin: "#d2a07a", hair: "#2b221c", hairStyle: "short", shirt: "#cfa24a", pants: "#4b4235", height: 1.0, build: 1.25, beard: true, idle: "arms" },
    voice: { pitch: 0.8, rate: 0.95 },
    vehicle: "toros", color: "#3b4a3a", instruction: "sessiz",
    damages: [d("sag_arka", "Çizik", "Sağ arka kapıda uzun bir çizik")],
    urgency: 0.1, generosity: 0.7,
    lines: {
      open: "Selam gençler, hayırlı işler! Bu gece yağmur yağacakmış, bilen var mı? Neyse, radyo açık kalsın... yok yok, kapalı kalsın, eşim kızıyor.",
      ack: "Valla sen iyi çocuksun, bunu başkası aklında tutmaz.",
      clarify: "Yok başka bir şey. Bu mahallede ben çok park ettirdim ama senin gibisi az. Çay içer misin?",
      tariff: "Ücret ücrettir, bizim işimiz böyle. Sen baştan söyledin, helal olsun.",
      inspect: "Hadi bakalım! Sağ arka kapıda çizik var, bir köpeğin yaptığı. Yaz da kaybolmasın.",
      end: "Hadi hayırlı olsun, ben çay içmeye gidiyorum.",
      inform: "Ne acelesi, çay demliyorum burada.",
      thanks: "Eline sağlık usta. Al hesabı, bir de bahşiş bırakayım.",
      claim: "",
    },
  },
  burak: {
    id: "burak", name: "Burak", tag: "Konsere yetişen", age: 24,
    look: { skin: "#d4a47c", hair: "#2a1d14", hairStyle: "cap", shirt: "#2b8a74", pants: "#202833", height: 1.06, build: 0.95, idle: "phone" },
    voice: { pitch: 1.0, rate: 1.2 },
    vehicle: "simsek", color: "#ff6f00", instruction: "kenar",
    damages: [d("sol_on", "Jant sürtmesi", "Sol ön jantta bordür sürtmesi")],
    item: { name: "Şarj aleti", where: "Ön konsolda, açıkta" },
    urgency: 0.8, generosity: 0.4,
    lines: {
      open: "Konser başlıyor, geç kaldım! Kenarda bir yere çek, kapı çarpmasın yeter.",
      ack: "Süpersin kardeşim, koşuyorum!",
      clarify: "Yok, yok! Konser bitince herkes aynı anda çıkar, o yüzden hazır olsun yeter.",
      tariff: "Tamam tamam, sonra bakarız, yetişmem lazım!",
      inspect: "Bak sol ön jantta sürtme var. Tamam, yaz, gidiyorum!",
      end: "Tamam, anahtar sende!",
      inform: "Çabuk lütfen, gece yarısı kalmadan çıkmam lazım!",
      thanks: "Süper, teşekkürler! Çabuk hesap, kart!",
      claim: "",
    },
  },
};

// Vardiya çizelgesi: at = müşterinin geldiği dakika, stay = kabul sonrası kalış süresi (dk).
export const SCHEDULE: { at: number; t: string; stay: number }[] = [
  { at: 720, t: "murat", stay: 100 }, // 12:00 → 13:40 (kabul testi)
  { at: 745, t: "ayse", stay: 70 },
  { at: 780, t: "kaya", stay: 120 },
  { at: 820, t: "emily", stay: 90 },
  { at: 860, t: "berk", stay: 80 },
  { at: 900, t: "selma", stay: 110 },
  { at: 940, t: "nilufer", stay: 60 },
  { at: 990, t: "hasan", stay: 130 },
  { at: 1040, t: "cengiz", stay: 75 },
  { at: 1090, t: "burak", stay: 100 },
];

export const PLAYER_LINES = {
  clarify: "Başka bir özel isteğiniz var mı?",
  tariff: `Tarifemiz: ilk saat ${TARIFF.firstHourTL} TL, sonrasında her başlayan ${TARIFF.blockMin} dakika için ${TARIFF.blockTL} TL. İlk ${TARIFF.graceMin} dakika ücretsiz. Uygun mu?`,
  inspect: "Aracınızı teslim alırken mevcut hasarları birlikte kontrol edelim.",
  end: "Tamamdır, kayıt işlemini başlatıyorum.",
  informOptions: [
    "Aracınız getiriliyor, birkaç dakika içinde hazır olacak.",
    "Gecikme için özür dilerim; aracınız yolda, hemen yanınızda olacak.",
  ],
};

export const PLATE_LETTERS = ["ABK", "KLM", "TNR", "DLY", "ZHP", "MRT", "EGS", "YKS", "BRN", "CPL"];
export const PLATE_CITIES = ["34", "06", "35", "16", "07"];

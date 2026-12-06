"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { INSTRUCTIONS } from "@/game/customers";
import { WEATHER_LABEL, fmtClock, fmtTL, zoneLabel } from "@/game/data";
import type { GameState, Settings, Toast } from "@/game/types";
import { setSound, sfx, stopSpeak } from "@/game/audio";
import type { Telemetry, WorldCallbacks } from "./World";
import Computer, { type TabId } from "./Computer";
import { ConversationDialog, IntakeDialog, InformDialog, ItemDialog, KeyWallDialog, PaymentDialog, ReportDialog } from "./Dialogs";
import { Btn, Modal, type ActFn } from "./ui";

const WorldLazy = dynamic(() => import("./World"), { ssr: false });
const World = memo(WorldLazy);

type Overlay =
  | null
  | { kind: "computer"; tab: TabId }
  | { kind: "talk" | "intake" | "inform" | "payment" | "item"; id: number }
  | { kind: "keywall" | "report" | "help" };

const DEFAULTS: Settings = { sound: true, voice: true, mirrors: true, assist: true, textSize: 1, sensitivity: 3, subtitles: true };

export default function GameClient() {
  const [gs, setGs] = useState<GameState | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [menu, setMenu] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [tele, setTele] = useState<Telemetry | null>(null);
  const [settings, setSettingsState] = useState<Settings>(DEFAULTS);
  const [loadErr, setLoadErr] = useState(false);
  const gsRef = useRef<GameState | null>(null);
  gsRef.current = gs;
  const busy = useRef(false);
  const toastId = useRef(1);
  const dismissedItems = useRef<Set<number>>(new Set());

  const pushToast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = toastId.current++;
    setToasts((t) => [...t.slice(-4), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" || kind === "warn" ? 6500 : 4500);
  }, []);

  const act: ActFn = useCallback(
    async (type, payload = {}, opts) => {
      try {
        const res = await fetch("/api/act", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, ...payload }) });
        const j = await res.json();
        if (j.state) setGs(j.state);
        (j.notes ?? []).forEach((n: { text: string; kind: Toast["kind"] }) => { pushToast(n.text, n.kind); if (n.kind === "warn") sfx.bell(); });
        if (!opts?.silent && j.message) pushToast(j.message, j.kind ?? (j.ok ? "ok" : "error"));
        if (!j.ok && j.message) sfx.error();
        return { ok: !!j.ok, message: j.message as string | undefined, data: j.data as Record<string, unknown> | undefined };
      } catch {
        pushToast("Sunucuya ulaşılamadı. Bağlantıyı kontrol edip tekrar deneyin.", "error");
        return { ok: false };
      }
    },
    [pushToast],
  );

  // ilk yükleme (kayıttan devam)
  useEffect(() => {
    try {
      const raw = localStorage.getItem("vale-settings");
      if (raw) setSettingsState({ ...DEFAULTS, ...JSON.parse(raw) });
    } catch { /* yok say */ }
    fetch("/api/state").then((r) => r.json()).then((j) => setGs(j.state)).catch(() => setLoadErr(true));
  }, []);
  const setSettings = (s: Settings) => { setSettingsState(s); try { localStorage.setItem("vale-settings", JSON.stringify(s)); } catch { /* yok say */ } };
  useEffect(() => {
    setSound(settings.sound, settings.voice);
    document.documentElement.style.fontSize = ["14px", "16px", "19px"][settings.textSize];
  }, [settings]);

  // saat döngüsü
  const clockPaused = menu || (overlay !== null && overlay.kind !== "computer");
  const pausedRef = useRef(clockPaused);
  pausedRef.current = clockPaused;
  useEffect(() => {
    const id = setInterval(async () => {
      const g = gsRef.current;
      if (!g || g.shift.status !== "active" || pausedRef.current || busy.current) return;
      busy.current = true;
      await act("tick", { minutes: 1 }, { silent: true });
      busy.current = false;
    }, 1500);
    return () => clearInterval(id);
  }, [act]);

  // Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Escape") return;
      if (menu) { if (gsRef.current?.shift.status === "active") setMenu(false); return; }
      if (overlay) setOverlay(null);
      else setMenu(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu, overlay]);

  // bulunan eşya penceresi
  useEffect(() => {
    if (!gs || overlay || menu) return;
    const r = gs.records.find((x) => x.itemNoticed && !x.itemLogged && x.status !== "closed" && !dismissedItems.current.has(x.id));
    if (r) setOverlay({ kind: "item", id: r.id });
  }, [gs, overlay, menu]);

  const rec = (id: number) => gs?.records.find((r) => r.id === id);

  const cb = useMemo<WorldCallbacks>(() => ({
    onPrompt: setPrompt,
    onInteract: (t) => {
      const g = gsRef.current;
      if (!g) return;
      sfx.click();
      if (t.kind === "computer") setOverlay({ kind: "computer", tab: "vardiya" });
      else if (t.kind === "cabinet") setOverlay({ kind: "computer", tab: "kayip" });
      else if (t.kind === "keywall") setOverlay({ kind: "keywall" });
      else if (t.kind === "npc" && t.id != null) {
        const r = g.records.find((x) => x.id === t.id);
        if (!r) return;
        if (r.status === "checkin") setOverlay({ kind: r.talked ? "intake" : "talk", id: r.id });
        else if (r.status === "ready") setOverlay({ kind: "payment", id: r.id });
        else setOverlay({ kind: "inform", id: r.id });
      }
    },
    onTelemetry: setTele,
    onToast: pushToast,
    tryPark: async (id, quality) => (await act("parked", { id, quality })).ok,
    tryDeliver: async (id) => { const r = await act("delivered", { id }); return { ok: r.ok, slot: r.data?.handSlot as number | undefined }; },
    onCollision: (p) => { void act("collision", p); },
  }), [act, pushToast]);

  const objective = useMemo(() => {
    if (!gs) return "";
    const s = gs.shift;
    if (s.status === "idle") return "Vardiyayı başlatın.";
    if (s.status === "ended") return "Vardiya bitti. Raporu inceleyin.";
    const rs = gs.records.filter((r) => r.status !== "closed");
    if (gs.incidents.some((i) => i.status === "acik" && i.kind === "hasar_iddiasi")) return "Bir müşteri hasar iddiasında bulunuyor: bilgisayardan Olay Raporları'nı inceleyin.";
    if (s.heldKey != null) {
      const r = rs.find((x) => x.spaceNo === s.heldKey);
      const n = s.heldKey;
      if (r?.status === "reserved" || r?.status === "occupied") return `Elinizdeki anahtar #${n}: kabindeki panoda ${n} numaralı kancaya asın.`;
      if (r?.status === "parking") return `Aracı Park Yeri ${n}'e park edin, ardından F ile inin.`;
      if (r?.status === "retrieving") return "Aracı yeşil 'TESLİM ET' alanına getirin ve F ile inin.";
      if (r?.status === "ready") return "Müşteriyle konuşup ödemeyi alın (E).";
    }
    const req = rs.find((r) => r.status === "requested");
    if (req) return `${req.customerName} aracını istiyor: panodan ${req.spaceNo} numaralı anahtarı alın.`;
    const ready = rs.find((r) => r.status === "ready");
    if (ready) return `${ready.customerName} ile ödeme işlemini tamamlayın.`;
    const ci = rs.find((r) => r.status === "checkin");
    if (ci) return ci.talked ? `${ci.customerName} için araç kaydını açın (E).` : `Teslim alma noktasındaki ${ci.customerName} müşterisini karşılayın (E).`;
    const hook = rs.find((r) => r.status === "reserved" && r.keyState === "hook");
    if (hook) return `Anahtar #${hook.spaceNo}'i panodan alın ve aracı Park Yeri ${hook.spaceNo}'e sürün.`;
    return "Yeni müşteri bekleniyor. Bilgisayardan kuyruğu ve park yerlerini izleyin.";
  }, [gs]);

  const startShift = async () => {
    sfx.ok();
    await act("start");
    setMenu(false);
    setOverlay({ kind: "help" });
  };
  const newGame = async () => {
    if (!window.confirm("Kayıtlı ilerleme silinecek. Yeni oyun başlatılsın mı?")) return;
    dismissedItems.current.clear();
    await act("reset");
    setOverlay(null);
    setMenu(true);
  };
  const endShift = async () => {
    const open = gs?.records.filter((r) => r.status !== "closed").length ?? 0;
    if (open > 0 && !window.confirm(`${open} araç henüz teslim edilmedi; her biri için kesinti uygulanır. Vardiya yine de bitirilsin mi?`)) return;
    const res = await act("endShift");
    if (res.ok) setOverlay({ kind: "report" });
  };

  if (loadErr) return <div className="flex h-screen items-center justify-center bg-slate-950 text-white">Oyun yüklenemedi. Sayfayı yenileyin.</div>;
  if (!gs) return <div className="flex h-screen items-center justify-center bg-slate-950 text-xl text-white">Yükleniyor…</div>;

  const s = gs.shift;
  const net = gs.ledger.filter((l) => l.party === "oyuncu").reduce((a, l) => a + l.amount, 0);
  const driveRec = tele?.recordId ? rec(tele.recordId) : undefined;
  const blocked = menu || overlay !== null;
  const tone = { info: "bg-slate-800/95 border-slate-500", ok: "bg-emerald-900/95 border-emerald-400", warn: "bg-amber-900/95 border-amber-400", error: "bg-red-900/95 border-red-400" };
  const toastIcon = { info: "ℹ️", ok: "✔", warn: "⚠", error: "✕" };

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-black text-slate-100 select-none">
      <World records={gs.records} clock={s.clock} weather={s.weather} heldKey={s.heldKey} blocked={blocked} settings={settings} cb={cb} />

      {/* HUD */}
      {!menu && (
        <>
          <div className="pointer-events-none absolute left-3 top-3 max-w-md space-y-2">
            <div className="rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 backdrop-blur">
              <div className="flex items-center gap-3 text-sm"><span className="text-2xl font-black tabular-nums">{fmtClock(s.clock)}</span><span>{WEATHER_LABEL[s.weather]}</span><span className="text-slate-400">Gün {s.day}</span></div>
              <div className="mt-1 text-sm">🎯 {objective}</div>
            </div>
            {s.heldKey != null && <div className="inline-block rounded-lg border border-amber-300/50 bg-amber-900/80 px-3 py-1 text-sm font-bold">🔑 Elinizde: Anahtar #{s.heldKey}</div>}
          </div>
          <div className="pointer-events-none absolute right-3 top-3 rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 text-right text-sm backdrop-blur">
            <div>Net kazanç: <b>{fmtTL(net)}</b></div>
            <div className="text-slate-400">İtibar {s.reputation}/100 • Esc: menü</div>
          </div>
          {!tele?.driving && !blocked && <div className="pointer-events-none absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/80 ring-1 ring-black/50" />}
          {prompt && !blocked && (
            <div className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2 rounded-full border border-amber-300/60 bg-slate-950/85 px-5 py-2 text-base font-bold shadow-lg">{prompt}</div>
          )}
          {!blocked && !tele?.driving && <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 text-xs text-slate-300/80">Sahneye tıklayın: fare ile bakış • WASD: yürü • Shift: koş • E: etkileşim</div>}

          {tele?.driving && (
            <div className="pointer-events-none absolute bottom-3 left-3 w-72 space-y-2 rounded-xl border border-white/10 bg-slate-950/80 p-3 text-sm backdrop-blur">
              <div className="flex items-end justify-between"><div><div className="text-xs text-slate-400">{tele.carName}{tele.personal ? " (kişisel)" : ""}</div><div className="text-4xl font-black tabular-nums">{tele.speed}<span className="ml-1 text-sm font-normal text-slate-400">km/s</span></div></div>
                <div className="text-right"><div className="text-2xl font-black">{tele.gear === "G" ? "G (Geri)" : tele.gear === "N" ? "N" : "İ (İleri)"}</div>{tele.handbrake && <div className="font-bold text-red-300">EL FRENİ</div>}<div className="text-xs">{tele.lights ? "💡 Farlar açık" : "Farlar kapalı"}</div></div></div>
              {tele.sensorF != null && <div className="rounded bg-slate-900 px-2 py-1 text-xs">📡 Park sensörü — Ön: <b>{tele.sensorF >= 3 ? "3+ m" : `${tele.sensorF} m`}</b> • Arka: <b>{tele.sensorR != null && tele.sensorR >= 3 ? "3+ m" : `${tele.sensorR} m`}</b></div>}
              {driveRec && (
                <div className="rounded bg-amber-950/70 p-2 text-xs"><div className="font-bold">📋 Müşteri notu — Park Yeri {driveRec.spaceNo}</div>{driveRec.instructions.length ? driveRec.instructions.map((i) => <div key={i.code}>• {i.text}</div>) : <div>Özel istek yok.</div>}{driveRec.damages.length > 0 && <div className="mt-1 text-slate-300">Kayıtlı hasar: {driveRec.damages.map((d) => zoneLabel(d.zone)).join(", ")}</div>}</div>
              )}
              {tele.adjChanged && <div className="rounded bg-red-950/80 p-1.5 text-xs font-bold text-red-200">⚠ Ayna/koltuk ayarı değişti — R ile geri yükleyin</div>}
              <div className="text-[11px] leading-4 text-slate-400">W/S gaz-fren • A/D direksiyon • Boşluk el freni • C kamera • L far • 1-8 ayna/koltuk • P otomatik park • F çık</div>
            </div>
          )}
        </>
      )}

      {/* Bildirimler */}
      <div className="pointer-events-none absolute left-1/2 top-16 z-50 flex w-[min(34rem,92vw)] -translate-x-1/2 flex-col gap-2" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`rounded-xl border px-4 py-2 text-sm font-semibold shadow-xl ${tone[t.kind]}`}>{toastIcon[t.kind]} {t.text}</div>)}
      </div>

      {/* Ana menü */}
      {menu && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950 p-4">
          <div className="w-full max-w-xl text-center">
            <div className="mb-2 text-sm font-semibold uppercase tracking-[0.4em] text-sky-300">Yıldız Meydanı Vale & Otopark</div>
            <h1 className="text-5xl font-black tracking-tight md:text-6xl">VALE:<br />GECE VARDİYASI</h1>
            <p className="mx-auto mt-3 max-w-md text-slate-300">Kurgusal bir Türk şehir meydanında vale görevlisisiniz: müşterileri karşılayın, araçları kaydedin, park edin, anahtarları yönetin, ödeme alın.</p>
            <div className="mx-auto mt-8 flex max-w-xs flex-col gap-3">
              {s.status !== "ended" && <Btn tone="primary" onClick={() => (s.status === "active" ? setMenu(false) : startShift())}>{s.status === "active" ? "▶ Devam Et" : "Vardiyayı Başlat"}</Btn>}
              {s.status === "ended" && <Btn tone="primary" onClick={() => { setMenu(false); setOverlay({ kind: "report" }); }}>Vardiya Raporunu Gör</Btn>}
              <Btn onClick={() => { setMenu(false); setOverlay({ kind: "help" }); }}>📘 Nasıl Oynanır (Eğitim)</Btn>
              <Btn tone="ghost" onClick={newGame}>Yeni Oyun</Btn>
            </div>
            <p className="mt-6 text-xs text-slate-500">Dikey dilim prototipi • İlerleme otomatik kaydedilir • Tüm ödemeler kurgusaldır</p>
          </div>
        </div>
      )}

      {/* Pencereler */}
      {overlay?.kind === "computer" && (
        <Computer key={overlay.tab} state={gs} act={act} settings={settings} setSettings={setSettings} initialTab={overlay.tab} objective={objective}
          onClose={() => setOverlay(null)} onEndShift={endShift} onHelp={() => setOverlay({ kind: "help" })} onNewGame={newGame}
          onOpenIntake={(id) => setOverlay({ kind: "intake", id })} />
      )}
      {overlay?.kind === "talk" && rec(overlay.id) && (
        <ConversationDialog rec={rec(overlay.id)!} act={act} settings={settings} onClose={() => { stopSpeak(); setOverlay(null); }} onFinish={() => { stopSpeak(); setOverlay({ kind: "intake", id: overlay.id }); }} />
      )}
      {overlay?.kind === "intake" && rec(overlay.id) && (
        <IntakeDialog rec={rec(overlay.id)!} state={gs} act={act} onClose={() => setOverlay(null)} onTalk={() => setOverlay({ kind: "talk", id: overlay.id })} />
      )}
      {overlay?.kind === "keywall" && <KeyWallDialog state={gs} act={act} onClose={() => setOverlay(null)} />}
      {overlay?.kind === "payment" && rec(overlay.id) && (
        <PaymentDialog rec={rec(overlay.id)!} state={gs} act={act} settings={settings} onClose={() => { stopSpeak(); setOverlay(null); }} onOpenComputer={() => setOverlay({ kind: "computer", tab: "olaylar" })} />
      )}
      {overlay?.kind === "inform" && rec(overlay.id) && <InformDialog rec={rec(overlay.id)!} act={act} onClose={() => { stopSpeak(); setOverlay(null); }} />}
      {overlay?.kind === "item" && rec(overlay.id) && (
        <ItemDialog rec={rec(overlay.id)!} act={act} onClose={() => { dismissedItems.current.add(overlay.id); setOverlay(null); }} />
      )}
      {overlay?.kind === "report" && <ReportDialog state={gs} onClose={() => { setOverlay(null); setMenu(true); }} onNewGame={newGame} />}
      {overlay?.kind === "help" && (
        <Modal title="Nasıl Oynanır?" subtitle="Bir vardiyanın akışı" onClose={() => setOverlay(null)}>
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-6">
            <li><b>Karşıla:</b> Teslim alma noktasındaki müşteriye yürüyüp <kbd>E</kbd> tuşuna basın. Taleplerini dinleyin, <i>“Not aldım…”</i> diyerek kayda alın.</li>
            <li><b>Araç Kaydı:</b> Tarifeyi bildirin, bölgeleri müşteriyle birlikte inceleyin, <b>mevcut hasarları kaydedin</b>, fotoğraf çekin, boş bir <b>Park Yeri</b> seçin (örn. 8).</li>
            <li><b>Anahtar:</b> Sağdaki kabine girin (kırmızı çatı). <b>Anahtar Panosu</b>nda <kbd>E</kbd> ile anahtarı aynı numaralı kancaya asın; sonra yeniden alın.</li>
            <li><b>Park Et:</b> Aracın yanında <kbd>E</kbd> ile binin, park yerine sürün; park yeri içinde durup <kbd>F</kbd> ile inin. Koltuk/ayna isteği varsa <kbd>1–8</kbd> tuşlarına dokunmayın.</li>
            <li><b>Bilgisayar:</b> Kabindeki masada <kbd>E</kbd>. Otopark haritası, kayıtlar, kamera, kayıp eşya, olaylar buradadır. Zamanı ilerletebilirsiniz.</li>
            <li><b>Teslim:</b> Müşteri aracını isteyince panodan anahtarı alın, aracı <b>TESLİM ET</b> alanına getirin, müşteriyle konuşup <b>kart/nakit</b> ödemeyi alın, fiş yazdırın.</li>
            <li><b>Kayıp eşya:</b> Açıkta eşya görürseniz kayıt altına alıp sahibine iade edin. Kapalı bölmelere izinsiz bakılmaz.</li>
          </ol>
          <div className="mt-4 rounded-lg bg-slate-800 p-3 text-xs text-slate-300">Tarife örneği: 12:00 giriş, 13:40 araç isteği → süre 1 sa. 40 dk. → tutar <b>200 TL</b>. İlk müşteri kabul edilene kadar oyun saati durur.</div>
          <div className="mt-4 text-right"><Btn tone="primary" onClick={() => setOverlay(null)}>Anladım</Btn></div>
        </Modal>
      )}
    </main>
  );
}

// INSTRUCTIONS dosyada gösterim amaçlı kullanılır (kayıtlı istek sayısı).
export const INSTRUCTION_COUNT = Object.keys(INSTRUCTIONS).length;

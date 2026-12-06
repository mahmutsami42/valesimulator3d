"use client";

import { useEffect, useRef, useState } from "react";
import {
  CAMERAS,
  DROP_PADS,
  HAND_PADS,
  SPACES,
  STATUS_ICON,
  STATUS_LABEL,
  TARIFF_TEXT,
  VEHICLES,
  WEATHER_LABEL,
  calcFee,
  fmtClock,
  fmtDuration,
  fmtTL,
  zoneLabel,
} from "@/game/data";
import { INSTRUCTIONS, TEMPLATES } from "@/game/customers";
import type { GameState, IncidentDTO, RecordDTO, Settings } from "@/game/types";
import { Btn, Chip, ReceiptPaper, Stars, type ActFn } from "./ui";

export const TABS = [
  ["vardiya", "Vardiya"],
  ["otopark", "Otopark"],
  ["kayitlar", "Araç Kayıtları"],
  ["anahtarlar", "Anahtarlar"],
  ["kuyruk", "Müşteri Kuyruğu"],
  ["kamera", "Kamera Kayıtları"],
  ["kayip", "Kayıp Eşyalar"],
  ["odemeler", "Ödemeler"],
  ["olaylar", "Olay Raporları"],
  ["personel", "Personel"],
  ["ayarlar", "Ayarlar"],
] as const;
export type TabId = (typeof TABS)[number][0];

const billable = (r: RecordDTO, clock: number) => (r.entryAt == null ? 0 : Math.max(0, (r.requestedAt ?? clock) - r.entryAt));
const active = (r: RecordDTO) => r.status !== "closed";
const originLabel: Record<string, string> = { pre: "Giriş öncesi hasar", shift: "Vardiyada oluşan hasar", customer: "Müşteri bildirimi" };

function mood(r: RecordDTO, clock: number): string {
  const tpl = TEMPLATES[r.templateId];
  const waited = r.requestedAt != null ? clock - r.requestedAt : 0;
  if (["requested", "retrieving", "ready"].includes(r.status)) {
    if (waited > 25) return "😠 Sabırsız: sürekli saatine bakıyor ve park alanına doğru yürüyor";
    if (waited > 10) return tpl.urgency > 0.6 ? "⌚ Saatine bakıyor, güncelleme bekliyor" : "📱 Telefonuna bakıyor, biraz bekledi";
    return "🙂 Sakin bekliyor";
  }
  return r.trust >= 2 ? "😊 Güvende hissediyor, rahat" : r.trust < 0 ? "😟 Tedirgin" : "😐 Nötr";
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-white/10 bg-slate-800/60 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="rounded-lg bg-slate-900/70 p-3">
      <div className="text-xs text-slate-400">{label}</div>
      <div className="text-xl font-bold">{value}</div>
      {sub && <div className="text-xs text-slate-400">{sub}</div>}
    </div>
  );
}

function SpaceCell({ no, rec, selected, onClick }: { no: number; rec?: RecordDTO; selected?: boolean; onClick?: () => void }) {
  const st = rec ? rec.status : "free";
  const tone = st === "free" ? "border-emerald-500/60 bg-emerald-950/60" : ["requested", "retrieving", "ready", "payment"].includes(st) ? "border-amber-400/70 bg-amber-950/50" : "border-red-500/60 bg-red-950/50";
  return (
    <button onClick={onClick} className={`rounded-lg border-2 p-2 text-left transition hover:brightness-125 ${tone} ${selected ? "ring-2 ring-white" : ""}`}>
      <div className="flex items-center justify-between">
        <span className="text-2xl font-black">{no}</span>
        <span aria-hidden>{STATUS_ICON[st]}</span>
      </div>
      <div className="text-xs font-semibold">{STATUS_LABEL[st]}</div>
      <div className="truncate text-[11px] text-slate-300">{rec ? rec.plate : "—"}</div>
    </button>
  );
}

function SpaceDetail({ rec, no, clock }: { rec?: RecordDTO; no: number; clock: number }) {
  if (!rec) return <p className="text-slate-300">Park Yeri {no} müsait. Anahtar kancası {no} boş.</p>;
  const spec = VEHICLES[rec.vehicleId];
  const mins = billable(rec, clock);
  return (
    <div className="space-y-2 text-sm">
      <div className="text-lg font-bold">Park Yeri {no} — {STATUS_LABEL[rec.status]}</div>
      <div>🚗 {spec.name} • <b>{rec.plate}</b></div>
      <div>👤 {rec.customerName}</div>
      <div>🕒 Giriş: <b>{rec.entryAt != null ? fmtClock(rec.entryAt) : "—"}</b>{rec.requestedAt != null && <> • İstek: <b>{fmtClock(rec.requestedAt)}</b></>}</div>
      <div>⏱ Faturalanabilir süre: <b>{fmtDuration(mins)}</b> • Tutar: <b>{fmtTL(calcFee(mins))}</b></div>
      <div>🔑 Anahtar #{no}: <b>{rec.keyState === "hook" ? "Kancada" : rec.keyState === "use" ? "Kullanımda" : rec.keyState === "hand" ? "Elinizde" : "Müşteride"}</b></div>
      <div>📋 Özel istekler: {rec.instructions.length ? rec.instructions.map((i) => <div key={i.code} className="ml-4">• {i.text}</div>) : <span className="text-slate-400">Yok</span>}</div>
      <div>🛠 Durum notları: {rec.damages.length ? rec.damages.map((d, i) => <div key={i} className="ml-4">• {zoneLabel(d.zone)} – {d.type} <Chip tone={d.origin === "shift" ? "red" : "blue"}>{originLabel[d.origin]}</Chip></div>) : <span className="text-slate-400">Kayıtlı hasar yok</span>}</div>
    </div>
  );
}

function FeedCanvas({ camId, state, focus }: { camId: string; state: GameState; focus?: { x: number; z: number; text: string; minute: number } | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cam = CAMERAS.find((c) => c.id === camId)!;
  const clock = state.shift.clock;
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const c = cv.getContext("2d")!;
    const w = cv.width, h = cv.height;
    c.fillStyle = "#0d1117"; c.fillRect(0, 0, w, h);
    if (!cam.online) {
      c.fillStyle = "#111"; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.15})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 1); }
      c.fillStyle = "#ff6b6b"; c.font = "bold 18px sans-serif"; c.textAlign = "center";
      c.fillText("⚠ SİNYAL YOK", w / 2, h / 2 - 6); c.font = "13px sans-serif"; c.fillStyle = "#ddd"; c.fillText("Kamera çevrimdışı — bu bölge kör nokta", w / 2, h / 2 + 16);
    } else {
      const v = cam.view;
      const sx = w / v.w, sz = h / v.d;
      const X = (x: number) => (x - (v.x - v.w / 2)) * sx;
      const Z = (z: number) => (z - (v.z - v.d / 2)) * sz;
      c.fillStyle = "#1c2128"; c.fillRect(X(-24), Z(-15), 50 * sx, 30 * sz);
      c.strokeStyle = "#556"; c.lineWidth = 1;
      for (const s of SPACES) {
        c.strokeRect(X(s.x - 1.6), Z(s.z - 2.7), 3.2 * sx, 5.4 * sz);
        c.fillStyle = "#8b949e"; c.font = `${Math.max(9, 1.1 * sx)}px sans-serif`; c.textAlign = "center"; c.fillText(String(s.no), X(s.x), Z(s.z) + 4);
      }
      c.fillStyle = "rgba(28,95,189,.3)"; DROP_PADS.forEach((p) => c.fillRect(X(p.x - 2.7), Z(p.z - 1.45), 5.4 * sx, 2.9 * sz));
      c.fillStyle = "rgba(18,128,60,.3)"; HAND_PADS.forEach((p) => c.fillRect(X(p.x - 2.7), Z(p.z - 1.45), 5.4 * sx, 2.9 * sz));
      c.fillStyle = "#6e4a2a"; c.fillRect(X(18.5), Z(-3), 5.5 * sx, 6 * sz);
      for (const r of state.records) {
        if (!active(r) || r.status === "queue") continue;
        let p: { x: number; z: number } | null = null; let alongX = false;
        if (["checkin", "reserved", "parking"].includes(r.status)) { p = DROP_PADS[r.slot ?? 0]; alongX = true; }
        else if (["ready", "payment"].includes(r.status)) { p = HAND_PADS[r.handSlot ?? 0]; alongX = true; }
        else if (r.spaceNo) p = SPACES[r.spaceNo - 1];
        if (!p) continue;
        const sp = VEHICLES[r.vehicleId];
        c.fillStyle = r.color;
        const cw = alongX ? sp.L : sp.W, ch = alongX ? sp.W : sp.L;
        c.fillRect(X(p.x - cw / 2), Z(p.z - ch / 2), cw * sx, ch * sz);
        c.strokeStyle = "#fff"; c.strokeRect(X(p.x - cw / 2), Z(p.z - ch / 2), cw * sx, ch * sz);
      }
      if (focus) {
        c.strokeStyle = "#ff5252"; c.lineWidth = 3;
        c.beginPath(); c.arc(X(focus.x), Z(focus.z), 22, 0, 7); c.stroke();
        c.fillStyle = "#ff5252"; c.font = "bold 13px sans-serif"; c.textAlign = "center"; c.fillText("●", X(focus.x), Z(focus.z) + 4);
      }
      for (let i = 0; i < 150; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`; c.fillRect(Math.random() * w, Math.random() * h, 3, 1); }
    }
    c.fillStyle = "rgba(0,0,0,.65)"; c.fillRect(0, 0, w, 22);
    c.fillStyle = "#fff"; c.font = "bold 12px monospace"; c.textAlign = "left";
    c.fillText(`${cam.id} ${cam.online ? (focus ? `● KAYIT ${fmtClock(focus.minute)}` : "● CANLI " + fmtClock(clock)) : "ÇEVRİMDIŞI"}`, 8, 15);
  }, [cam, state.records, clock, focus]);
  return <canvas ref={ref} width={420} height={250} className="w-full rounded-lg border border-white/10" aria-label={cam.name} />;
}

function CameraTab({ state }: { state: GameState }) {
  const [sel, setSel] = useState("K2");
  const [clipId, setClipId] = useState<number | null>(null);
  const clock = state.shift.clock;
  const evs = [...state.events].filter((e) => e.kind !== "giris" || true).reverse().filter((e) => clock - e.minute <= 180);
  const clip = evs.find((e) => e.id === clipId) ?? null;
  const covered = clip ? clip.cameras.filter((c) => CAMERAS.find((x) => x.id === c)?.online) : [];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        {CAMERAS.map((c) => (
          <button key={c.id} onClick={() => setSel(c.id)} className={`rounded-xl border p-1 text-left ${sel === c.id ? "border-amber-300" : "border-transparent"}`}>
            <FeedCanvas camId={c.id} state={state} focus={clip && clip.x != null && clip.z != null && clip.cameras.includes(c.id) ? { x: clip.x, z: clip.z, text: clip.text, minute: clip.minute } : null} />
            <div className="mt-1 flex items-center justify-between px-1 text-xs"><span>{c.name}</span><Chip tone={c.online ? "green" : "red"}>{c.online ? "● Çevrimiçi" : "✕ Çevrimdışı"}</Chip></div>
          </button>
        ))}
      </div>
      <Section title="Kayıt arşivi (son 3 saat)">
        <p className="mb-2 text-xs text-slate-400">Kameralar yalnızca belirli bölgeleri görür. Kamera 4 çevrimdışıdır; Güney Sıra (9–15) kör noktadır. Kayıtlar araç içini göstermez.</p>
        <div className="max-h-56 space-y-1 overflow-y-auto">
          {evs.length === 0 && <p className="text-slate-400">Henüz kayıt yok.</p>}
          {evs.map((e) => {
            const ok = e.cameras.some((c) => CAMERAS.find((x) => x.id === c)?.online);
            return (
              <div key={e.id} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm ${clipId === e.id ? "bg-blue-900/60" : "bg-slate-900/60"}`}>
                <span><b>{fmtClock(e.minute)}</b> — {e.text}</span>
                <span className="flex items-center gap-2">
                  {ok ? <Chip tone="green">📹 {e.cameras.filter((c) => CAMERAS.find((x) => x.id === c)?.online).join(", ")}</Chip> : <Chip tone="red">Kayıt yok (kör nokta)</Chip>}
                  <Btn small tone="ghost" disabled={!ok} onClick={() => { setClipId(e.id); setSel(e.cameras.find((c) => CAMERAS.find((x) => x.id === c)?.online) ?? "K2"); }}>▶ İzle</Btn>
                </span>
              </div>
            );
          })}
        </div>
        {clip && <div className="mt-2 rounded-lg bg-slate-900 p-3 text-sm">📼 Oynatılan kayıt: <b>{fmtClock(clip.minute)}</b> — {clip.text} {covered.length > 0 && <span className="text-emerald-300">(Kamera: {covered.join(", ")})</span>} <Btn small tone="ghost" onClick={() => setClipId(null)}>Canlıya dön</Btn></div>}
      </Section>
    </div>
  );
}

function IncidentCard({ inc, act, rec }: { inc: IncidentDTO; act: ActFn; rec?: RecordDTO }) {
  const ev = inc.evidence;
  const row = (ok: boolean, yes: string, no: string) => <div className={ok ? "text-emerald-300" : "text-slate-400"}>{ok ? "✔" : "✕"} {ok ? yes : no}</div>;
  const kind = { hasar_iddiasi: "Hasar iddiası", sikayet: "Müşteri şikayeti", carpisma: "Çarpışma bildirimi", uyari: "Uyarı" }[inc.kind] ?? inc.kind;
  return (
    <div className="rounded-xl border border-white/10 bg-slate-800/70 p-4">
      <div className="mb-1 flex flex-wrap items-center gap-2"><Chip tone={inc.status === "acik" ? "amber" : "green"}>{inc.status === "acik" ? "⚠ Açık" : "✔ Çözüldü"}</Chip><Chip>{kind}</Chip><span className="text-xs text-slate-400">{fmtClock(inc.minute)}</span></div>
      <div className="font-bold">{inc.title}</div>
      <p className="text-sm text-slate-300">{inc.detail}</p>
      {ev && (
        <div className="mt-2 rounded-lg bg-slate-900/70 p-3 text-sm">
          <div className="mb-1 font-semibold">Elinizdeki kanıtlar ({inc.zone ? zoneLabel(inc.zone) : ""}):</div>
          {row(ev.recordedPre, "Giriş kaydında bu hasar önceden işlenmiş", "Giriş kaydında bu bölgede hasar kaydı yok")}
          {row(ev.photo, "Bu bölgeyi kapsayan giriş fotoğrafı var", "Bu bölgeyi kapsayan giriş fotoğrafı yok")}
          {row(!ev.collisionInZone, "Vardiyada bu bölgeye çarpma kaydı yok", "Vardiyada bu bölgede çarpma kaydı var")}
          {row(ev.cameraClip, "Araçla ilgili kamera kaydı bulunuyor", "Araçla ilgili kamera kaydı bulunmuyor")}
        </div>
      )}
      {inc.status === "cozuldu" && <p className="mt-2 text-sm text-emerald-200">Sonuç: {inc.outcome}{inc.cost > 0 && ` (Maliyet: ${fmtTL(inc.cost)})`}</p>}
      {inc.status === "acik" && inc.kind === "hasar_iddiasi" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn tone="primary" onClick={() => act("resolveIncident", { id: inc.id, choice: "show_records" })}>📂 Kayıtları ve fotoğrafları göster</Btn>
          <Btn onClick={() => act("resolveIncident", { id: inc.id, choice: "pay" })}>🙏 Özür dile ve tazminat öde</Btn>
          <Btn tone="danger" onClick={() => act("resolveIncident", { id: inc.id, choice: "dispute" })}>🚫 Kanıt göstermeden reddet</Btn>
        </div>
      )}
      {inc.status === "acik" && inc.kind === "sikayet" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn tone="primary" onClick={() => act("resolveIncident", { id: inc.id, choice: "apologize" })}>🙏 Özür dile ve açıkla</Btn>
          <Btn onClick={() => act("resolveIncident", { id: inc.id, choice: "compensate" })}>💸 Ücretin %20&apos;sini iade et</Btn>
          <Btn tone="danger" onClick={() => act("resolveIncident", { id: inc.id, choice: "ignore" })}>Yanıtsız bırak</Btn>
        </div>
      )}
      {rec && inc.kind === "hasar_iddiasi" && inc.status === "acik" && <p className="mt-2 text-xs text-slate-400">İpucu: Araç Kayıtları sekmesinden {rec.plate} plakalı aracın giriş kaydını inceleyebilirsiniz.</p>}
    </div>
  );
}

export default function Computer({
  state, act, settings, setSettings, initialTab, objective, onClose, onEndShift, onHelp, onNewGame, onOpenIntake,
}: {
  state: GameState; act: ActFn; settings: Settings; setSettings: (s: Settings) => void; initialTab: TabId; objective: string;
  onClose: () => void; onEndShift: () => void; onHelp: () => void; onNewGame: () => void; onOpenIntake: (id: number) => void;
}) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const [selSpace, setSelSpace] = useState(8);
  const [openRec, setOpenRec] = useState<number | null>(null);
  const { shift, records, lost, incidents, ledger } = state;
  const clock = shift.clock;
  const activeRecs = records.filter(active);
  const spaceRec = (no: number) => records.find((r) => r.spaceNo === no && active(r));
  const occupied = SPACES.filter((s) => spaceRec(s.no)).length;
  const queue = records.filter((r) => r.status === "queue" || r.status === "checkin");
  const requests = records.filter((r) => ["requested", "retrieving", "ready"].includes(r.status));
  const openInc = incidents.filter((i) => i.status === "acik");
  const revenue = ledger.filter((l) => l.kind === "otopark").reduce((a, l) => a + l.amount, 0);
  const tips = ledger.filter((l) => l.kind === "bahsis").reduce((a, l) => a + l.amount, 0);
  const net = ledger.filter((l) => l.party === "oyuncu").reduce((a, l) => a + l.amount, 0);
  const pendingItems = records.filter((r) => r.itemNoticed && !r.itemLogged);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-2 backdrop-blur-sm">
      <div className="flex h-[95vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-sky-300/20 bg-slate-950 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 bg-gradient-to-r from-sky-900 to-slate-900 px-4 py-2">
          <div className="font-bold">🖥 VALE SİSTEMİ <span className="ml-2 text-sm font-normal text-sky-200">{fmtClock(clock)} • {WEATHER_LABEL[shift.weather]}</span></div>
          <Btn small tone="ghost" onClick={onClose}>Bilgisayardan Çık (Esc)</Btn>
        </div>
        <div className="flex min-h-0 flex-1">
          <nav className="w-48 shrink-0 overflow-y-auto border-r border-white/10 bg-slate-900 p-2" aria-label="Sekmeler">
            {TABS.map(([id, label]) => (
              <button key={id} onClick={() => setTab(id)} className={`mb-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold ${tab === id ? "bg-sky-700 text-white" : "text-slate-300 hover:bg-white/10"}`}>
                {label}
                {id === "olaylar" && openInc.length > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-xs text-black">{openInc.length}</span>}
                {id === "kuyruk" && requests.length + queue.length > 0 && <span className="rounded-full bg-blue-500 px-1.5 text-xs">{requests.length + queue.length}</span>}
                {id === "kayip" && pendingItems.length > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-xs text-black">{pendingItems.length}</span>}
              </button>
            ))}
          </nav>
          <div className="min-w-0 flex-1 overflow-y-auto p-4">
            {tab === "vardiya" && (
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-300/30 bg-amber-950/40 p-3 text-sm">🎯 <b>Hedef:</b> {objective}</div>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Stat label="Saat" value={fmtClock(clock)} sub={WEATHER_LABEL[shift.weather]} />
                  <Stat label="Vardiya" value={shift.status === "active" ? "Aktif" : shift.status === "ended" ? "Bitti" : "Başlamadı"} sub={`Gün ${shift.day}`} />
                  <Stat label="Park yerleri" value={`${15 - occupied} müsait / ${occupied} dolu`} />
                  <Stat label="İtibar" value={`${shift.reputation}/100`} sub={shift.warnings ? `${shift.warnings} uyarı` : "Uyarı yok"} />
                  <Stat label="Otopark cirosu" value={fmtTL(revenue)} />
                  <Stat label="Bahşiş" value={fmtTL(tips)} />
                  <Stat label="Net kazancınız" value={fmtTL(net)} sub="bahşiş + maaş − kesintiler" />
                  <Stat label="Açık olay" value={openInc.length} sub="çözülmemiş şikayet/iddia" />
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Section title="Müşteri kuyruğu">
                    {queue.length + requests.length === 0 ? <p className="text-sm text-slate-400">Şu an bekleyen müşteri yok.</p> : [...queue, ...requests].map((r) => (
                      <div key={r.id} className="flex justify-between border-b border-white/5 py-1 text-sm"><span>{STATUS_ICON[r.status]} {r.customerName}{r.spaceNo ? ` • Park Yeri ${r.spaceNo}` : ""}</span><span className="text-slate-300">{STATUS_LABEL[r.status]}{r.requestedAt != null && ` • ${clock - r.requestedAt} dk bekliyor`}</span></div>
                    ))}
                  </Section>
                  <Section title="Zaman ve vardiya">
                    <p className="mb-2 text-xs text-slate-400">Sahne süresi: 1 oyun dakikası ≈ 1,5 sn. İlk müşteri kabul edilene kadar saat durur.</p>
                    <div className="flex flex-wrap gap-2">
                      {[10, 30, 60].map((m) => <Btn key={m} small onClick={() => act("tick", { minutes: m })}>+{m} dk ilerlet</Btn>)}
                      <Btn small tone="danger" onClick={onEndShift}>Vardiyayı Bitir</Btn>
                      <Btn small tone="ghost" onClick={onHelp}>Eğitimi Tekrar Göster</Btn>
                    </div>
                    <div className="mt-3 text-xs text-slate-400">Tarife: {TARIFF_TEXT.join(" • ")}</div>
                  </Section>
                </div>
              </div>
            )}

            {tab === "otopark" && (
              <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
                <Section title="Otopark haritası (1–15)">
                  <div className="mb-1 text-xs text-slate-400">Kuzey sıra (1–8)</div>
                  <div className="grid grid-cols-4 gap-2 md:grid-cols-8">{SPACES.filter((s) => s.row === "A").map((s) => <SpaceCell key={s.no} no={s.no} rec={spaceRec(s.no)} selected={selSpace === s.no} onClick={() => setSelSpace(s.no)} />)}</div>
                  <div className="my-3 rounded bg-slate-900 py-1 text-center text-xs tracking-widest text-slate-500">← GİRİŞ  ═══ ANA ŞERİT ═══  KABİN →</div>
                  <div className="mb-1 text-xs text-slate-400">Güney sıra (9–15)</div>
                  <div className="grid grid-cols-4 gap-2 md:grid-cols-8">{SPACES.filter((s) => s.row === "B").map((s) => <SpaceCell key={s.no} no={s.no} rec={spaceRec(s.no)} selected={selSpace === s.no} onClick={() => setSelSpace(s.no)} />)}</div>
                </Section>
                <Section title={`Park Yeri ${selSpace}`}><SpaceDetail rec={spaceRec(selSpace)} no={selSpace} clock={clock} /></Section>
              </div>
            )}

            {tab === "kayitlar" && (
              <div className="space-y-2">
                {records.length === 0 && <p className="text-slate-400">Henüz araç kaydı yok.</p>}
                {[...records].reverse().map((r) => (
                  <div key={r.id} className="rounded-xl border border-white/10 bg-slate-800/60">
                    <button className="flex w-full items-center justify-between gap-2 px-4 py-2 text-left" onClick={() => setOpenRec(openRec === r.id ? null : r.id)}>
                      <span className="text-sm"><b>{r.plate}</b> • {VEHICLES[r.vehicleId].name} • {r.customerName}</span>
                      <span className="flex items-center gap-2"><Chip tone={r.status === "closed" ? "green" : "blue"}>{STATUS_ICON[r.status]} {STATUS_LABEL[r.status]}</Chip>{r.spaceNo && <Chip>Park Yeri {r.spaceNo}</Chip>}</span>
                    </button>
                    {openRec === r.id && (
                      <div className="grid gap-4 border-t border-white/10 p-4 md:grid-cols-2">
                        <div className="space-y-1 text-sm">
                          <div>Giriş: <b>{r.entryAt != null ? fmtClock(r.entryAt) : "—"}</b> • İstek: <b>{r.requestedAt != null ? fmtClock(r.requestedAt) : "—"}</b></div>
                          <div>Fiş no: {r.ticketNo ?? "—"} • Tarife bildirildi: {r.tariffStated ? "✔ Evet" : "✕ Hayır"}</div>
                          <div>Birlikte hasar kontrolü: {r.inspectTogether ? "✔ Yapıldı" : "—"} • Fotoğraflar: {r.photos.length ? r.photos.join(", ") : "yok"}</div>
                          <div className="font-semibold">Özel istekler</div>
                          {r.instructions.length ? r.instructions.map((i) => <div key={i.code} className="ml-3">• {i.text}</div>) : <div className="ml-3 text-slate-400">Yok</div>}
                          <div className="font-semibold">Hasar / durum kayıtları</div>
                          {r.damages.length ? r.damages.map((d, i) => <div key={i} className="ml-3">• {zoneLabel(d.zone)} – {d.type} <Chip tone={d.origin === "shift" ? "red" : "blue"}>{originLabel[d.origin]}</Chip> <span className="text-xs text-slate-400">{fmtClock(d.minute)}</span></div>) : <div className="ml-3 text-slate-400">Kayıtlı hasar yok</div>}
                          {r.status === "closed" && r.rating && <div className="pt-1">Memnuniyet: <Stars n={r.rating} /> • Bahşiş: {fmtTL(r.tip ?? 0)}</div>}
                        </div>
                        <div>{r.receipt ? <ReceiptPaper r={r.receipt as Record<string, unknown>} /> : <p className="text-sm text-slate-400">Fiş, ödeme tamamlandığında oluşturulur.</p>}</div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {tab === "anahtarlar" && (
              <Section title="Anahtar panosu (kanca 1–15)" right={<Chip tone={shift.heldKey ? "blue" : "slate"}>{shift.heldKey ? `✋ Elinizde: #${shift.heldKey}` : "Elinizde anahtar yok"}</Chip>}>
                <div className="grid grid-cols-3 gap-2 md:grid-cols-5">
                  {SPACES.map((s) => {
                    const r = spaceRec(s.no);
                    const st = !r ? "BOŞ" : r.keyState === "hook" ? "✔ KANCADA" : r.keyState === "use" ? "↻ KULLANIMDA" : r.keyState === "hand" ? "✋ ELİNİZDE" : "MÜŞTERİDE";
                    return <div key={s.no} className="rounded-lg border border-white/10 bg-slate-900 p-3"><div className="text-2xl font-black">🔑 {s.no}</div><div className="text-xs font-bold">{st}</div><div className="truncate text-[11px] text-slate-400">{r ? `${r.plate} • ${r.customerName}` : "—"}</div></div>;
                  })}
                </div>
                <p className="mt-3 text-xs text-slate-400">Anahtarlar fiziksel panodaki kancalarla aynıdır. Anahtarı kabine girip panodan asıp alırsınız.</p>
              </Section>
            )}

            {tab === "kuyruk" && (
              <Section title="Müşteri kuyruğu ve istekler">
                {activeRecs.filter((r) => !["occupied", "reserved", "parking"].includes(r.status)).length === 0 && <p className="text-slate-400">Bekleyen müşteri yok.</p>}
                <div className="space-y-2">
                  {activeRecs.filter((r) => !["occupied", "reserved", "parking"].includes(r.status)).map((r) => {
                    const tpl = TEMPLATES[r.templateId];
                    return (
                      <div key={r.id} className="rounded-lg bg-slate-900/70 p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2"><b>{r.customerName}</b><span className="flex gap-2"><Chip tone="blue">{STATUS_ICON[r.status]} {STATUS_LABEL[r.status]}</Chip>{r.spaceNo && <Chip>Park Yeri {r.spaceNo}</Chip>}</span></div>
                        <div className="text-slate-300">{tpl.tag} • {VEHICLES[r.vehicleId].name} • {r.plate}</div>
                        <div className="text-slate-300">Geldi: {fmtClock(r.arrivedAt)}{r.requestedAt != null && <> • Araç isteği: {fmtClock(r.requestedAt)} • Bekleme: {clock - r.requestedAt} dk</>}</div>
                        <div className="mt-1">Beden dili: {mood(r, clock)}</div>
                        {r.status === "checkin" && r.talked && <div className="mt-2"><Btn small tone="primary" onClick={() => onOpenIntake(r.id)}>Araç Kaydını Aç</Btn></div>}
                      </div>
                    );
                  })}
                </div>
              </Section>
            )}

            {tab === "kamera" && <CameraTab state={state} />}

            {tab === "kayip" && (
              <div className="space-y-4">
                {pendingItems.length > 0 && (
                  <Section title="Fark edilen, henüz kayda alınmamış eşyalar">
                    {pendingItems.map((r) => (
                      <div key={r.id} className="flex items-center justify-between gap-2 py-1 text-sm"><span>Park Yeri {r.spaceNo} • {r.plate}: <b>{r.itemName}</b> ({r.itemWhere})</span><Btn small tone="primary" onClick={() => act("logItem", { id: r.id })}>Kayıt Altına Al</Btn></div>
                    ))}
                  </Section>
                )}
                <Section title="Kayıp eşya defteri">
                  {lost.length === 0 ? <p className="text-slate-400">Kayıtlı eşya yok.</p> : (
                    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-400"><tr><th className="p-1">Park Yeri</th><th>Plaka</th><th>Eşya</th><th>Bulunduğu yer</th><th>Saat</th><th>Kaydeden</th><th>Dolap</th><th>Durum</th></tr></thead><tbody>
                      {lost.map((l) => (
                        <tr key={l.id} className="border-t border-white/5"><td className="p-1">{l.spaceNo ?? "—"}</td><td>{l.plate}</td><td className="font-semibold">{l.name}</td><td>{l.foundWhere}</td><td>{fmtClock(l.foundAt)}</td><td>{l.recordedBy}</td><td>Göz {l.cabinetSlot}</td>
                          <td>{l.returned ? <Chip tone="green">✔ İade edildi {l.returnedAt != null && fmtClock(l.returnedAt)}</Chip> : <span className="flex items-center gap-2"><Chip tone="amber">Dolapta</Chip><Btn small onClick={() => act("returnItem", { itemId: l.id })}>İade Et</Btn></span>}</td></tr>
                      ))}</tbody></table></div>
                  )}
                </Section>
              </div>
            )}

            {tab === "odemeler" && (
              <div className="grid gap-4 lg:grid-cols-2">
                <Section title="Tamamlanan ödemeler">
                  {records.filter((r) => r.status === "closed").length === 0 && <p className="text-slate-400">Henüz ödeme yok.</p>}
                  <div className="space-y-3">{[...records].reverse().filter((r) => r.receipt).map((r) => <ReceiptPaper key={r.id} r={r.receipt as Record<string, unknown>} />)}</div>
                </Section>
                <Section title="Hesap defteri">
                  <div className="max-h-[60vh] space-y-1 overflow-y-auto text-sm">
                    {ledger.length === 0 && <p className="text-slate-400">Kayıt yok.</p>}
                    {[...ledger].reverse().filter((l) => l.amount !== 0).map((l) => (
                      <div key={l.id} className="flex justify-between gap-2 border-b border-white/5 py-1"><span><span className="text-slate-400">{fmtClock(l.minute)}</span> {l.description} <span className="text-xs text-slate-500">({l.party === "oyuncu" ? "sizin" : "işletme"})</span></span><b className={l.amount < 0 ? "text-red-300" : "text-emerald-300"}>{l.amount < 0 ? "−" : "+"}{fmtTL(Math.abs(l.amount))}</b></div>
                    ))}
                  </div>
                </Section>
              </div>
            )}

            {tab === "olaylar" && (
              <div className="space-y-3">
                {incidents.length === 0 && <p className="text-slate-400">Olay raporu yok. Temiz bir vardiya!</p>}
                {[...incidents].reverse().map((i) => <IncidentCard key={i.id} inc={i} act={act} rec={records.find((r) => r.id === i.recordId)} />)}
              </div>
            )}

            {tab === "personel" && (
              <div className="grid gap-4 md:grid-cols-2">
                <Section title="Vardiya ekibi">
                  <div className="space-y-2 text-sm">
                    <div className="rounded-lg bg-slate-900 p-3">🧑‍✈️ <b>Siz</b> — Vale Görevlisi<br /><span className="text-slate-400">Maaş: {fmtTL(1200)} / vardiya</span></div>
                    <div className="rounded-lg bg-slate-900 p-3">👔 <b>Kemal Bey</b> — Vardiya Amiri<br /><span className="text-slate-400">Uyarılar: {shift.warnings}/3 • İtibar: {shift.reputation}/100</span></div>
                    <div className="rounded-lg border border-dashed border-white/20 p-3 text-slate-400">🔒 Yeni personel alımı — İtibar 80 ve ek park alanı gerektirir (sonraki aşama).</div>
                  </div>
                </Section>
                <Section title="Gelişim (yol haritası)">
                  <ul className="list-disc space-y-1 pl-5 text-sm text-slate-300">
                    <li>Geliştirilmiş kameralar (kör noktayı kapatır) — kilitli</li>
                    <li>VIP bölümü ve ek park yerleri — kilitli</li>
                    <li>Araç yıkama hizmeti — kilitli</li>
                    <li>Daha iyi ödeme cihazı — kilitli</li>
                  </ul>
                </Section>
              </div>
            )}

            {tab === "ayarlar" && (
              <div className="grid gap-4 md:grid-cols-2">
                <Section title="Ses ve erişilebilirlik">
                  {([["sound", "Ses efektleri ve motor sesi"], ["voice", "Müşteri seslendirmesi (Türkçe, tarayıcı sesi)"], ["subtitles", "Altyazılar"]] as const).map(([k, l]) => (
                    <label key={k} className="flex items-center justify-between py-1.5 text-sm"><span>{l}</span><input type="checkbox" checked={settings[k]} onChange={(e) => setSettings({ ...settings, [k]: e.target.checked })} className="h-5 w-5" /></label>
                  ))}
                  <label className="block py-1.5 text-sm">Yazı boyutu: <b>{["Küçük", "Normal", "Büyük"][settings.textSize]}</b><input type="range" min={0} max={2} value={settings.textSize} onChange={(e) => setSettings({ ...settings, textSize: Number(e.target.value) })} className="w-full" /></label>
                  <label className="block py-1.5 text-sm">Fare hassasiyeti: <b>{settings.sensitivity}</b><input type="range" min={1} max={5} value={settings.sensitivity} onChange={(e) => setSettings({ ...settings, sensitivity: Number(e.target.value) })} className="w-full" /></label>
                </Section>
                <Section title="Sürüş ve görüntü">
                  <label className="flex items-center justify-between py-1.5 text-sm"><span>Aynalar ve geri görüş kamerası</span><input type="checkbox" checked={settings.mirrors} onChange={(e) => setSettings({ ...settings, mirrors: e.target.checked })} className="h-5 w-5" /></label>
                  <label className="flex items-center justify-between py-1.5 text-sm"><span>Sürüş yardımı (basit direksiyon + P ile otomatik park)</span><input type="checkbox" checked={settings.assist} onChange={(e) => setSettings({ ...settings, assist: e.target.checked })} className="h-5 w-5" /></label>
                  <div className="py-1.5 text-sm">Hava durumu:
                    <div className="mt-1 flex gap-2">{Object.entries(WEATHER_LABEL).map(([k, l]) => <Btn key={k} small tone={shift.weather === k ? "primary" : "default"} onClick={() => act("weather", { weather: k }, { silent: true })}>{l}</Btn>)}</div>
                  </div>
                  <div className="mt-3 border-t border-white/10 pt-3"><Btn tone="danger" onClick={onNewGame}>Yeni Oyun (kayıtlı ilerlemeyi sıfırla)</Btn></div>
                  <p className="mt-2 text-xs text-slate-400">Oyun, her önemli adımda otomatik kaydedilir (veritabanı).</p>
                </Section>
                <Section title="Kontroller">
                  <div className="grid grid-cols-2 gap-x-4 text-sm text-slate-300">
                    <div>W A S D / Oklar: yürü – sür</div><div>Fare: etrafa bak (tıklayarak kilitle)</div>
                    <div>E: etkileşim</div><div>F / E: araçtan çık</div>
                    <div>Boşluk: el freni</div><div>C: kamera • L: far • H: korna</div>
                    <div>1–2 / 3–4 / 5–6: sol / sağ / iç ayna</div><div>7–8: koltuk • R: ayarları geri yükle</div>
                    <div>P: otomatik park yardımı</div><div>Esc: pencereyi kapat</div>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">Tuş atama ve oyun kolu desteği henüz yapılmadı (üretim planında).</p>
                </Section>
                <Section title="Erişilebilirlik">
                  <div className="text-xs text-slate-300">Durumlar yalnızca renkle değil; metin, simge ve şekille de gösterilir. Özel istek türü sayısı: {Object.values(INSTRUCTIONS).length}. Oyun hızlı tepki gerektirmez; saat, pencereler açıkken durur.</div>
                </Section>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

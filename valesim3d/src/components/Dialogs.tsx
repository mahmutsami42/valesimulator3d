"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  EDGE_SPACES,
  EXIT_NEAR_SPACES,
  PHOTO_ANGLES,
  SPACES,
  STATUS_LABEL,
  TARIFF_TEXT,
  VEHICLES,
  ZONES,
  calcFee,
  cashGiven,
  fmtClock,
  fmtDuration,
  fmtTL,
  zoneLabel,
} from "@/game/data";
import { INSTRUCTIONS, PLAYER_LINES, TEMPLATES } from "@/game/customers";
import type { GameState, RecordDTO, Settings } from "@/game/types";
import { sfx, speak, stopSpeak, tone } from "@/game/audio";
import { Btn, Chip, Modal, ReceiptPaper, Stars, type ActFn } from "./ui";

// ================= KONUŞMA =================
type Line = { who: "c" | "p"; text: string };

export function ConversationDialog({
  rec, act, settings, onClose, onFinish,
}: { rec: RecordDTO; act: ActFn; settings: Settings; onClose: () => void; onFinish: () => void }) {
  const tpl = TEMPLATES[rec.templateId];
  const [log, setLog] = useState<Line[]>([{ who: "c", text: tpl.lines.open }]);
  const [codes, setCodes] = useState<string[]>(rec.instructions.map((i) => i.code));
  const [used, setUsed] = useState<string[]>([]);
  const [flags, setFlags] = useState({ tariff: rec.tariffStated, inspect: rec.inspectTogether });
  const [delta, setDelta] = useState({ trust: 0, patience: 0 });
  const [extraRevealed, setExtraRevealed] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    speak(tpl.lines.open, tpl.voice.pitch, tpl.voice.rate);
    return () => stopSpeak();
  }, [tpl]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [log]);

  const say = (p: string, c: string, d?: { trust?: number; patience?: number }) => {
    sfx.click();
    setLog((l) => [...l, { who: "p", text: p }, { who: "c", text: c }]);
    speak(c, tpl.voice.pitch, tpl.voice.rate);
    if (d) setDelta((x) => ({ trust: x.trust + (d.trust ?? 0), patience: x.patience + (d.patience ?? 0) }));
  };
  const primary = tpl.instruction;
  const options: { id: string; text: string; run: () => void }[] = [];
  if (!codes.includes(primary)) options.push({ id: "ack", text: INSTRUCTIONS[primary].ack, run: () => { setCodes((c) => [...c, primary]); say(INSTRUCTIONS[primary].ack, tpl.lines.ack, { trust: 2 }); } });
  if (extraRevealed && tpl.extra && !codes.includes(tpl.extra)) options.push({ id: "ack2", text: INSTRUCTIONS[tpl.extra].ack, run: () => { setCodes((c) => [...c, tpl.extra!]); say(INSTRUCTIONS[tpl.extra!].ack, "Teşekkür ederim, çok iyi.", { trust: 2 }); } });
  if (!used.includes("clarify")) options.push({ id: "clarify", text: PLAYER_LINES.clarify, run: () => { setUsed((u) => [...u, "clarify"]); if (tpl.extra) setExtraRevealed(true); say(PLAYER_LINES.clarify, tpl.lines.clarify, { trust: 1 }); } });
  if (!flags.tariff) options.push({ id: "tariff", text: PLAYER_LINES.tariff, run: () => { setFlags((f) => ({ ...f, tariff: true })); say(PLAYER_LINES.tariff, tpl.lines.tariff, { trust: 1 }); } });
  if (!flags.inspect) options.push({ id: "inspect", text: PLAYER_LINES.inspect, run: () => { setFlags((f) => ({ ...f, inspect: true })); say(PLAYER_LINES.inspect, tpl.lines.inspect, { trust: 1, patience: tpl.urgency >= 0.8 ? -1 : 0 }); } });

  const finish = async () => {
    if (!codes.includes(primary)) {
      sfx.error();
      setLog((l) => [...l, { who: "p", text: PLAYER_LINES.end }, { who: "c", text: "Bir dakika… İsteğimi not aldınız mı? Bu benim için önemli." }]);
      speak("Bir dakika… İsteğimi not aldınız mı? Bu benim için önemli.", tpl.voice.pitch, tpl.voice.rate);
      return;
    }
    setLog((l) => [...l, { who: "p", text: PLAYER_LINES.end }, { who: "c", text: tpl.lines.end }]);
    speak(tpl.lines.end, tpl.voice.pitch, tpl.voice.rate);
    const res = await act("talk", { id: rec.id, codes, tariff: flags.tariff, inspect: flags.inspect, trust: delta.trust, patience: delta.patience }, { silent: true });
    if (res.ok) { sfx.ok(); setTimeout(onFinish, 700); }
  };

  const bodyLang = tpl.urgency > 0.7 ? "⌚ Saatine bakıyor, ayakları yerinde duramıyor" : tpl.urgency < 0.25 ? "😌 Rahat, sohbete açık" : "🙂 Sakin ama ilgili";
  return (
    <Modal title={`${tpl.name} — ${tpl.tag}`} subtitle={`${VEHICLES[rec.vehicleId].name} • ${rec.plate} • ${bodyLang}`} onClose={onClose}
      footer={<div className="flex items-center justify-between"><span className="text-xs text-slate-400">Kayıtlı istekler: {codes.length ? codes.map((c) => INSTRUCTIONS[c].text).join(" ") : "henüz yok"}</span><Btn tone="good" onClick={finish}>✔ {PLAYER_LINES.end}</Btn></div>}>
      <div className="mb-4 max-h-64 space-y-2 overflow-y-auto rounded-xl bg-slate-950/60 p-3" aria-live="polite">
        {log.map((l, i) => (
          <div key={i} className={`flex ${l.who === "p" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${l.who === "p" ? "bg-blue-700" : "bg-slate-700"}`}>
              {settings.subtitles && <div className="text-[11px] font-bold text-amber-200">{l.who === "p" ? "Siz" : tpl.name}</div>}
              {l.text}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Yanıtınız</div>
        {options.map((o) => <button key={o.id} onClick={o.run} className="block w-full rounded-lg border border-white/10 bg-slate-800 px-3 py-2 text-left text-sm hover:bg-slate-700">💬 {o.text}</button>)}
        {options.length === 0 && <p className="text-sm text-slate-400">Konuşacak başka bir şey kalmadı. Kayıt işlemine geçebilirsiniz.</p>}
      </div>
    </Modal>
  );
}

// ================= ARAÇ KAYDI / HASAR KONTROLÜ =================
export function IntakeDialog({
  rec, state, act, onClose, onTalk,
}: { rec: RecordDTO; state: GameState; act: ActFn; onClose: () => void; onTalk: () => void }) {
  const [zone, setZone] = useState<string | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [ticket, setTicket] = useState<number | null>(null);
  const spec = VEHICLES[rec.vehicleId];
  const tpl = TEMPLATES[rec.templateId];
  const taken = new Set(state.records.filter((r) => r.status !== "closed" && r.spaceNo).map((r) => r.spaceNo));
  const hint = (no: number) => {
    const out: string[] = [];
    if (rec.instructions.some((i) => i.code === "kenar") && EDGE_SPACES.includes(no)) out.push("★ kenar");
    if (rec.instructions.some((i) => i.code === "yakin") && EXIT_NEAR_SPACES.includes(no)) out.push("★ çıkışa yakın");
    return out.join(" ");
  };
  const zoneState = (z: string) => {
    const rec1 = rec.damages.find((d) => d.zone === z);
    const shift = rec.damages.find((d) => d.zone === z && d.origin === "shift");
    const found = rec.foundDamages.find((d) => d.zone === z);
    if (shift) return { fill: "#7f1d1d", mark: "💥" };
    if (rec1) return { fill: "#1e3a8a", mark: "📝" };
    if (found) return { fill: "#92400e", mark: "❗" };
    if (rec.inspected.includes(z)) return { fill: "#14532d", mark: "✓" };
    return { fill: "#334155", mark: "?" };
  };
  const rects: Record<string, [number, number, number, number]> = {
    on_tampon: [40, 8, 120, 34], kaput: [40, 46, 120, 90], sol_on: [4, 60, 32, 110], sol_arka: [4, 174, 32, 110],
    sag_on: [164, 60, 32, 110], sag_arka: [164, 174, 32, 110], bagaj: [40, 270, 120, 70], arka_tampon: [40, 344, 120, 34],
  };
  const selFound = zone ? rec.foundDamages.find((d) => d.zone === zone) : undefined;
  const selRecorded = zone ? rec.damages.find((d) => d.zone === zone && d.origin === "pre") : undefined;

  const inspectAll = async () => {
    for (const z of ZONES) if (!rec.inspected.includes(z.id)) await act("inspect", { id: rec.id, zone: z.id }, { silent: true });
    sfx.ok();
  };
  const assign = async () => {
    if (pick == null) return;
    const res = await act("assign", { id: rec.id, spaceNo: pick });
    if (res.ok) setTicket(pick);
  };

  if (ticket != null) {
    return (
      <Modal title="Park Fişi" subtitle="Araç kabul edildi" onClose={onClose}>
        <div className="mx-auto max-w-sm rounded-sm bg-[#f8f5ec] p-5 font-mono text-sm leading-7 text-slate-900 shadow-xl">
          <div className="text-center font-bold">YILDIZ MEYDANI VALE & OTOPARK</div>
          <div className="my-2 border-t border-dashed border-slate-500" />
          <div>Fiş No: <b>{rec.ticketNo ?? 1000 + rec.id}</b></div>
          <div>Plaka: <b>{rec.plate}</b></div>
          <div>Araç: <b>{spec.name}</b></div>
          <div className="text-2xl font-black">Park Yeri {ticket}</div>
          <div>Giriş: <b>{fmtClock(state.shift.clock)}</b></div>
          <div className="mt-2 text-xs">Tarife: {TARIFF_TEXT.join(" • ")}</div>
        </div>
        <div className="mt-4 rounded-xl bg-amber-950/50 p-3 text-sm">🔑 Anahtar etiketi <b>#{ticket}</b> elinizde. Kabine gidip <b>Anahtar Panosu</b>&apos;ndan {ticket} numaralı kancaya asın.</div>
        <div className="mt-4 text-right"><Btn tone="primary" onClick={onClose}>Tamam</Btn></div>
      </Modal>
    );
  }

  return (
    <Modal wide title="Araç Kaydı" subtitle={`${tpl.name} • ${spec.name} • ${rec.plate}`} onClose={onClose}
      footer={<div className="flex items-center justify-between"><span className="text-xs text-slate-400">Tarife bildirimi: {rec.tariffStated ? "✔" : "✕"} • Fotoğraf: {rec.photos.length}/4 • Kayıtlı hasar: {rec.damages.length}</span>
        <Btn tone="good" disabled={pick == null || !rec.tariffStated || !rec.talked} onClick={assign}>🔑 {pick ? `Park Yeri ${pick} Ata ve Anahtarı Al` : "Park Yeri Seç"}</Btn></div>}>
      {!rec.talked && <div className="mb-3 rounded-lg bg-amber-950/60 p-3 text-sm">Önce müşteriyle konuşup isteklerini kayda almalısınız. <Btn small onClick={onTalk}>Müşteriyle Konuş</Btn></div>}
      <div className="grid gap-5 lg:grid-cols-[250px_1fr]">
        <div>
          <div className="mb-1 text-sm font-bold">Hasar Kontrolü <span className="text-xs font-normal text-slate-400">(üst görünüm, ön tarafı yukarı)</span></div>
          <svg viewBox="0 0 200 384" className="mx-auto w-52">
            <rect x="2" y="2" width="196" height="380" rx="60" fill="#0f172a" stroke="#64748b" strokeWidth="2" />
            <rect x="40" y="140" width="120" height="126" rx="10" fill="#1e293b" stroke="#475569" />
            <text x="100" y="208" textAnchor="middle" fill="#94a3b8" fontSize="14">Tavan</text>
            {ZONES.map((z) => {
              const [x, y, w, h] = rects[z.id];
              const s = zoneState(z.id);
              return (
                <g key={z.id} onClick={() => { setZone(z.id); sfx.click(); }} className="cursor-pointer" role="button" aria-label={z.label}>
                  <rect x={x} y={y} width={w} height={h} rx="8" fill={s.fill} stroke={zone === z.id ? "#fde047" : "#94a3b8"} strokeWidth={zone === z.id ? 4 : 1.5} />
                  <text x={x + w / 2} y={y + h / 2 + 6} textAnchor="middle" fontSize="20" fill="#fff">{s.mark}</text>
                </g>
              );
            })}
          </svg>
          <div className="mt-2 grid grid-cols-2 gap-x-2 text-[11px] text-slate-300"><span>? incelenmedi</span><span>✓ hasar yok</span><span>❗ hasar görüldü</span><span>📝 kayda eklendi</span><span>💥 vardiya hasarı</span></div>
        </div>
        <div className="space-y-4">
          <div className="rounded-xl bg-slate-800/70 p-3 text-sm">
            <div className="mb-1 font-bold">{zone ? zoneLabel(zone) : "Bir bölge seçin"}</div>
            {zone ? (
              <div className="space-y-2">
                {rec.inspected.includes(zone) ? (
                  selFound ? <div className="text-amber-200">Görülen: <b>{selFound.type}</b> — {selFound.note ?? ""}</div> : <div className="text-emerald-300">✓ Hasar görünmüyor.</div>
                ) : <div className="text-slate-300">Bu bölge henüz incelenmedi.</div>}
                <div className="flex flex-wrap gap-2">
                  <Btn small onClick={() => act("inspect", { id: rec.id, zone })} disabled={rec.inspected.includes(zone)}>🔍 Bölgeyi İncele</Btn>
                  <Btn small tone="primary" disabled={!selFound || !!selRecorded} onClick={() => act("addDamage", { id: rec.id, zone })}>📝 Giriş Öncesi Hasar Olarak Kaydet</Btn>
                </div>
                {selRecorded && <Chip tone="blue">Kayıtlı: {selRecorded.type}</Chip>}
              </div>
            ) : <p className="text-slate-400">Müşteriyle birlikte her bölgeyi inceleyin ve gördüğünüz hasarları kayda ekleyin. Kayıt, olası itirazlarda kanıtınız olur.</p>}
            <div className="mt-2"><Btn small tone="ghost" onClick={inspectAll}>Tüm bölgeleri incele</Btn></div>
          </div>
          <div className="rounded-xl bg-slate-800/70 p-3 text-sm">
            <div className="mb-2 font-bold">📷 Referans Fotoğrafları</div>
            <div className="flex flex-wrap gap-2">{PHOTO_ANGLES.map((a) => <Btn key={a} small tone={rec.photos.includes(a) ? "good" : "default"} disabled={rec.photos.includes(a)} onClick={() => act("photo", { id: rec.id, angle: a })}>{rec.photos.includes(a) ? "✔ " : ""}{a} Taraf</Btn>)}</div>
          </div>
          <div className="rounded-xl bg-slate-800/70 p-3 text-sm">
            <div className="mb-1 font-bold">💰 Tarife</div>
            <ul className="mb-2 list-disc pl-5 text-slate-300">{TARIFF_TEXT.map((t) => <li key={t}>{t}</li>)}</ul>
            <Btn small tone={rec.tariffStated ? "good" : "primary"} disabled={rec.tariffStated} onClick={() => act("tariff", { id: rec.id })}>{rec.tariffStated ? "✔ Tarife bildirildi" : "Tarifeyi Müşteriye Bildir"}</Btn>
          </div>
          <div className="rounded-xl bg-slate-800/70 p-3 text-sm">
            <div className="mb-1 font-bold">📋 Müşteri istekleri</div>
            {rec.instructions.length ? rec.instructions.map((i) => <div key={i.code}>• {i.text}</div>) : <span className="text-slate-400">Kayıtlı istek yok</span>}
          </div>
          <div className="rounded-xl bg-slate-800/70 p-3 text-sm">
            <div className="mb-2 font-bold">🅿️ Park Yeri Seç</div>
            <div className="grid grid-cols-5 gap-2 md:grid-cols-8">
              {SPACES.map((s) => {
                const isTaken = taken.has(s.no);
                return (
                  <button key={s.no} disabled={isTaken} onClick={() => setPick(s.no)} className={`rounded-lg border-2 p-1.5 text-center text-xs ${isTaken ? "cursor-not-allowed border-red-500/40 bg-red-950/40 opacity-60" : pick === s.no ? "border-yellow-300 bg-emerald-800" : "border-emerald-500/50 bg-emerald-950/40 hover:bg-emerald-900"}`}>
                    <div className="text-lg font-black">{s.no}</div>
                    <div>{isTaken ? "● Dolu" : "○ Müsait"}</div>
                    <div className="text-[10px] text-amber-200">{hint(s.no)}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ================= ANAHTAR PANOSU =================
export function KeyWallDialog({ state, act, onClose }: { state: GameState; act: ActFn; onClose: () => void }) {
  const held = state.shift.heldKey;
  const rec = (no: number) => state.records.find((r) => r.spaceNo === no && r.status !== "closed");
  const click = async (no: number) => {
    const r = rec(no);
    if (held != null) { const res = await act("hook", { spaceNo: no }); if (res.ok) sfx.key(); else sfx.error(); }
    else if (r?.keyState === "hook") { const res = await act("takeKey", { spaceNo: no }); if (res.ok) sfx.key(); else sfx.error(); }
    else sfx.error();
  };
  return (
    <Modal title="Anahtar Panosu" subtitle="Kanca numarası = park yeri numarası = anahtar etiketi" onClose={onClose}>
      <div className="mb-3 flex items-center gap-2 rounded-lg bg-slate-800 p-3 text-sm">{held != null ? <>✋ Elinizde: <b>Anahtar #{held}</b> — {held} numaralı kancaya asın.</> : <>Elinizde anahtar yok. Dolu bir kancaya tıklayarak anahtarı alabilirsiniz.</>}</div>
      <div className="grid grid-cols-3 gap-3 md:grid-cols-5">
        {SPACES.map((s) => {
          const r = rec(s.no);
          const st = !r ? "empty" : r.keyState;
          const label = st === "hook" ? "✔ Anahtar Kancada" : st === "use" ? "↻ Kullanımda" : st === "hand" ? "✋ Elinizde" : st === "customer" ? "Müşteride" : "○ Boş";
          const target = held != null && held === s.no;
          const canTake = held == null && st === "hook";
          return (
            <button key={s.no} onClick={() => click(s.no)} className={`rounded-xl border-2 p-3 text-center ${target ? "animate-pulse border-yellow-300 bg-yellow-900/40" : canTake ? "border-emerald-400 bg-emerald-950/50 hover:bg-emerald-900" : "border-white/10 bg-slate-800"}`}>
              <div className="text-3xl font-black">{s.no}</div>
              <div className="text-2xl">{st === "hook" ? "🔑" : "⚪"}</div>
              <div className="text-xs font-bold">{label}</div>
              <div className="truncate text-[11px] text-slate-400">{r ? `${r.plate}` : "—"}</div>
              {target && <div className="text-xs font-bold text-yellow-200">Buraya as</div>}
              {canTake && <div className="text-xs font-bold text-emerald-200">Anahtarı Al</div>}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

// ================= ÖDEME =================
export function PaymentDialog({
  rec, state, act, onClose, onOpenComputer, settings,
}: { rec: RecordDTO; state: GameState; act: ActFn; onClose: () => void; onOpenComputer: () => void; settings: Settings }) {
  const tpl = TEMPLATES[rec.templateId];
  const mins = (rec.requestedAt ?? 0) - (rec.entryAt ?? 0);
  const total = calcFee(mins);
  const given = total === 0 ? 0 : cashGiven(total);
  const need = given - total;
  const [method, setMethod] = useState<"kart" | "nakit" | null>(null);
  const [step, setStep] = useState<"idle" | "approach" | "connect" | "approved" | "declined">("idle");
  const [change, setChange] = useState(0);
  const [result, setResult] = useState<{ receipt: Record<string, unknown>; tip: number; rating: number } | null>(null);
  const [printed, setPrinted] = useState(false);
  const [err, setErr] = useState("");
  const claim = state.incidents.find((i) => i.recordId === rec.id && i.status === "acik");
  const items = state.lost.filter((l) => l.recordId === rec.id && !l.returned);
  const [spoken, setSpoken] = useState(false);
  useEffect(() => { if (!spoken) { setSpoken(true); const t = claim ? tpl.lines.claim : tpl.lines.thanks; speak(t, tpl.voice.pitch, tpl.voice.rate); } }, [spoken, claim, tpl]);

  const finish = (res: { ok: boolean; message?: string; data?: Record<string, unknown> }) => {
    if (res.ok && res.data) { setResult({ receipt: res.data.receipt as Record<string, unknown>, tip: res.data.tip as number, rating: res.data.rating as number }); sfx.ok(); }
  };
  const payCard = async () => {
    setMethod("kart"); setErr(""); setStep("approach"); tone(900, 0.1);
    await new Promise((r) => setTimeout(r, 900));
    setStep("connect"); tone(1100, 0.1);
    await new Promise((r) => setTimeout(r, 1100));
    const res = await act("pay", { id: rec.id, method: "kart" }, { silent: true });
    if (res.ok) { setStep("approved"); finish(res); }
    else { setStep("declined"); setErr(res.message ?? "İşlem başarısız."); sfx.error(); }
  };
  const payCash = async () => {
    setErr("");
    const res = await act("pay", { id: rec.id, method: "nakit", change }, { silent: true });
    if (res.ok) finish(res); else { setErr(res.message ?? "Hata"); sfx.error(); }
  };
  const comment = result ? (result.rating >= 5 ? "Harika bir hizmetti, teşekkürler!" : result.rating >= 4 ? "Memnun kaldım, sağ olun." : result.rating >= 3 ? "İdare eder, biraz daha özenli olabilirdiniz." : "Bu hizmetten memnun kalmadım.") : "";

  if (result) {
    return (
      <Modal title="Ödeme Tamamlandı" subtitle={`Park Yeri ${rec.spaceNo} ve kanca ${rec.spaceNo} artık müsait`} onClose={onClose}>
        <ReceiptPaper r={result.receipt} />
        <div className="mx-auto mt-4 max-w-sm space-y-2 text-sm">
          <div className="rounded-lg bg-slate-800 p-3">💬 <b>{tpl.name}:</b> “{comment}”<div className="mt-1">Memnuniyet: <Stars n={result.rating} /></div><div>{result.tip > 0 ? `Bahşiş bıraktı: ${fmtTL(result.tip)}` : "Bahşiş bırakmadı."}</div></div>
          <div className="flex gap-2"><Btn tone="primary" onClick={() => { setPrinted(true); sfx.print(); }}>{printed ? "🖨 Fiş yazdırıldı" : "🖨 Fiş Yazdır"}</Btn><Btn onClick={onClose}>Kapat</Btn></div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Ödemeyi Tamamla" subtitle={`${tpl.name} • ${VEHICLES[rec.vehicleId].name} • ${rec.plate} • Park Yeri ${rec.spaceNo}`} onClose={step === "approach" || step === "connect" ? undefined : onClose}>
      <div className="mb-3 rounded-xl bg-slate-800 p-3 text-sm">💬 <b>{tpl.name}:</b> “{claim ? tpl.lines.claim : tpl.lines.thanks}”</div>
      {claim && <div className="mb-3 rounded-xl border border-amber-400/40 bg-amber-950/50 p-3 text-sm">⚠ Müşteri hasar iddiası çözülmeden ödeme yapmak istemiyor. <Btn small tone="primary" onClick={onOpenComputer}>Olay Raporlarını Aç</Btn></div>}
      {items.length > 0 && (
        <div className="mb-3 rounded-xl border border-blue-400/40 bg-blue-950/40 p-3 text-sm">
          🎒 Müşterinin eşyası dolapta: {items.map((l) => <span key={l.id} className="mr-2"><b>{l.name}</b> <Btn small tone="primary" onClick={() => act("returnItem", { itemId: l.id })}>Kayıp Eşyayı İade Et</Btn></span>)}
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl bg-slate-800 p-4 font-mono text-sm leading-7">
          <div>Giriş: <b>{fmtClock(rec.entryAt ?? 0)}</b></div>
          <div>Araç isteği: <b>{fmtClock(rec.requestedAt ?? 0)}</b></div>
          <div>Süre: <b>{fmtDuration(mins)}</b></div>
          <div className="text-xs text-slate-400">Süre, aracın istendiği anda biter; getirme gecikmesi ücrete yansımaz.</div>
          <div className="mt-2 text-3xl font-black text-emerald-300">Tutar: {fmtTL(total)}</div>
          <div className="mt-1 text-[11px] text-slate-400">{TARIFF_TEXT.join(" • ")}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-950 p-4">
          <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Ödeme Terminali</div>
          <div className="mb-3 min-h-[84px] rounded-lg bg-[#0a2a1a] p-3 text-center font-mono text-emerald-200">
            {step === "idle" && !method && <div>Ödeme yöntemini seçin</div>}
            {method === "nakit" && <div>NAKİT<br />Müşteri verdi: {fmtTL(given)}<br />Para üstü: {fmtTL(change)}</div>}
            {step === "approach" && <div className="animate-pulse">💳 Kartınızı yaklaştırın…</div>}
            {step === "connect" && <div className="animate-pulse">Bankaya bağlanılıyor…</div>}
            {step === "approved" && <div className="text-xl font-bold text-emerald-300">✔ ONAYLANDI</div>}
            {step === "declined" && <div className="font-bold text-red-300">✕ REDDEDİLDİ<br /><span className="text-sm font-normal">{err}</span></div>}
          </div>
          {method !== "nakit" && (
            <div className="flex gap-2">
              <Btn tone="primary" disabled={!!claim || step === "approach" || step === "connect"} onClick={payCard}>💳 Kart</Btn>
              <Btn disabled={!!claim || step === "approach" || step === "connect"} onClick={() => { setMethod("nakit"); setStep("idle"); setErr(""); }}>💵 Nakit</Btn>
            </div>
          )}
          {method === "nakit" && (
            <div>
              <div className="mb-2 text-sm">Para üstünü hazırlayın (verilen: {fmtTL(given)} − tutar: {fmtTL(total)}):</div>
              <div className="mb-2 flex flex-wrap gap-1.5">{[5, 10, 20, 50, 100].map((n) => <Btn key={n} small onClick={() => { setChange((c) => c + n); sfx.click(); }}>+{n} TL</Btn>)}<Btn small tone="ghost" onClick={() => setChange(0)}>Sıfırla</Btn></div>
              <div className="mb-2 text-sm">Hazırlanan: <b>{fmtTL(change)}</b></div>
              {err && <div className="mb-2 text-sm text-red-300">{err}</div>}
              <div className="flex gap-2"><Btn tone="good" onClick={payCash}>Para Üstünü Ver ve Tahsil Et</Btn><Btn tone="ghost" onClick={() => { setMethod(null); setChange(0); setErr(""); }}>Geri</Btn></div>
              {total === 0 && <div className="mt-1 text-xs text-slate-400">Süre ücretsiz kalış içinde; para üstü 0 TL.</div>}
              {need < 0 && null}
            </div>
          )}
          {method === "kart" && (step === "declined") && (
            <div className="mt-2 flex gap-2"><Btn tone="primary" onClick={payCard}>Tekrar Dene</Btn><Btn onClick={() => { setMethod("nakit"); setStep("idle"); setErr(""); }}>Nakit Öde</Btn></div>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">{settings.subtitles ? "Tüm ödemeler kurgusaldır; gerçek bankacılık sistemine bağlanılmaz." : ""}</p>
    </Modal>
  );
}

// ================= BİLGİLENDİRME =================
export function InformDialog({ rec, act, onClose }: { rec: RecordDTO; act: ActFn; onClose: () => void }) {
  const tpl = TEMPLATES[rec.templateId];
  const [reply, setReply] = useState<string | null>(null);
  return (
    <Modal title={`${tpl.name} bekliyor`} subtitle={`${STATUS_LABEL[rec.status]} • Park Yeri ${rec.spaceNo}`} onClose={onClose}>
      <p className="mb-3 text-sm text-slate-300">Aracını istedi ve bekliyor. Gecikme olacaksa müşteriyi bilgilendirmek memnuniyeti korur. Aracı getirmek için panodan <b>{rec.spaceNo}</b> numaralı anahtarı alın.</p>
      {reply ? <div className="rounded-xl bg-slate-800 p-3 text-sm">💬 <b>{tpl.name}:</b> “{reply}”</div> : (
        <div className="space-y-2">{PLAYER_LINES.informOptions.map((o) => <button key={o} className="block w-full rounded-lg border border-white/10 bg-slate-800 px-3 py-2 text-left text-sm hover:bg-slate-700" onClick={async () => { await act("inform", { id: rec.id }, { silent: true }); setReply(tpl.lines.inform); speak(tpl.lines.inform, tpl.voice.pitch, tpl.voice.rate); }}>💬 {o}</button>)}</div>
      )}
    </Modal>
  );
}

// ================= EŞYA BULUNDU =================
export function ItemDialog({ rec, act, onClose }: { rec: RecordDTO; act: ActFn; onClose: () => void }) {
  return (
    <Modal title="Açıkta bir eşya fark ettiniz" subtitle={`Park Yeri ${rec.spaceNo} • ${rec.plate}`} onClose={onClose}>
      <div className="rounded-xl bg-slate-800 p-4 text-sm">🎒 <b>{rec.itemName}</b> — {rec.itemWhere}.<br />Kapalı bölmelere (torpido, bagaj) bakmadınız; yalnızca açıkta duran eşyayı gördünüz. Müşteriye ait olduğu için kayıt altına alıp dolapta saklamanız gerekir.</div>
      <div className="mt-4 flex gap-2"><Btn tone="primary" onClick={async () => { await act("logItem", { id: rec.id }); onClose(); }}>Kayıt Altına Al ve Dolaba Koy</Btn><Btn tone="ghost" onClick={onClose}>Şimdilik Bırak</Btn></div>
    </Modal>
  );
}

// ================= VARDİYA RAPORU =================
export function ReportDialog({ state, onClose, onNewGame }: { state: GameState; onClose: () => void; onNewGame: () => void }) {
  const r = state.shift.report as Record<string, number | string | boolean> | null;
  const closed = state.records.filter((x) => x.status === "closed");
  const ref = useMemo(() => r, [r]);
  if (!ref) return null;
  const n = (k: string) => Number(ref[k]);
  return (
    <Modal title="Vardiya Sonu Raporu" subtitle={`Performans notu: ${ref.grade}`} onClose={onClose}
      footer={<div className="flex justify-end gap-2"><Btn tone="primary" onClick={onNewGame}>Yeni Vardiya / Yeni Oyun</Btn><Btn onClick={onClose}>Kapat</Btn></div>}>
      <div className="mb-4 flex items-center gap-4"><div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-600 text-5xl font-black text-black">{String(ref.grade)}</div>
        <div><div className="text-lg font-bold">{ref.fired ? "⚠ İtibarınız çok düştü: işten çıkarıldınız." : n("net") > 1300 ? "Harika bir vardiya!" : "Vardiya tamamlandı."}</div><div className="text-sm text-slate-300">Memnuniyet: <Stars n={Math.round(n("stars"))} /> • İtibar: {n("reputation")}/100</div></div></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 text-sm">
        {[["Teslim edilen araç", n("vehicles")], ["Çalışma süresi", fmtDuration(n("worked"))], ["Otopark cirosu", fmtTL(n("revenue"))], ["Bahşiş", fmtTL(n("tips"))],
          ["Maaş", fmtTL(n("salary"))], ["Prim", fmtTL(n("bonus"))], ["Hasar tazminatı", `−${fmtTL(n("compensation"))}`], ["Kesinti / iade", `−${fmtTL(n("penalties"))}`],
          ["Net kazancınız", fmtTL(n("net"))], ["Hasar olayı", n("damageIncidents")], ["Hasar iddiası", n("claims")], ["Şikayet", n("complaints")],
          ["Ort. memnuniyet", `%${n("satisfaction")}`], ["Kayıp eşya", `${n("lostReturned")}/${n("lostTotal")} iade`], ["Teslim edilmeyen araç", n("unfinished")], ["Müşteri", closed.length]].map(([k, v]) => (
          <div key={String(k)} className="rounded-lg bg-slate-800 p-3"><div className="text-xs text-slate-400">{k}</div><div className="text-lg font-bold">{v}</div></div>
        ))}
      </div>
    </Modal>
  );
}

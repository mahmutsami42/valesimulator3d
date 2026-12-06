// Basit WebAudio sentezi ve Türkçe sesli okuma (tarayıcı sesi). Kayıtlı ses dosyası yoktur.
let ctx: AudioContext | null = null;
let enabled = true;
let voiceEnabled = true;
let eng: { osc: OscillatorNode; gain: GainNode; max: number } | null = null;

function ac(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export function setSound(on: boolean, voice: boolean) {
  enabled = on;
  voiceEnabled = voice;
  if (!on) stopEngine();
  if (!voice && typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

export function tone(freq: number, dur = 0.12, type: OscillatorType = "sine", vol = 0.06, slideTo?: number) {
  if (!enabled) return;
  const c = ac();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, c.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
  g.gain.setValueAtTime(vol, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(c.currentTime + dur + 0.02);
}
export const sfx = {
  click: () => tone(660, 0.05, "square", 0.03),
  ok: () => { tone(660, 0.09, "sine", 0.06); setTimeout(() => tone(880, 0.12, "sine", 0.06), 90); },
  error: () => tone(180, 0.25, "sawtooth", 0.05, 110),
  thump: () => tone(90, 0.25, "sine", 0.18, 40),
  key: () => { tone(1800, 0.05, "triangle", 0.04); setTimeout(() => tone(2400, 0.06, "triangle", 0.03), 50); },
  bell: () => { tone(1040, 0.3, "sine", 0.05); setTimeout(() => tone(1560, 0.35, "sine", 0.04), 120); },
  print: () => { for (let i = 0; i < 6; i++) setTimeout(() => tone(300 + (i % 2) * 40, 0.06, "square", 0.025), i * 70); },
  beep: () => tone(1400, 0.08, "square", 0.04),
};

export function startEngine(base: number, type: OscillatorType, gainMax: number) {
  if (!enabled) return;
  const c = ac();
  if (!c || eng) return;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = base;
  gain.gain.value = 0;
  osc.connect(gain).connect(c.destination);
  osc.start();
  eng = { osc, gain, max: gainMax };
}
export function updateEngine(freq: number, load: number) {
  if (!eng || !ctx) return;
  eng.osc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.05);
  eng.gain.gain.setTargetAtTime(eng.max * (0.35 + load * 0.65), ctx.currentTime, 0.08);
}
export function stopEngine() {
  if (!eng) return;
  try { eng.osc.stop(); } catch { /* yok say */ }
  eng.osc.disconnect();
  eng.gain.disconnect();
  eng = null;
}

export function speak(text: string, pitch = 1, rate = 1) {
  if (!voiceEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "tr-TR";
  const v = synth.getVoices().find((x) => x.lang.toLowerCase().startsWith("tr"));
  if (v) u.voice = v;
  u.pitch = pitch;
  u.rate = rate;
  synth.speak(u);
}
export function stopSpeak() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

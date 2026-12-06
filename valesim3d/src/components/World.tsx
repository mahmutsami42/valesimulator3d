"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  BAY_L,
  BAY_W,
  DROP_PADS,
  HAND_PADS,
  PERSONAL_SPEC,
  SPACES,
  STATUS_LABEL,
  VEHICLES,
  WAIT_SPOTS,
  type VehicleSpec,
} from "@/game/data";
import { TEMPLATES, type Look } from "@/game/customers";
import type { RecordDTO, Settings } from "@/game/types";
import { sfx, startEngine, stopEngine, updateEngine } from "@/game/audio";

export type Telemetry = {
  driving: boolean;
  speed: number;
  gear: string;
  view: "fp" | "tp";
  recordId: number | null;
  personal: boolean;
  handbrake: boolean;
  sensorF: number | null;
  sensorR: number | null;
  adjChanged: boolean;
  lights: boolean;
  carName: string;
};
export type WorldCallbacks = {
  onPrompt: (t: string | null) => void;
  onInteract: (t: { kind: "computer" | "keywall" | "cabinet" | "npc"; id?: number }) => void;
  onTelemetry: (t: Telemetry) => void;
  onToast: (msg: string, kind: "info" | "ok" | "warn" | "error") => void;
  tryPark: (id: number, quality: number) => Promise<boolean>;
  tryDeliver: (id: number) => Promise<{ ok: boolean; slot?: number }>;
  onCollision: (p: { id: number; zone: string; speed: number; x: number; z: number; otherId?: number; otherZone?: string }) => void;
};
export type WorldProps = {
  records: RecordDTO[];
  clock: number;
  weather: string;
  heldKey: number | null;
  blocked: boolean;
  settings: Settings;
  cb: WorldCallbacks;
};

type Box = { x0: number; x1: number; z0: number; z1: number };
type Parts = {
  chassis: THREE.Group;
  interior: THREE.Group;
  spins: THREE.Object3D[];
  pivots: THREE.Object3D[];
  wheelSpin: THREE.Object3D;
  hl: THREE.MeshStandardMaterial;
  tl: THREE.MeshStandardMaterial;
  wipers: THREE.Object3D[];
  gauge: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  eye: { x: number; y: number; z: number };
  decals: THREE.Group;
};
type CarObj = {
  key: number; // kayıt no, -1 kişisel, <-1 trafik
  rec: RecordDTO | null;
  spec: VehicleSpec;
  group: THREE.Group;
  parts: Parts;
  x: number; z: number; h: number; v: number; steer: number; acc: number;
  adj: { l: number; r: number; i: number; s: number };
  lastStatus: string;
  decalSig: string;
  traffic?: { axis: "x" | "z"; dir: number; speed: number; lim: number };
};
type NpcObj = {
  group: THREE.Group;
  armL: THREE.Object3D; armR: THREE.Object3D; legL: THREE.Object3D; legR: THREE.Object3D;
  x: number; z: number; tx: number; tz: number; seed: number; idle: Look["idle"]; walking: boolean; rid: number; status: string;
};

const SKIN = "#d0a07c";
const mat = (c: number | string, rough = 0.85, metal = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, canvas, ctx, redraw: (fn: (c: CanvasRenderingContext2D, w: number, h: number) => void) => { fn(ctx, w, h); tex.needsUpdate = true; } };
}

function pushCircleBox(cx: number, cz: number, r: number, b: Box) {
  const px = Math.max(b.x0, Math.min(cx, b.x1));
  const pz = Math.max(b.z0, Math.min(cz, b.z1));
  const dx = cx - px, dz = cz - pz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 < 1e-8) {
    const l = cx - b.x0, rr = b.x1 - cx, t = cz - b.z0, bt = b.z1 - cz;
    const m = Math.min(l, rr, t, bt);
    if (m === l) return { nx: -1, nz: 0, depth: l + r };
    if (m === rr) return { nx: 1, nz: 0, depth: rr + r };
    if (m === t) return { nx: 0, nz: -1, depth: t + r };
    return { nx: 0, nz: 1, depth: bt + r };
  }
  const d = Math.sqrt(d2);
  return { nx: dx / d, nz: dz / d, depth: r - d };
}

function circlesOf(c: CarObj) {
  const off = c.spec.L * 0.31;
  const r = Math.max(0.7, c.spec.W * 0.49);
  const s = Math.sin(c.h), co = Math.cos(c.h);
  return [-off, 0, off].map((o) => ({ x: c.x + s * o, z: c.z + co * o, r }));
}

function zoneOf(c: CarObj, px: number, pz: number) {
  const dx = px - c.x, dz = pz - c.z;
  const lx = dx * Math.cos(c.h) - dz * Math.sin(c.h);
  const lz = dx * Math.sin(c.h) + dz * Math.cos(c.h);
  const L = c.spec.L, W = c.spec.W;
  const left = lx > 0;
  if (lz > L * 0.3) return Math.abs(lx) < W * 0.22 ? "on_tampon" : left ? "sol_on" : "sag_on";
  if (lz < -L * 0.3) return Math.abs(lx) < W * 0.22 ? "arka_tampon" : left ? "sol_arka" : "sag_arka";
  if (lz >= 0) return left ? "sol_on" : "sag_on";
  return left ? "sol_arka" : "sag_arka";
}

const plateCache = new Map<string, THREE.CanvasTexture>();
function plateTex(plate: string) {
  let t = plateCache.get(plate);
  if (!t) {
    t = canvasTex(128, 32, (c, w, h) => {
      c.fillStyle = "#f4f4f0"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#1f4fa8"; c.fillRect(0, 0, 14, h);
      c.fillStyle = "#fff"; c.font = "bold 10px sans-serif"; c.textAlign = "center"; c.fillText("TR", 7, 26);
      c.fillStyle = "#111"; c.font = "bold 22px sans-serif"; c.textBaseline = "middle"; c.fillText(plate, 72, 17);
    }).tex;
    plateCache.set(plate, t);
  }
  return t;
}

function zonePose(z: string, s: VehicleSpec): { p: [number, number, number]; size: [number, number, number] } | null {
  const yb = 0.28 + (s.H - 0.28) * 0.28;
  const top = 0.28 + (s.H - 0.28) * 0.5 + 0.01;
  const W = s.W, L = s.L;
  switch (z) {
    case "on_tampon": return { p: [0, yb, L / 2 + 0.012], size: [0.5, 0.14, 0.02] };
    case "kaput": return { p: [0, top, L * 0.28], size: [0.5, 0.02, 0.4] };
    case "sol_on": return { p: [W / 2 + 0.012, yb + 0.1, L * 0.2], size: [0.02, 0.12, 0.5] };
    case "sol_arka": return { p: [W / 2 + 0.012, yb + 0.1, -L * 0.15], size: [0.02, 0.12, 0.5] };
    case "sag_on": return { p: [-W / 2 - 0.012, yb + 0.1, L * 0.2], size: [0.02, 0.12, 0.5] };
    case "sag_arka": return { p: [-W / 2 - 0.012, yb + 0.1, -L * 0.15], size: [0.02, 0.12, 0.5] };
    case "bagaj": return { p: [0, top, -L * 0.3], size: [0.5, 0.02, 0.3] };
    case "arka_tampon": return { p: [0, yb, -L / 2 - 0.012], size: [0.5, 0.14, 0.02] };
  }
  return null;
}

function buildCar(spec: VehicleSpec, colorHex: string, plate: string): { group: THREE.Group; parts: Parts } {
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  const interior = new THREE.Group();
  g.add(chassis);
  chassis.add(interior);
  const paint = new THREE.MeshPhysicalMaterial({ color: colorHex, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0d1822, metalness: 0.8, roughness: 0.05, transparent: true, opacity: 0.72 });
  const black = mat(0x111111, 0.8);
  const { L, W, H } = spec;
  const clr = 0.28;
  let bodyH = (H - clr) * 0.5;
  let cabLen = L * 0.5, cabZ = -L * 0.06;
  switch (spec.shape) {
    case "super": cabLen = L * 0.42; cabZ = -L * 0.02; bodyH = (H - clr) * 0.55; break;
    case "suv": cabLen = L * 0.62; cabZ = -L * 0.1; bodyH = (H - clr) * 0.55; break;
    case "van": cabLen = L * 0.8; cabZ = -L * 0.02; bodyH = (H - clr) * 0.42; break;
    case "hatch": cabLen = L * 0.56; cabZ = -L * 0.1; break;
    case "classic": cabLen = L * 0.5; cabZ = -L * 0.08; break;
    case "ev": cabLen = L * 0.55; cabZ = -L * 0.07; break;
    default: cabLen = L * 0.46; cabZ = -L * 0.08;
  }
  const cabH = H - clr - bodyH;
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, bodyH, L), paint);
  body.position.y = clr + bodyH / 2;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, cabH, cabLen), glass);
  cabin.position.set(0, clr + bodyH + cabH / 2, cabZ);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, 0.05, cabLen), paint);
  roof.position.set(0, H - 0.02, cabZ);
  [body, cabin, roof].forEach((m) => { m.castShadow = true; chassis.add(m); });
  const addB = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = chassis) => {
    const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    me.position.set(x, y, z);
    parent.add(me);
    return me;
  };
  if (spec.shape === "super") {
    addB(W * 0.9, 0.05, 0.35, paint, 0, H + 0.1, -L / 2 + 0.2);
    addB(0.05, 0.2, 0.05, black, W * 0.3, H, -L / 2 + 0.25);
    addB(0.05, 0.2, 0.05, black, -W * 0.3, H, -L / 2 + 0.25);
  }
  if (spec.shape === "suv") addB(W * 0.8, 0.05, cabLen * 0.8, black, 0, H + 0.04, cabZ);
  if (spec.shape === "classic") {
    addB(W + 0.06, 0.1, 0.12, mat(0xcccccc, 0.3, 0.9), 0, clr + 0.15, L / 2 + 0.03);
    addB(W + 0.06, 0.1, 0.12, mat(0xcccccc, 0.3, 0.9), 0, clr + 0.15, -L / 2 - 0.03);
  }
  const hl = new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffffcc, emissiveIntensity: 0.3 });
  const tl = new THREE.MeshStandardMaterial({ color: 0x770000, emissive: 0xff0000, emissiveIntensity: 0.2 });
  const ly = clr + bodyH * 0.65;
  addB(0.34, 0.12, 0.05, hl, W * 0.32, ly, L / 2 + 0.01);
  addB(0.34, 0.12, 0.05, hl, -W * 0.32, ly, L / 2 + 0.01);
  addB(0.34, 0.1, 0.05, tl, W * 0.32, ly, -L / 2 - 0.01);
  addB(0.34, 0.1, 0.05, tl, -W * 0.32, ly, -L / 2 - 0.01);
  const pm = new THREE.MeshBasicMaterial({ map: plateTex(plate) });
  const pf = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.1), pm);
  pf.position.set(0, clr + 0.12, L / 2 + 0.02);
  chassis.add(pf);
  const pr = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.1), pm);
  pr.position.set(0, clr + 0.15, -L / 2 - 0.02);
  pr.rotation.y = Math.PI;
  chassis.add(pr);
  // Tekerlekler
  const wr = spec.shape === "van" || spec.shape === "suv" ? 0.37 : spec.shape === "super" ? 0.35 : 0.32;
  const tireGeo = new THREE.CylinderGeometry(wr, wr, 0.24, 18); tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wr * 0.6, wr * 0.6, 0.26, 12); rimGeo.rotateZ(Math.PI / 2);
  const spins: THREE.Object3D[] = [];
  const pivots: THREE.Object3D[] = [];
  const rimMat = mat(0xb8bcc2, 0.3, 0.9);
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const piv = new THREE.Group();
      piv.position.set(sx * (W / 2 - 0.08), wr, sz * spec.wheelbase / 2);
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, black); tire.castShadow = true;
      spin.add(tire, new THREE.Mesh(rimGeo, rimMat));
      piv.add(spin);
      g.add(piv);
      spins.push(spin);
      if (sz > 0) pivots.push(piv);
    }
  }
  // Dış aynalar
  const eyeZ = cabZ + cabLen / 2 - 0.95;
  const eyeY = clr + bodyH + cabH * 0.45;
  addB(0.08, 0.1, 0.18, paint, W / 2 + 0.08, clr + bodyH + 0.04, eyeZ + 0.5);
  addB(0.08, 0.1, 0.18, paint, -W / 2 - 0.08, clr + bodyH + 0.04, eyeZ + 0.5);
  // İç mekân
  const dashM = mat(spec.dash, 0.9);
  addB(W * 0.86, 0.22, 0.45, dashM, 0, eyeY - 0.38, eyeZ + 0.72, interior);
  addB(0.1, 0.12, 0.35, dashM, 0, eyeY - 0.6, eyeZ + 0.3, interior);
  const seatM = mat(0x2a2a2e, 1);
  for (const sx of [1, -1]) {
    addB(0.5, 0.12, 0.5, seatM, sx * W * 0.25, eyeY - 0.58, eyeZ - 0.2, interior);
    addB(0.5, 0.6, 0.1, seatM, sx * W * 0.25, eyeY - 0.28, eyeZ - 0.48, interior);
  }
  const gaugeC = canvasTex(128, 48, () => undefined);
  const gauge = { ctx: gaugeC.ctx, tex: gaugeC.tex };
  const gm = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.11), new THREE.MeshBasicMaterial({ map: gaugeC.tex }));
  gm.position.set(W * 0.25, eyeY - 0.19, eyeZ + 0.62);
  gm.rotation.y = Math.PI;
  gm.rotation.x = -0.35;
  interior.add(gm);
  const tilt = new THREE.Group();
  tilt.position.set(W * 0.25, eyeY - 0.28, eyeZ + 0.5);
  tilt.rotation.x = -0.5;
  const wheelSpin = new THREE.Group();
  wheelSpin.add(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 8, 20), black));
  wheelSpin.add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.03), black));
  const skin = mat(SKIN, 0.7);
  for (const a of [Math.PI / 2 + 0.5, -Math.PI / 2 - 0.5]) {
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.09), skin);
    hand.position.set(Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0);
    wheelSpin.add(hand);
  }
  tilt.add(wheelSpin);
  interior.add(tilt);
  // Silecekler
  const wipers: THREE.Object3D[] = [];
  for (const sx of [0.3, -0.2]) {
    const p = new THREE.Group();
    p.position.set(sx * W, clr + bodyH + 0.03, eyeZ + 1.02);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.012, 0.02), black);
    blade.position.x = 0.25;
    p.add(blade);
    chassis.add(p);
    wipers.push(p);
  }
  const decals = new THREE.Group();
  chassis.add(decals);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
  return { group: g, parts: { chassis, interior, spins, pivots, wheelSpin, hl, tl, wipers, gauge, eye: { x: W * 0.25, y: eyeY, z: eyeZ }, decals } };
}

function buildHuman(look: Look, seed: number) {
  const g = new THREE.Group();
  const b = look.build;
  const shirt = mat(look.shirt, 0.9), pants = mat(look.pants, 0.9), skin = mat(look.skin, 0.6), hair = mat(look.hair, 0.9);
  const legL = new THREE.Group(), legR = new THREE.Group();
  for (const [leg, sx] of [[legL, 0.1], [legR, -0.1]] as const) {
    leg.position.set(sx * b, 0.78, 0);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.075 * b, 0.065 * b, 0.78, 8), pants);
    m.position.y = -0.39; m.castShadow = true;
    leg.add(m);
    g.add(leg);
  }
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * b, 0.17 * b, 0.62, 10), shirt);
  torso.position.y = 1.08; torso.castShadow = true;
  g.add(torso);
  const armL = new THREE.Group(), armR = new THREE.Group();
  for (const [arm, sx] of [[armL, 0.27], [armR, -0.27]] as const) {
    arm.position.set(sx * b, 1.35, 0);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 0.6, 8), shirt);
    m.position.y = -0.28;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skin);
    hand.position.y = -0.6;
    arm.add(m, hand);
    g.add(arm);
  }
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12), skin);
  head.position.y = 1.5; head.scale.y = 1.12; head.castShadow = true;
  g.add(head);
  const eyeM = mat(0x111111, 0.4);
  for (const sx of [0.045, -0.045]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), eyeM);
    e.position.set(sx, 1.52, 0.105);
    g.add(e);
  }
  const addH = (geo: THREE.BufferGeometry, x: number, y: number, z: number, m = hair) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); g.add(me); return me; };
  switch (look.hairStyle) {
    case "short": addH(new THREE.SphereGeometry(0.128, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 1.52, -0.01); break;
    case "long": addH(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 1.52, -0.01); addH(new THREE.BoxGeometry(0.26, 0.36, 0.08), 0, 1.38, -0.1); break;
    case "bun": addH(new THREE.SphereGeometry(0.128, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 1.52, -0.01); addH(new THREE.SphereGeometry(0.06, 8, 8), 0, 1.65, -0.08); break;
    case "cap": addH(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 12), 0, 1.6, 0, mat(0x222222)); addH(new THREE.BoxGeometry(0.16, 0.015, 0.12), 0, 1.57, 0.14, mat(0x222222)); break;
    case "spiky": for (let i = 0; i < 5; i++) addH(new THREE.ConeGeometry(0.03, 0.09, 5), (i - 2) * 0.05, 1.63, 0); break;
    default: break;
  }
  if (look.beard) addH(new THREE.SphereGeometry(0.075, 8, 6), 0, 1.44, 0.06, hair);
  g.scale.set(1, look.height, 1);
  return { group: g, armL, armR, legL, legR, seed, idle: look.idle };
}

export default function World(props: WorldProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const mirRefs = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)];
  const propsRef = useRef(props);
  propsRef.current = props;
  const syncRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const mount = mountRef.current!;
    let W = mount.clientWidth || 800, H = mount.clientHeight || 600;
    const PR = Math.min(window.devicePixelRatio || 1, 1.5);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(PR);
    renderer.setSize(W, H);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    mount.appendChild(renderer.domElement);
    const canvas = renderer.domElement;
    canvas.style.outline = "none";
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(72, W / H, 0.1, 400);
    camera.rotation.order = "YXZ";
    const mirrorCam = new THREE.PerspectiveCamera(45, 2, 0.3, 120);
    mirrorCam.rotation.order = "YXZ";
    const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x606060, 0.9);
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 32, bottom: -32, near: 1, far: 160 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    scene.add(hemi, sun, sun.target);
    const headSpot = new THREE.SpotLight(0xfff2cc, 0, 40, 0.6, 0.5, 1.2);
    scene.add(headSpot, headSpot.target);

    const walls: Box[] = [];
    const winMats: THREE.MeshStandardMaterial[] = [];
    const signMats: THREE.MeshStandardMaterial[] = [];
    const lampMats: THREE.MeshStandardMaterial[] = [];
    const lampLights: THREE.PointLight[] = [];
    const wetMats: THREE.MeshStandardMaterial[] = [];

    const addBox = (x: number, z: number, w: number, d: number, h: number, color: number | THREE.Material, collide = true, y0 = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === "number" ? mat(color) : color);
      m.position.set(x, y0 + h / 2, z);
      m.castShadow = true; m.receiveShadow = true;
      scene.add(m);
      if (collide) walls.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
      return m;
    };
    const plane = (x: number, z: number, w: number, d: number, color: number | THREE.Material, y = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), typeof color === "number" ? mat(color, 0.95) : color);
      m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    const signMesh = (text: string, w: number, h: number, bg: string, fg: string, px = 64, glow = 0.2) => {
      const { tex } = canvasTex(512, Math.round((512 * h) / w), (c, cw, ch) => {
        c.fillStyle = bg; c.fillRect(0, 0, cw, ch);
        c.strokeStyle = fg; c.lineWidth = 6; c.strokeRect(6, 6, cw - 12, ch - 12);
        c.fillStyle = fg; c.font = `bold ${px}px "Segoe UI", Arial, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText(text, cw / 2, ch / 2 + 2);
      });
      const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.6 });
      signMats.push(m);
      return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    };
    const place = (m: THREE.Object3D, x: number, y: number, z: number, ry = 0) => { m.position.set(x, y, z); m.rotation.y = ry; scene.add(m); return m; };

    // ---- zemin ve yollar ----
    const groundMat = mat(0x8b8d92, 0.95);
    plane(0, 0, 400, 400, groundMat, -0.03);
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x35373c, roughness: 0.92 });
    wetMats.push(asphalt);
    plane(1, 0, 50, 30, asphalt, 0.0);
    const road = new THREE.MeshStandardMaterial({ color: 0x2b2c30, roughness: 0.92 });
    wetMats.push(road);
    plane(-31.5, 0, 9, 200, road, 0.005);
    plane(0, 22.5, 200, 9, road, 0.005);
    const paintM = mat(0xeeeeee, 0.7);
    for (let i = -95; i < 95; i += 6) { plane(-31.5, i, 0.2, 3, 0xe5c34a, 0.012); plane(i, 22.5, 3, 0.2, 0xe5c34a, 0.012); }
    plane(-31.5, 22.5, 9, 9, road, 0.008);
    plane(-25.5, 0, 3, 200, 0xa7a9ae, 0.004);
    plane(-37.5, 0, 3, 200, 0xa7a9ae, 0.004);
    plane(0, 28.5, 200, 3, 0xa7a9ae, 0.004);
    plane(0, -17, 200, 4, 0xa7a9ae, 0.004);
    // yaya geçidi
    for (let i = -4; i <= 4; i++) plane(-31.5 + i * 0.9, 14, 0.5, 3, 0xffffff, 0.013);
    // yol işaretleri
    const hiz = signMesh("YAVAŞ", 3, 1, "#2b2c30", "#fff", 90, 0);
    hiz.rotation.x = -Math.PI / 2; hiz.position.set(-20.5, 0.014, 0); hiz.rotation.z = Math.PI / 2; scene.add(hiz);

    // ---- park yeri çizgileri, numaralar, tabelalar ----
    const bayCanvases = new Map<number, { redraw: ReturnType<typeof canvasTex>["redraw"]; sig: string }>();
    const drawBay = (no: number, state: string, plate: string) => (c: CanvasRenderingContext2D, w: number, h: number) => {
      const free = state === "free";
      c.fillStyle = free ? "#0d4d2b" : state === "requested" || state === "retrieving" || state === "ready" ? "#6b4a00" : "#5a1414";
      c.fillRect(0, 0, w, h);
      c.strokeStyle = "#fff"; c.lineWidth = 6;
      if (free) c.setLineDash([16, 10]);
      c.strokeRect(5, 5, w - 10, h - 10);
      c.setLineDash([]);
      c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle";
      c.font = "bold 110px Arial, sans-serif"; c.fillText(String(no), w / 2, h * 0.38);
      c.font = "bold 30px Arial, sans-serif";
      c.fillText((free ? "○ " : "● ") + (STATUS_LABEL[state] ?? "").toUpperCase(), w / 2, h * 0.72);
      c.font = "22px Arial, sans-serif"; c.fillText(plate || "", w / 2, h * 0.9);
    };
    for (const s of SPACES) {
      const lineM = paintM;
      const front = s.row === "A" ? s.z + BAY_L / 2 : s.z - BAY_L / 2;
      const back = s.row === "A" ? s.z - BAY_L / 2 : s.z + BAY_L / 2;
      for (const sx of [-1, 1]) {
        const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.12, BAY_L), lineM);
        ln.rotation.x = -Math.PI / 2; ln.position.set(s.x + sx * (BAY_W / 2), 0.014, s.z); scene.add(ln);
      }
      const bk = new THREE.Mesh(new THREE.PlaneGeometry(BAY_W, 0.12), lineM);
      bk.rotation.x = -Math.PI / 2; bk.position.set(s.x, 0.014, back); scene.add(bk);
      // yerdeki büyük numara (şeritten okunur)
      const grp = new THREE.Group();
      const { tex } = canvasTex(128, 128, (c, w, h) => { c.fillStyle = "#fff"; c.font = "bold 100px Arial"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(s.no), w / 2, h / 2); });
      const nm = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.9 }));
      nm.rotation.x = -Math.PI / 2;
      grp.add(nm);
      grp.position.set(s.x, 0.016, front + (s.row === "A" ? -1.1 : 1.1));
      if (s.row === "B") grp.rotation.y = Math.PI;
      scene.add(grp);
      // dikilen tabela
      const cv = canvasTex(256, 200, drawBay(s.no, "free", ""));
      const sm = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.02), new THREE.MeshStandardMaterial({ map: cv.tex, emissive: 0xffffff, emissiveMap: cv.tex, emissiveIntensity: 0.25 }));
      sm.position.set(s.x, 1.9, back + (s.row === "A" ? 0.15 : -0.15));
      if (s.row === "B") sm.rotation.y = Math.PI;
      scene.add(sm);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), mat(0x444444));
      pole.position.set(s.x, 1.2, back + (s.row === "A" ? 0.3 : -0.3));
      scene.add(pole);
      bayCanvases.set(s.no, { redraw: cv.redraw, sig: "free|" });
    }
    // teslim alma / teslim et zeminleri
    const pad = (p: { x: number; z: number }, text: string, color: string) => {
      const { tex } = canvasTex(256, 128, (c, w, h) => { c.fillStyle = color; c.globalAlpha = 0.55; c.fillRect(0, 0, w, h); c.globalAlpha = 1; c.strokeStyle = "#fff"; c.lineWidth = 6; c.strokeRect(4, 4, w - 8, h - 8); c.fillStyle = "#fff"; c.font = "bold 34px Arial"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, w / 2, h / 2); });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(BAY_L, 2.9), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI / 2; m.position.set(p.x, 0.018, p.z);
      scene.add(m);
    };
    DROP_PADS.forEach((p, i) => pad(p, `TESLİM ALMA ${i + 1}`, "#1c5fbd"));
    HAND_PADS.forEach((p, i) => pad(p, `TESLİM ET ${i + 1}`, "#12803c"));

    // ---- çit ----
    const fence = (x0: number, z0: number, x1: number, z1: number) => {
      const w = Math.abs(x1 - x0) || 0.25, d = Math.abs(z1 - z0) || 0.25;
      addBox((x0 + x1) / 2, (z0 + z1) / 2, w, d, 1.1, 0x5e6269);
    };
    fence(-24, -15, 13, -15); fence(18, -15, 26, -15);
    fence(-24, 15, 26, 15); fence(26, -15, 26, 15);
    fence(-24, -15, -24, -5); fence(-24, 5, -24, 15);
    const gs = signMesh("GİRİŞ / ÇIKIŞ", 3.4, 0.8, "#0b4ea2", "#fff", 56);
    place(gs, -24.2, 3.3, 0, -Math.PI / 2);
    const gs2 = signMesh("GİRİŞ / ÇIKIŞ", 3.4, 0.8, "#0b4ea2", "#fff", 56);
    place(gs2, -23.8, 3.3, 0, Math.PI / 2);
    addBox(-24, -5.3, 0.3, 0.3, 3.6, 0x777777); addBox(-24, 5.3, 0.3, 0.3, 3.6, 0x777777);
    addBox(-24, 0, 0.25, 10.6, 0.5, 0x222222, false, 3.55);
    const ys = signMesh("YAYA GİRİŞİ", 3, 0.7, "#1a6b3a", "#fff", 50);
    place(ys, 15.5, 2.6, -15.2, 0);
    const pk = signMesh("P  VALE OTOPARK", 4, 1, "#0b4ea2", "#fff", 60);
    place(pk, -23, 5.2, -6.5, -Math.PI / 2);

    // ---- vale kabini ----
    plane(21.25, 0, 5.5, 6, 0x9a9690, 0.02);
    const wallC = 0xe6e1d5;
    addBox(24.1, 0, 0.2, 6.4, 3, wallC);
    addBox(21.25, -3.1, 5.6, 0.2, 3, wallC);
    addBox(21.25, 3.1, 5.6, 0.2, 3, wallC);
    addBox(21.25, 0, 6.2, 6.6, 0.2, 0xb71c1c, false, 3);
    const valeS = signMesh("VALE", 3.4, 0.9, "#b71c1c", "#fff", 90, 0.5);
    place(valeS, 18.12, 3.55, 0, -Math.PI / 2);
    // masa + bilgisayar
    addBox(21, -2.4, 2.6, 0.9, 0.8, 0x6b4a2f);
    addBox(21, -2.62, 0.78, 0.5, 0.03, 0x111111, false, 0.95).rotation.x = -0.1;
    const screen = canvasTex(256, 160, () => undefined);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.44), new THREE.MeshBasicMaterial({ map: screen.tex }));
    scr.position.set(21, 1.22, -2.585); scr.rotation.x = -0.1; scene.add(scr);
    addBox(22.1, -2.3, 0.3, 0.25, 0.18, 0xdddddd, false, 0.8);
    // ödeme terminali masası
    addBox(19.5, 2.4, 1.2, 0.6, 0.9, 0x5a4a3a);
    addBox(19.5, 2.4, 0.2, 0.12, 0.3, 0x111111, false, 0.9).rotation.x = -0.4;
    // kayıp eşya dolabı
    addBox(21.8, 2.62, 1.8, 0.5, 2.0, 0x4f6f8f);
    const cabS = signMesh("KAYIP EŞYA DOLABI", 1.7, 0.4, "#2b4560", "#fff", 40);
    place(cabS, 21.8, 1.75, 2.36, Math.PI);
    const board = signMesh("VARDİYA PANOSU", 1.6, 0.8, "#29503a", "#fff", 44);
    place(board, 22.7, 1.8, -2.97, 0);
    // anahtar panosu
    const keywall = canvasTex(768, 512, () => undefined);
    const kw = new THREE.Mesh(new THREE.PlaneGeometry(3, 2), new THREE.MeshStandardMaterial({ map: keywall.tex, emissive: 0xffffff, emissiveMap: keywall.tex, emissiveIntensity: 0.12 }));
    place(kw, 23.95, 1.6, 0, -Math.PI / 2);
    const boothLight = new THREE.PointLight(0xfff1d6, 18, 12, 1.4);
    boothLight.position.set(21, 2.6, 0);
    scene.add(boothLight);
    // sokak lambaları
    const lamp = (x: number, z: number, light: boolean) => {
      addBox(x, z, 0.12, 0.12, 5.2, 0x3a3d42);
      const lm = new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffe9a8, emissiveIntensity: 0 });
      lampMats.push(lm);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.3), lm);
      head.position.set(x, 5.2, z); scene.add(head);
      if (light) {
        const pl = new THREE.PointLight(0xffd9a0, 0, 26, 1.6);
        pl.position.set(x, 5, z); scene.add(pl); lampLights.push(pl);
      }
    };
    [-18, 0, 18].forEach((x) => { lamp(x, -14.5, true); lamp(x, 14.5, true); });
    [-60, -40, -20, 0, 20, 40].forEach((z) => lamp(-26, z, false));
    [-50, -30, 10, 30, 50].forEach((x) => lamp(x, 29, false));

    // ---- şehir binaları ----
    const winMat = (wall: string, w: number, h: number) => {
      const d = canvasTex(64, 64, (c) => { c.fillStyle = wall; c.fillRect(0, 0, 64, 64); c.fillStyle = "#1d2a3a"; c.fillRect(12, 14, 40, 30); c.fillStyle = "rgba(255,255,255,.18)"; c.fillRect(12, 14, 40, 8); });
      const e = canvasTex(64, 64, (c) => { c.fillStyle = "#000"; c.fillRect(0, 0, 64, 64); c.fillStyle = "#ffd98a"; c.fillRect(12, 14, 40, 30); });
      for (const t of [d.tex, e.tex]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(Math.max(1, Math.round(w / 4)), Math.max(1, Math.round(h / 3.5))); }
      const m = new THREE.MeshStandardMaterial({ map: d.tex, emissiveMap: e.tex, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.8 });
      winMats.push(m);
      return m;
    };
    const building = (x: number, z: number, w: number, d: number, h: number, wall: string, text: string, face: "s" | "n" | "e" | "w", bg = "#7a1f2b") => {
      addBox(x, z, w, d, h, winMat(wall, Math.max(w, d), h));
      const sw = Math.min(Math.max(w, d) - 1.5, 10);
      const s = signMesh(text, sw, 1.5, bg, "#fff", 62);
      if (face === "s") place(s, x, 4.3, z + d / 2 + 0.06, 0);
      if (face === "n") place(s, x, 4.3, z - d / 2 - 0.06, Math.PI);
      if (face === "e") place(s, x + w / 2 + 0.06, 4.3, z, Math.PI / 2);
      if (face === "w") place(s, x - w / 2 - 0.06, 4.3, z, -Math.PI / 2);
    };
    building(-6, -27, 20, 14, 24, "#a9937a", "ÇINAR OTEL", "s", "#4a3320");
    building(-22, -26, 10, 12, 12, "#7d8691", "HAMAMÖNÜ LOKANTASI", "s", "#6a2a1a");
    building(10, -26, 12, 12, 9, "#8f7f74", "KORDON KAFE", "s", "#2a5a4a");
    building(23, -26, 10, 12, 8, "#b4b0a6", "NÖBETÇİ ECZANE", "s", "#1d7a3c");
    building(-46, -14, 14, 26, 14, "#6e7f8f", "KONSER SALONU", "e", "#3a1d6e");
    building(-46, 18, 14, 16, 10, "#9a7b66", "MODA GİYİM", "e", "#7a1f4b");
    building(40, 0, 16, 36, 18, "#8d8f96", "ALIŞVERİŞ MERKEZİ", "w", "#1d3f7a");
    building(22, 36, 12, 12, 6, "#5f7d95", "OTO YIKAMA", "n", "#0b5a8a");
    building(8, 36, 12, 12, 6, "#7a6a5a", "OTO TAMİR & LASTİK", "n", "#5a3a1a");
    building(-30, 40, 14, 14, 22, "#b1a79a", "YILDIZ APARTMANI", "n", "#444");
    addBox(-8, 36, 16, 8, 0.4, 0xe6e6e6, false, 5);
    for (const px of [-14, -2]) for (const pz of [33, 39]) addBox(px, pz, 0.4, 0.4, 5, 0xbbbbbb);
    addBox(-11, 36, 0.8, 1.2, 1.4, 0xc62828); addBox(-5, 36, 0.8, 1.2, 1.4, 0xc62828);
    const gsS = signMesh("AKARYAKIT", 5, 1, "#c62828", "#fff", 64);
    place(gsS, -8, 5.7, 31.9, 0);
    // otobüs durağı
    addBox(-25.5, 12, 0.1, 3, 2.4, 0x8fb4c8, false);
    addBox(-25.5, 12, 1.6, 3.2, 0.12, 0x333333, false, 2.4);
    const dur = signMesh("DURAK", 1.2, 0.5, "#0b4ea2", "#fff", 50);
    place(dur, -25.4, 2.9, 10.2, 0);

    // ---- trafik ve yayalar ----
    const cars = new Map<number, CarObj>();
    const mkCar = (key: number, spec: VehicleSpec, color: string, plate: string, rec: RecordDTO | null): CarObj => {
      const { group, parts } = buildCar(spec, color, plate);
      scene.add(group);
      return { key, rec, spec, group, parts, x: 0, z: 0, h: 0, v: 0, steer: 0, acc: 0, adj: { l: 0, r: 0, i: 0, s: 0 }, lastStatus: "", decalSig: "" };
    };
    const traffic: CarObj[] = [];
    const specs = Object.values(VEHICLES);
    const tcfg: { axis: "x" | "z"; lane: number; dir: number; speed: number; start: number }[] = [
      { axis: "z", lane: -33.4, dir: 1, speed: 8, start: -60 },
      { axis: "z", lane: -29.6, dir: -1, speed: 9, start: 50 },
      { axis: "x", lane: 20.4, dir: 1, speed: 7, start: -50 },
      { axis: "x", lane: 24.6, dir: -1, speed: 10, start: 30 },
    ];
    tcfg.forEach((t, i) => {
      const c = mkCar(-10 - i, specs[(i * 2 + 1) % specs.length], ["#6b7b8c", "#a33", "#2a6a4a", "#d9d9d9"][i], `34 TRF ${100 + i}`, null);
      c.traffic = { axis: t.axis, dir: t.dir, speed: t.speed, lim: 90 };
      if (t.axis === "z") { c.x = t.lane; c.z = t.start; c.h = t.dir > 0 ? 0 : Math.PI; } else { c.z = t.lane; c.x = t.start; c.h = t.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
      traffic.push(c);
    });
    const npcs = new Map<number, NpcObj>();
    const walkers: (NpcObj & { path: [number, number, number, number]; spd: number })[] = [];
    const mkNpcObj = (look: Look, seed: number, x: number, z: number, rid: number): NpcObj => {
      const h = buildHuman(look, seed);
      scene.add(h.group);
      h.group.position.set(x, 0, z);
      return { group: h.group, armL: h.armL, armR: h.armR, legL: h.legL, legR: h.legR, x, z, tx: x, tz: z, seed, idle: h.idle, walking: false, rid, status: "" };
    };
    const looks: Look[] = [
      { skin: "#e0b08f", hair: "#222", hairStyle: "short", shirt: "#5a6a8a", pants: "#333", height: 1.0, build: 1, idle: "phone" },
      { skin: "#c28a64", hair: "#111", hairStyle: "long", shirt: "#a05a5a", pants: "#2a3a4a", height: 0.96, build: 0.92, idle: "sway" },
      { skin: "#f0c8a8", hair: "#8a5a2a", hairStyle: "bun", shirt: "#4a8a6a", pants: "#444", height: 0.98, build: 0.95, idle: "arms" },
      { skin: "#a8744f", hair: "#111", hairStyle: "cap", shirt: "#d0a030", pants: "#2a2a2a", height: 1.05, build: 1.1, beard: true, idle: "watch" },
      { skin: "#dcb08c", hair: "#aaa", hairStyle: "bald", shirt: "#7a7a8a", pants: "#3a3a3a", height: 0.95, build: 1.15, idle: "sway" },
    ];
    const paths: [number, number, number, number][] = [
      [-25.5, -40, -25.5, 40], [-37.5, 40, -37.5, -40], [-60, 28.5, 40, 28.5], [30, 28.5, -50, 28.5], [-60, -17, 40, -17],
    ];
    paths.forEach((p, i) => {
      const n = mkNpcObj(looks[i], i + 1, p[0], p[1], -100 - i);
      walkers.push({ ...n, path: p, spd: 1.1 + (i % 3) * 0.2 });
    });

    // ---- yağmur ----
    const RAIN = 1400;
    const rpos = new Float32Array(RAIN * 6);
    for (let i = 0; i < RAIN; i++) {
      const x = (Math.random() - 0.5) * 50, y = Math.random() * 16, z = (Math.random() - 0.5) * 50;
      rpos.set([x, y, z, x - 0.05, y - 0.5, z], i * 6);
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(rpos, 3));
    const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xb8d4ff, transparent: true, opacity: 0.45 }));
    rain.frustumCulled = false; rain.visible = false;
    scene.add(rain);

    // ---- durum ----
    const player = { x: 19.5, z: 0, yaw: Math.PI / 2, pitch: 0 };
    let drive: CarObj | null = null;
    let view: "fp" | "tp" = "fp";
    let lookYaw = 0;
    let lights = false;
    let handbrake = false;
    let busy = false;
    let hitCool = 0;
    let lastPrompt: string | null = "__";
    let telemT = 0;
    let wiperT = 0;
    let lastClockSig = "";
    const keys = new Set<string>();
    let dragging = false;

    const personal = mkCar(-1, VEHICLES[PERSONAL_SPEC], "#2457c5", "34 VLE 001", null);
    personal.x = 21; personal.z = 9; personal.h = Math.PI;
    const ps = signMesh("KİŞİSEL ARAÇ", 2, 0.5, "#10203a", "#9cc4ff", 40, 0.1);
    ps.rotation.x = -Math.PI / 2; ps.position.set(21, 0.02, 12.2); scene.add(ps);
    cars.set(-1, personal);

    const toast = (m: string, k: "info" | "ok" | "warn" | "error" = "info") => propsRef.current.cb.onToast(m, k);
    const loc2w = (c: CarObj, lx: number, ly: number, lz: number) => new THREE.Vector3(c.x + lx * Math.cos(c.h) + lz * Math.sin(c.h), ly, c.z - lx * Math.sin(c.h) + lz * Math.cos(c.h));
    const bayAt = (c: CarObj) => SPACES.find((s) => Math.abs(c.x - s.x) < BAY_W / 2 && Math.abs(c.z - s.z) < BAY_L / 2);
    const handZone = (c: CarObj) => HAND_PADS.some((p) => Math.abs(c.x - p.x) < BAY_L / 2 + 0.5 && Math.abs(c.z - p.z) < 1.9);
    const parkQuality = (c: CarObj, no: number) => {
      const s = SPACES[no - 1];
      const hw = BAY_W / 2 + 0.12, hl = BAY_L / 2 + 0.12;
      let inside = 0;
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        const p = loc2w(c, sx * c.spec.W / 2, 0, sz * c.spec.L / 2);
        if (Math.abs(p.x - s.x) < hw && Math.abs(p.z - s.z) < hl) inside++;
      }
      const diff = (((c.h - s.h) % Math.PI) + Math.PI) % Math.PI;
      const err = Math.min(diff, Math.PI - diff);
      const align = 1 - Math.min(1, err / 0.45);
      return Math.round(100 * (0.62 * (inside / 4) + 0.38 * align));
    };

    // ---- senkron ----
    const keyDraw = (st: Map<number, string>) => (c: CanvasRenderingContext2D, w: number, h: number) => {
      c.fillStyle = "#3b2a1c"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#5a4230"; c.fillRect(8, 8, w - 16, h - 16);
      c.fillStyle = "#fff"; c.font = "bold 34px Arial"; c.textAlign = "center"; c.fillText("ANAHTAR PANOSU", w / 2, 50);
      for (let i = 0; i < 15; i++) {
        const col = i % 5, row = Math.floor(i / 5);
        const cx = 80 + col * 152, cy = 130 + row * 125;
        const s = st.get(i + 1) ?? "empty";
        c.fillStyle = "#2a1c12"; c.fillRect(cx - 62, cy - 48, 124, 108);
        c.fillStyle = "#fff"; c.font = "bold 30px Arial"; c.fillText(String(i + 1), cx, cy - 18);
        c.fillStyle = "#ccc"; c.beginPath(); c.arc(cx, cy + 2, 5, 0, 7); c.fill();
        if (s === "hook") {
          c.strokeStyle = "#ffd54a"; c.lineWidth = 5; c.beginPath(); c.arc(cx, cy + 22, 12, 0, 7); c.stroke();
          c.fillStyle = "#ffd54a"; c.fillRect(cx - 3, cy + 6, 6, 4); c.fillStyle = "#e53935"; c.fillRect(cx + 12, cy + 18, 22, 16);
          c.fillStyle = "#fff"; c.font = "bold 14px Arial"; c.fillText(String(i + 1), cx + 23, cy + 31);
          c.font = "bold 15px Arial"; c.fillStyle = "#9be59b"; c.fillText("✔ DOLU", cx, cy + 54);
        } else if (s === "use") {
          c.setLineDash([5, 4]); c.strokeStyle = "#ffb74d"; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy + 22, 12, 0, 7); c.stroke(); c.setLineDash([]);
          c.font = "bold 15px Arial"; c.fillStyle = "#ffb74d"; c.fillText("KULLANIMDA", cx, cy + 54);
        } else if (s === "hand") {
          c.font = "bold 15px Arial"; c.fillStyle = "#90caf9"; c.fillText("✋ ELİNİZDE", cx, cy + 54);
        } else if (s === "away") {
          c.font = "bold 15px Arial"; c.fillStyle = "#bbb"; c.fillText("MÜŞTERİDE", cx, cy + 54);
        } else {
          c.font = "15px Arial"; c.fillStyle = "#aaa"; c.fillText("○ BOŞ", cx, cy + 54);
        }
      }
    };
    const NPC_STATUS = ["checkin", "requested", "retrieving", "ready"];
    const ACTIVE_CAR = ["checkin", "reserved", "parking", "occupied", "requested", "retrieving", "ready", "payment"];
    const derive = (r: RecordDTO) => {
      if (["checkin", "reserved", "parking"].includes(r.status)) return DROP_PADS[r.slot ?? 0];
      if (["ready", "payment"].includes(r.status)) return HAND_PADS[r.handSlot ?? 0];
      return SPACES[(r.spaceNo ?? 1) - 1] as { x: number; z: number; h: number };
    };
    const applyDecals = (c: CarObj) => {
      const dm = c.rec ? [...c.rec.damages] : [];
      const sig = dm.map((d) => d.zone + d.type).join("|");
      if (sig === c.decalSig) return;
      c.decalSig = sig;
      while (c.parts.decals.children.length) c.parts.decals.remove(c.parts.decals.children[0]);
      for (const d of dm) {
        const zp = zonePose(d.zone, c.spec);
        if (!zp) continue;
        const dirt = d.type === "Kir / çamur";
        const col = d.type === "Çizik" ? 0xf0f0f0 : d.type === "Göçük" ? 0x1c1c1c : d.type === "Kir / çamur" ? 0x5a4630 : d.type === "Jant sürtmesi" ? 0x777777 : 0xffc400;
        const m = new THREE.Mesh(new THREE.BoxGeometry(...zp.size), new THREE.MeshStandardMaterial({ color: col, roughness: 1 }));
        m.position.set(...zp.p);
        if (dirt) m.scale.set(1.8, 1.8, 1.8);
        c.parts.decals.add(m);
      }
    };
    const sync = () => {
      const p = propsRef.current;
      const wanted = new Map<number, RecordDTO>();
      p.records.forEach((r) => { if (ACTIVE_CAR.includes(r.status)) wanted.set(r.id, r); });
      for (const [k, c] of [...cars]) {
        if (k >= 0 && !wanted.has(k)) {
          if (drive === c) exitCar(true);
          scene.remove(c.group); cars.delete(k);
        }
      }
      wanted.forEach((r, id) => {
        let c = cars.get(id);
        const d = derive(r);
        if (!c) {
          c = mkCar(id, VEHICLES[r.vehicleId], r.color, r.plate, r);
          c.x = d.x; c.z = d.z; c.h = d.h;
          cars.set(id, c);
        }
        if (r.status === "ready" && c.lastStatus !== "ready") { c.x = d.x; c.z = d.z; c.h = d.h; c.v = 0; }
        c.rec = r;
        c.lastStatus = r.status;
        applyDecals(c);
      });
      // park yeri tabelaları
      for (const s of SPACES) {
        const r = p.records.find((x) => x.spaceNo === s.no && x.status !== "closed");
        const state = r ? r.status : "free";
        const sig = `${state}|${r?.plate ?? ""}`;
        const b = bayCanvases.get(s.no)!;
        if (b.sig !== sig) { b.sig = sig; b.redraw(drawBay(s.no, state, r?.plate ?? "")); }
      }
      // anahtar panosu
      const st = new Map<number, string>();
      p.records.forEach((r) => {
        if (r.status === "closed" || !r.spaceNo) return;
        st.set(r.spaceNo, r.keyState === "hook" ? "hook" : r.keyState === "use" ? "use" : r.keyState === "hand" ? "hand" : "away");
      });
      keywall.redraw(keyDraw(st));
      // müşteriler
      const needNpc = new Map<number, RecordDTO>();
      let wi = 0;
      p.records.forEach((r) => { if (NPC_STATUS.includes(r.status)) needNpc.set(r.id, r); });
      for (const [id, n] of [...npcs]) if (!needNpc.has(id)) { scene.remove(n.group); npcs.delete(id); }
      needNpc.forEach((r, id) => {
        const tpl = TEMPLATES[r.templateId];
        let target: { x: number; z: number };
        if (r.status === "checkin") { const pd = DROP_PADS[r.slot ?? 0]; target = { x: pd.x + 0.4, z: pd.z + (pd.z < 0 ? 2.4 : -2.4) }; }
        else { target = WAIT_SPOTS[wi % WAIT_SPOTS.length]; wi++; }
        let n = npcs.get(id);
        if (!n) {
          const start = r.status === "checkin" ? { x: target.x - 3, z: target.z < 0 ? -9 : 9 } : { x: 15.8, z: -14 };
          n = mkNpcObj(tpl.look, id * 7 + 3, start.x, start.z, id);
          npcs.set(id, n);
        }
        n.tx = target.x; n.tz = target.z; n.status = r.status;
      });
    };
    syncRef.current = sync;

    const drawScreen = (clock: number, recs: RecordDTO[]) => {
      const free = 15 - recs.filter((r) => r.spaceNo && r.status !== "closed").length;
      const q = recs.filter((r) => r.status === "queue" || r.status === "checkin").length;
      const hh = String(Math.floor((clock % 1440) / 60)).padStart(2, "0"), mm = String(clock % 60).padStart(2, "0");
      screen.redraw((c, w, h) => {
        c.fillStyle = "#0b2a4a"; c.fillRect(0, 0, w, h);
        c.fillStyle = "#fff"; c.font = "bold 22px Arial"; c.textAlign = "left"; c.fillText("VALE SİSTEMİ", 12, 30);
        c.font = "bold 52px Arial"; c.fillText(`${hh}:${mm}`, 12, 92);
        c.font = "20px Arial"; c.fillText(`Müsait park yeri: ${free}/15`, 12, 124); c.fillText(`Kuyruk: ${q}`, 12, 148);
      });
    };

    // ---- araç içine biniş / inişi ----
    const enterCar = (c: CarObj) => {
      drive = c; view = "fp"; lookYaw = 0;
      startEngine(c.spec.engine.base, c.spec.engine.type, c.spec.engine.gain);
      toast(c.rec ? `Motor çalıştı: ${c.spec.name} – Park Yeri ${c.rec.spaceNo}` : `Motor çalıştı: ${c.spec.name} (kişisel araç)`, "info");
      sfx.key();
    };
    const exitCar = (silent = false) => {
      const c = drive;
      if (!c) return;
      c.v = 0; handbrake = false;
      const lp = loc2w(c, c.spec.W / 2 + 0.9, 0, 0);
      player.x = lp.x; player.z = lp.z; player.yaw = c.h - Math.PI / 2 + Math.PI; player.pitch = 0;
      stopEngine();
      drive = null;
      if (!silent) sfx.key();
    };
    const tryExit = async () => {
      const c = drive;
      if (!c || busy) return;
      if (Math.abs(c.v) > 1.2) { toast("Önce aracı durdurun.", "warn"); return; }
      const r = c.rec;
      const adjChanged = Math.abs(c.adj.l) + Math.abs(c.adj.r) + Math.abs(c.adj.i) + Math.abs(c.adj.s) > 0.001;
      if (r && adjChanged && r.instructions.some((i) => i.code === "koltuk_ayna")) {
        toast("Müşteri koltuk/ayna ayarlarına dokunulmamasını istedi. R tuşuyla ayarları geri yükleyin.", "warn");
        sfx.error();
        return;
      }
      if (r && r.status === "parking") {
        const bay = bayAt(c);
        if (bay && bay.no !== r.spaceNo) { toast(`Burası Park Yeri ${bay.no}. Bu araç ${r.spaceNo} numaralı yere park edilmeli.`, "error"); sfx.error(); return; }
        if (bay && bay.no === r.spaceNo) {
          busy = true;
          const q = parkQuality(c, bay.no);
          const ok = await props_tryPark(r.id, q);
          busy = false;
          if (ok) exitCar();
          return;
        }
        toast("Araç park yerinin dışında kalacak. Park Yeri " + r.spaceNo + "'e park etmeniz gerekiyor.", "warn");
        return;
      }
      if (r && r.status === "retrieving") {
        if (handZone(c)) {
          busy = true;
          const res = await props_tryDeliver(r.id);
          busy = false;
          if (res.ok) {
            const pd = HAND_PADS[res.slot ?? 0];
            c.x = pd.x; c.z = pd.z; c.h = pd.h; c.v = 0;
            exitCar();
          }
          return;
        }
        toast("Aracı 'TESLİM ET' alanına getirin.", "warn");
        return;
      }
      exitCar();
    };
    const props_tryPark = (id: number, q: number) => propsRef.current.cb.tryPark(id, q);
    const props_tryDeliver = (id: number) => propsRef.current.cb.tryDeliver(id);

    const autoPark = () => {
      const c = drive;
      if (!c || !c.rec) return;
      if (!propsRef.current.settings.assist) { toast("Otomatik park yardımı Ayarlar'da kapalı.", "info"); return; }
      if (c.rec.status === "parking" && c.rec.spaceNo) {
        const s = SPACES[c.rec.spaceNo - 1];
        c.x = s.x; c.z = s.z; c.h = s.h; c.v = 0;
        toast("Otomatik park yardımı kullanıldı. Çıkmak için F tuşuna basın.", "info");
      } else if (c.rec.status === "retrieving") {
        const used = [...cars.values()].filter((o) => o.rec && ["ready", "payment"].includes(o.rec.status)).map((o) => (o.z < 0 ? 0 : 1));
        const idx = used.includes(0) ? 1 : 0;
        const pd = HAND_PADS[idx];
        c.x = pd.x; c.z = pd.z; c.h = pd.h; c.v = 0;
        toast("Araç teslim alanına getirildi. Çıkmak için F tuşuna basın.", "info");
      }
    };

    // ---- etkileşim ----
    type Cand = { d: number; text: string; act?: () => void };
    const findCandidates = (): Cand | null => {
      let best: Cand | null = null;
      const consider = (c: Cand) => { if (!best || c.d < best.d) best = c; };
      const dist = (x: number, z: number) => Math.hypot(player.x - x, player.z - z);
      const cb = propsRef.current.cb;
      const dc = dist(21, -1.5); if (dc < 1.9) consider({ d: dc, text: "E — Bilgisayarı Kullan", act: () => cb.onInteract({ kind: "computer" }) });
      const dk = dist(22.9, 0); if (dk < 1.8) consider({ d: dk, text: "E — Anahtar Panosu", act: () => cb.onInteract({ kind: "keywall" }) });
      const dl = dist(21.8, 1.8); if (dl < 1.6) consider({ d: dl, text: "E — Kayıp Eşya Dolabı", act: () => cb.onInteract({ kind: "cabinet" }) });
      npcs.forEach((n) => {
        const d = dist(n.x, n.z);
        if (d < 2.8) {
          const r = propsRef.current.records.find((x) => x.id === n.rid);
          if (!r) return;
          const nm = r.customerName;
          const text = n.status === "checkin" ? (r.talked ? `E — Araç Kaydını Aç (${nm})` : `E — Müşteriyi Karşıla (${nm})`) : n.status === "ready" ? `E — Ödemeyi Al (${nm})` : `E — Müşteriyi Bilgilendir (${nm})`;
          consider({ d, text, act: () => cb.onInteract({ kind: "npc", id: n.rid }) });
        }
      });
      cars.forEach((c) => {
        const d = Math.hypot(player.x - c.x, player.z - c.z);
        const lim = c.spec.L / 2 + 1.5;
        if (d > lim) return;
        if (c.key === -1) consider({ d: d + 0.5, text: "E — Kişisel Araca Bin", act: () => enterCar(c) });
        else if (c.rec && ["parking", "retrieving"].includes(c.rec.status)) consider({ d: d + 0.2, text: `E — Araca Bin (Park Yeri ${c.rec.spaceNo})`, act: () => enterCar(c) });
        else if (c.rec && c.key >= 0) consider({ d: d + 1.5, text: c.rec.keyState === "hook" ? `🔑 Anahtar #${c.rec.spaceNo ?? ""} panoda — aracı sürmek için panodan alın` : "🔑 Araç kilitli — anahtar gerekli" });
      });
      return best;
    };

    // ---- girdiler ----
    const onKeyDown = (e: KeyboardEvent) => {
      const bl = propsRef.current.blocked;
      if (bl) return;
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (e.repeat) { keys.add(e.code); return; }
      keys.add(e.code);
      if (e.code === "KeyE" || e.code === "KeyF") {
        if (drive) void tryExit();
        else if (e.code === "KeyE") { const c = findCandidates(); if (c?.act) { c.act(); } }
      }
      if (!drive) return;
      if (e.code === "KeyC") { view = view === "fp" ? "tp" : "fp"; }
      if (e.code === "KeyL") { lights = !lights; toast(lights ? "Farlar açık" : "Farlar kapalı", "info"); }
      if (e.code === "KeyH") sfx.beep();
      if (e.code === "KeyP") autoPark();
      const a = drive.adj;
      if (e.code === "Digit1") a.l = Math.max(-0.5, a.l - 0.05);
      if (e.code === "Digit2") a.l = Math.min(0.5, a.l + 0.05);
      if (e.code === "Digit3") a.r = Math.max(-0.5, a.r - 0.05);
      if (e.code === "Digit4") a.r = Math.min(0.5, a.r + 0.05);
      if (e.code === "Digit5") a.i = Math.max(-0.5, a.i - 0.05);
      if (e.code === "Digit6") a.i = Math.min(0.5, a.i + 0.05);
      if (e.code === "Digit7") a.s = Math.max(-0.2, a.s - 0.05);
      if (e.code === "Digit8") a.s = Math.min(0.2, a.s + 0.05);
      if (e.code === "KeyR") { drive.adj = { l: 0, r: 0, i: 0, s: 0 }; toast("Koltuk ve ayna ayarları kayıtlı değerlere geri yüklendi.", "ok"); }
    };
    const onKeyUp = (e: KeyboardEvent) => { keys.delete(e.code); };
    const onMouseMove = (e: MouseEvent) => {
      if (propsRef.current.blocked) return;
      if (document.pointerLockElement !== canvas && !dragging) return;
      const s = 0.0012 * propsRef.current.settings.sensitivity;
      if (drive) { lookYaw = Math.max(-2, Math.min(2, lookYaw - e.movementX * s)); player.pitch = Math.max(-0.7, Math.min(0.7, player.pitch - e.movementY * s)); }
      else { player.yaw -= e.movementX * s; player.pitch = Math.max(-1.3, Math.min(1.3, player.pitch - e.movementY * s)); }
    };
    const onDown = () => { dragging = true; if (!propsRef.current.blocked && document.pointerLockElement !== canvas) { try { void canvas.requestPointerLock?.(); } catch { /* yok say */ } } };
    const onUp = () => { dragging = false; };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    const ro = new ResizeObserver(() => {
      W = mount.clientWidth; H = mount.clientHeight;
      if (!W || !H) return;
      renderer.setSize(W, H); camera.aspect = W / H; camera.updateProjectionMatrix();
    });
    ro.observe(mount);

    // ---- fizik ----
    const collideCar = (c: CarObj, dt: number) => {
      void dt;
      const circs = circlesOf(c);
      let hitN: { nx: number; nz: number; cx: number; cz: number; r: number; other: CarObj | null } | null = null;
      for (let it = 0; it < 2; it++) {
        const cs = circlesOf(c);
        for (const ci of cs) {
          for (const b of walls) {
            const h = pushCircleBox(ci.x, ci.z, ci.r, b);
            if (h) { c.x += h.nx * h.depth; c.z += h.nz * h.depth; ci.x += h.nx * h.depth; ci.z += h.nz * h.depth; hitN = { nx: h.nx, nz: h.nz, cx: ci.x, cz: ci.z, r: ci.r, other: null }; }
          }
          const others = [...cars.values(), ...traffic].filter((o) => o !== c);
          for (const o of others) {
            if (Math.hypot(o.x - c.x, o.z - c.z) > 7) continue;
            for (const oc of circlesOf(o)) {
              const dx = ci.x - oc.x, dz = ci.z - oc.z, d = Math.hypot(dx, dz), min = ci.r + oc.r;
              if (d < min && d > 1e-6) {
                const dep = min - d;
                c.x += (dx / d) * dep; c.z += (dz / d) * dep; ci.x += (dx / d) * dep; ci.z += (dz / d) * dep;
                hitN = { nx: dx / d, nz: dz / d, cx: ci.x, cz: ci.z, r: ci.r, other: o };
              }
            }
          }
        }
      }
      void circs;
      const hn = hitN as { nx: number; nz: number; cx: number; cz: number; r: number; other: CarObj | null } | null;
      if (hn) {
        const impact = Math.abs(c.v);
        if (impact > 0.8 && hitCool <= 0) {
          hitCool = 1.2;
          sfx.thump();
          const px = hn.cx - hn.nx * hn.r, pz = hn.cz - hn.nz * hn.r;
          const zone = zoneOf(c, px, pz);
          if (c.rec) {
            propsRef.current.cb.onCollision({
              id: c.rec.id, zone, speed: impact, x: px, z: pz,
              otherId: hn.other?.rec?.id, otherZone: hn.other ? zoneOf(hn.other, px, pz) : undefined,
            });
          } else toast("Kişisel aracınız bir yere çarptı!", "warn");
        }
        c.v *= -0.2;
      }
    };
    const nearest = (px: number, pz: number, self: CarObj) => {
      let m = 99;
      for (const b of walls) {
        const dx = Math.max(b.x0 - px, 0, px - b.x1), dz = Math.max(b.z0 - pz, 0, pz - b.z1);
        m = Math.min(m, Math.hypot(dx, dz));
      }
      for (const o of [...cars.values(), ...traffic]) {
        if (o === self) continue;
        for (const oc of circlesOf(o)) m = Math.min(m, Math.hypot(px - oc.x, pz - oc.z) - oc.r);
      }
      return Math.max(0, m);
    };
    const stepDrive = (c: CarObj, dt: number) => {
      const sp = c.spec;
      const k = (a: string, b: string) => keys.has(a) || keys.has(b);
      const thr = k("KeyW", "ArrowUp"), brk = k("KeyS", "ArrowDown");
      const left = k("KeyA", "ArrowLeft"), right = k("KeyD", "ArrowRight");
      handbrake = keys.has("Space");
      let a = 0;
      if (thr) a += c.v >= -0.1 ? sp.accel * (1 - Math.max(0, c.v) / sp.maxFwd) : sp.brake;
      if (brk) a += c.v > 0.3 ? -sp.brake : -sp.accel * 0.8 * (1 - Math.max(0, -c.v) / sp.maxRev);
      const old = c.v;
      if (!thr && !brk) a += -Math.sign(c.v) * (0.9 + 0.05 * Math.abs(c.v));
      if (handbrake) a += -Math.sign(c.v) * 9;
      c.v += a * dt;
      if (!thr && !brk && Math.sign(old) !== Math.sign(c.v)) c.v = 0;
      if (handbrake && Math.sign(old) !== Math.sign(c.v)) c.v = 0;
      c.v = Math.max(-sp.maxRev, Math.min(sp.maxFwd, c.v));
      const assist = propsRef.current.settings.assist;
      const maxS = sp.steerMax / (1 + Math.abs(c.v) * (assist ? 0.07 : 0.13));
      const tgt = ((left ? 1 : 0) - (right ? 1 : 0)) * maxS;
      c.steer += (tgt - c.steer) * Math.min(1, dt * 6);
      c.h += (c.v / sp.wheelbase) * Math.tan(c.steer) * dt;
      c.x += Math.sin(c.h) * c.v * dt;
      c.z += Math.cos(c.h) * c.v * dt;
      c.acc += ((a - c.acc) * Math.min(1, dt * 5));
      collideCar(c, dt);
      updateEngine(sp.engine.base * (1 + (Math.abs(c.v) / sp.maxFwd) * 3.2), thr ? 1 : 0.2);
    };

    const blockedFoot = (x: number, z: number) => {
      for (const b of walls) if (pushCircleBox(x, z, 0.35, b)) return true;
      for (const c of [...cars.values(), ...traffic]) {
        if (Math.hypot(c.x - x, c.z - z) > c.spec.L) continue;
        for (const ci of circlesOf(c)) if (Math.hypot(ci.x - x, ci.z - z) < ci.r + 0.3) return true;
      }
      for (const n of npcs.values()) if (Math.hypot(n.x - x, n.z - z) < 0.6) return true;
      return false;
    };
    const stepFoot = (dt: number) => {
      const k = (a: string, b: string) => keys.has(a) || (b ? keys.has(b) : false);
      if (keys.has("ArrowLeft")) player.yaw += dt * 1.8;
      if (keys.has("ArrowRight")) player.yaw -= dt * 1.8;
      const f = (k("KeyW", "ArrowUp") ? 1 : 0) - (k("KeyS", "ArrowDown") ? 1 : 0);
      const s = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
      if (!f && !s) return;
      const sp = keys.has("ShiftLeft") ? 5.2 : 3.0;
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
      let vx = fx * f + rx * s, vz = fz * f + rz * s;
      const l = Math.hypot(vx, vz) || 1;
      vx = (vx / l) * sp * dt; vz = (vz / l) * sp * dt;
      const stuck = blockedFoot(player.x, player.z);
      if (stuck || !blockedFoot(player.x + vx, player.z)) player.x += vx;
      if (stuck || !blockedFoot(player.x, player.z + vz)) player.z += vz;
      player.x = Math.max(-75, Math.min(60, player.x));
      player.z = Math.max(-45, Math.min(55, player.z));
    };

    const animHuman = (n: NpcObj, t: number, dt: number) => {
      const dx = n.tx - n.x, dz = n.tz - n.z, d = Math.hypot(dx, dz);
      n.walking = d > 0.15;
      if (n.walking) {
        const st = Math.min(d, 1.4 * dt);
        n.x += (dx / d) * st; n.z += (dz / d) * st;
        const yaw = Math.atan2(dx, dz);
        n.group.rotation.y += Math.atan2(Math.sin(yaw - n.group.rotation.y), Math.cos(yaw - n.group.rotation.y)) * Math.min(1, dt * 8);
        const sw = Math.sin(t * 6 + n.seed) * 0.6;
        n.legL.rotation.x = sw; n.legR.rotation.x = -sw; n.armL.rotation.x = -sw * 0.8; n.armR.rotation.x = sw * 0.8;
        n.armL.rotation.z = 0; n.armR.rotation.z = 0;
      } else {
        // oyuncuya veya araçlara dön
        const yaw = Math.atan2(player.x - n.x, player.z - n.z);
        n.group.rotation.y += Math.atan2(Math.sin(yaw - n.group.rotation.y), Math.cos(yaw - n.group.rotation.y)) * Math.min(1, dt * 3);
        n.legL.rotation.x = 0; n.legR.rotation.x = 0;
        const ph = t * 1.3 + n.seed * 1.7;
        n.armL.rotation.set(0, 0, 0); n.armR.rotation.set(0, 0, 0);
        const wait = n.status === "requested" || n.status === "retrieving";
        const idle = wait && Math.sin(ph * 0.5) > 0.3 ? "watch" : n.idle;
        if (idle === "phone") { n.armR.rotation.x = -1.3 + Math.sin(ph) * 0.05; n.armR.rotation.z = -0.2; }
        else if (idle === "watch") { n.armL.rotation.x = -1.5; n.armL.rotation.z = 0.5; }
        else if (idle === "arms") { n.armL.rotation.x = -0.9; n.armL.rotation.z = -0.7; n.armR.rotation.x = -0.9; n.armR.rotation.z = 0.7; }
        else { n.armL.rotation.z = 0.08 + Math.sin(ph) * 0.05; n.armR.rotation.z = -0.08 - Math.sin(ph) * 0.05; n.group.rotation.z = Math.sin(ph * 0.7) * 0.03; }
      }
      n.group.position.set(n.x, 0, n.z);
    };

    const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const sky = new THREE.Color(), tmpC = new THREE.Color();
    const clockT = { v: 0 };
    void clockT;

    const mirrorRender = (el: HTMLCanvasElement | null, pos: THREE.Vector3, yaw: number, pitch: number, fov: number, flip: boolean) => {
      if (!el) return;
      const cw = el.width, ch = el.height;
      mirrorCam.aspect = cw / ch; mirrorCam.fov = fov; mirrorCam.updateProjectionMatrix();
      mirrorCam.position.copy(pos); mirrorCam.rotation.set(pitch, yaw, 0);
      renderer.setViewport(0, 0, cw, ch); renderer.setScissor(0, 0, cw, ch); renderer.setScissorTest(true);
      renderer.render(scene, mirrorCam);
      const ctx = el.getContext("2d")!;
      ctx.save();
      if (flip) { ctx.scale(-1, 1); ctx.drawImage(canvas, 0, canvas.height - ch * PR, cw * PR, ch * PR, -cw, 0, cw, ch); }
      else ctx.drawImage(canvas, 0, canvas.height - ch * PR, cw * PR, ch * PR, 0, 0, cw, ch);
      ctx.restore();
    };

    let raf = 0;
    let last = performance.now();
    let t = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now; t += dt;
      const p = propsRef.current;
      const blocked = p.blocked;
      hitCool -= dt;
      if (blocked && document.pointerLockElement) document.exitPointerLock();
      if (blocked) keys.clear();
      lookYaw *= 1 - Math.min(1, dt * 0.9);
      if (drive) player.pitch *= 1 - Math.min(1, dt * 0.9);

      // gün-gece ve hava
      const hrs = (p.clock % 1440) / 60;
      const elev = Math.sin((Math.PI * (hrs - 6)) / 13.5);
      const day = smooth(-0.1, 0.4, elev);
      const night = 1 - day;
      const wx = p.weather;
      sky.set(0x0a1226).lerp(tmpC.set(wx === "acik" ? 0x8cc3ee : 0x9aa6b2), day);
      if (hrs > 17 && hrs < 20.5) sky.lerp(tmpC.set(0xf0a070), 0.35 * (1 - Math.abs(hrs - 18.8) / 2));
      scene.background = sky;
      scene.fog = new THREE.Fog(sky.getHex(), wx === "sis" ? 8 : 60, wx === "sis" ? 55 : wx === "yagmur" ? 160 : 260);
      hemi.intensity = 0.25 + day * 0.85 * (wx === "acik" ? 1 : 0.8);
      sun.intensity = day * (wx === "acik" ? 2.6 : 1.1);
      const ang = (Math.PI * (hrs - 6)) / 13.5;
      sun.position.set(Math.cos(ang) * 60, Math.max(6, Math.sin(ang) * 70), -20);
      sun.color.set(elev < 0.3 ? 0xffc890 : 0xffffff);
      renderer.toneMappingExposure = 0.9 + night * 0.3;
      winMats.forEach((m) => (m.emissiveIntensity = night * 1.3));
      signMats.forEach((m) => (m.emissiveIntensity = 0.2 + night * 0.7));
      lampMats.forEach((m) => (m.emissiveIntensity = night * 3));
      lampLights.forEach((l) => (l.intensity = night * 55));
      wetMats.forEach((m) => (m.roughness = wx === "yagmur" ? 0.25 : 0.92));
      rain.visible = wx === "yagmur";

      // fizik
      if (!blocked) {
        if (drive) stepDrive(drive, dt);
        else stepFoot(dt);
      } else if (drive) {
        updateEngine(drive.spec.engine.base, 0);
      }
      // ambient trafik
      for (const c of traffic) {
        const tr = c.traffic!;
        if (tr.axis === "z") { c.z += tr.dir * tr.speed * dt; if (Math.abs(c.z) > tr.lim) c.z = -tr.dir * tr.lim; }
        else { c.x += tr.dir * tr.speed * dt; if (Math.abs(c.x) > tr.lim) c.x = -tr.dir * tr.lim; }
        c.v = tr.speed;
      }
      for (const w of walkers) {
        const [x0, z0, x1, z1] = w.path;
        const toEnd = Math.hypot(w.x - x1, w.z - z1) < 1;
        if (toEnd) { w.x = x0; w.z = z0; }
        w.tx = x1; w.tz = z1;
        const dx = x1 - w.x, dz = z1 - w.z, d = Math.hypot(dx, dz) || 1;
        w.x += (dx / d) * w.spd * dt; w.z += (dz / d) * w.spd * dt;
        w.group.rotation.y = Math.atan2(dx, dz);
        const sw = Math.sin(t * 5 + w.seed) * 0.6;
        w.legL.rotation.x = sw; w.legR.rotation.x = -sw; w.armL.rotation.x = -sw * 0.8; w.armR.rotation.x = sw * 0.8;
        w.group.position.set(w.x, 0, w.z);
      }
      npcs.forEach((n) => animHuman(n, t, dt));

      // araç görselleri
      const night2 = night > 0.45 || wx !== "acik";
      const raining = wx === "yagmur";
      wiperT += dt * (raining ? 3.2 : 0);
      [...cars.values(), ...traffic].forEach((c) => {
        c.group.position.set(c.x, 0, c.z);
        c.group.rotation.y = c.h;
        const r = (dt * c.v) / 0.33;
        c.parts.spins.forEach((s) => (s.rotation.x += r));
        c.parts.pivots.forEach((pv) => (pv.rotation.y = c.steer));
        c.parts.chassis.rotation.x = -Math.max(-0.04, Math.min(0.04, c.acc * 0.008));
        const isMe = drive === c;
        const hlOn = isMe ? lights || night2 : c.traffic ? night2 : false;
        c.parts.hl.emissiveIntensity = hlOn ? 2.2 : 0.25;
        c.parts.tl.emissiveIntensity = isMe && (keys.has("KeyS") || keys.has("ArrowDown") || keys.has("Space")) ? 3 : hlOn ? 0.8 : 0.2;
        c.parts.wipers.forEach((w, i) => { w.rotation.y = raining && (isMe || c.traffic) ? Math.sin(wiperT + i * 0.1) * 0.7 + 0.7 : 0; });
        c.parts.interior.visible = true;
      });
      if (drive) {
        const dsl = drive;
        dsl.parts.wheelSpin.rotation.z = dsl.steer * 5.5;
        headSpot.intensity = (lights || night2) ? 90 : 0;
        const hp = loc2w(dsl, 0, 0.8, dsl.spec.L / 2);
        headSpot.position.copy(hp);
        const tp = loc2w(dsl, 0, 0.4, dsl.spec.L / 2 + 14);
        headSpot.target.position.copy(tp);
      } else headSpot.intensity = 0;

      // kamera
      if (drive) {
        const c = drive;
        if (view === "fp") {
          const e = c.parts.eye;
          const wp = loc2w(c, e.x, e.y, e.z + c.adj.s * 1.2 + (c.spec.shape === "van" ? 0 : 0));
          camera.position.copy(wp);
          camera.rotation.set(player.pitch - 0.02, c.h + Math.PI + lookYaw, 0);
        } else {
          const back = loc2w(c, 0, 2.6, -(c.spec.L + 2.8));
          camera.position.lerp(back, 1 - Math.exp(-dt * 6));
          camera.lookAt(c.x, 1.0, c.z);
        }
      } else {
        camera.position.set(player.x, 1.7, player.z);
        camera.rotation.set(player.pitch, player.yaw, 0);
      }
      // yağmur parçacıkları
      if (rain.visible) {
        const arr = rainGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < RAIN; i++) {
          const o = i * 6;
          let y = arr[o + 1] - 24 * dt;
          if (y < 0) y += 16;
          arr[o + 1] = y; arr[o + 4] = y - 0.5;
        }
        rainGeo.attributes.position.needsUpdate = true;
        rain.position.set(camera.position.x, 0, camera.position.z);
      }

      // ekran / tabela yenile
      const sig = `${Math.floor(p.clock)}|${p.records.length}`;
      if (sig !== lastClockSig) { lastClockSig = sig; drawScreen(p.clock, p.records); }

      // gösterge
      if (drive) {
        const g = drive.parts.gauge;
        g.ctx.fillStyle = "#001018"; g.ctx.fillRect(0, 0, 128, 48);
        g.ctx.fillStyle = "#6ff"; g.ctx.font = "bold 30px monospace"; g.ctx.textAlign = "center";
        g.ctx.fillText(String(Math.round(Math.abs(drive.v) * 3.6)), 52, 34);
        g.ctx.font = "12px monospace"; g.ctx.fillText("km/s", 100, 22);
        g.ctx.fillStyle = drive.v < -0.1 ? "#fa0" : "#6f6"; g.ctx.fillText(drive.v < -0.1 ? "G" : "İ", 100, 40);
        g.tex.needsUpdate = true;
      }

      // render
      renderer.shadowMap.needsUpdate = true;
      const showMir = !!drive && view === "fp" && p.settings.mirrors;
      mirRefs.forEach((r, i) => { if (r.current) r.current.style.display = (i < 3 ? showMir : showMir && !!drive?.spec.camera && drive.v < 0.3 && (keys.has("KeyS") || keys.has("ArrowDown") || drive.v < -0.1)) ? "block" : "none"; });
      if (showMir && drive) {
        const c = drive, e = c.parts.eye;
        c.parts.interior.visible = false;
        mirrorRender(mirRefs[0].current, loc2w(c, e.x - 0.3, e.y + 0.25, e.z + 0.75), c.h + c.adj.i, 0, 55, true);
        mirrorRender(mirRefs[1].current, loc2w(c, c.spec.W / 2 + 0.14, e.y - 0.15, e.z + 0.5), c.h - 0.14 - c.adj.l, 0, 42, true);
        mirrorRender(mirRefs[2].current, loc2w(c, -c.spec.W / 2 - 0.14, e.y - 0.15, e.z + 0.5), c.h + 0.14 + c.adj.r, 0, 42, true);
        if (mirRefs[3].current && mirRefs[3].current.style.display === "block") {
          mirrorRender(mirRefs[3].current, loc2w(c, 0, 0.9, -c.spec.L / 2 - 0.1), c.h, -0.4, 100, false);
          const cx = mirRefs[3].current.getContext("2d")!;
          cx.strokeStyle = "#3f3"; cx.lineWidth = 2;
          const w = mirRefs[3].current.width, h = mirRefs[3].current.height;
          cx.beginPath(); cx.moveTo(w * 0.28, h); cx.lineTo(w * 0.38, h * 0.45); cx.moveTo(w * 0.72, h); cx.lineTo(w * 0.62, h * 0.45); cx.stroke();
          cx.strokeStyle = "#ff3"; cx.beginPath(); cx.moveTo(w * 0.33, h * 0.72); cx.lineTo(w * 0.67, h * 0.72); cx.stroke();
        }
        c.parts.interior.visible = true;
      }
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, W, H);
      renderer.render(scene, camera);

      // istemciye bilgi
      const cand = !blocked && !drive ? findCandidates() : null;
      const text = blocked ? null : drive ? (drive.rec ? "F — Araçtan Çık / Park Et" : "F — Araçtan Çık") : (cand as Cand | null)?.text ?? null;
      if (text !== lastPrompt) { lastPrompt = text; p.cb.onPrompt(text); }
      telemT += dt;
      if (telemT > 0.1) {
        telemT = 0;
        const c = drive;
        const sens = c && c.spec.sensors && Math.abs(c.v) < 4;
        p.cb.onTelemetry({
          driving: !!c,
          speed: c ? Math.round(Math.abs(c.v) * 3.6) : 0,
          gear: c ? (c.v < -0.1 ? "G" : Math.abs(c.v) < 0.15 ? "N" : "İ") : "N",
          view, recordId: c?.rec?.id ?? null, personal: !!c && !c.rec, handbrake,
          sensorF: sens && c ? Math.min(3, Math.round(nearest(loc2w(c, 0, 0, c.spec.L / 2 + 0.2).x, loc2w(c, 0, 0, c.spec.L / 2 + 0.2).z, c) * 10) / 10) : null,
          sensorR: sens && c ? Math.min(3, Math.round(nearest(loc2w(c, 0, 0, -c.spec.L / 2 - 0.2).x, loc2w(c, 0, 0, -c.spec.L / 2 - 0.2).z, c) * 10) / 10) : null,
          adjChanged: !!c && Math.abs(c.adj.l) + Math.abs(c.adj.r) + Math.abs(c.adj.i) + Math.abs(c.adj.s) > 0.001,
          lights: lights || night2,
          carName: c?.spec.name ?? "",
        });
      }
    };
    sync();
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onUp);
      canvas.removeEventListener("mousedown", onDown);
      ro.disconnect();
      stopEngine();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      renderer.dispose();
      if (canvas.parentElement === mount) mount.removeChild(canvas);
      syncRef.current = null;
    };
  }, []);

  useEffect(() => {
    syncRef.current?.();
  }, [props.records, props.heldKey]);

  const mirrorStyle = "absolute hidden rounded-md border-2 border-slate-900/80 bg-black shadow-lg";
  return (
    <div ref={mountRef} className="absolute inset-0">
      <canvas ref={mirRefs[0]} width={300} height={80} className={`${mirrorStyle} left-1/2 top-2 -translate-x-1/2`} aria-label="İç dikiz aynası" />
      <canvas ref={mirRefs[1]} width={170} height={120} className={`${mirrorStyle} bottom-28 left-3`} aria-label="Sol dış ayna" />
      <canvas ref={mirRefs[2]} width={170} height={120} className={`${mirrorStyle} bottom-28 right-3`} aria-label="Sağ dış ayna" />
      <canvas ref={mirRefs[3]} width={260} height={146} className={`${mirrorStyle} right-3 top-24`} aria-label="Geri görüş kamerası" />
    </div>
  );
}

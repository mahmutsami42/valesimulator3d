import { db } from "@/db";
import {
  eventLog,
  incidents,
  ledger,
  lostItems,
  shiftState,
  valetRecords,
  type DamageEntry,
  type InstructionEntry,
} from "@/db/schema";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import {
  BUSINESS_NAME,
  CAMERAS,
  EDGE_SPACES,
  EXIT_NEAR_SPACES,
  PHOTO_COVERS,
  VEHICLES,
  calcFee,
  camerasFor,
  cashGiven,
  fmtClock,
  fmtDate,
  fmtDuration,
  fmtTL,
  zoneLabel,
} from "@/game/data";
import {
  INSTRUCTIONS,
  PLATE_CITIES,
  PLATE_LETTERS,
  SCHEDULE,
  TEMPLATES,
} from "@/game/customers";

type Row = typeof valetRecords.$inferSelect;
type Note = { text: string; kind: "info" | "ok" | "warn" | "error" };
export type ActResult = {
  ok: boolean;
  message?: string;
  kind?: Note["kind"];
  data?: Record<string, unknown>;
  notes?: Note[];
  state: Awaited<ReturnType<typeof getState>>;
};

const ACTIVE = ["queue", "checkin", "reserved", "parking", "occupied", "requested", "retrieving", "ready", "payment"];
const ONLINE = CAMERAS.filter((c) => c.online).map((c) => c.id);

// ---------- yardımcılar ----------
async function ensureShift() {
  const rows = await db.select().from(shiftState).where(eq(shiftState.id, 1));
  if (rows[0]) return rows[0];
  const ins = await db.insert(shiftState).values({ id: 1 }).returning();
  return ins[0];
}
async function shiftUpd(patch: Partial<typeof shiftState.$inferInsert>) {
  await db.update(shiftState).set(patch).where(eq(shiftState.id, 1));
}
async function getRec(id: number) {
  const r = await db.select().from(valetRecords).where(eq(valetRecords.id, id));
  return r[0] as Row | undefined;
}
async function upd(id: number, patch: Partial<typeof valetRecords.$inferInsert>) {
  await db.update(valetRecords).set(patch).where(eq(valetRecords.id, id));
}
async function addEvent(
  minute: number,
  kind: string,
  rec: Row | null,
  text: string,
  pos?: { x: number; z: number },
  cams?: string[],
) {
  const cameras = cams ?? (pos ? camerasFor(pos.x, pos.z) : []);
  await db.insert(eventLog).values({
    minute,
    kind,
    recordId: rec?.id ?? null,
    spaceNo: rec?.spaceNo ?? null,
    plate: rec?.plate ?? null,
    text,
    x: pos ? Math.round(pos.x) : null,
    z: pos ? Math.round(pos.z) : null,
    cameras,
  });
}
async function addLedger(minute: number, kind: string, party: "oyuncu" | "isletme", amount: number, description: string) {
  await db.insert(ledger).values({ minute, kind, party, amount, description });
}
const round5 = (n: number) => Math.round(n / 5) * 5;
const round10 = (n: number) => Math.round(n / 10) * 10;

async function promoteQueue(clock: number) {
  const all = await db.select().from(valetRecords).where(inArray(valetRecords.status, ["queue", "checkin", "reserved", "parking"]));
  const used = new Set(all.filter((r) => r.status !== "queue" && r.slot !== null).map((r) => r.slot));
  const queue = all.filter((r) => r.status === "queue").sort((a, b) => a.id - b.id);
  for (const q of queue) {
    const free = [0, 1].find((s) => !used.has(s));
    if (free === undefined) break;
    used.add(free);
    await upd(q.id, { status: "checkin", slot: free });
    await addEvent(clock, "giris", q, `${q.customerName} teslim alma noktasına geldi.`, { x: -17, z: free === 0 ? -3.6 : 3.6 });
  }
}

async function spawnArrival(idx: number, clock: number): Promise<Note> {
  const s = SCHEDULE[idx];
  const tpl = TEMPLATES[s.t];
  const sh = await ensureShift();
  const n = sh.plateCounter + 1;
  const plate = `${PLATE_CITIES[n % PLATE_CITIES.length]} ${PLATE_LETTERS[(n * 3) % PLATE_LETTERS.length]} ${String(100 + ((n * 37) % 900))}`;
  await shiftUpd({ plateCounter: n });
  await db.insert(valetRecords).values({
    templateId: tpl.id,
    customerName: tpl.name,
    vehicleId: tpl.vehicle,
    plate,
    color: tpl.color,
    status: "queue",
    arrivedAt: clock,
    plannedStay: s.stay,
    trueDamages: tpl.damages,
    itemName: tpl.item?.name ?? null,
    itemWhere: tpl.item?.where ?? null,
  });
  return { text: `🚗 Yeni müşteri geldi: ${tpl.name} (${VEHICLES[tpl.vehicle].name})`, kind: "info" };
}

// ---------- durum ----------
export async function getState() {
  const shift = await ensureShift();
  const recs = await db.select().from(valetRecords).orderBy(asc(valetRecords.id));
  const lost = await db.select().from(lostItems).orderBy(asc(lostItems.id));
  const inc = await db.select().from(incidents).orderBy(asc(incidents.id));
  const events = await db.select().from(eventLog).orderBy(asc(eventLog.id));
  const led = await db.select().from(ledger).orderBy(asc(ledger.id));

  const records = recs.map((r) => {
    const { trueDamages, ...rest } = r;
    return {
      ...rest,
      itemName: r.itemNoticed ? r.itemName : null,
      itemWhere: r.itemNoticed ? r.itemWhere : null,
      foundDamages: trueDamages.filter((d) => r.inspected.includes(d.zone)),
    };
  });

  const incidentDTO = inc.map((i) => {
    let evidence: null | {
      recordedPre: boolean;
      photo: boolean;
      collisionInZone: boolean;
      cameraClip: boolean;
    } = null;
    if (i.kind === "hasar_iddiasi" && i.recordId) {
      const rec = recs.find((r) => r.id === i.recordId);
      if (rec && i.zone) {
        evidence = {
          recordedPre: rec.damages.some((d) => d.zone === i.zone && d.origin === "pre"),
          photo: rec.photos.some((a) => PHOTO_COVERS[a]?.includes(i.zone as string)),
          collisionInZone: rec.damages.some((d) => d.zone === i.zone && d.origin === "shift"),
          cameraClip: events.some((e) => e.recordId === rec.id && e.kind === "carpisma" && e.cameras.some((c) => ONLINE.includes(c))),
        };
      }
    }
    return { ...i, evidence };
  });

  return { shift, records, lost, incidents: incidentDTO, events, ledger: led };
}

// ---------- ana giriş ----------
type Body = { type: string } & Record<string, unknown>;
type Out = { ok: boolean; message?: string; kind?: Note["kind"]; data?: Record<string, unknown>; notes?: Note[] };
const err = (message: string): Out => ({ ok: false, message, kind: "error" });
const good = (message: string, data?: Record<string, unknown>, kind: Note["kind"] = "ok"): Out => ({ ok: true, message, kind, data });

export async function act(body: Body): Promise<ActResult> {
  let out: Out;
  try {
    out = await run(body);
  } catch (e) {
    console.error(e);
    out = err("Beklenmeyen bir hata oluştu. İşlem geri alındı; lütfen tekrar deneyin.");
  }
  return { ...out, state: await getState() };
}

async function run(b: Body): Promise<Out> {
  const sh = await ensureShift();
  const clock = sh.clock;
  const num = (k: string) => Number(b[k]);

  switch (b.type) {
    case "load":
      return { ok: true };

    case "reset": {
      await db.delete(valetRecords);
      await db.delete(lostItems);
      await db.delete(incidents);
      await db.delete(eventLog);
      await db.delete(ledger);
      await db.delete(shiftState);
      await db.insert(shiftState).values({ id: 1 });
      return good("Yeni oyun hazır.");
    }

    case "start": {
      if (sh.status === "active") return { ok: true };
      if (sh.status === "ended") return err("Bu vardiya bitti. Yeni oyun başlatın.");
      const notes: Note[] = [];
      let next = sh.nextArrival;
      while (next < SCHEDULE.length && SCHEDULE[next].at <= clock) {
        notes.push(await spawnArrival(next, clock));
        next++;
      }
      await shiftUpd({ status: "active", nextArrival: next, startClock: clock });
      await addLedger(clock, "maas", "oyuncu", 0, "Vardiya başladı");
      await promoteQueue(clock);
      return { ok: true, message: "Vardiya başladı. İyi çalışmalar!", kind: "ok", notes };
    }

    case "tick": {
      if (sh.status !== "active") return { ok: true };
      const minutes = Math.max(1, Math.min(60, num("minutes") || 1));
      const notes: Note[] = [];
      let c = clock;
      let next = sh.nextArrival;
      const recs = await db.select().from(valetRecords).where(ne(valetRecords.status, "closed"));
      const held = recs.some((r) => r.templateId === "murat" && r.entryAt === null && sh.day === 1 && ["queue", "checkin"].includes(r.status));
      if (held && next > 0) {
        return { ok: true, data: { held: true } };
      }
      for (let i = 0; i < minutes; i++) {
        c++;
        while (next < SCHEDULE.length && SCHEDULE[next].at <= c) {
          notes.push(await spawnArrival(next, c));
          next++;
        }
        const occ = await db.select().from(valetRecords).where(eq(valetRecords.status, "occupied"));
        for (const r of occ) {
          if (r.entryAt !== null && r.entryAt + r.plannedStay <= c) {
            const reqAt = r.entryAt + r.plannedStay;
            await upd(r.id, { status: "requested", requestedAt: reqAt });
            await addEvent(reqAt, "talep", r, `${r.customerName} aracını istedi (Park Yeri ${r.spaceNo}).`, undefined, ["K5"]);
            notes.push({ text: `🔔 ${r.customerName} aracını istiyor: Park Yeri ${r.spaceNo} (${fmtClock(reqAt)})`, kind: "warn" });
          }
        }
        await promoteQueue(c);
      }
      await shiftUpd({ clock: c, nextArrival: next });
      return { ok: true, notes };
    }

    case "talk": {
      const rec = await getRec(num("id"));
      if (!rec) return err("Kayıt bulunamadı.");
      const codes = (b.codes as string[]) ?? [];
      const merged: InstructionEntry[] = [...rec.instructions];
      for (const code of codes) {
        if (INSTRUCTIONS[code] && !merged.some((m) => m.code === code)) merged.push({ code, text: INSTRUCTIONS[code].text });
      }
      await upd(rec.id, {
        instructions: merged,
        talked: true,
        tariffStated: rec.tariffStated || Boolean(b.tariff),
        inspectTogether: rec.inspectTogether || Boolean(b.inspect),
        trust: rec.trust + (num("trust") || 0),
        patience: rec.patience + (num("patience") || 0),
      });
      return good("Müşteri isteği araç kaydına işlendi.");
    }

    case "inspect": {
      const rec = await getRec(num("id"));
      if (!rec) return err("Kayıt bulunamadı.");
      const zone = String(b.zone);
      const inspected = rec.inspected.includes(zone) ? rec.inspected : [...rec.inspected, zone];
      await upd(rec.id, { inspected });
      const found = rec.trueDamages.find((d) => d.zone === zone);
      return {
        ok: true,
        message: found ? `${zoneLabel(zone)}: ${found.type} görüldü.` : `${zoneLabel(zone)}: hasar görünmüyor.`,
        kind: found ? "warn" : "info",
      };
    }

    case "addDamage": {
      const rec = await getRec(num("id"));
      if (!rec) return err("Kayıt bulunamadı.");
      const zone = String(b.zone);
      const truth = rec.trueDamages.find((d) => d.zone === zone);
      if (!rec.inspected.includes(zone) || !truth) return err("Önce bu bölgeyi inceleyin; yalnızca gördüğünüz hasar kayda eklenebilir.");
      if (rec.damages.some((d) => d.zone === zone && d.origin === "pre")) return err("Bu hasar zaten kayıtlı.");
      const entry: DamageEntry = { ...truth, origin: "pre", minute: clock };
      await upd(rec.id, { damages: [...rec.damages, entry] });
      return good(`Kayda eklendi: ${zoneLabel(zone)} – ${truth.type} (giriş öncesi hasar).`);
    }

    case "photo": {
      const rec = await getRec(num("id"));
      if (!rec) return err("Kayıt bulunamadı.");
      const angle = String(b.angle);
      if (rec.photos.includes(angle)) return err("Bu açıdan fotoğraf zaten çekildi.");
      await upd(rec.id, { photos: [...rec.photos, angle] });
      return good(`📷 ${angle} açıdan referans fotoğrafı çekildi.`);
    }

    case "tariff": {
      await upd(num("id"), { tariffStated: true });
      return good("Tarife müşteriye bildirildi.");
    }

    case "assign": {
      const rec = await getRec(num("id"));
      if (!rec || rec.status !== "checkin") return err("Bu araç şu anda park yeri atamaya uygun değil.");
      const no = num("spaceNo");
      if (!(no >= 1 && no <= 15)) return err("Geçersiz park yeri.");
      if (!rec.talked) return err("Önce müşteriyi karşılayıp konuşun (isteklerini kayda alın).");
      if (!rec.tariffStated) return err("Park yeri vermeden önce tarifeyi müşteriye bildirin.");
      if (sh.heldKey !== null) return err(`Elinizde zaten ${sh.heldKey} numaralı bir anahtar var. Önce onu kancaya asın.`);
      const taken = await db
        .select()
        .from(valetRecords)
        .where(and(eq(valetRecords.spaceNo, no), ne(valetRecords.status, "closed")));
      if (taken.length) return err(`Park Yeri ${no} başka bir araca ayrılmış. Lütfen müsait bir yer seçin.`);
      let warn = "";
      let violations = rec.violations;
      for (const ins of rec.instructions) {
        if (ins.code === "kenar" && !EDGE_SPACES.includes(no)) { violations++; warn = " ⚠ Müşteri kenarda bir yer istemişti."; }
        if (ins.code === "yakin" && !EXIT_NEAR_SPACES.includes(no)) { violations++; warn = " ⚠ Müşteri çıkışa yakın bir yer istemişti."; }
      }
      try {
        await upd(rec.id, {
          spaceNo: no,
          status: "reserved",
          keyState: "hand",
          entryAt: clock,
          ticketNo: 1000 + rec.id,
          violations,
        });
      } catch {
        return err(`Park Yeri ${no} zaten başka bir araca atanmış.`);
      }
      await shiftUpd({ heldKey: no });
      await addEvent(clock, "giris", { ...rec, spaceNo: no }, `${rec.plate} plakalı araç kabul edildi, Park Yeri ${no}.`, { x: -17, z: rec.slot === 0 ? -3.6 : 3.6 });
      return {
        ok: true,
        kind: warn ? "warn" : "ok",
        message: `Park Yeri ${no} atandı. Giriş: ${fmtClock(clock)}. Anahtar etiketi #${no} elinizde.${warn}`,
        data: { spaceNo: no },
      };
    }

    case "hook": {
      const no = num("spaceNo");
      if (sh.heldKey === null) return err("Elinizde asılacak bir anahtar yok.");
      if (sh.heldKey !== no) return err(`Elinizdeki anahtar #${sh.heldKey} etiketli; ${no} numaralı kancaya asılamaz.`);
      const rec = (await db.select().from(valetRecords).where(and(eq(valetRecords.spaceNo, no), ne(valetRecords.status, "closed"))))[0];
      if (!rec) return err("Bu anahtara ait aktif kayıt yok.");
      if (!["reserved", "occupied", "requested"].includes(rec.status)) return err("Bu anahtar müşteriye teslim edilecek, kancaya asılmaz.");
      await upd(rec.id, { keyState: "hook" });
      await shiftUpd({ heldKey: null });
      return good(`Anahtar #${no} kanca ${no}'e asıldı.`);
    }

    case "takeKey": {
      const no = num("spaceNo");
      if (sh.heldKey !== null) return err(`Elinizde zaten #${sh.heldKey} anahtarı var.`);
      const rec = (await db.select().from(valetRecords).where(and(eq(valetRecords.spaceNo, no), ne(valetRecords.status, "closed"))))[0];
      if (!rec || rec.keyState !== "hook") return err(`Kanca ${no} boş.`);
      if (rec.status === "reserved") {
        await upd(rec.id, { status: "parking", keyState: "use" });
        await shiftUpd({ heldKey: no });
        return good(`Anahtar #${no} alındı. Aracı Park Yeri ${no}'e park edin.`);
      }
      if (rec.status === "requested") {
        await upd(rec.id, { status: "retrieving", keyState: "use" });
        await shiftUpd({ heldKey: no });
        return good(`Anahtar #${no} alındı. Aracı teslim alanına getirin.`);
      }
      return err("Müşteri henüz aracını istemedi; bu anahtar şimdilik kancada kalmalı.");
    }

    case "parked": {
      const rec = await getRec(num("id"));
      if (!rec || rec.status !== "parking") return err("Bu araç park işlemi için uygun durumda değil.");
      const q = Math.max(0, Math.min(100, Math.round(num("quality") || 0)));
      await upd(rec.id, { status: "occupied", slot: null, keyState: "hand", parkQuality: q, itemNoticed: Boolean(rec.itemName) });
      await addEvent(clock, "park", rec, `${rec.plate} Park Yeri ${rec.spaceNo}'e park edildi (park kalitesi %${q}).`, undefined, rec.spaceNo! <= 8 ? ["K2", "K3"] : ["K2", "K4"]);
      const label = q >= 80 ? "Mükemmel park!" : q >= 50 ? "Park tamam, biraz daha düzgün olabilirdi." : "Park yeri çizgilerine tam oturmadı.";
      return { ok: true, kind: q >= 50 ? "ok" : "warn", message: `Araç Park Yeri ${rec.spaceNo}'e park edildi. ${label} Anahtarı kancaya asın.` };
    }

    case "delivered": {
      const rec = await getRec(num("id"));
      if (!rec || rec.status !== "retrieving") return err("Bu araç teslim işlemi için uygun durumda değil.");
      const used = (await db.select().from(valetRecords).where(inArray(valetRecords.status, ["ready", "payment"]))).map((r) => r.handSlot);
      const free = [0, 1].find((s) => !used.includes(s));
      if (free === undefined) return err("Teslim alanı dolu. Önce bekleyen müşterinin ödemesini alın.");
      await upd(rec.id, { status: "ready", handSlot: free, readyAt: clock, keyState: "hand" });
      await addEvent(clock, "teslim", rec, `${rec.plate} teslim alanına getirildi (bekleme: ${fmtDuration(clock - (rec.requestedAt ?? clock))}).`, { x: 12, z: free === 0 ? -3.6 : 3.6 });
      const tpl = TEMPLATES[rec.templateId];
      if (tpl?.claimZone && !rec.claimRaised) {
        await upd(rec.id, { claimRaised: true });
        await db.insert(incidents).values({
          kind: "hasar_iddiasi",
          recordId: rec.id,
          spaceNo: rec.spaceNo,
          plate: rec.plate,
          zone: tpl.claimZone,
          minute: clock,
          title: `Hasar iddiası: ${rec.customerName}`,
          detail: `${tpl.lines.claim} (${zoneLabel(tpl.claimZone)})`,
        });
        return { ok: true, kind: "warn", message: `⚠ ${rec.customerName} ${zoneLabel(tpl.claimZone)} bölgesinde hasar iddia ediyor. Olay Raporları'nı inceleyin.`, data: { handSlot: free, claim: true } };
      }
      return { ok: true, kind: "ok", message: "Araç teslim alanında. Müşteriyle konuşup ödemeyi alın.", data: { handSlot: free } };
    }

    case "collision": {
      const rec = await getRec(num("id"));
      if (!rec) return { ok: true };
      const speed = num("speed") || 1;
      const zone = String(b.zone);
      const type = speed < 2 ? "Çizik" : speed < 4 ? "Göçük" : "Kırık far / stop";
      const spec = VEHICLES[rec.vehicleId];
      const cost = Math.max(50, round10(spec.valueFactor * (60 + speed * 35)));
      const pos = { x: num("x") || 0, z: num("z") || 0 };
      const dmg: DamageEntry = { zone, type, origin: "shift", minute: clock, note: "Vardiya sırasında oluştu" };
      const existing = rec.damages.some((d) => d.zone === zone && d.origin === "shift");
      await upd(rec.id, {
        damages: existing ? rec.damages : [...rec.damages, dmg],
        collisions: rec.collisions + 1,
        patience: rec.patience - 1,
      });
      const cams = camerasFor(pos.x, pos.z);
      const rec2 = b.otherId ? await getRec(num("otherId")) : undefined;
      const hasCam = cams.some((c) => ONLINE.includes(c));
      await addEvent(clock, "carpisma", rec, `Çarpışma: ${rec.plate} – ${zoneLabel(zone)} (${type}).${rec2 ? ` Diğer araç: ${rec2.plate}.` : ""}`, pos);
      await db.insert(incidents).values({
        kind: "carpisma", recordId: rec.id, spaceNo: rec.spaceNo, plate: rec.plate, zone, minute: clock,
        title: `Çarpışma bildirimi: ${rec.plate}`,
        detail: `${zoneLabel(zone)} bölgesinde ${type.toLowerCase()}. Hasar bedeli ${fmtTL(cost)}. ${hasCam ? "Kamera kaydı mevcut." : "Bu bölge kameralarla izlenmiyor (kör nokta)."}`,
        status: "cozuldu", outcome: "Rapor edildi, hasar bedeli maaşınızdan düşüldü.", cost,
      });
      await addLedger(clock, "tazminat", "oyuncu", -cost, `Hasar bedeli: ${rec.plate} – ${zoneLabel(zone)}`);
      let total = cost;
      if (rec2) {
        const spec2 = VEHICLES[rec2.vehicleId];
        const cost2 = Math.max(50, round10(spec2.valueFactor * (60 + speed * 35)));
        const z2 = String(b.otherZone || "on_tampon");
        await upd(rec2.id, {
          damages: [...rec2.damages, { zone: z2, type, origin: "shift", minute: clock, note: "Vardiya sırasında oluştu" }],
          collisions: rec2.collisions + 1,
        });
        await addLedger(clock, "tazminat", "oyuncu", -cost2, `Hasar bedeli: ${rec2.plate} – ${zoneLabel(z2)}`);
        total += cost2;
      }
      return { ok: true, kind: "error", message: `💥 Çarpışma kaydedildi: ${zoneLabel(zone)} – ${type}. Hasar bedeli: ${fmtTL(total)}.` };
    }

    case "logItem": {
      const rec = await getRec(num("id"));
      if (!rec || !rec.itemName || !rec.itemNoticed) return err("Kayda alınacak açıkta bir eşya yok.");
      if (rec.itemLogged) return err("Bu eşya zaten kayıtlı.");
      const count = (await db.select().from(lostItems)).length;
      await db.insert(lostItems).values({
        recordId: rec.id, spaceNo: rec.spaceNo, plate: rec.plate, customerName: rec.customerName,
        name: rec.itemName, foundWhere: rec.itemWhere ?? "Araç içi", foundAt: clock,
        recordedBy: "Siz (Vale)", cabinetSlot: (count % 12) + 1,
      });
      await upd(rec.id, { itemLogged: true });
      await addEvent(clock, "esya", rec, `${rec.plate} içinde ${rec.itemName.toLowerCase()} bulundu; kayıt altına alındı.`, undefined, ["K5"]);
      return good(`${rec.itemName} kayıt altına alındı ve kayıp eşya dolabına kondu (Göz ${(count % 12) + 1}).`);
    }

    case "returnItem": {
      const item = (await db.select().from(lostItems).where(eq(lostItems.id, num("itemId"))))[0];
      if (!item) return err("Eşya kaydı bulunamadı.");
      if (item.returned) return err("Bu eşya zaten iade edildi.");
      await db.update(lostItems).set({ returned: true, returnedAt: clock }).where(eq(lostItems.id, item.id));
      const rec = await getRec(item.recordId);
      if (rec && rec.status !== "closed") await upd(rec.id, { trust: rec.trust + 2 });
      if (rec && rec.status === "closed") await shiftUpd({ reputation: Math.min(100, sh.reputation + 1) });
      await addEvent(clock, "esya", rec ?? null, `${item.name} sahibine iade edildi (${item.plate}).`, undefined, ["K5"]);
      return good(`${item.name} ${item.customerName} adlı müşteriye iade edildi.`);
    }

    case "inform": {
      const rec = await getRec(num("id"));
      if (!rec) return err("Kayıt bulunamadı.");
      if (rec.informed) return good("Müşteri zaten bilgilendirildi.", undefined, "info");
      await upd(rec.id, { informed: true, patience: rec.patience + 1 });
      return good("Müşteri bilgilendirildi; beklemeyi daha iyi karşılayacak.");
    }

    case "pay": {
      const rec = await getRec(num("id"));
      if (!rec || rec.status !== "ready") return err("Ödeme için araç teslim alanında hazır olmalı.");
      if (sh.heldKey !== rec.spaceNo) return err("Anahtar elinizde değil. Önce aracı kendiniz getirmelisiniz.");
      const openClaim = (await db.select().from(incidents).where(and(eq(incidents.recordId, rec.id), eq(incidents.status, "acik"))))[0];
      if (openClaim) return err("Müşteri, hasar iddiası çözülmeden ödeme yapmak istemiyor. Olay Raporları sekmesinden inceleyin.");
      const tpl = TEMPLATES[rec.templateId];
      const mins = (rec.requestedAt ?? clock) - (rec.entryAt ?? clock);
      const total = calcFee(mins);
      const method = String(b.method);
      let change = 0;
      let given = 0;
      if (method === "kart") {
        if (tpl?.cardFailFirst && rec.cardFails === 0) {
          await upd(rec.id, { cardFails: 1 });
          return { ok: false, kind: "error", message: "Kart reddedildi: işlem onaylanmadı. Tekrar deneyin veya nakit seçin.", data: { cardFail: true } };
        }
      } else if (method === "nakit") {
        given = total === 0 ? 0 : cashGiven(total);
        change = given - total;
        if (num("change") !== change) return err(`Para üstü hatalı. Müşteri ${fmtTL(given)} verdi, tutar ${fmtTL(total)}.`);
      } else return err("Geçersiz ödeme yöntemi.");

      // Memnuniyet
      const wait = (rec.readyAt ?? clock) - (rec.requestedAt ?? clock);
      const waitPenalty = Math.min(45, Math.max(0, wait - 8) * (1 + (tpl?.urgency ?? 0.5) * 2) * (rec.informed ? 0.5 : 1));
      const lostRows = await db.select().from(lostItems).where(eq(lostItems.recordId, rec.id));
      const itemUnreturned = lostRows.some((l) => !l.returned);
      const itemMissed = rec.itemNoticed && !rec.itemLogged;
      let score = 72 + rec.trust * 3 + rec.patience * 2 - waitPenalty - rec.collisions * 12 - rec.violations * 10;
      if ((rec.parkQuality ?? 60) >= 80) score += 5;
      else if ((rec.parkQuality ?? 60) < 50) score -= 5;
      if (itemUnreturned) score -= 8;
      if (itemMissed) score -= 12;
      if (rec.inspectTogether) score += 3;
      if (rec.photos.length >= 4) score += 3;
      score = Math.max(0, Math.min(100, Math.round(score)));
      const rating = Math.max(1, Math.min(5, Math.round(score / 20)));
      let tip = 0;
      if (score >= 85) tip = round5(total * (0.08 + (tpl?.generosity ?? 0.4) * 0.2));
      else if (score >= 70) tip = round5(total * (tpl?.generosity ?? 0.4) * 0.1);
      if (total === 0 && score >= 85 && (tpl?.generosity ?? 0) > 0.6) tip = 10;
      if (tip === 0 && score >= 85) tip = 5;

      const receiptNo = sh.receiptCounter + 1;
      const receipt = {
        no: String(receiptNo).padStart(6, "0"),
        business: BUSINESS_NAME,
        date: fmtDate(sh.day),
        time: fmtClock(clock),
        customer: rec.customerName,
        vehicle: VEHICLES[rec.vehicleId].name,
        plate: rec.plate,
        spaceNo: rec.spaceNo,
        entry: fmtClock(rec.entryAt ?? 0),
        request: fmtClock(rec.requestedAt ?? 0),
        duration: fmtDuration(mins),
        total,
        method: method === "kart" ? "Kart" : "Nakit",
        given: method === "nakit" ? given : null,
        change: method === "nakit" ? change : null,
        ticketNo: rec.ticketNo,
      };
      await upd(rec.id, {
        status: "closed", closedAt: clock, keyState: "customer", paymentMethod: receipt.method,
        total, tip, rating, score, receipt, handSlot: null,
      });
      await shiftUpd({
        heldKey: null,
        receiptCounter: receiptNo,
        reputation: Math.max(0, Math.min(100, sh.reputation + Math.round((score - 70) / 8))),
      });
      await addLedger(clock, "otopark", "isletme", total, `Otopark ücreti: ${rec.plate} (Park Yeri ${rec.spaceNo}, ${fmtDuration(mins)})`);
      if (tip > 0) await addLedger(clock, "bahsis", "oyuncu", tip, `Bahşiş: ${rec.customerName}`);
      await addEvent(clock, "odeme", rec, `${rec.plate} ödeme tamamlandı: ${fmtTL(total)} (${receipt.method}). Park Yeri ${rec.spaceNo} ve kanca ${rec.spaceNo} boşaldı.`, undefined, ["K5"]);
      if (itemMissed || itemUnreturned || score < 55) {
        await db.insert(incidents).values({
          kind: "sikayet", recordId: rec.id, spaceNo: rec.spaceNo, plate: rec.plate, minute: clock,
          title: `Müşteri şikayeti: ${rec.customerName}`,
          detail: itemMissed
            ? "Müşteri, araçta unuttuğu eşyanın kayda alınmadığını bildirdi."
            : itemUnreturned
              ? "Müşteri kayıtlı eşyasını almadan ayrıldı; eşya dolapta bekliyor."
              : `Müşteri hizmetten memnun kalmadı (memnuniyet %${score}).`,
        });
      }
      return {
        ok: true, kind: "ok",
        message: `Ödeme alındı: ${fmtTL(total)} (${receipt.method}). Park Yeri ${rec.spaceNo} ve kanca ${rec.spaceNo} artık müsait.${tip ? ` Bahşiş: ${fmtTL(tip)}.` : ""}`,
        data: { receipt, tip, score, rating },
      };
    }

    case "resolveIncident": {
      const inc = (await db.select().from(incidents).where(eq(incidents.id, num("id"))))[0];
      if (!inc || inc.status !== "acik") return err("Bu olay zaten kapatılmış.");
      const rec = inc.recordId ? await getRec(inc.recordId) : undefined;
      const choice = String(b.choice);
      const spec = rec ? VEHICLES[rec.vehicleId] : undefined;
      const fullCost = Math.max(100, round10((spec?.valueFactor ?? 1) * 220));
      let outcome = "";
      let cost = 0;
      let rep = 0;
      let warn = 0;
      if (inc.kind === "hasar_iddiasi" && rec && inc.zone) {
        const recordedPre = rec.damages.some((d) => d.zone === inc.zone && d.origin === "pre");
        const shiftHit = rec.damages.some((d) => d.zone === inc.zone && d.origin === "shift");
        if (choice === "show_records") {
          if (recordedPre) { outcome = "Giriş kaydı ve fotoğraflar gösterildi; hasarın önceden var olduğu kanıtlandı. Müşteri yatıştı."; rep = 3; }
          else if (shiftHit) { outcome = "Hasarın vardiya sırasında oluştuğu kayıtlarla görüldü. Tam tazminat ödendi."; cost = fullCost; rep = -2; }
          else { outcome = "Giriş kaydında bu hasar yoktu; kanıt yetersiz. Müşteriyle yarı yarıya uzlaşıldı."; cost = Math.round(fullCost / 2); rep = -1; }
        } else if (choice === "pay") {
          outcome = "Özür dilendi ve tazminat ödendi (hizmet telafisi). Müşteri memnun ayrıldı."; cost = fullCost; rep = 1;
        } else {
          if (recordedPre) { outcome = "İddia kayıtla reddedildi; müşteri hasarın eski olduğunu kabul etti."; rep = 2; }
          else { outcome = "Kanıt gösterilmeden reddedildi. Müşteri şirkete şikayet etti; yönetici uyarısı aldınız."; rep = -5; warn = 1; cost = fullCost; }
        }
      } else if (inc.kind === "sikayet") {
        const t = rec?.total ?? 0;
        if (choice === "compensate") { cost = 0; outcome = "Özür dilendi ve ücretin %20'si iade edildi."; rep = 2; if (t) await addLedger(clock, "iade", "isletme", -Math.round(t * 0.2), `Hizmet telafisi iadesi: ${inc.plate}`); }
        else if (choice === "apologize") { outcome = "Samimi bir özür ve açıklama yapıldı. Müşteri yatıştı."; rep = 1; }
        else { outcome = "Şikayet yanıtsız bırakıldı."; rep = -3; warn = 1; }
      } else {
        outcome = "Olay kapatıldı.";
      }
      await db.update(incidents).set({ status: "cozuldu", outcome, cost }).where(eq(incidents.id, inc.id));
      if (cost > 0) await addLedger(clock, "tazminat", "oyuncu", -cost, `Tazminat: ${inc.title}`);
      if (rep || warn) await shiftUpd({ reputation: Math.max(0, Math.min(100, sh.reputation + rep)), warnings: sh.warnings + warn });
      return { ok: true, kind: rep >= 0 && cost === 0 ? "ok" : "warn", message: outcome };
    }

    case "weather": {
      const w = String(b.weather);
      if (["acik", "yagmur", "sis"].includes(w)) await shiftUpd({ weather: w });
      return { ok: true };
    }

    case "endShift": {
      if (sh.status !== "active") return err("Aktif bir vardiya yok.");
      const open = await db.select().from(valetRecords).where(ne(valetRecords.status, "closed"));
      const unfinished = open.length;
      const led0 = await db.select().from(ledger);
      if (unfinished > 0) {
        await addLedger(clock, "ceza", "oyuncu", -150 * unfinished, `Teslim edilmeyen ${unfinished} araç için kesinti`);
      }
      const recs = await db.select().from(valetRecords).where(eq(valetRecords.status, "closed"));
      const inc = await db.select().from(incidents);
      const lost = await db.select().from(lostItems);
      const avg = recs.length ? Math.round(recs.reduce((a, r) => a + (r.score ?? 0), 0) / recs.length) : 0;
      const avgStars = recs.length ? recs.reduce((a, r) => a + (r.rating ?? 0), 0) / recs.length : 0;
      const bonus = avgStars >= 4 && recs.length >= 3 ? 200 : 0;
      await addLedger(clock, "maas", "oyuncu", 1200, "Vardiya maaşı");
      if (bonus) await addLedger(clock, "bonus", "oyuncu", bonus, "İtibar primi: yüksek müşteri memnuniyeti");
      const led = await db.select().from(ledger);
      const sum = (kind: string, party?: string) => led.filter((l) => l.kind === kind && (!party || l.party === party)).reduce((a, l) => a + l.amount, 0);
      const net = led.filter((l) => l.party === "oyuncu").reduce((a, l) => a + l.amount, 0);
      const collisions = recs.reduce((a, r) => a + r.collisions, 0);
      let grade = "C";
      const gp = avg - collisions * 5 - unfinished * 10 - sh.warnings * 8;
      if (gp >= 85) grade = "A"; else if (gp >= 72) grade = "B"; else if (gp >= 55) grade = "C"; else grade = "D";
      const fired = sh.reputation < 20 || sh.warnings >= 3;
      const report = {
        vehicles: recs.length,
        unfinished,
        worked: clock - sh.startClock,
        revenue: sum("otopark"),
        tips: sum("bahsis"),
        salary: 1200,
        bonus,
        compensation: -sum("tazminat"),
        penalties: -sum("ceza") - sum("iade"),
        net,
        damageIncidents: inc.filter((i) => i.kind === "carpisma").length,
        claims: inc.filter((i) => i.kind === "hasar_iddiasi").length,
        complaints: inc.filter((i) => i.kind === "sikayet").length,
        satisfaction: avg,
        stars: Math.round(avgStars * 10) / 10,
        lostTotal: lost.length,
        lostReturned: lost.filter((l) => l.returned).length,
        grade,
        fired,
        reputation: sh.reputation,
        ledgerCount: led0.length,
      };
      await shiftUpd({ status: "ended", report });
      return { ok: true, kind: "ok", message: "Vardiya sona erdi.", data: { report } };
    }
  }
  return err("Bilinmeyen işlem.");
}

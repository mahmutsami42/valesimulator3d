import { sql } from "drizzle-orm";
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type DamageEntry = {
  zone: string;
  type: string;
  origin: "pre" | "shift" | "customer";
  minute: number;
  note?: string;
};

export type InstructionEntry = { code: string; text: string };

export const shiftState = pgTable("shift_state", {
  id: integer("id").primaryKey().default(1),
  status: text("status").notNull().default("idle"), // idle | active | ended
  day: integer("day").notNull().default(1),
  clock: integer("clock").notNull().default(720), // dakika (00:00'dan itibaren)
  startClock: integer("start_clock").notNull().default(720),
  reputation: integer("reputation").notNull().default(60),
  warnings: integer("warnings").notNull().default(0),
  heldKey: integer("held_key"),
  weather: text("weather").notNull().default("acik"),
  nextArrival: integer("next_arrival").notNull().default(0),
  receiptCounter: integer("receipt_counter").notNull().default(0),
  plateCounter: integer("plate_counter").notNull().default(0),
  report: jsonb("report"),
});

export const valetRecords = pgTable(
  "valet_records",
  {
    id: serial("id").primaryKey(),
    templateId: text("template_id").notNull(),
    customerName: text("customer_name").notNull(),
    vehicleId: text("vehicle_id").notNull(),
    plate: text("plate").notNull(),
    color: text("color").notNull(),
    spaceNo: integer("space_no"),
    status: text("status").notNull().default("queue"),
    slot: integer("slot"),
    handSlot: integer("hand_slot"),
    ticketNo: integer("ticket_no"),
    arrivedAt: integer("arrived_at").notNull(),
    entryAt: integer("entry_at"),
    plannedStay: integer("planned_stay").notNull(),
    requestedAt: integer("requested_at"),
    readyAt: integer("ready_at"),
    closedAt: integer("closed_at"),
    keyState: text("key_state").notNull().default("customer"), // customer | hand | hook | use
    instructions: jsonb("instructions").$type<InstructionEntry[]>().notNull().default([]),
    damages: jsonb("damages").$type<DamageEntry[]>().notNull().default([]),
    trueDamages: jsonb("true_damages").$type<DamageEntry[]>().notNull().default([]),
    inspected: jsonb("inspected").$type<string[]>().notNull().default([]),
    photos: jsonb("photos").$type<string[]>().notNull().default([]),
    tariffStated: boolean("tariff_stated").notNull().default(false),
    talked: boolean("talked").notNull().default(false),
    inspectTogether: boolean("inspect_together").notNull().default(false),
    informed: boolean("informed").notNull().default(false),
    trust: integer("trust").notNull().default(0),
    patience: integer("patience").notNull().default(0),
    violations: integer("violations").notNull().default(0),
    collisions: integer("collisions").notNull().default(0),
    parkQuality: integer("park_quality"),
    cardFails: integer("card_fails").notNull().default(0),
    paymentMethod: text("payment_method"),
    total: integer("total"),
    tip: integer("tip"),
    rating: integer("rating"),
    score: integer("score"),
    receipt: jsonb("receipt"),
    itemName: text("item_name"),
    itemWhere: text("item_where"),
    itemNoticed: boolean("item_noticed").notNull().default(false),
    itemLogged: boolean("item_logged").notNull().default(false),
    claimRaised: boolean("claim_raised").notNull().default(false),
  },
  (t) => [
    // Aynı numaralı park yerine aynı anda yalnızca bir aktif kayıt bağlanabilir.
    uniqueIndex("active_space_unique")
      .on(t.spaceNo)
      .where(sql`${t.status} <> 'closed' and ${t.spaceNo} is not null`),
  ],
);

export const lostItems = pgTable("lost_items", {
  id: serial("id").primaryKey(),
  recordId: integer("record_id").notNull(),
  spaceNo: integer("space_no"),
  plate: text("plate").notNull(),
  customerName: text("customer_name").notNull(),
  name: text("name").notNull(),
  foundWhere: text("found_where").notNull(),
  foundAt: integer("found_at").notNull(),
  recordedBy: text("recorded_by").notNull(),
  cabinetSlot: integer("cabinet_slot").notNull(),
  returned: boolean("returned").notNull().default(false),
  returnedAt: integer("returned_at"),
});

export const incidents = pgTable("incidents", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(), // hasar_iddiasi | sikayet | carpisma | uyari
  recordId: integer("record_id"),
  spaceNo: integer("space_no"),
  plate: text("plate"),
  zone: text("zone"),
  minute: integer("minute").notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  status: text("status").notNull().default("acik"), // acik | cozuldu
  outcome: text("outcome"),
  cost: integer("cost").notNull().default(0),
});

export const eventLog = pgTable("event_log", {
  id: serial("id").primaryKey(),
  minute: integer("minute").notNull(),
  kind: text("kind").notNull(),
  recordId: integer("record_id"),
  spaceNo: integer("space_no"),
  plate: text("plate"),
  text: text("text").notNull(),
  x: integer("x"),
  z: integer("z"),
  cameras: jsonb("cameras").$type<string[]>().notNull().default([]),
});

export const ledger = pgTable("ledger", {
  id: serial("id").primaryKey(),
  minute: integer("minute").notNull(),
  kind: text("kind").notNull(), // otopark | bahsis | maas | tazminat | ceza | bonus | iade
  party: text("party").notNull(), // oyuncu | isletme
  amount: integer("amount").notNull(),
  description: text("description").notNull(),
});

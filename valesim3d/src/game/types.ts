import type { ActResult } from "@/server/engine";

export type GameState = ActResult["state"];
export type RecordDTO = GameState["records"][number];
export type LostDTO = GameState["lost"][number];
export type IncidentDTO = GameState["incidents"][number];
export type EventDTO = GameState["events"][number];
export type LedgerDTO = GameState["ledger"][number];
export type ShiftDTO = GameState["shift"];

export type Settings = {
  sound: boolean;
  voice: boolean;
  mirrors: boolean;
  assist: boolean;
  textSize: number; // 0..2
  sensitivity: number; // 1..5
  subtitles: boolean;
};

export type Toast = { id: number; text: string; kind: "info" | "ok" | "warn" | "error" };

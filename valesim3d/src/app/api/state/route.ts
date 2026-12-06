import { getState } from "@/server/engine";

export const dynamic = "force-dynamic";

export async function GET() {
  const state = await getState();
  return Response.json({ ok: true, state });
}

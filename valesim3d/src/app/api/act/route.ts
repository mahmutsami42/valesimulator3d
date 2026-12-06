import { act } from "@/server/engine";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.type !== "string") {
    return Response.json({ ok: false, message: "Geçersiz istek." }, { status: 400 });
  }
  const result = await act(body);
  return Response.json(result);
}

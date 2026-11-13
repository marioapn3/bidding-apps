import { db } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";
export async function GET() {
  try {
    await requireAdmin();
    return Response.json(
      db
        .prepare(
          "SELECT payment_instructions,pickup_instructions FROM app_settings WHERE id='papandayan'",
        )
        .get(),
    );
  } catch (e) {
    return jsonError(e);
  }
}
export async function PATCH(req: Request) {
  try {
    const a = await requireAdmin();
    const b = await req.json();
    if (
      typeof b.payment_instructions !== "string" ||
      typeof b.pickup_instructions !== "string" ||
      b.payment_instructions.length > 4000 ||
      b.pickup_instructions.length > 4000
    )
      throw new ApiError(400, "Petunjuk pembayaran/pengambilan tidak valid.");
    db.prepare(
      "UPDATE app_settings SET payment_instructions=?,pickup_instructions=? WHERE id='papandayan'",
    ).run(b.payment_instructions.trim(), b.pickup_instructions.trim());
    audit(a.id, "UPDATE_PAYMENT_SETTINGS", "auction");
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}

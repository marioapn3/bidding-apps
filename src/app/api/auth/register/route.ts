import { createBidder } from "@/lib/users";
import { jsonError } from "@/lib/auth";
import { rateLimit } from "@/lib/util";
export async function POST(req: Request) {
  try {
    rateLimit(
      `register:${req.headers.get("x-forwarded-for")?.split(",")[0] || "local"}`,
      5,
      3600000,
    );
    createBidder(await req.json(), null);
    return Response.json(
      {
        message:
          "Pendaftaran diterima. Tunggu verifikasi admin sebelum login dan bidding.",
      },
      { status: 201 },
    );
  } catch (e) {
    return jsonError(e);
  }
}

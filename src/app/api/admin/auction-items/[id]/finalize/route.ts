import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
export async function POST() {
  try {
    await requireAdmin();
    throw new ApiError(
      410,
      "Pemenang dialokasikan otomatis per unit. Periksa dan rilis hasil melalui halaman periode.",
    );
  } catch (e) {
    return jsonError(e);
  }
}

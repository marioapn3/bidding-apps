import bcrypt from "bcryptjs";
import { db, uid, now } from "./db";
import { ApiError } from "./auth";
import { audit } from "./util";

export function normalizePhone(value: unknown) {
  if (typeof value !== "string" || !/^[+()0-9 .-]+$/.test(value))
    throw new ApiError(400, "Nomor WhatsApp tidak valid.");
  let phone = value.replace(/[^0-9]/g, "");
  if (phone.startsWith("0")) phone = "62" + phone.slice(1);
  if (!/^[1-9][0-9]{7,14}$/.test(phone))
    throw new ApiError(
      400,
      "Gunakan nomor WhatsApp beserta kode negara, misalnya 628123456789.",
    );
  return phone;
}
export function validateIdentity(
  fullName: unknown,
  phoneValue: unknown,
  exceptId = "",
) {
  if (
    typeof fullName !== "string" ||
    fullName.trim().length < 3 ||
    fullName.length > 150
  )
    throw new ApiError(400, "Nama lengkap minimal 3 karakter, maksimal 150.");
  const name = fullName.normalize("NFKC").trim().replace(/\s+/g, " ");
  const phone = normalizePhone(phoneValue);
  if (
    db
      .prepare("SELECT 1 FROM users WHERE (phone=? OR username=?) AND id!=?")
      .get(phone, phone, exceptId)
  )
    throw new ApiError(409, "Nomor WhatsApp sudah dipakai akun lain.");
  const others = db
    .prepare("SELECT full_name FROM users WHERE role='BIDDER' AND id!=?")
    .all(exceptId) as { full_name: string }[];
  if (
    others.some(
      (u) =>
        u.full_name
          .normalize("NFKC")
          .trim()
          .replace(/\s+/g, " ")
          .toLowerCase() === name.toLowerCase(),
    )
  )
    throw new ApiError(
      409,
      "Nama sudah terdaftar. Hubungi admin untuk pemeriksaan akun ganda.",
    );
  return { name, phone };
}
export function createBidder(
  body: Record<string, unknown>,
  actorId: string | null,
) {
  const password = body.password;
  if (
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 128
  )
    throw new ApiError(400, "Password harus 8–128 karakter.");
  const hash = bcrypt.hashSync(password, 10);
  return db
    .transaction(() => {
      const { name, phone } = validateIdentity(body.full_name, body.phone);
      const id = uid();
      db.prepare(
        "INSERT INTO users(id,full_name,username,phone,email,password_hash,role,status,verified_at,created_at,updated_at) VALUES (?,?,?,?,?,?,'BIDDER',?,?,?,?)",
      ).run(id, name, phone, phone, null, hash, "PENDING", null, now(), now());
      audit(actorId, actorId ? "CREATE_USER" : "REGISTER_USER", "user", id);
      return id;
    })
    .immediate();
}

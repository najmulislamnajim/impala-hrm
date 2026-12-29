import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password.normalize(), salt, 64)).toString("hex")}`;
}
export async function checkPassword(password: string, stored: string | null) {
  // An account without a password still costs one hash, so timing does not reveal it.
  const [salt, hash] = (stored ?? `${"0".repeat(32)}:${"0".repeat(128)}`).split(":");
  const got = await derive(password.normalize(), Buffer.from(salt, "hex"), 64);
  return timingSafeEqual(got, Buffer.from(hash, "hex")) && stored !== null;
}

const secretKey = () => {
  const s = process.env.APP_SECRET;
  if (!s) throw new Error("APP_SECRET is missing.");
  return createHash("sha256").update(s).digest();
};
/** Encrypts integration secrets at rest with AES-256-GCM. */
export function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return `sealed:${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
}
export function unseal(text: string) {
  if (!text.startsWith("sealed:")) return text;
  const raw = Buffer.from(text.slice(7), "base64");
  const d = createDecipheriv("aes-256-gcm", secretKey(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}

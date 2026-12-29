import { createHmac, timingSafeEqual } from "node:crypto";

const mac = (s: string) => createHmac("sha256", process.env.APP_SECRET ?? "").update(`calendar:${s}`).digest("base64url");
/** A private calendar address. It can only read one person's own calendar. */
export const calendarToken = (userId: string) => `${userId}.${mac(userId)}`;
export function calendarUser(token: string) {
  const [id, sig = ""] = token.split(".");
  const good = Buffer.from(mac(id));
  const got = Buffer.from(sig);
  return process.env.APP_SECRET && good.length === got.length && timingSafeEqual(good, got) ? id : null;
}

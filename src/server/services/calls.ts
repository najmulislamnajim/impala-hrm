import { eq } from "drizzle-orm";
import { db, integrations } from "@/db";
import { unseal } from "../crypto";

/** Settings of a connected integration with its secrets readable, or null when it is off. */
export async function connection(key: string) {
  const [row] = await db.select().from(integrations).where(eq(integrations.key, key));
  if (!row || row.status !== "connected") return null;
  return Object.fromEntries(Object.entries(row.config).map(([k, v]) => [k, unseal(v)]));
}
const json = async (r: Response) => {
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(`The service answered ${r.status}.`);
  return body;
};

export async function microsoftToken(c: Record<string, string>) {
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, { method: "POST", body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }), signal: AbortSignal.timeout(10_000) });
  return String((await json(r)).access_token);
}
export async function googleToken(c: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: "refresh_token" }), signal: AbortSignal.timeout(10_000) });
  return String((await json(r)).access_token);
}

/** Makes a real Meet or Teams link when that service is connected. Otherwise the host pastes one. */
export async function joinLink(provider: string, title: string, startsAt: Date, durationMin: number): Promise<string> {
  const ends = new Date(startsAt.getTime() + durationMin * 60_000);
  try {
    if (provider === "meet") {
      const c = await connection("google");
      if (!c) return "";
      const r = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1", { method: "POST", headers: { authorization: `Bearer ${await googleToken(c)}`, "content-type": "application/json" }, body: JSON.stringify({ summary: title, start: { dateTime: startsAt.toISOString() }, end: { dateTime: ends.toISOString() }, conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } } }), signal: AbortSignal.timeout(10_000) });
      return String((await json(r)).hangoutLink ?? "");
    }
    if (provider === "teams") {
      const c = await connection("entra");
      if (!c?.organiserId) return "";
      const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(c.organiserId)}/onlineMeetings`, { method: "POST", headers: { authorization: `Bearer ${await microsoftToken(c)}`, "content-type": "application/json" }, body: JSON.stringify({ subject: title, startDateTime: startsAt.toISOString(), endDateTime: ends.toISOString() }), signal: AbortSignal.timeout(10_000) });
      return String((await json(r)).joinWebUrl ?? "");
    }
  } catch (e) {
    console.error("Could not make a meeting link:", e instanceof Error ? e.message : e);
  }
  return "";
}

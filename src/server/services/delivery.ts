import { asc, eq } from "drizzle-orm";
import nodemailer from "nodemailer";
import { db, outbox } from "@/db";
import { connection } from "./calls";

/** Only the real Slack and Microsoft addresses are allowed, so a saved URL can't reach into the office network. */
const ALLOWED = { slack: /^hooks\.slack\.com$/, teams: /(^|\.)(logic\.azure\.com|webhook\.office\.com|api\.powerplatform\.com)$/ };
export async function postWebhook(kind: "slack" | "teams", url: string, title: string, body: string) {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error("This is not a valid web address."); }
  if (u.protocol !== "https:" || !ALLOWED[kind].test(u.hostname)) throw new Error(`This is not a ${kind === "slack" ? "Slack" : "Teams"} webhook address.`);
  const payload = kind === "slack" ? { text: `*${title}*\n${body}` } : { type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: { type: "AdaptiveCard", version: "1.4", body: [{ type: "TextBlock", weight: "Bolder", text: title, wrap: true }, { type: "TextBlock", text: body, wrap: true }] } }] };
  const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), redirect: "error", signal: AbortSignal.timeout(10_000) }).catch(() => { throw new Error("The service can't be reached."); });
  if (!r.ok) throw new Error(`The service answered ${r.status}.`);
}

/** Puts a message in the queue for each connected chat channel. */
export async function postToChat(subject: string, body: string) {
  for (const channel of ["slack", "teams"] as const) if (await connection(channel)) await db.insert(outbox).values({ channel, recipient: channel, subject, body });
}

/** Sends what can be sent. Messages for a channel without settings stay queued. */
export async function deliverOutbox() {
  const rows = await db.select().from(outbox).where(eq(outbox.status, "queued")).orderBy(asc(outbox.createdAt)).limit(100);
  const mail = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;
  const out = { sent: 0, failed: 0, waiting: 0 };
  for (const m of rows) {
    const hook = m.channel === "email" ? null : await connection(m.channel);
    if (m.channel === "email" ? !mail : !hook) { out.waiting++; continue; }
    try {
      if (m.channel === "email") await mail!.sendMail({ from: process.env.MAIL_FROM ?? "Impala HRMS <hr@localhost>", to: m.recipient, subject: m.subject, text: m.body });
      else await postWebhook(m.channel, hook!.webhookUrl, m.subject, m.body);
      await db.update(outbox).set({ status: "sent", sentAt: new Date(), error: null }).where(eq(outbox.id, m.id));
      out.sent++;
    } catch (e) {
      await db.update(outbox).set({ status: "failed", error: e instanceof Error ? e.message.slice(0, 300) : "failed" }).where(eq(outbox.id, m.id));
      out.failed++;
    }
  }
  return out;
}

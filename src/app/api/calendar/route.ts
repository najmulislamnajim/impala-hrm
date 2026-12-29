import { and, eq, gte } from "drizzle-orm";
import { db, holidays, interviews, leaveRequests, leaveTypes, meetings } from "@/db";
import { addDays, instant, today } from "@/lib/dates";
import { calendarUser } from "@/server/links";
import { viewerByUser } from "@/server/session";

const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
const stamp = (d: Date) => `${d.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
const flat = (d: string) => d.replaceAll("-", "");

/** One person's 1:1s, interviews, time off and holidays. Google Calendar, Outlook and Apple Calendar can subscribe to it. */
export async function GET(req: Request) {
  const id = calendarUser(new URL(req.url).searchParams.get("token") ?? "");
  const v = id && /^[0-9a-f-]{36}$/.test(id) ? await viewerByUser(id) : null;
  if (!v) return new Response("This calendar link is not valid.", { status: 404 });
  const from = addDays(today(), -60);
  const [ms, is, ls, hs] = await Promise.all([
    db.select().from(meetings).where(and(gte(meetings.startsAt, instant(from, "00:00")), eq(meetings.status, "scheduled"))),
    db.select().from(interviews).where(and(gte(interviews.startsAt, instant(from, "00:00")), eq(interviews.status, "scheduled"))),
    db.select({ l: leaveRequests, name: leaveTypes.name }).from(leaveRequests).innerJoin(leaveTypes, eq(leaveRequests.typeId, leaveTypes.id)).where(and(eq(leaveRequests.employeeId, v.id), eq(leaveRequests.status, "approved"), gte(leaveRequests.to, from))),
    db.select().from(holidays).where(gte(holidays.date, from)),
  ]);
  const timed = (uid: string, title: string, at: Date, min: number, url = "") => ["BEGIN:VEVENT", `UID:${uid}@impala-hrm`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(at)}`, `DTEND:${stamp(new Date(at.getTime() + min * 60_000))}`, `SUMMARY:${esc(title)}`, ...(url ? [`URL:${url}`] : []), "END:VEVENT"];
  const allDay = (uid: string, title: string, a: string, b: string) => ["BEGIN:VEVENT", `UID:${uid}@impala-hrm`, `DTSTAMP:${stamp(new Date())}`, `DTSTART;VALUE=DATE:${flat(a)}`, `DTEND;VALUE=DATE:${flat(addDays(b, 1))}`, `SUMMARY:${esc(title)}`, "END:VEVENT"];
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Impala HRM//EN", "X-WR-CALNAME:Impala HRMS",
    ...ms.filter((m) => m.hostId === v.id || m.participantIds.includes(v.id)).flatMap((m) => timed(m.id, m.title, m.startsAt, m.durationMin, m.joinUrl)),
    ...is.filter((i) => i.interviewerIds.includes(v.id)).flatMap((i) => timed(i.id, "Interview", i.startsAt, i.durationMin, i.joinUrl)),
    ...ls.flatMap(({ l, name }) => allDay(l.id, name, l.from, l.to)), ...hs.flatMap((h) => allDay(h.id, h.name, h.date, h.date)), "END:VCALENDAR"];
  return new Response(lines.join("\r\n"), { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=900" } });
}

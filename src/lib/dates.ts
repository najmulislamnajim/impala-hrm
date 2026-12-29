
/** The whole product runs on Bangladesh time. Calendar days are plain "YYYY-MM-DD" strings. */
export const ZONE = "Asia/Dhaka";
const DAY = 86_400_000;

const parts = (d: Date) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  return Object.fromEntries(f.map((p) => [p.type, p.value])) as Record<"year" | "month" | "day" | "hour" | "minute", string>;
};
export const dayOf = (d: Date) => {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}`;
};
export const timeOf = (d: Date) => {
  const p = parts(d);
  return `${p.hour}:${p.minute}`;
};
export const today = () => dayOf(new Date());
/** A local day and "HH:MM" as an instant. Bangladesh has no daylight saving. */
export const instant = (day: string, time: string) => new Date(`${day}T${time}:00+06:00`);

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) => new Date(utc(day) + n * DAY).toISOString().slice(0, 10);
export const addMonths = (day: string, n: number) => {
  const d = new Date(utc(day));
  const wanted = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(wanted, last));
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);
export const weekday = (day: string) => new Date(utc(day)).getUTCDay();
export const monthOf = (day: string) => day.slice(0, 7);
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => addDays(addMonths(`${month}-01`, 1), -1);
export const lastMonths = (n: number, from = today()) => Array.from({ length: n }, (_, i) => monthOf(addMonths(monthStart(monthOf(from)), i - n + 1)));
export const eachDay = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 800; d = addDays(d, 1)) out.push(d);
  return out;
};
/** Work weeks run Saturday to Friday. */
export const weekStart = (day: string) => addDays(day, -((weekday(day) + 1) % 7));

const show = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts });
export const fmtDay = (day?: string | null) => (day ? show({ day: "numeric", month: "short", year: "numeric" }).format(utc(day)) : "");
export const fmtShort = (day?: string | null) => (day ? show({ day: "numeric", month: "short" }).format(utc(day)) : "");
export const fmtWeekday = (day: string) => show({ weekday: "short" }).format(utc(day));
export const fmtMonth = (month: string) => show({ month: "long", year: "numeric" }).format(utc(`${month}-01`));
export const fmtMonthShort = (month: string) => show({ month: "short" }).format(utc(`${month}-01`));
export const fmtTime = (d?: Date | null) => (d ? new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" }).format(d) : "");
export const fmtClock = (hhmm?: string | null) => (hhmm ? fmtTime(instant("2026-01-01", hhmm)) : "");
export const fmtDateTime = (d?: Date | null) => (d ? `${fmtShort(dayOf(d))}, ${fmtTime(d)}` : "");
export const ago = (d: Date) => {
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.round(min / 60)} h ago`;
  if (min < 10_080) return `${Math.round(min / 1440)} d ago`;
  return fmtDay(dayOf(d));
};
export const serviceLength = (from: string, to = today()) => {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  const months = Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
  return { years: Math.floor(months / 12), months: months % 12, total: months };
};
export const fmtService = (from: string, to?: string) => {
  const s = serviceLength(from, to);
  return [s.years && `${s.years} yr`, s.months && `${s.months} mo`].filter(Boolean).join(" ") || "Under a month";
};

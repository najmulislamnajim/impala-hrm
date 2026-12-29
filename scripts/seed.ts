/** Fills the database with demo data. It clears every table of this app first, so another machine has to be named in SEED_HOST. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as t from "@/db";
import { db, pool } from "@/db";
import { addDays, addMonths, daysBetween, eachDay, instant, lastMonths, monthOf, monthStart, today, weekday, weekStart } from "@/lib/dates";
import { ALL_PERMISSIONS, type Permission } from "@/lib/permissions";
import { INTEGRATIONS } from "@/lib/integrations";
import { makeCommitteeKeys, sealReport, openCommitteeKey, caseKeyForCommittee, sealText } from "@/lib/trust-crypto";
import { hashPassword, sha256 } from "@/server/crypto";
import { chainHash } from "@/server/modules/care";
import { refreshKpis, scoreReview } from "@/server/modules/growth";
import { addCandidate } from "@/server/modules/hiring";
import { payOnFor, payRun, saveRun } from "@/server/services/payroll";
import { deployApps, startWorkflow, sendLetter } from "@/server/services/people";
import { saveSetting } from "@/server/settings";
import { PEOPLE } from "./seed/people";
import { COURSES, KNOWLEDGE, LETTERS, POLICIES } from "./seed/text";

const target = new URL(process.env.DATABASE_URL!);
const host = target.hostname.replace(/^\[|\]$/g, "");
if (!["localhost", "127.0.0.1", "::1"].includes(host) && process.env.SEED_HOST !== host) {
  console.error(`The seed clears every Impala HRM table, and this database is on another machine:\n  ${host}, database ${target.pathname.slice(1)}\nIf you are sure nothing in it matters, run:\n  SEED_HOST=${host} npm run db:seed`);
  process.exit(1);
}
const PASSWORD = process.env.SEED_PASSWORD;
if (!PASSWORD) throw new Error("Set SEED_PASSWORD in .env.local first.");

// The same numbers on every run, so demos and screenshots stay alike.
let state = 20270101;
const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
const now = today();
const year = Number(now.slice(0, 4));
const ago = (n: number) => addDays(now, -n);
const ahead = (n: number) => addDays(now, n);
const by = <T, K extends keyof T>(rows: T[], key: K) => new Map(rows.map((r) => [r[key], r]));
/** The next working day at head office, on or after a date. */
const workday = (d: string) => (weekday(d) === 5 ? addDays(d, 2) : weekday(d) === 6 ? addDays(d, 1) : d);

// Only this app's tables, in case the database holds something else too.
const tables = Object.values(t).filter((x) => is(x, PgTable)).map((x) => `"${getTableName(x)}"`);
await db.execute(sql.raw(`truncate ${tables.join(", ")}`));

/* ---------- company ---------- */
await saveSetting("company", { name: "Radiant group", tagline: "People, pay and care in one place", address: "SKS Tower, Mohakhali, Dhaka 1206", noticeDays: 60 });
const COMPANIES: [string, string, string, string, string, number][] = [
  ["rpl", "Radiant Pharmaceuticals", "Pharmaceuticals", "Tablets, capsules and powder for suspension", "violet", 84_000_000], ["rnl", "Radiant Nutraceuticals", "Nutraceuticals", "Nutrition and health products", "mint", 9_500_000],
  ["pml", "Pharmacil", "Pharmacil", "Medicines and healthcare products", "sky", 12_000_000], ["jbl", "Jenphar Bangladesh", "Jenphar", "Medicines, with a separate cephalosporin unit", "pink", 21_000_000],
  ["nvl", "Nevian Lifescience", "Nevian", "Medicines", "peach", 33_000_000], ["rcl", "Radiant Care", "Care", "Personal, home and baby care", "yellow", 6_400_000], ["rdl", "Radiant Distributions", "Distributions", "Distribution to pharmacies and hospitals", "lavender", 7_800_000],
  ["rom", "Radiant Oncos Molbiol", "Oncos Molbiol", "Molecular and diagnostic lab", "sky", 0], ["rbc", "Radiant Business Consortium", "Business Consortium", "Group business", "violet", 0], ["rei", "Radiant Export Import Enterprise", "Export Import", "Export and import", "mint", 0],
  ["rjm", "Radiant Jute Mills", "Jute Mills", "Jute goods", "yellow", 0], ["spl", "Shamutshuk Printers", "Shamutshuk", "Printing", "pink", 0], ["asl", "Aeromate Services", "Aeromate", "Services", "peach", 0], ["aal", "Aerowing Aviation", "Aerowing", "Aviation", "lavender", 0],
];
const companies = new Map((await db.insert(t.companies).values(COMPANIES.map(([, name, short, work, color, netProfit]) => ({ name, short, work, color, netProfit, address: "SKS Tower, Mohakhali, Dhaka 1206" }))).returning()).map((c, i) => [COMPANIES[i][0], c]));
// Map points are near each area and are only used to try the location check.
const sites = by(await db.insert(t.sites).values([
  { name: "HQ Mohakhali", address: "Mohakhali, Dhaka", weekend: [5, 6], startTime: "09:00", endTime: "18:00", lat: 23.7781, lng: 90.4057, radiusM: 250 },
  { name: "Tongi plant", address: "BSCIC, Tongi, Gazipur", startTime: "06:00", endTime: "14:00", lat: 23.8915, lng: 90.4023, radiusM: 400, isFactory: true },
  { name: "Tongi Nutra plant", address: "Tongi, Gazipur", startTime: "08:00", endTime: "17:00", lat: 23.8952, lng: 90.4071, radiusM: 300, isFactory: true },
  { name: "Sreepur plant", address: "Sreepur, Gazipur", startTime: "06:00", endTime: "14:00", lat: 24.2005, lng: 90.4712, radiusM: 400, isFactory: true },
  { name: "Nevian Tongi plant", address: "Tongi, Gazipur", startTime: "06:00", endTime: "14:00", lat: 23.8874, lng: 90.3989, radiusM: 400, isFactory: true },
  { name: "Sonargaon factory", address: "Sonargaon, Narayanganj", startTime: "08:00", endTime: "17:00", lat: 23.6489, lng: 90.6028, radiusM: 400, isFactory: true },
  { name: "Distribution depot", address: "Tejgaon, Dhaka", startTime: "09:00", endTime: "18:00", lat: 23.7639, lng: 90.3999, radiusM: 100 },
  { name: "Field", address: "Route plan", startTime: "09:30", endTime: "18:00", radiusM: 0 },
]).returning(), "name");
const deptNames = [...new Set(PEOPLE.map((p) => p[5]))].sort();
const depts = by(await db.insert(t.departments).values(deptNames.map((name) => ({ name }))).returning(), "name");
const dept = (n: string) => depts.get(n)!.id;
const site = (n: string) => sites.get(n)!.id;

/* ---------- roles and people ---------- */
const team: Permission[] = ["leave.approve", "attendance.approve", "tasks.team", "performance.team", "hiring.interview", "expenses.approve", "reports.view"];
await db.insert(t.roles).values([
  { id: "hr_admin", name: "HR admin", description: "Full access to every module and setting.", scope: "all", permissions: ["*"], isSystem: true },
  { id: "director", name: "Director", description: "Sees the whole group and approves payroll.", scope: "all", permissions: [...team, "people.salary", "payroll.approve", "performance.manage", "hiring.manage", "compliance.manage", "wellbeing.insights"], isSystem: true },
  { id: "hr_officer", name: "HR officer", description: "Runs daily HR work. No pay approval.", scope: "all", permissions: ALL_PERMISSIONS.filter((p) => !["payroll.approve", "companies.manage", "admin.roles", "admin.settings", "trustline.cases", "ai.manage", "tech.manage"].includes(p)), isSystem: true },
  { id: "finance", name: "Finance", description: "Payroll, claims, invoices and benefits.", scope: "all", permissions: ["people.salary", "payroll.manage", "expenses.approve", "invoices.manage", "benefits.manage", "reports.view", "leave.approve", "tasks.team", "performance.team"], isSystem: true },
  { id: "it_admin", name: "IT admin", description: "Devices, apps, integrations and the audit trail.", scope: "all", permissions: ["tech.manage", "tasks.team", "admin.audit", "leave.approve", "performance.team"], isSystem: true },
  { id: "manager", name: "Manager", description: "Their own team, including people below them.", scope: "team", includeIndirect: true, permissions: [...team, "rota.manage"], isSystem: true },
  { id: "employee", name: "Employee", description: "Their own profile, time, pay and growth.", scope: "self", permissions: [], isSystem: true },
]);
const roleOf: Record<string, string> = { "RG-014": "hr_admin", "RG-001": "director", "RG-058": "hr_officer", "RG-031": "finance", "RG-037": "it_admin" };
const bosses = new Set(PEOPLE.map((p) => p[9]).filter(Boolean));
const LEADS = ["RG-001", "RG-014", "RG-022", "RG-031", "RG-201", "RG-221"];
const SKILLS: Record<string, string[]> = { Production: ["Production planning", "GMP", "Line balancing"], Packaging: ["Blister packing", "Line clearance", "Carton packing"], Tablet: ["Compression", "Granulation", "GMP"], Capsule: ["Capsule filling", "GMP"], Cephalosporin: ["Dry syrup filling", "Sterile handling"], "Quality Assurance": ["GMP documents", "Deviation and CAPA", "Audits"], "Quality Control": ["HPLC", "Stability testing"], "Human Resources": ["Labour law", "Hiring", "Payroll"], Finance: ["Accounts", "VAT and tax", "Excel"], IT: ["TypeScript", "Networks", "Support"], Marketing: ["Product launch", "Market research"], Field: ["Doctor visits", "Product knowledge"], Distribution: ["Cold chain", "Route planning"], Management: ["Operations", "Strategy"] };
const ids = new Map<string, string>();
for (const p of PEOPLE) ids.set(p[0], crypto.randomUUID());
const E = (code: string) => ids.get(code)!;
const emailOf = (name: string) => `${name.toLowerCase().split(" ").slice(0, 2).join(".")}@radiant.example`;
const rows = PEOPLE.map(([code, name, nameBn, gender, company, department, title, titleBn, s, manager, joined, grade, gross, pay, account, phone, blood, pf, invest, status], i) => {
  // The two new people joined recently whenever the seed runs.
  const joinedOn = code === "RG-151" ? ago(88) : code === "RG-152" ? ago(43) : joined;
  return {
    id: E(code), code, name, nameBn, gender, companyId: companies.get(company)!.id, departmentId: dept(department), siteId: site(s), title, titleBn, managerId: manager ? E(manager) : null, joinedOn, grade, gross,
    seniority: LEADS.includes(code) ? ("lead" as const) : bosses.has(code) || title.startsWith("Senior") ? ("senior" as const) : gross < 20000 || status === "probation" ? ("junior" as const) : ("mid" as const),
    probationEndsOn: status === "probation" ? addDays(addMonths(joinedOn, 6), -1) : null, payMethod: pay, payAccount: account.replace("••", "XX"), phone: phone.replace("•••", "XXX"), blood, pf, taxInvestment: invest,
    email: emailOf(name), dob: `${1974 + ((i * 7) % 27)}-${String(1 + ((i * 5) % 12)).padStart(2, "0")}-${String(1 + ((i * 11) % 28)).padStart(2, "0")}`, nid: `XXXX XXX ${318 + i * 7}`, tin: grade === "staff" ? `XXXXXXXX ${2046 + i * 71}` : "",
    address: pick(["Uttara, Dhaka", "Mirpur, Dhaka", "Tongi, Gazipur", "Banani, Dhaka", "Sreepur, Gazipur"]), emergencyName: pick(["Brother", "Sister", "Spouse", "Father", "Mother"]), emergencyPhone: `01XXX-XXX${100 + i * 13}`,
    skills: SKILLS[department] ?? [], languages: grade === "staff" ? ["Bangla", "English"] : ["Bangla"], interests: [pick(["Cricket", "Cooking", "Gardening", "Music"]), pick(["Travel", "Reading", "Football", "Photography"])], status: status === "probation" ? ("probation" as const) : ("active" as const),
    bio: `${title} in ${department}.`,
  };
});
// Managers first, because each person points to their manager.
const done = new Set<string>();
for (let left = rows; left.length; ) { const ready = left.filter((r) => !r.managerId || done.has(r.managerId)); await db.insert(t.employees).values(ready); ready.forEach((r) => done.add(r.id)); left = left.filter((r) => !done.has(r.id)); }
// People who left, so turnover and past staff are visible.
const gone = await db.insert(t.employees).values([["RG-090", "Shafiq Ahmed", "M", "Packaging", "Packaging Operator", "Tongi plant", "worker", 16200, 70, "Took a job closer to home"], ["RG-095", "Mousumi Roy", "F", "Quality Control", "QC Analyst", "Tongi plant", "staff", 43000, 160, "Moved abroad to study"], ["RG-098", "Nayeem Khan", "M", "Marketing", "Product Executive", "HQ Mohakhali", "staff", 50000, 250, "Better pay elsewhere"]].map(([code, name, gender, d, title, s, grade, gross, left, exitReason]) => ({ code: code as string, name: name as string, gender: gender as "M", companyId: companies.get("rpl")!.id, departmentId: dept(d as string), siteId: site(s as string), title: title as string, managerId: E("RG-022"), joinedOn: "2022-03-01", grade: grade as "staff", gross: gross as number, status: "exited" as const, exitOn: ago(left as number), exitReason: exitReason as string }))).returning();
const people = by(rows, "code");
const P = (code: string) => people.get(code)!;
const hash = await hashPassword(PASSWORD);
await db.insert(t.users).values(rows.map((r) => ({ email: r.email, passwordHash: hash, employeeId: r.id, roleId: roleOf[r.code] ?? (bosses.has(r.code) ? "manager" : "employee") })));
await db.insert(t.employeeEvents).values([...rows.map((r) => ({ employeeId: r.id, date: r.joinedOn, type: "joined", title: `Joined as ${r.title}` })), ...rows.filter((r) => r.joinedOn < "2022").map((r) => ({ employeeId: r.id, date: `${year - 1}-07-01`, type: "increment", title: "Yearly increment", detail: "8% increase", byId: E("RG-014") })), ...gone.map((g) => ({ employeeId: g.id, date: g.exitOn!, type: "exit", title: "Left the company", detail: g.exitReason! })),
  { employeeId: E("RG-121"), date: `${year - 2}-01-01`, type: "promotion", title: "Promoted to Senior Granulation Operator", byId: E("RG-022") }, { employeeId: E("RG-071"), date: `${year - 1}-01-01`, type: "promotion", title: "Promoted to Senior QA Officer", byId: E("RG-022") }, { employeeId: E("RG-241"), date: `${year - 2}-04-01`, type: "transfer", title: "Moved to Radiant Nutraceuticals", byId: E("RG-014") }]);

/* ---------- time off ---------- */
const types = by(await db.insert(t.leaveTypes).values([
  { key: "casual", name: "Casual leave", color: "sky", daysPerYear: 10, maxPerRequest: 3, policy: "For short personal matters. It does not carry forward." },
  { key: "sick", name: "Sick leave", color: "pink", daysPerYear: 14, policy: "Bring a doctor's note for more than 2 days in a row." },
  { key: "earned", name: "Earned leave", color: "mint", daysPerYear: 20, daysPerYearFactory: 24, minServiceMonths: 12, carryForward: 40, policy: "Open after one year of service. Unused days carry forward up to 40." },
  { key: "maternity", name: "Maternity leave", color: "lavender", daysPerYear: 120, gender: "F", minServiceMonths: 6, countsHolidays: true, policy: "60 days before and 60 days after the birth." },
  { key: "paternity", name: "Paternity leave", color: "peach", daysPerYear: 5, gender: "M", minServiceMonths: 6, policy: "Use it within one month of the birth." },
  { key: "unpaid", name: "Unpaid leave", color: "yellow", daysPerYear: 30, paid: false, policy: "When your paid days are used up." },
]).returning(), "key");
await db.insert(t.holidays).values([[`${year}-12-16`, "Victory Day"], [`${year}-12-25`, "Christmas Day"], ["2027-02-21", "Language Martyrs' Day"], ["2027-03-09", "Eid-ul-Fitr holiday", 1], ["2027-03-10", "Eid-ul-Fitr", 1], ["2027-03-11", "Eid-ul-Fitr holiday", 1], ["2027-03-26", "Independence Day"], ["2027-04-14", "Pohela Boishakh"], ["2027-05-01", "May Day"], ["2027-05-16", "Eid-ul-Azha holiday", 1], ["2027-05-17", "Eid-ul-Azha", 1], ["2027-05-18", "Eid-ul-Azha holiday", 1], ["2027-08-05", "July Uprising Day"], ["2027-10-10", "Bijoya Dashami"], ["2027-12-16", "Victory Day"]].map(([date, name, moon]) => ({ date: date as string, name: name as string, moon: Boolean(moon) }))).onConflictDoNothing();
const off = new Set((await db.select().from(t.holidays)).map((h) => h.date));
const works = (r: (typeof rows)[number], d: string) => !off.has(d) && ![...sites.values()].find((s) => s.id === r.siteId)!.weekend.includes(weekday(d));
const nextWork = (r: (typeof rows)[number], d: string) => { while (!works(r, d)) d = addDays(d, 1); return d; };
type Leave = typeof t.leaveRequests.$inferInsert;
const leave: Leave[] = [];
const book = (code: string, key: string, from: string, days: number, reason: string, status: Leave["status"] = "approved") => {
  const r = P(code);
  const a = nextWork(r, from);
  let to = a;
  if (key === "maternity") to = addDays(a, days - 1);
  else for (let n = 1; n < days; n++) to = nextWork(r, addDays(to, 1));
  if (leave.some((l) => l.employeeId === r.id && l.from <= to && l.to >= a)) return;
  leave.push({ employeeId: r.id, typeId: types.get(key)!.id, from: a, to, days, reason, status, createdAt: instant(addDays(a, -int(4, 12)) > now ? now : addDays(a, -int(4, 12)), "10:00"), ...(status === "pending" ? {} : { decidedById: r.managerId, decidedAt: instant(addDays(a, -2) > now ? now : addDays(a, -2), "11:00"), decisionNote: status === "declined" ? "No one can cover the shift. Please choose another day." : "" }) });
};
book("RG-127", "maternity", ago(48), 120, "60 days before and 60 days after the birth");
book("RG-052", "unpaid", ago(5), 2, "Family matter, my balance is used up");
book("RG-037", "casual", ago(15), 2, "Family programme");
book("RG-226", "sick", now, 1, "Fever");
book("RG-133", "casual", ago(20), 1, "Personal work", "declined");
book("RG-105", "casual", ahead(3), 2, "My younger sister's wedding in Mymensingh", "pending");
book("RG-121", "earned", ahead(6), 5, "Visiting my village home in Kurigram", "pending");
book("RG-043", "sick", ahead(1), 1, "Dental appointment", "pending");
book("RG-207", "casual", ahead(2), 1, "My child's school admission", "pending");
book("RG-058", "earned", ahead(9), 3, "Trip with family", "pending");
book("RG-031", "earned", ahead(12), 4, "Holiday in Cox's Bazar");
for (const r of rows) for (let n = 0; n < (r.joinedOn > ago(100) ? 0 : int(2, 5)); n++) { const key = pick(["casual", "sick", "casual", "earned"]); book(r.code, key, addDays(`${year}-01-10`, int(0, Math.max(10, daysBetween(`${year}-01-10`, ago(8))))), key === "earned" ? int(2, 5) : int(1, 2), pick(["Personal work", "Family programme", "Not feeling well", "Home visit", "Doctor's visit"])); }
await db.insert(t.leaveRequests).values(leave);
await db.insert(t.approvalRules).values([{ name: "Short sick leave", entity: "leave", limit: 1, grade: "any", active: false }, { name: "Small travel claims", entity: "expense", limit: 500, grade: "any" }]);

/* ---------- shifts, attendance and overtime ---------- */
const shifts = by(await db.insert(t.shifts).values([{ code: "M", name: "Morning", start: "06:00", end: "14:00", color: "yellow" }, { code: "E", name: "Evening", start: "14:00", end: "22:00", color: "sky" }, { code: "N", name: "Night", start: "22:00", end: "06:00", color: "lavender", night: true }, { code: "G", name: "General", start: "08:00", end: "17:00", color: "mint" }]).returning(), "code");
const shiftStaff = rows.filter((r) => r.grade === "worker" || ["RG-071", "RG-204"].includes(r.code));
const rota: (typeof t.rotaEntries.$inferInsert)[] = [];
for (const [i, r] of shiftStaff.entries()) for (const w of [-2, -1, 0, 1, 2]) for (let d = 0; d < 7; d++) {
  const date = addDays(weekStart(now), w * 7 + d);
  // The week after next is a draft, with some open places left to fill.
  if (w === 2 && rnd() < 0.35) continue;
  const day = ["RG-243", "RG-264", "RG-144"].includes(r.code) ? "G" : i % 4 === 3 ? (w % 2 ? "E" : "M") : "M";
  rota.push({ employeeId: r.id, date, siteId: r.siteId, shiftId: weekday(date) === 5 ? null : shifts.get(day)!.id, published: w < 2 });
}
await db.insert(t.rotaEntries).values(rota);
await db.insert(t.shiftNeeds).values([["Packaging", "M", 4], ["Packaging", "E", 1], ["Tablet", "M", 3], ["Tablet", "E", 1], ["Capsule", "M", 1], ["Cephalosporin", "M", 1]].map(([d, s, need]) => ({ departmentId: dept(d as string), shiftId: shifts.get(s as string)!.id, need: need as number })));

const min = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const lateRate: Record<string, number> = { "RG-037": 0.22, "RG-118": 0.18, "RG-226": 0.14, "RG-133": 0.12, "RG-209": 0.1 };
const absentRate: Record<string, number> = { "RG-133": 0.11, "RG-209": 0.05, "RG-118": 0.05 };
const days: (typeof t.attendanceDays.$inferInsert)[] = [];
const events: (typeof t.attendanceEvents.$inferInsert)[] = [];
const startDay = monthStart(lastMonths(6)[0]);
for (const r of rows) {
  const s = [...sites.values()].find((x) => x.id === r.siteId)!;
  for (const date of eachDay(r.joinedOn > startDay ? r.joinedOn : startDay, now)) {
    const plan = rota.find((x) => x.employeeId === r.id && x.date === date);
    if (plan ? !plan.shiftId : !works(r, date)) continue;
    if (leave.some((l) => l.status === "approved" && l.employeeId === r.id && l.from <= date && l.to >= date)) continue;
    const shift = plan?.shiftId ? [...shifts.values()].find((x) => x.id === plan.shiftId)! : null;
    const start = instant(date, shift?.start ?? s.startTime);
    const length = min(shift?.end ?? s.endTime) - min(shift?.start ?? s.startTime);
    const roll = rnd();
    const absent = roll < (absentRate[r.code] ?? 0.012);
    const late = !absent && roll < (absentRate[r.code] ?? 0.012) + (lateRate[r.code] ?? 0.035);
    if (absent) { if (date < now) days.push({ employeeId: r.id, date, status: "absent" }); continue; }
    const lateMin = late ? int(18, 55) : 0;
    const inAt = new Date(start.getTime() + (late ? lateMin : int(-14, 8)) * 60_000);
    if (inAt > new Date()) continue;
    const outAt = new Date(start.getTime() + (length + int(-4, 25)) * 60_000);
    const open = outAt > new Date();
    const method = r.siteId === site("Field") || r.siteId === site("Distribution depot") ? "mobile" : s.isFactory ? "fingerprint" : "face";
    days.push({ employeeId: r.id, date, inAt, outAt: open ? null : outAt, method, status: late ? "late" : "present", lateMin, workedMin: open ? 0 : Math.round((outAt.getTime() - inAt.getTime()) / 60_000), onSite: r.siteId === site("Field") ? null : true, lateReviewed: late && date < ago(4) ? pick(["excused", "confirmed"] as const) : null });
    if (date >= ago(7)) { events.push({ employeeId: r.id, at: inAt, type: "Clocked in", detail: late ? `${lateMin} min late` : "" }); if (!open) events.push({ employeeId: r.id, at: outAt, type: "Clocked out" }); }
  }
}
for (let i = 0; i < days.length; i += 1000) await db.insert(t.attendanceDays).values(days.slice(i, i + 1000));
await db.insert(t.attendanceEvents).values(events);
const workers = rows.filter((r) => r.grade === "worker" && r.code !== "RG-127");
const ot: (typeof t.overtimeRequests.$inferInsert)[] = [];
for (const r of workers) for (const m of lastMonths(6)) { const mine = days.filter((d) => d.employeeId === r.id && d.date.startsWith(m) && d.status !== "absent" && d.date < ago(4)); for (let n = 0; n < Math.min(mine.length, int(4, 11)); n++) { const date = pick(mine).date; if (!ot.some((o) => o.employeeId === r.id && o.date === date)) ot.push({ employeeId: r.id, date, hours: pick([1, 2, 2, 2]), reason: pick(["Urgent batch", "Line ran late", "Covering a shift", "Loading for dispatch"]), status: "approved", decidedById: r.managerId, decidedAt: instant(date, "20:00") }); } }
await db.insert(t.overtimeRequests).values([...ot, { employeeId: E("RG-105"), date: ago(2), hours: 2, reason: "Blister packing for an urgent batch", status: "pending" }, { employeeId: E("RG-112"), date: ago(2), hours: 2, reason: "Blister packing for an urgent batch", status: "pending" }, { employeeId: E("RG-133"), date: ago(3), hours: 3, reason: "Capsule filling ran late", status: "pending" }]);
await db.insert(t.corrections).values([{ employeeId: E("RG-118"), date: ago(6), outTime: "14:04", reason: "The terminal was offline when I left", status: "pending" }, { employeeId: E("RG-037"), date: ago(7), inTime: "09:00", reason: "Server work at the Tongi plant before office", status: "pending" }, { employeeId: E("RG-209"), date: ago(12), inTime: "06:00", outTime: "14:00", reason: "Finger was not read", status: "approved", decidedById: E("RG-201"), decidedAt: instant(ago(11), "10:00") }]);
await db.insert(t.timesheetApprovals).values(rows.filter((_, i) => i % 3 === 0).map((r) => ({ employeeId: r.id, weekStart: addDays(weekStart(now), -14), approvedById: r.managerId })));

/* ---------- plants and compliance ---------- */
await db.insert(t.certTypes).values([["gmp", "GMP basics", 12], ["gown", "Gowning and hygiene", 12], ["health", "Health check", 12], ["tablet", "Tablet machines", 24], ["capsule", "Capsule filler", 24], ["pack", "Packing line", 24], ["ceph", "Cephalosporin area", 12]].map(([key, name, months]) => ({ key: key as string, name: name as string, months: months as number })));
const base = ["gmp", "gown", "health"];
const AREAS: [string, string, number, string[], string[]][] = [["Tongi plant", "Granulation", 1, [...base, "tablet"], ["RG-121"]], ["Tongi plant", "Tablet compression", 2, [...base, "tablet"], ["RG-112", "RG-139"]], ["Tongi plant", "Capsule filling", 1, [...base, "capsule"], ["RG-133"]], ["Tongi plant", "Blister and carton packing", 3, [...base, "pack"], ["RG-105", "RG-118"]], ["Sreepur plant", "Cephalosporin dry syrup", 1, [...base, "ceph"], ["RG-207"]], ["Sreepur plant", "Packing", 1, [...base, "pack"], ["RG-209"]], ["Nevian Tongi plant", "Tablet compression", 1, [...base, "tablet"], ["RG-224"]], ["Tongi Nutra plant", "Packing", 1, [...base, "pack"], ["RG-243"]], ["Sonargaon factory", "Filling and packing", 1, ["gmp", "health", "pack"], ["RG-264"]]];
const areaRows = await db.insert(t.areas).values(AREAS.map(([s, name, need, certKeys]) => ({ siteId: site(s), name, need, certKeys }))).returning();
await db.insert(t.placements).values(AREAS.flatMap((a, i) => a[4].map((code) => ({ areaId: areaRows[i].id, employeeId: E(code) }))));
const certs = AREAS.flatMap((a) => a[4].flatMap((code) => a[3].map((certKey, i) => ({ employeeId: E(code), certKey, expiresOn: code === "RG-133" && certKey === "gmp" ? ago(9) : code === "RG-139" && certKey === "gown" ? ahead(6) : code === "RG-207" && certKey === "ceph" ? ahead(11) : ahead(60 + i * 45 + int(0, 200)) }))));
await db.insert(t.employeeCerts).values([...certs, { employeeId: E("RG-112"), certKey: "capsule", expiresOn: ahead(240) }, { employeeId: E("RG-127"), certKey: "gmp", expiresOn: ahead(100) }]);
await db.insert(t.licences).values([{ name: "Trade licence, head office", siteId: site("HQ Mohakhali"), expiresOn: ahead(183) }, { name: "Factory licence", siteId: site("Tongi plant"), expiresOn: ahead(183) }, { name: "Fire licence", siteId: site("Tongi plant"), expiresOn: ahead(38), note: "Book the inspection first" }, { name: "Drug manufacturing licence", siteId: site("Tongi plant"), expiresOn: ahead(106) }, { name: "Environment clearance", siteId: site("Sreepur plant"), expiresOn: ahead(20) }]);

/* ---------- money ---------- */
const staffed = ["rpl", "rnl", "pml", "jbl", "nvl", "rcl", "rdl"].map((k) => companies.get(k)!);
await db.insert(t.payrollSchedules).values(staffed.map((c) => ({ companyId: c.id, payDay: 5, cutoffDay: 28, remindDays: 3 })));
await db.insert(t.loans).values([{ employeeId: E("RG-105"), kind: "Salary advance", total: 10000, paid: 0, monthly: 2000, reason: "School fees", status: "approved", decidedById: E("RG-031") }, { employeeId: E("RG-121"), kind: "Provident fund loan", total: 60000, paid: 10000, monthly: 2500, reason: "House repair", status: "approved", decidedById: E("RG-031") }, { employeeId: E("RG-037"), kind: "Laptop loan", total: 90000, paid: 22500, monthly: 7500, reason: "Own laptop", status: "approved", decidedById: E("RG-031") }, { employeeId: E("RG-139"), kind: "Salary advance", total: 5000, monthly: 1250, reason: "Medical bill", status: "pending" }]);
const cover = await db.insert(t.benefits).values([{ name: "Group health cover", kind: "Health", provider: "Demo Insurance", description: "Hospital cover up to 150,000 taka a year for you, your spouse and two children.", employerCost: 450, employeeCost: 150 }, { name: "Life cover", kind: "Life", provider: "Demo Insurance", description: "24 months of gross salary for your family.", employerCost: 220, employeeCost: 0 }, { name: "Lunch", kind: "Food", provider: "Company canteen", description: "A cooked lunch on every working day.", employerCost: 1400, employeeCost: 300 }, { name: "Day care", kind: "Family", provider: "Head office", description: "Day care for children from 6 months to 6 years.", employerCost: 3500, employeeCost: 1500 }]).returning();
await db.insert(t.benefitEnrolments).values([...rows.filter((r) => r.status === "active" && r.grade === "staff").map((r) => ({ benefitId: cover[0].id, employeeId: r.id, startOn: `${year}-01-01` })), ...rows.filter((r) => r.pf).map((r) => ({ benefitId: cover[1].id, employeeId: r.id, startOn: `${year}-01-01` }))]);
const claim = (code: string, category: string, amount: number, date: string, note: string, status: "pending" | "approved" = "pending", vatReceipt = false) => ({ employeeId: E(code), category, amount, date, note, status, vatReceipt, ...(status === "approved" ? { decidedById: E("RG-031"), decidedAt: instant(addDays(date, 1), "12:00") } : {}) });
const months = lastMonths(6).filter((m) => m < monthOf(now));
await db.insert(t.expenses).values([
  claim("RG-043", "Client meeting", 6850, ago(7), "Meeting with a hospital buyer, Gulshan", "pending", true), claim("RG-144", "Fuel and toll", 4320, ago(6), "Depot to hospitals, covered van", "pending", true), claim("RG-161", "Travel", 5200, ago(5), "14 field days"), claim("RG-105", "Transport", 480, ago(8), "CNG home after a late shift"), claim("RG-022", "Mobile and internet", 1500, ago(9), "Monthly bill", "approved"),
  ...months.flatMap((m) => [claim("RG-161", "Travel", int(3800, 6200), addDays(monthStart(m), 23), "Field visits", "approved"), claim("RG-162", "Travel", int(3200, 5600), addDays(monthStart(m), 23), "Field visits", "approved"), claim("RG-022", "Mobile and internet", 1500, addDays(monthStart(m), 19), "Monthly bill", "approved"), claim("RG-064", "Fuel and toll", int(5000, 9000), addDays(monthStart(m), 21), "Depot van", "approved", true)]),
]);
// Past payroll goes through the same code the app uses.
for (const m of months) for (const c of staffed) {
  const run = await saveRun({ companyId: c.id, month: m, kind: "salary", payOn: payOnFor(m, 5) }, E("RG-031"));
  const history = [["Checked", "RG-031"], ["Approved", "RG-014"]] as const;
  await db.insert(t.payrollHistory).values(history.map(([action, code]) => ({ runId: run.id, version: run.version, action, totals: run.totals, byId: E(code) })));
  await db.update(t.payrollRuns).set({ status: "approved" }).where(sql`id = ${run.id}`);
  await payRun({ ...run, status: "approved" }, E("RG-031"));
  await db.update(t.payrollRuns).set({ paidAt: instant(payOnFor(m, 5), "11:00") }).where(sql`id = ${run.id}`);
}
if (Number(now.slice(8)) > 15) for (const k of ["rpl", "jbl"]) await saveRun({ companyId: companies.get(k)!.id, month: monthOf(now), kind: "salary", payOn: payOnFor(monthOf(now), 5) }, E("RG-031"));
await db.delete(t.notifications);
const bill = (n: number, company: string, client: string, issue: string, status: "draft" | "sent" | "paid", items: [string, number, number][]) => { const net = items.reduce((a, [, q, r]) => a + q * r, 0); return { number: `INV-${year}-${String(n).padStart(4, "0")}`, companyId: companies.get(company)!.id, client, clientEmail: "accounts@client.example", clientAddress: "Dhaka", issueOn: issue, dueOn: addDays(issue, 30), items: items.map(([description, qty, rate]) => ({ description, qty, rate })), vatRate: 15, total: Math.round(net * 1.15), status, paidOn: status === "paid" ? addDays(issue, 21) : null }; };
await db.insert(t.invoices).values([bill(1, "rpl", "City General Hospital", ago(92), "paid", [["Paracetamol 500 mg, box of 100", 400, 210], ["Omeprazole 20 mg, box of 60", 250, 340]]), bill(2, "rdl", "Green Life Pharmacy", ago(61), "paid", [["Delivery, Dhaka north", 24, 1800]]), bill(3, "rnl", "Family Care Stores", ago(45), "sent", [["Vitamin C, bottle of 60", 300, 260]]), bill(4, "rpl", "Lakeside Clinic", ago(12), "sent", [["Cefixime 200 mg, box of 20", 180, 520]]), bill(5, "rcl", "Daily Shop Ltd", ago(2), "draft", [["Baby lotion 200 ml", 500, 185]])]);

/* ---------- tasks, documents and letters ---------- */
const projects = await db.insert(t.projects).values([{ name: "Tongi packing line upgrade", description: "Install the second blister machine and train the team.", ownerId: E("RG-022"), color: "violet", dueOn: ahead(75) }, { name: "New product pack launch", description: "Two new packs for the winter season.", ownerId: E("RG-043"), color: "pink", dueOn: ahead(30) }, { name: "Leave register online", description: "Move paper leave books at every plant into the app.", ownerId: E("RG-037"), color: "mint", dueOn: ahead(55) }]).returning();
const stones = await db.insert(t.milestones).values([{ projectId: projects[0].id, title: "Machine arrives", dueOn: ago(12), doneAt: instant(ago(13), "15:00") }, { projectId: projects[0].id, title: "Test batches pass", dueOn: ahead(28) }, { projectId: projects[0].id, title: "Line in daily use", dueOn: ahead(75) }, { projectId: projects[1].id, title: "Artwork approved", dueOn: ago(4), doneAt: instant(ago(5), "12:00") }, { projectId: projects[1].id, title: "First shipment", dueOn: ahead(30) }, { projectId: projects[2].id, title: "Tongi plant live", dueOn: ahead(14) }]).returning();
const task = (title: string, who: string, due: string, status: "todo" | "in_progress" | "blocked" | "done", project: number | null, priority: "low" | "medium" | "high" | "urgent" = "medium", more: Partial<typeof t.tasks.$inferInsert> = {}) => ({ title, assigneeId: E(who), createdById: P(who).managerId, dueOn: due, status, projectId: project === null ? null : projects[project].id, priority, estimateHours: int(2, 10), completedAt: status === "done" ? instant(addDays(due, -int(0, 2)) > now ? now : addDays(due, -int(0, 2)), "16:00") : null, createdAt: instant(addDays(due, -20) > now ? now : addDays(due, -20), "10:00"), ...more });
const taskRows = await db.insert(t.tasks).values([
  task("Book the installation engineer", "RG-022", ago(20), "done", 0, "high"), task("Write the cleaning procedure for the new machine", "RG-071", ahead(5), "in_progress", 0, "high", { milestoneId: stones[1].id }), task("Train four operators on the blister machine", "RG-022", ahead(18), "todo", 0, "medium", { milestoneId: stones[1].id }), task("Check the power supply near line 2", "RG-037", ago(2), "blocked", 0, "urgent", { blocker: "Waiting for the electrician's report" }), task("Run three test batches", "RG-105", ahead(24), "todo", 0),
  task("Final artwork check", "RG-052", ago(5), "done", 1), task("Brief the field team", "RG-161", ahead(4), "todo", 1, "high"), task("Order cartons for the first shipment", "RG-052", ahead(2), "in_progress", 1, "high", { milestoneId: stones[4].id }), task("Prepare the price list", "RG-043", ahead(9), "todo", 1), task("Talk to three hospital buyers", "RG-162", ahead(12), "in_progress", 1),
  task("Load the leave books from Tongi", "RG-058", ahead(3), "in_progress", 2, "medium", { milestoneId: stones[5].id }), task("Test the mobile page on slow internet", "RG-152", ago(1), "todo", 2, "medium"), task("Write a one-page guide in Bangla", "RG-058", ahead(8), "todo", 2, "low"), task("Fix the sign-in problem at Sreepur", "RG-037", ago(9), "done", 2, "high"),
  task("Renew the fire licence papers", "RG-058", ahead(16), "todo", null, "high"), task("Send December VAT return", "RG-151", ahead(10), "todo", null, "high"), task("Review the QA hiring shortlist", "RG-014", ahead(1), "in_progress", null, "high"), task("Approve the training plan for 2027", "RG-014", ahead(6), "todo", null), task("Check stock count at the depot", "RG-144", ago(3), "done", null), task("Update the emergency contact list", "RG-058", ago(15), "done", null, "low"),
]).returning();
await db.insert(t.taskComments).values([{ taskId: taskRows[1].id, authorId: E("RG-022"), body: "Please add a photo for each cleaning step.", createdAt: instant(ago(2), "11:00") }, { taskId: taskRows[1].id, authorId: E("RG-071"), body: "Good idea. The first draft will be ready on Thursday.", createdAt: instant(ago(1), "09:30") }, { taskId: taskRows[3].id, authorId: E("RG-037"), kind: "note", body: "The electrician visited. The report comes this week.", createdAt: instant(ago(1), "16:00") }]);

const folders = by(await db.insert(t.docFolders).values([["Contracts", "violet"], ["Policies and handbook", "sky"], ["Pay and tax", "mint"], ["Certificates and training", "yellow"], ["Personal records", "pink"], ["Health and safety", "peach"], ["General", "lavender"]].map(([name, color]) => ({ name, color }))).returning(), "name");
const DOCS: [string, string, string, string[], "all" | "managers" | "hr", string | null, string][] = [["Employee handbook", "Policies and handbook", "How we work, in plain words", ["handbook"], "all", null, "Welcome. This handbook explains office hours, leave, pay days and how to get help."], ["Fire evacuation map, Tongi", "Health and safety", "Exits and assembly points", ["fire", "tongi"], "all", null, "Exit A is next to packaging. Exit B is next to the canteen. The assembly point is the green sign by the gate."], ["Salary bands", "Pay and tax", "Pay range for each level", ["salary"], "hr", null, "Junior 15,000 to 35,000. Mid 30,000 to 60,000. Senior 45,000 to 95,000. Lead 110,000 and above."], ["Manager guide to reviews", "Policies and handbook", "How to run a fair review", ["review", "managers"], "managers", null, "Prepare examples. Listen first. Agree on two goals and one skill to grow."], ["Signed contract, Rakib Mahmud", "Contracts", "", ["contract"], "hr", "RG-152", "Employment contract for the IT Support Officer role."], ["GMP certificate, Sumi Akter", "Certificates and training", "", ["gmp", "certificate"], "hr", "RG-105", "Certificate of GMP basics training."]];
const store = process.env.STORAGE_DIR ?? ".local/storage";
mkdirSync(store, { recursive: true });
for (const [title, folder, description, tags, access, who, text] of DOCS) {
  const key = `${crypto.randomUUID()}.txt`;
  writeFileSync(`${store}/${key}`, text);
  const [f] = await db.insert(t.files).values({ name: `${title}.txt`, mime: "text/plain", size: Buffer.byteLength(text), path: key, scope: "document", uploadedById: E("RG-014") }).returning();
  const [d] = await db.insert(t.documents).values({ title, folderId: folders.get(folder)!.id, description, tags, access, employeeId: who ? E(who) : null, ownerId: E("RG-014") }).returning();
  await db.insert(t.documentVersions).values({ documentId: d.id, version: 1, fileId: f.id, note: "First version", text, byId: E("RG-014") });
}
const policyRows = await db.insert(t.policies).values(POLICIES.map(([title, category, body, status], i) => ({ title, category, body, status, version: 1, ownerId: E(i % 2 ? "RG-058" : "RG-014"), reviewOn: status === "published" ? ahead(30 + i * 60) : null, publishedAt: status === "published" ? instant(ago(120 - i * 10), "10:00") : null }))).returning();
await db.insert(t.policyVersions).values(policyRows.filter((p) => p.status === "published").map((p) => ({ policyId: p.id, version: 1, body: p.body, byId: p.ownerId })));
await db.insert(t.policyAcks).values(policyRows.filter((p) => p.status === "published").flatMap((p) => rows.filter(() => rnd() < 0.72).map((r) => ({ policyId: p.id, version: 1, employeeId: r.id }))));
await db.insert(t.usefulLinks).values([{ title: "National Board of Revenue", url: "https://nbr.gov.bd", category: "Tax", description: "Tax returns and e-TIN", pinned: true }, { title: "Department of Inspection for Factories", url: "https://dife.gov.bd", category: "Labour law", description: "Factory licences and inspections" }, { title: "Bangladesh Labour Act 2006", url: "http://bdlaws.minlaw.gov.bd", category: "Labour law", description: "Full text of the law", pinned: true }, { title: "Kaan Pete Roi", url: "https://kaanpeteroi.org", category: "Care", description: "Emotional support by phone", pinned: true }]);
await db.insert(t.signTemplates).values(LETTERS.map(([name, category, body]) => ({ name, category, body, builtin: true })));
for (const [name, code, extra] of [["Appointment letter", "RG-151", {}], ["Device handover form", "RG-037", {}], ["Increment letter", "RG-121", {}], ["Confirmation letter", "RG-162", {}], ["Transfer letter", "RG-251", { from_company: "Pharmacil", to_company: "Radiant Pharmaceuticals", transfer_date: "1 February 2027" }]] as const) {
  const signed = name === "Appointment letter" || name === "Confirmation letter";
  // A signed letter was sent the day before it was signed.
  const r = await sendLetter(name, E(code), E("RG-014"), { ...extra }, "", signed ? instant(ago(7), "10:00") : undefined);
  if (!signed) continue;
  const signedAt = instant(ago(6), "15:20");
  await db.update(t.signRecipients).set({ status: "signed", signedName: P(code).name, signature: P(code).name, signedAt, ip: "127.0.0.1" }).where(sql`request_id = ${r.id}`);
  await db.update(t.signRequests).set({ status: "completed", completedAt: signedAt }).where(sql`id = ${r.id}`);
  await db.insert(t.signEvents).values([{ requestId: r.id, actor: P(code).name, action: "Viewed", at: instant(ago(6), "15:12") }, { requestId: r.id, actor: P(code).name, action: "Signed", at: signedAt }]);
}

/* ---------- meetings, goals and reviews ---------- */
const templates = by(await db.insert(t.questionTemplates).values([
  { name: "Weekly 1:1", kind: "one_on_one", builtin: true, questions: ["What went well this week?", "What is slowing you down?", "What do you need from me?", "What is your focus for next week?"] }, { name: "Probation check-in", kind: "one_on_one", builtin: true, questions: ["How are you settling in?", "Is the job what you expected?", "What training would help you now?", "Do you have any concerns?"] }, { name: "Career talk", kind: "one_on_one", builtin: true, questions: ["Where do you want to be in two years?", "Which skill do you want to grow next?", "What kind of work gives you energy?"] }, { name: "Return from leave", kind: "one_on_one", builtin: true, questions: ["How are you feeling?", "What changed while you were away?", "Would different hours help for a while?"] },
  { name: "Yearly review", kind: "review", builtin: true, questions: ["What are you most proud of this year?", "What would you do differently?", "What support do you need next year?"], criteria: [{ name: "Quality of work", weight: 3 }, { name: "Teamwork", weight: 2 }, { name: "Reliability", weight: 2 }, { name: "Safety and rules", weight: 2 }, { name: "Learning", weight: 1 }] }, { name: "Probation review", kind: "review", builtin: true, questions: ["How has this person settled in?", "Do you recommend confirming them?"], criteria: [{ name: "Job knowledge", weight: 2 }, { name: "Attendance", weight: 1 }, { name: "Attitude", weight: 1 }] },
]).returning(), "name");
const agenda = (n: string, a: string[] = []) => templates.get(n)!.questions.map((q, i) => ({ q, a: a[i] ?? "" }));
const meet = await db.insert(t.meetings).values([
  { title: "Weekly 1:1 with Sumi", hostId: E("RG-022"), participantIds: [E("RG-105")], startsAt: instant(workday(ahead(1)), "13:00"), repeatDays: 7, agenda: agenda("Weekly 1:1") }, { title: "Talk about attendance", hostId: E("RG-022"), participantIds: [E("RG-133")], startsAt: instant(workday(ahead(2)), "12:30"), agenda: agenda("Weekly 1:1") }, { title: "Career talk with Farzana", hostId: E("RG-014"), participantIds: [E("RG-058")], startsAt: instant(workday(ahead(3)), "11:00"), agenda: agenda("Career talk") }, { title: "Probation check-in with Tanjila", hostId: E("RG-031"), participantIds: [E("RG-151")], startsAt: instant(workday(ahead(4)), "15:00"), agenda: agenda("Probation check-in") }, { title: "1:1 with Mahbub", hostId: E("RG-001"), participantIds: [E("RG-014")], startsAt: instant(workday(ahead(1)), "16:00"), durationMin: 45, agenda: agenda("Weekly 1:1") },
  { title: "QA hiring plan", hostId: E("RG-022"), participantIds: [E("RG-071")], startsAt: instant(ago(9), "12:00"), status: "completed", notes: "We agreed on one new QA officer. Shila will join the interviews.", agenda: agenda("Weekly 1:1", ["The audit went well", "One person short in QA", "Help with interviews", "Close two open deviations"]) }, { title: "Weekly 1:1 with Sumi", hostId: E("RG-022"), participantIds: [E("RG-105")], startsAt: instant(ago(8), "13:00"), status: "completed", notes: "Sumi is ready for more practice on the blister machine.", agenda: agenda("Weekly 1:1", ["No rejects for four days", "Late cartons", "More time on the blister machine", "Finish the urgent batch"]) },
]).returning();
await db.insert(t.meetingActions).values([{ meetingId: meet[5].id, text: "Send the QA job post to HR", ownerId: E("RG-071"), dueOn: ago(5), done: true }, { meetingId: meet[6].id, text: "Book two practice sessions on the blister machine", ownerId: E("RG-022"), dueOn: ahead(3) }, { meetingId: meet[6].id, text: "Finish the harassment prevention course", ownerId: E("RG-105"), dueOn: ahead(7) }]);

const goal = async (g: Omit<typeof t.goals.$inferInsert, "year">) => (await db.insert(t.goals).values({ year, dueOn: `${year}-12-31`, ...g }).returning())[0];
const top = await goal({ title: "Make more medicine, safely", level: "company", ownerId: E("RG-001"), metric: "Packs made", unit: "million", target: 48, current: 43, dueOn: ahead(90) });
const topPeople = await goal({ title: "Be the plant people want to work at", level: "company", ownerId: E("RG-014"), metric: "Staff who would recommend us", target: 80, startValue: 60, current: 71, dueOn: ahead(90) });
const prod = await goal({ title: "Raise packing line efficiency at Tongi", level: "department", parentId: top.id, departmentId: dept("Production"), ownerId: E("RG-022"), metric: "Line efficiency", target: 65, startValue: 52, current: 61, weight: 3, timeframe: "Q4", dueOn: ahead(20) });
const mk = await goal({ title: "Launch two new product packs", level: "department", parentId: top.id, departmentId: dept("Marketing"), ownerId: E("RG-043"), metric: "Launch steps", unit: "steps", target: 12, current: 9, weight: 2, dueOn: ahead(30) });
const hr = await goal({ title: "Put every leave register online", level: "department", parentId: topPeople.id, departmentId: dept("Human Resources"), ownerId: E("RG-058"), metric: "Plants live", unit: "plants", target: 5, current: 2, status: "at_risk", dueOn: ahead(55) });
const mine = [await goal({ title: "Qualify on the blister machine", level: "individual", parentId: prod.id, ownerId: E("RG-105"), metric: "Supervised batches", unit: "batches", target: 12, current: 8, dueOn: ahead(90) }), await goal({ title: "Cut tablet rejects on compression", level: "individual", parentId: prod.id, ownerId: E("RG-112"), metric: "Batches right first time", target: 97, startValue: 90, current: 95, dueOn: ahead(90) }), await goal({ title: "Keep absence under control", level: "team", parentId: prod.id, ownerId: E("RG-022"), metric: "Absence rate", startValue: 7, target: 3, current: 4.4, status: "at_risk", dueOn: ahead(20) }), await goal({ title: "Meet 40 doctors about the new packs", level: "individual", parentId: mk.id, ownerId: E("RG-161"), metric: "Doctors met", unit: "doctors", target: 40, current: 40, status: "achieved", dueOn: ago(4) }), await goal({ title: "Move the leave register online for all plants", level: "individual", parentId: hr.id, ownerId: E("RG-037"), metric: "Milestones", unit: "steps", target: 6, current: 4, dueOn: ahead(55) }), await goal({ title: "Finish the first-time supervisor course", level: "individual", parentId: topPeople.id, ownerId: E("RG-071"), metric: "Course progress", target: 100, current: 75, dueOn: ahead(25) })];
await db.insert(t.goalUpdates).values([prod, mk, ...mine].flatMap((g) => [0.35, 0.7, 1].map((f, i) => ({ goalId: g.id, value: Math.round(((g.startValue ?? 0) + ((g.current ?? 0) - (g.startValue ?? 0)) * f) * 10) / 10, byId: g.ownerId, note: ["Good start", "On the way", "Latest number"][i], at: instant(ago(60 - i * 25), "10:00") }))));

const kpiRows = await db.insert(t.kpis).values([
  { name: "Absence rate", description: "Absent days as a share of all planned days.", unit: "%", target: 3, higherIsBetter: false, source: "absence_rate", ownerId: E("RG-014"), industryAverage: 5.5, alertAbove: 5 }, { name: "On-time arrival", description: "Share of days people arrive on time.", unit: "%", target: 95, source: "on_time_rate", ownerId: E("RG-014"), industryAverage: 91, alertBelow: 88 }, { name: "Absence rate", description: "Absence in packaging.", unit: "%", target: 3, higherIsBetter: false, source: "absence_rate", ownerId: E("RG-022"), departmentId: dept("Packaging"), industryAverage: 5.5, alertAbove: 6 }, { name: "Staff turnover", description: "People who left in the month.", unit: "%", target: 1.5, higherIsBetter: false, source: "turnover", ownerId: E("RG-014"), industryAverage: 2.4 }, { name: "Required training finished", unit: "%", target: 95, source: "training_done", ownerId: E("RG-058"), industryAverage: 82, alertBelow: 70 },
  { name: "Packing line efficiency", description: "Good packs made against the most the line can make.", unit: "%", target: 65, ownerId: E("RG-022"), departmentId: dept("Production"), industryAverage: 60, alertBelow: 55 }, { name: "Batches right first time", unit: "%", target: 97, ownerId: E("RG-071"), departmentId: dept("Quality Assurance"), industryAverage: 94 }, { name: "Customer complaints", unit: "cases", target: 4, higherIsBetter: false, ownerId: E("RG-043"), departmentId: dept("Marketing"), alertAbove: 8 }, { name: "Team spirit", description: "Manager's view, from 1 to 5.", kind: "qualitative", unit: "of 5", target: 4, ownerId: E("RG-022"), departmentId: dept("Production") },
]).returning();
const series = [[52, 54, 56, 58, 60, 61], [92, 93, 93, 95, 94, 95], [9, 7, 8, 6, 5, 5], [3, 3, 4, 3, 4, 4]];
await db.insert(t.kpiValues).values(series.flatMap((xs, i) => xs.map((value, j) => ({ kpiId: kpiRows[5 + i].id, period: monthStart(lastMonths(6)[j]), value }))));

const yearly = templates.get("Yearly review")!;
const cycle = async (name: string, startsOn: string, dueOn: string, who: string[], finished: boolean) => {
  const [c] = await db.insert(t.reviewCycles).values({ name, type: "annual", templateId: yearly.id, startsOn, dueOn, status: finished ? "closed" : "active" }).returning();
  for (const [i, code] of who.entries()) {
    const me = P(code);
    const [r] = await db.insert(t.reviews).values({ cycleId: c.id, employeeId: me.id, managerId: me.managerId, goalIds: mine.filter((g) => g.ownerId === me.id).map((g) => g.id) }).returning();
    const peers = rows.filter((p) => p.id !== me.id && p.managerId === me.managerId).slice(i % 3, (i % 3) + 2);
    const list = [{ reviewerId: me.id, relation: "self" as const }, { reviewerId: me.managerId!, relation: "manager" as const }, ...peers.map((p) => ({ reviewerId: p.id, relation: "peer" as const }))];
    const answers = await db.insert(t.reviewResponses).values(list.map((x) => {
      const given = finished || (x.relation === "self" ? i % 4 !== 3 : x.relation === "manager" ? i % 3 === 0 : rnd() < 0.55);
      const lift = x.relation === "self" ? 0.4 : 0;
      return { reviewId: r.id, ...x, submittedAt: given ? instant(finished ? addDays(dueOn, -5) : ago(int(1, 6)), "14:00") : null, ratings: given ? Object.fromEntries(yearly.criteria.map((k) => [k.name, Math.min(5, Math.max(2, Math.round(3.4 + lift + rnd() * 1.6)))])) : {}, answers: given && x.relation !== "peer" ? { [yearly.questions[0]]: "We finished every urgent batch on time.", [yearly.questions[1]]: "I would ask for help earlier.", [yearly.questions[2]]: "More training on new machines." } : {} };
    })).returning();
    await db.update(t.reviews).set({ score: scoreReview(answers as never, yearly.criteria).overall, ...(finished ? { status: "completed" as const, completedAt: instant(dueOn, "12:00"), summary: "A steady year with clear progress.", strengths: "Careful work and good records.", growth: "Share knowledge with new people." } : {}) }).where(sql`id = ${r.id}`);
  }
};
const reviewed = rows.filter((r) => r.managerId && r.joinedOn < ago(200)).map((r) => r.code);
await cycle(`Mid-year review ${year}`, ago(190), ago(165), reviewed, true);
await cycle(`Year-end review ${year}`, ago(14), ahead(12), reviewed.slice(0, 20), false);

/* ---------- surveys ---------- */
const Q = [{ id: "q1", type: "rating" as const, text: "I feel safe at my workplace" }, { id: "q2", type: "rating" as const, text: "My manager treats me with respect" }, { id: "q3", type: "rating" as const, text: "I would tell a friend to work here" }, { id: "q4", type: "choice" as const, text: "What would help you most?", options: ["Better transport", "More training", "Flexible hours", "Better canteen"] }, { id: "q5", type: "text" as const, text: "What is one thing we should change?" }];
const survey = async (s: Partial<typeof t.surveys.$inferInsert> & { title: string }, share: number, mood: number) => {
  const [row] = await db.insert(t.surveys).values({ questions: Q, createdById: E("RG-014"), ...s }).returning();
  if (row.status === "template" || row.status === "draft") return row;
  const answered = new Set(rows.filter(() => rnd() < share).map((r) => r.id));
  await db.insert(t.surveyInvites).values(rows.map((r) => ({ surveyId: row.id, employeeId: r.id, completed: answered.has(r.id) })));
  await db.insert(t.surveyResponses).values(rows.filter((r) => answered.has(r.id)).map((r) => ({ surveyId: row.id, departmentId: r.departmentId, answers: Object.fromEntries(row.questions.map((q) => [q.id, q.type === "rating" ? Math.min(5, Math.max(1, Math.round(mood + (rnd() - 0.5) * 2.6))) : q.type === "choice" ? pick(q.options!) : rnd() < 0.5 ? pick(["More fans in the packing hall", "Publish the rota earlier", "Later bus from Tongi", "More thanks from managers", "Nothing, it is going well"]) : ""])) })));
  return row;
};
await survey({ title: `Engagement survey, spring ${year}`, series: "Engagement", status: "closed", launchedAt: instant(ago(230), "10:00"), createdAt: instant(ago(230), "10:00"), dueOn: ago(215) }, 0.7, 3.5);
await survey({ title: `Engagement survey, autumn ${year}`, series: "Engagement", status: "closed", launchedAt: instant(ago(70), "10:00"), createdAt: instant(ago(70), "10:00"), dueOn: ago(55) }, 0.84, 3.9);
await survey({ title: "How was your week?", kind: "pulse", series: "Weekly pulse", questions: [{ id: "p1", type: "rating", text: "How was your week at work?" }, { id: "p2", type: "text", text: "Anything you want to tell us?" }], status: "live", launchedAt: instant(ago(2), "10:00"), createdAt: instant(ago(2), "10:00"), dueOn: ahead(5) }, 0.45, 3.8);
await survey({ title: "Engagement survey", description: "Safety, respect, pride and what to improve.", status: "template" }, 0, 0);
await survey({ title: "Exit survey", description: "For people who are leaving.", questions: [{ id: "e1", type: "choice", text: "Why are you leaving?", options: ["Pay", "Distance", "Career growth", "Family", "Other"] }, { id: "e2", type: "rating", text: "How likely are you to come back one day?" }, { id: "e3", type: "text", text: "What could have kept you here?" }], anonymous: false, status: "template" }, 0, 0);
await survey({ title: "New joiner survey", description: "After the first 30 days.", questions: [{ id: "n1", type: "rating", text: "My first day was well prepared" }, { id: "n2", type: "rating", text: "I know what is expected of me" }, { id: "n3", type: "text", text: "What was missing?" }], anonymous: false, status: "template" }, 0, 0);

/* ---------- wellbeing ---------- */
await db.insert(t.practitioners).values([{ name: "Dr. Shaila Noor", kind: "therapist", field: "Stress and sleep", bio: "Works with people who feel tired, worried or stuck.", languages: ["Bangla", "English"], slots: ["0-18:00", "1-18:00", "3-19:00"] }, { name: "Tariq Anam", kind: "therapist", field: "Family and work balance", bio: "Helps couples and parents with busy jobs.", languages: ["Bangla"], slots: ["2-17:30", "4-17:30"] }, { name: "Mitali Barua", kind: "therapist", field: "Pregnancy and new mothers", bio: "Support before and after the birth, and on the way back to work.", languages: ["Bangla"], slots: ["1-16:00", "6-11:00"] }, { name: "Farhan Kabir", kind: "coach", field: "Career and leadership", bio: "Coaches new supervisors in their first year.", languages: ["Bangla", "English"], slots: ["0-12:00", "2-12:00", "4-16:00"] }, { name: "Nadia Rahim", kind: "coach", field: "Confidence and communication", bio: "Practical help for speaking up and saying no.", languages: ["Bangla", "English"], slots: ["1-13:00", "3-13:00"] }]);
const moodRows: (typeof t.moods.$inferInsert)[] = [];
for (const r of rows) for (const d of eachDay(ago(84), ago(1))) if (rnd() < 0.3) { const wave = 3.4 + Math.sin(daysBetween(ago(84), d) / 14) * 0.35; const mood = Math.min(5, Math.max(1, Math.round(wave + (rnd() - 0.5) * 2.2))); moodRows.push({ employeeId: r.id, date: d, mood, productivity: Math.min(5, Math.max(1, mood + int(-1, 1))) }); }
await db.insert(t.moods).values(moodRows);
const res = await db.insert(t.resources).values([
  { title: "Breathe in a square", kind: "meditation", minutes: 4, body: "Breathe in while you count to four.\nHold for four.\nBreathe out for four.\nHold for four.\nRepeat until the timer ends." }, { title: "Body scan before sleep", kind: "meditation", minutes: 10, body: "Lie down and close your eyes.\nNotice your feet. Let them get heavy.\nMove slowly up to your knees, your hips and your back.\nRelax your shoulders and your jaw.\nIf your mind wanders, come back to your breath." }, { title: "One quiet minute", kind: "meditation", minutes: 1, body: "Put both feet on the floor.\nLook at one thing in front of you.\nTake six slow breaths." }, { title: "Before a hard talk", kind: "meditation", minutes: 3, body: "Relax your hands.\nThink of one thing you want the other person to understand.\nBreathe out longer than you breathe in.\nStart with a question." },
  { title: "Rain on the roof", kind: "soundscape", minutes: 30, sound: "rain" }, { title: "Slow waves", kind: "soundscape", minutes: 30, sound: "waves" }, { title: "Wind in the trees", kind: "soundscape", minutes: 30, sound: "wind" }, { title: "Deep hum for focus", kind: "soundscape", minutes: 45, sound: "hum" },
  { title: "Sleep better on night shift", kind: "article", minutes: 4, body: "Keep your room dark and cool. Use a thick curtain or an eye mask.\n\nEat something light after your shift. Skip tea and coffee in the last four hours of work.\n\nSleep at the same time each day, also on your day off if you can." }, { title: "When money keeps you awake", kind: "article", minutes: 5, body: "Write down every payment you owe and its date. Seeing it on paper makes it smaller.\n\nPay the ones with the highest interest first. If you are short this month, you can ask for a salary advance under Expenses, Loans." }, { title: "How to help a worried teammate", kind: "article", minutes: 3, body: "Ask how they are, then wait. You do not need to solve it.\n\nOffer one small thing, such as covering 15 minutes or walking with them. Tell them about the free counsellors." },
  { title: "Healthy backs at work", kind: "event", minutes: 45, body: "A physiotherapist shows five stretches for people who stand all day.", startsAt: instant(workday(ahead(6)), "15:00") }, { title: "Open talk: stress and sleep", kind: "event", minutes: 60, body: "Dr. Shaila Noor answers your questions. Online and at head office.", startsAt: instant(workday(ahead(13)), "16:00") },
]).returning();
await db.insert(t.eventRsvps).values(rows.filter((_, i) => i % 4 === 0).map((r) => ({ resourceId: res[11].id, employeeId: r.id })));
await db.insert(t.resourceUse).values(Array.from({ length: 70 }, () => ({ resourceId: res[int(0, 10)].id, employeeId: pick(rows).id, at: instant(ago(int(0, 28)), "20:00") })));

/* ---------- learning ---------- */
const courseIds: string[] = [];
for (const c of COURSES) {
  const [row] = await db.insert(t.courses).values({ title: c.title, description: c.about, category: c.category, minutes: c.minutes, language: c.language, required: c.required, renewMonths: c.renew, color: c.color, createdById: E("RG-014") }).returning();
  courseIds.push(row.id);
  const ls = await db.insert(t.lessons).values(c.lessons.map((l, sort) => ({ courseId: row.id, title: l.title, kind: l.quiz ? ("quiz" as const) : l.video ? ("video" as const) : ("text" as const), body: l.body ?? "", videoUrl: l.video ?? "", quiz: l.quiz ?? [], sort }))).returning();
  const who = c.required ? rows : c.category === "GMP" ? rows.filter((r) => ["Packaging", "Tablet", "Capsule", "Cephalosporin", "Production", "Quality Assurance", "Quality Control"].includes([...depts.values()].find((d) => d.id === r.departmentId)!.name)) : rows.filter(() => rnd() < 0.18);
  if (who.length) await db.insert(t.enrolments).values(who.map((r) => {
    const part = rnd() < (r.joinedOn > ago(100) ? 0.4 : 0.78) ? ls.length : int(0, ls.length - 1);
    const full = part === ls.length;
    const made = instant(ago(int(40, 150)), "10:00");
    return { courseId: row.id, employeeId: r.id, assignedById: c.required ? E("RG-014") : null, dueOn: c.required || c.category === "GMP" ? ahead(int(-6, 25)) : null, doneLessonIds: ls.slice(0, part).map((l) => l.id), progress: Math.round((part / ls.length) * 100), score: full && ls.some((l) => l.kind === "quiz") ? pick([100, 100, 50]) : null, lastActiveAt: part ? instant(ago(int(1, 38)), "12:00") : null, completedAt: full ? instant(ago(int(2, 38)), "12:00") : null, createdAt: made };
  }));
}
await db.insert(t.learningPaths).values([{ name: "Ready for the plant", description: "The four courses every plant worker needs.", departmentIds: ["Packaging", "Tablet", "Capsule", "Cephalosporin"].map(dept), courseIds: [0, 2, 3, 1].map((i) => courseIds[i]) }, { name: "New supervisor", description: "For people who lead a team for the first time.", departmentIds: [], courseIds: [6, 1, 7].map((i) => courseIds[i]) }]);

/* ---------- hiring ---------- */
await db.insert(t.hiringStages).values([["applied", "Applied", "sky"], ["shortlist", "Shortlist", "lavender"], ["interview", "Interview", "yellow"], ["offer", "Offer", "pink"], ["hired", "Hired", "mint"]].map(([key, name, color], sort) => ({ key, name, color, sort })));
const jobRows = await db.insert(t.jobs).values([
  { slug: "qa-officer-tongi", title: "QA Officer", companyId: companies.get("rpl")!.id, departmentId: dept("Quality Assurance"), siteId: site("Tongi plant"), managerId: E("RG-022"), seats: 1, skills: ["B.Pharm or M.Pharm", "GMP documents", "Deviation and CAPA", "Excel"], minExp: 3, salaryMin: 40000, salaryMax: 52000, description: "You keep our batches safe and our records right.\n\nWhat you will do\n- Check batch records before release\n- Handle deviations and follow up on CAPA\n- Walk the production floor every day\n\nWhat you bring\n- A degree in pharmacy\n- Three years in quality assurance\n- Clear writing in English", status: "open", channels: ["Careers page", "Bdjobs", "LinkedIn"], openedOn: ago(23), closesOn: ahead(20) },
  { slug: "packaging-operator-sreepur", title: "Packaging Operator", companyId: companies.get("jbl")!.id, departmentId: dept("Packaging"), siteId: site("Sreepur plant"), managerId: E("RG-201"), grade: "worker", seniority: "junior", seats: 6, skills: ["Blister packing", "Carton packing", "Line clearance"], minExp: 1, salaryMin: 14500, salaryMax: 17000, description: "You pack medicine that goes to hospitals all over Bangladesh.\n\nWhat you will do\n- Run the packing line with your team\n- Check labels and cartons\n- Keep your area clean and safe\n\nWhat we offer\n- Free transport from Mawna\n- Overtime at twice the basic rate\n- Two festival bonuses", status: "open", channels: ["Careers page", "Facebook"], openedOn: ago(19), closesOn: ahead(30) },
  { slug: "junior-software-engineer-dhaka", title: "Junior Software Engineer", companyId: companies.get("rpl")!.id, departmentId: dept("IT"), siteId: site("HQ Mohakhali"), managerId: E("RG-037"), seniority: "junior", seats: 1, skills: ["TypeScript", "SQL", "Git"], minExp: 1, salaryMin: 45000, salaryMax: 65000, description: "You build the tools our plants use every day.\n\nWhat you will do\n- Build and fix internal web apps\n- Work with HR, finance and plant teams\n- Write tests and simple guides", status: "open", channels: ["Careers page", "LinkedIn"], openedOn: ago(6), closesOn: ahead(40) },
  { slug: "brand-manager-dhaka", title: "Brand Manager", companyId: companies.get("rnl")!.id, departmentId: dept("Marketing"), siteId: site("HQ Mohakhali"), managerId: E("RG-043"), seniority: "senior", seats: 1, skills: ["Product launch", "Market research"], minExp: 6, salaryMin: 90000, salaryMax: 120000, description: "You lead our nutrition brand from idea to shelf. Draft, waiting for budget approval.", status: "draft" },
]).returning();
const CAND: [number, string, "M" | "F", string, number, number, string[], string, string, string][] = [
  [0, "Mehedi Hasan", "M", "Uttara, Dhaka", 4, 46000, ["B.Pharm or M.Pharm", "GMP documents", "Deviation and CAPA", "Excel"], "interview", "Careers page", "Four years in QA at a tablet plant."], [0, "Rumana Sultana", "F", "Uttara, Dhaka", 5, 58000, ["B.Pharm or M.Pharm", "GMP documents", "Excel"], "shortlist", "LinkedIn", "Strong on documents, less on investigations."], [0, "Asif Karim", "M", "Tongi, Gazipur", 2, 36000, ["B.Pharm or M.Pharm", "Excel"], "applied", "Bdjobs", "Two years in quality control."], [0, "Laboni Saha", "F", "Narayanganj", 3, 44000, ["B.Pharm or M.Pharm", "GMP documents", "Excel"], "applied", "Referral", "Referred by a current QA officer."],
  [1, "Rozina Begum", "F", "Sreepur, Gazipur", 3, 16000, ["Blister packing", "Carton packing"], "applied", "Plant gate", "Can start next week."], [1, "Shahin Mia", "M", "Mawna, Gazipur", 5, 16500, ["Blister packing", "Carton packing", "Line clearance"], "offer", "Plant gate", "Passed the practical test."], [1, "Bilkis Ara", "F", "Bhaluka, Mymensingh", 0, 14500, ["Carton packing"], "applied", "Facebook", "Finished a three-month training course."], [1, "Jamal Uddin", "M", "Sreepur, Gazipur", 2, 15500, ["Carton packing", "Line clearance"], "shortlist", "Plant gate", "Worked in food packing."],
  [2, "Samiul Bashar", "M", "Mirpur, Dhaka", 2, 60000, ["TypeScript", "SQL", "Git"], "interview", "LinkedIn", "Built an inventory app for a retailer."], [2, "Tahmina Akhter", "F", "Dhanmondi, Dhaka", 1, 50000, ["TypeScript", "Git"], "applied", "Careers page", "New graduate with an internship."],
];
const cands: (typeof t.candidates.$inferSelect)[] = [];
for (const [j, name, gender, location, experience, expectedSalary, skills, stageKey, source, note] of CAND) {
  const c = await addCandidate({ jobId: jobRows[j].id, name, gender, location, experience, expectedSalary, skills, source, email: `${name.toLowerCase().replace(" ", ".")}@mail.example`, phone: `01XXX-XXX${int(100, 999)}`, cvText: `${note} Skills: ${skills.join(", ")}.`, ownerId: E("RG-058"), createdAt: instant(ago(int(3, 18)), "12:00") }, null);
  if (stageKey !== "applied") { await db.update(t.candidates).set({ stageKey, movedAt: instant(ago(int(1, 5)), "12:00") }).where(sql`id = ${c.id}`); await db.insert(t.candidateEvents).values({ candidateId: c.id, type: "Moved", body: `Moved to ${stageKey}`, fromStage: "applied", toStage: stageKey, byId: E("RG-058") }); }
  await db.insert(t.candidateEvents).values({ candidateId: c.id, type: "Note", body: note, byId: E("RG-058") });
  cands.push(c);
}
await db.insert(t.interviews).values([{ candidateId: cands[0].id, startsAt: instant(workday(ahead(2)), "11:00"), interviewerIds: [E("RG-022"), E("RG-071")] }, { candidateId: cands[8].id, startsAt: instant(workday(ahead(3)), "14:00"), interviewerIds: [E("RG-037")] }, { candidateId: cands[5].id, startsAt: instant(ago(5), "10:00"), interviewerIds: [E("RG-201")], status: "done", rating: 5, feedback: "Fast, careful and calm. He knew line clearance well." }]);
await db.insert(t.offers).values({ candidateId: cands[5].id, salary: 16500, startOn: ahead(9), note: "Morning shift" });

/* ---------- onboarding, tech and services ---------- */
const S = (title: string, owner: "hr" | "manager" | "it" | "finance" | "employee", offsetDays: number) => ({ title, owner, offsetDays });
await db.insert(t.workflowTemplates).values([
  { name: "Standard onboarding", kind: "onboarding", steps: [S("Prepare the appointment letter", "hr", -5), S("Create email and app accounts", "it", -2), S("Hand over laptop or phone", "it", 0), S("Collect NID, photos and nominee form", "hr", 0), S("Collect e-TIN and bank details", "finance", 3), S("Introduce the team and set first goals", "manager", 1), S("Read the handbook and accept the policies", "employee", 5), S("Finish fire safety training", "employee", 14), S("30-day check-in", "manager", 30)] },
  { name: "Leader onboarding", kind: "onboarding", seniority: "lead", steps: [S("Prepare the contract and pay details", "hr", -10), S("Create accounts with manager access", "it", -3), S("Meet every department head", "manager", 5), S("Agree on 90-day goals", "manager", 7), S("Read the handbook and accept the policies", "employee", 5)] },
  { name: "Standard exit", kind: "offboarding", steps: [S("Agree on the handover plan", "manager", -14), S("Hold the exit talk", "hr", -3), S("Take back laptop, phone and ID card", "it", 0), S("Close all accounts", "it", 0), S("Work out the final settlement", "finance", 3), S("Give the release letter", "hr", 7)] },
]);
for (const [code, share] of [["RG-151", 0.9], ["RG-152", 0.7]] as const) { const { run } = await startWorkflow(E(code), "onboarding", P(code).joinedOn); const list = await db.select().from(t.tasks).where(sql`workflow_run_id = ${run.id}`); for (const [i, x] of list.sort((a, b) => a.dueOn!.localeCompare(b.dueOn!)).entries()) if (i < list.length * share) await db.update(t.tasks).set({ status: "done", completedAt: instant(x.dueOn!, "15:00") }).where(sql`id = ${x.id}`); }
const device = (tag: string, name: string, kind: string, code: string | null, bought: number, value: number, more: Partial<typeof t.devices.$inferInsert> = {}) => ({ tag, name, kind, serial: `SN${sha256(tag).slice(0, 8).toUpperCase()}`, status: code ? ("assigned" as const) : ("in_stock" as const), employeeId: code ? E(code) : null, since: code ? ago(bought - 5) : null, purchasedOn: ago(bought), warrantyUntil: ahead(1095 - bought), value, ...(kind === "Laptop" ? { os: "Windows 11", diskEncrypted: true, screenLock: true, osUpdated: true, lastSeenAt: instant(ago(1), "17:30") } : {}), ...more });
const devs = await db.insert(t.devices).values([device("RG-LT-021", "ThinkPad E14", "Laptop", "RG-037", 700, 98000), device("RG-LT-034", "HP ProBook 440", "Laptop", "RG-152", 50, 86000), device("RG-LT-012", "ThinkPad T14", "Laptop", "RG-014", 520, 128000), device("RG-LT-015", "Dell Latitude 5440", "Laptop", "RG-031", 610, 112000, { osUpdated: false }), device("RG-LT-018", "Dell Latitude 5440", "Laptop", "RG-043", 600, 112000, { diskEncrypted: false }), device("RG-LT-035", "HP ProBook 440", "Laptop", null, 55, 86000), device("RG-LT-009", "ThinkPad E14", "Laptop", null, 1060, 91000, { status: "repair" }), device("RG-PH-009", "Samsung Galaxy A35", "Phone", "RG-144", 420, 42000, { os: "Android 16", screenLock: true, osUpdated: true, lastSeenAt: instant(ago(1), "18:10") }), device("RG-PH-014", "Samsung Galaxy A35", "Phone", "RG-161", 200, 42000, { os: "Android 16", screenLock: false }), device("RG-MB-004", "Company motorbike", "Vehicle", "RG-064", 900, 215000), device("RG-SIM-058", "Corporate SIM", "SIM", "RG-043", 800, 0)]).returning();
await db.insert(t.deviceEvents).values(devs.map((d) => ({ deviceId: d.id, action: d.employeeId ? "Assigned" : "Added", detail: d.employeeId ? `To ${rows.find((r) => r.id === d.employeeId)!.name}` : "To stock", byId: E("RG-037"), at: instant(d.since ?? d.purchasedOn!, "11:00") })));
const office = ["Human Resources", "Finance", "IT", "Marketing", "Management"].map(dept);
await db.insert(t.apps).values([{ name: "Microsoft 365", vendor: "Microsoft", category: "Office", version: "2612", licences: 25, costPerSeat: 1100, renewsOn: ahead(64), departmentIds: [...office, dept("Quality Assurance"), dept("Production")] }, { name: "Tally Prime", vendor: "Tally", category: "Finance", version: "6.1", licences: 4, costPerSeat: 1900, renewsOn: ahead(140), departmentIds: [dept("Finance")] }, { name: "Figma", vendor: "Figma", category: "Design", version: "126", licences: 3, costPerSeat: 1800, renewsOn: ahead(18), departmentIds: [dept("Marketing")] }, { name: "GitHub", vendor: "GitHub", category: "Development", version: "Cloud", licences: 5, costPerSeat: 480, renewsOn: ahead(210), departmentIds: [dept("IT")] }, { name: "LabWare", vendor: "LabWare", category: "Quality", version: "8.2", licences: 6, costPerSeat: 5200, renewsOn: ahead(300), departmentIds: [dept("Quality Control"), dept("Quality Assurance")] }]);
for (const r of rows.filter((x) => x.grade === "staff")) await deployApps(r.id);
const access = await db.select({ a: t.appAccess, version: t.apps.version }).from(t.appAccess).innerJoin(t.apps, sql`${t.appAccess.appId} = ${t.apps.id}`);
for (const { a, version } of access) if (rnd() < 0.88) await db.update(t.appAccess).set({ status: "installed", version, lastUsedAt: instant(ago(rnd() < 0.8 ? int(0, 6) : int(35, 80)), "12:00") }).where(sql`id = ${a.id}`);
await db.insert(t.integrations).values(Object.entries(INTEGRATIONS).map(([key, i]) => ({ key, name: i.name, category: i.category, description: i.description })));
await db.insert(t.servicePartners).values([{ service: "wellbeing", name: "Sharmila Dey", title: "Wellbeing lead", email: "wellbeing@partner.example", phone: "01XXX-XXX201", bio: "Runs workshops and trains mental health first aiders." }, { service: "payroll", name: "Anwar Sadat", title: "Payroll specialist", email: "payroll@partner.example", phone: "01XXX-XXX202", bio: "Checks tax, provident fund and bank files each month." }, { service: "hr", name: "Barrister Lamia Haque", title: "HR and labour law partner", email: "hr@partner.example", phone: "01XXX-XXX203", bio: "Helps with contracts, hearings and changes in the law." }]);
await db.insert(t.serviceItems).values([{ service: "wellbeing", kind: "Workshop", title: "Stress workshop for shift supervisors", detail: "Two hours, 20 people, at Tongi.", status: "planned", dueOn: ahead(21), requestedById: E("RG-014") }, { service: "wellbeing", kind: "Training", title: "Mental health first aid", detail: "Six people from three plants.", status: "in_progress", dueOn: ahead(40), requestedById: E("RG-014") }, { service: "payroll", kind: "Review", title: "Check tax slabs for the new year", detail: "Compare our settings with the latest finance act.", status: "in_progress", dueOn: ahead(9), requestedById: E("RG-031") }, { service: "hr", kind: "Advice", title: "Review the 2027 shift policy", detail: "Is the rest time in line with the law?", status: "done", dueOn: ago(6), requestedById: E("RG-058"), reply: "Yes. Add one line about the notice for shift changes." }]);
const stress = ["Demands", "Control", "Support", "Relationships", "Role", "Change"];
await db.insert(t.stressAssessments).values([["Packaging", [2.6, 2.9, 3.6, 3.8, 4.1, 3.0], "Publish the rota a week earlier."], ["Tablet", [3.1, 3.2, 3.7, 4.0, 4.2, 3.4], "Add one relief operator in the evening."], ["Field", [2.4, 3.8, 3.0, 3.9, 3.7, 3.1], "Limit visits to 12 a day."]].map(([d, xs, actions]) => ({ departmentId: dept(d as string), scores: Object.fromEntries(stress.map((k, i) => [k, (xs as number[])[i]])), actions: actions as string, byId: E("RG-014"), date: ago(33) })));
await db.insert(t.disciplinaryCases).values({ employeeId: E("RG-133"), subject: "Repeated absence without notice", detail: "Absent on several days without telling the supervisor.", replyDueOn: ahead(5), history: [{ at: instant(ago(3), "10:00").toISOString(), by: P("RG-058").name, text: "Show cause letter sent" }] });
await db.insert(t.workforcePlan).values([{ companyId: companies.get("rpl")!.id, departmentId: dept("Quality Assurance"), title: "QA Officer", planned: 1, salary: 48000, neededBy: ahead(40), note: "Needed before the next audit" }, { companyId: companies.get("jbl")!.id, departmentId: dept("Packaging"), title: "Packaging Operator", planned: 7, salary: 16500, neededBy: ahead(30) }, { companyId: companies.get("rpl")!.id, departmentId: dept("IT"), title: "Software Engineer", planned: 2, salary: 60000, neededBy: ahead(60) }]);
const cost = new Map<string, number>();
for (const r of rows) cost.set(r.departmentId, (cost.get(r.departmentId) ?? 0) + r.gross);
await db.insert(t.costBudgets).values([...cost].flatMap(([departmentId, gross]) => [year, year + 1].map((y) => ({ departmentId, year: y, amount: Math.round((gross * 13.6 * (0.94 + rnd() * 0.16)) / 10000) * 10000 }))));
const groups = await db.insert(t.teamGroups).values([{ name: "Safety champions", ownerId: E("RG-071"), tags: ["safety"] }, { name: "Leadership circle", private: true, ownerId: E("RG-001"), tags: ["leaders"] }]).returning();
await db.insert(t.teamGroupMembers).values([...["RG-071", "RG-105", "RG-204", "RG-261"].map((c) => ({ groupId: groups[0].id, employeeId: E(c) })), ...["RG-001", "RG-014", "RG-022", "RG-031"].map((c) => ({ groupId: groups[1].id, employeeId: E(c) }))]);

/* ---------- Trustline ---------- */
const keys = await makeCommitteeKeys(PASSWORD);
const committee = [E("RG-014"), E("RG-071")];
await saveSetting("trustline", { ...keys, committee });
const privateKey = await openCommitteeKey(keys.lockedPrivateKey, PASSWORD);
const codes: string[] = [];
const CASES: [string, string, number, string, boolean, "new" | "investigation" | "closed", "low" | "medium" | "high", string, string[]][] = [["Verbal abuse", "Tongi plant", 8, "A shift supervisor shouts and uses bad words in front of everyone when the target is missed.", true, "investigation", "high", "", ["Thank you for telling us. We are talking to people from the shift this week. Has this happened on other days?"]], ["Safety", "Tongi plant", 4, "Cartons are blocking the second-floor emergency exit near packaging.", true, "new", "high", "", []], ["Wages", "Distribution depot", 31, "Overtime for two nights was missing from my payslip.", false, "closed", "medium", "Four hours were missing. They were added to the next payroll.", ["You were right. We added the four missing hours."]]];
for (const [i, [category, s, days, text, anonymous, stage, severity, outcome, replies]] of CASES.entries()) {
  const x = await sealReport(keys.publicKey, text);
  codes.push(`${category}: ${x.code}`);
  const [c] = await db.insert(t.trustCases).values({ ref: `TL-${ago(days).slice(2, 4)}${ago(days).slice(5, 7)}-${1201 + i * 37}`, category, siteId: site(s), anonymous, severity, stage, outcome, codeHash: sha256(x.codeHash), committeeKey: x.committeeKey, reporterKey: x.reporterKey, ownerId: stage === "new" ? null : E("RG-014"), createdOn: ago(days) }).returning();
  const key = await caseKeyForCommittee(privateKey, x.committeeKey);
  await db.insert(t.trustMessages).values([{ caseId: c.id, sender: "reporter" as const, cipher: x.cipher, at: instant(ago(days), "12:00") }, ...(await Promise.all(replies.map(async (r) => ({ caseId: c.id, sender: "committee" as const, byId: E("RG-014"), cipher: await sealText(key, r), at: instant(ago(days - 2), "11:00") }))))]);
  let prevHash = "start";
  const log: [string, string, string, number][] = [["Reporter", "Report received", anonymous ? "Anonymous" : "With a name", days], ...(stage === "new" ? [] : ([[P("RG-014").name, "Updated the case", `Stage: investigation, Owner: ${P("RG-014").name}`, days - 1], [P("RG-014").name, "Replied to the reporter", "", days - 2]] as [string, string, string, number][])), ...(stage === "closed" ? ([[P("RG-014").name, "Updated the case", "Stage: closed, Outcome written", days - 5]] as [string, string, string, number][]) : [])];
  for (const [n, [actor, action, detail, d]] of log.entries()) { const e = { caseId: c.id, seq: n + 1, at: instant(ago(d), "12:30"), actor, action, detail, prevHash }; prevHash = chainHash(e); await db.insert(t.trustEvents).values({ ...e, hash: prevHash }); }
}
writeFileSync(`${dirname(store)}/demo-trustline-codes.txt`, `Codes to follow the demo Trustline reports on /speak-up.\nThe committee passphrase is SEED_PASSWORD from .env.local.\n\n${codes.join("\n")}\n`);

/* ---------- assistant, automations and notices ---------- */
await db.insert(t.knowledge).values(KNOWLEDGE.map(([title, kind, body]) => ({ title, kind, body })));
const [thread] = await db.insert(t.aiThreads).values({ employeeId: E("RG-014"), title: "Leave this week" }).returning();
await db.insert(t.aiMessages).values([{ threadId: thread.id, role: "user", body: "Who is off this week?", at: instant(ago(1), "10:00") }, { threadId: thread.id, role: "assistant", body: "Moriom Khatun is on maternity leave. Two more requests are waiting for approval.", at: instant(ago(1), "10:01") }]);
await db.insert(t.aiActions).values(Array.from({ length: 64 }, () => { const [tool, title] = pick([["who_is_off", "Looked up who is off"], ["leave_balance", "Checked a leave balance"], ["request_leave", "Asked for time off"], ["create_task", "Created a task"], ["search_policies", "Searched the policies"], ["payslip", "Opened a payslip"]] as const); return { employeeId: pick(rows).id, tool, title, status: tool === "request_leave" || tool === "create_task" ? ("done" as const) : ("read" as const), at: instant(ago(int(0, 80)), "12:00") }; }));
const A = (type: string, params: Record<string, string> = {}) => ({ type, params });
await db.insert(t.automationRules).values([
  { name: "Set up a new joiner", trigger: "candidate.hired", actions: [A("start_onboarding"), A("enrol_training"), A("deploy_apps"), A("schedule_checkins"), A("send_letter", { template: "Appointment letter" })], runs: 5, lastRunAt: instant(ago(43), "10:00") }, { name: "Absent without leave", trigger: "attendance.absent", actions: [A("notify_employee", { title: "You were marked absent", body: "Send a correction or a leave request if this is wrong.", href: "/attendance" }), A("notify_manager", { title: "{{name}} was absent", href: "/attendance" })], runs: 46, lastRunAt: instant(ago(1), "08:00") }, { name: "Probation is ending", trigger: "probation.ending", actions: [A("create_task", { title: "Probation review for {{name}}", owner: "manager", days: "7" })], runs: 3, lastRunAt: instant(ago(60), "08:00") }, { name: "Too much overtime", trigger: "overtime.over_limit", actions: [A("notify_permission", { permission: "attendance.approve", title: "Overtime is over the limit", href: "/attendance?tab=requests" })], runs: 9 }, { name: "Licence renewal", trigger: "licence.expiring", actions: [A("create_task", { title: "Renew: {{subject}}", owner: "Human Resources", days: "14" })], runs: 1 }, { name: "Exit checklist", trigger: "employee.exiting", actions: [A("start_offboarding"), A("notify_department", { department: "IT", title: "{{name}} is leaving", body: "Plan to close accounts and collect devices.", href: "/devices" })], runs: 2 }, { name: "Celebrate birthdays and anniversaries", trigger: "person.anniversary", actions: [A("announce", { title: "{{subject}}", body: "Join us in celebrating today." })], active: true, runs: 12 },
]);
await db.insert(t.announcements).values([{ title: "Year-end reviews are open", body: "Please finish your self review this week. Your manager will book a talk in January.", byId: E("RG-014"), createdAt: instant(ago(1), "10:00") }, { title: "Free winter health camp at Tongi", body: "Doctors will be at the plant clinic on Saturday from 9 AM to 1 PM. Family members are welcome.", byId: E("RG-058"), createdAt: instant(ago(3), "14:00") }, { title: "New bus from Mawna to Sreepur", body: "The bus leaves at 5:15 AM and 1:15 PM.", byId: E("RG-201"), createdAt: instant(ago(9), "09:00") }]);
await db.insert(t.savedReports).values([{ name: "People by department", createdById: E("RG-014"), spec: { dataset: "people", columns: ["name", "title", "department", "company"], groupBy: "department", measure: "count", filters: [{ field: "status", value: "active" }], chart: "bar" } }, { name: "Leave days by month", createdById: E("RG-014"), schedule: "monthly", spec: { dataset: "leave", columns: ["name", "type", "from", "to", "days"], groupBy: "month", measure: "sum:days", filters: [{ field: "status", value: "approved" }], chart: "line" } }]);
await refreshKpis();
// Each company has the departments and sites its people, jobs and plans use.
await db.execute(sql`insert into company_departments (company_id, department_id) select company_id, department_id from employees union select company_id, department_id from jobs union select company_id, department_id from workforce_plan on conflict do nothing`);
await db.execute(sql`insert into company_sites (company_id, site_id) select company_id, site_id from employees union select company_id, site_id from jobs on conflict do nothing`);
await db.delete(t.notifications);
const note = (code: string, kind: string, title: string, body: string, href: string, h: number) => ({ employeeId: E(code), kind, title, body, href, createdAt: new Date(Date.now() - h * 3_600_000) });
await db.insert(t.notifications).values([note("RG-014", "hiring", "New application", "Tahmina Akhter, Junior Software Engineer", "/hiring?tab=candidates", 3), note("RG-014", "leave", "Time off to approve", "Farzana Akter: 3 days of Earned leave", "/time-off?tab=approvals", 6), note("RG-014", "trustline", "New Trustline case", "Open the case room to read it.", "/trustline", 90), note("RG-022", "leave", "Time off to approve", "Sumi Akter: 2 days of Casual leave", "/time-off?tab=approvals", 5), note("RG-022", "attendance", "Overtime to approve", "Three people asked for overtime", "/attendance?tab=requests", 26), note("RG-105", "learning", "Training is due soon", "Preventing harassment at work", "/learning", 20), note("RG-105", "review", "Reviews are open", `Year-end review ${year}`, "/reviews", 60), note("RG-031", "payroll", "Payroll to check", "This month's draft is ready.", "/payroll", 8), note("RG-037", "tech", "A laptop needs an update", "Dell Latitude 5440, RG-LT-015", "/devices", 12)]);
await db.insert(t.auditLog).values([["RG-031", "payroll", "pay", "Paid last month's salary for seven companies", 24 * 20], ["RG-014", "surveys", "launch", "Sent the weekly pulse survey to 34 people", 48], ["RG-058", "hiring", "move", "Moved Shahin Mia to Offer", 30], ["RG-022", "attendance", "decide", "Approved 4 overtime requests", 28], ["RG-014", "documents", "publish", "Published Expense policy", 24 * 80], ["RG-037", "tech", "assign", "Assigned RG-LT-034 to Rakib Mahmud", 24 * 40], ["RG-014", "people", "salary", "Updated the salary of Mizanur Rahman", 20]].map(([code, module, action, summary, h]) => ({ actorId: E(code as string), actorName: P(code as string).name, module: module as string, action: action as string, summary: summary as string, at: new Date(Date.now() - (h as number) * 3_600_000) })));

const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from attendance_days`)).rows;

console.log(`Demo data is ready: ${rows.length} employees, ${COMPANIES.length} companies, ${n} attendance days.`);
console.log("Every account uses SEED_PASSWORD from .env.local. The login page lists the demo emails.");
await pool.end();

import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, employees, knowledge, policies } from "@/db";
import { addDays, fmtDay, fmtDateTime, fmtTime, today } from "@/lib/dates";
import { hours, num, taka } from "@/lib/format";
import type { Permission } from "@/lib/permissions";
import type { Caller } from "../root";
import type { Viewer } from "../session";
import { fail } from "../trpc";

/**
 * What the assistant can do. Each tool calls the same API as the screens, signed in as the person who asks,
 * so it can never see or change anything that person couldn't.
 */
export type Tool = { name: string; kind: "read" | "change"; about: string; needs?: Permission[]; schema: z.ZodType; title: (input: never) => Promise<string> | string; run: (c: Caller, input: never, v: Viewer) => Promise<string> };
const tool = <S extends z.ZodType>(t: { name: string; kind: "read" | "change"; about: string; needs?: Permission[]; schema: S; title: (i: z.infer<S>) => Promise<string> | string; run: (c: Caller, i: z.infer<S>, v: Viewer) => Promise<string> }) => t as unknown as Tool;

const people = () => db.select().from(employees).orderBy(asc(employees.name));
/** Finds one current employee by part of a name or by ID. Asks for more detail instead of guessing. */
export async function findPerson(q: string) {
  const s = q.trim().toLowerCase();
  const all = (await people()).filter((p) => p.status !== "exited");
  const hit = all.filter((p) => p.code.toLowerCase() === s || p.name.toLowerCase() === s);
  const near = hit.length ? hit : all.filter((p) => p.name.toLowerCase().includes(s) || s.split(/\s+/).every((w) => p.name.toLowerCase().includes(w)));
  if (near.length === 1) return near[0];
  return fail(near.length ? `More than one person matches "${q}": ${near.slice(0, 6).map((p) => `${p.name} (${p.code})`).join(", ")}.` : `I can't find anyone called "${q}".`);
}
const day = z.iso.date();
const none = z.object({});
const nameOf = async (ids: string[]) => { const all = await people(); return ids.map((i) => all.find((p) => p.id === i)?.name ?? "Someone"); };
const leaveType = async (c: Caller, name: string) => { const all = (await c.leave.types()).filter((t) => t.active); return all.find((t) => t.name.toLowerCase().includes(name.toLowerCase())) ?? fail(`Choose a type of leave: ${all.map((t) => t.name).join(", ")}.`); };

export const TOOLS: Tool[] = [
  tool({ name: "my_leave", kind: "read", about: "The asker's leave balances and their recent requests.", schema: none, title: () => "Checked leave balance", run: async (c, _i, v) => {
    const [b, r] = await Promise.all([c.leave.balances({}), c.leave.requests({})]);
    const mine = r.filter((x) => x.employeeId === v.id && x.to >= today() && x.status !== "declined" && x.status !== "cancelled");
    return `Your leave this year:\n${(b[v.id] ?? []).filter((x) => x.entitled > 0).map((x) => `${x.name}: ${num(x.left)} of ${num(x.entitled)} days left`).join("\n")}${mine.length ? `\n\nComing up:\n${mine.map((x) => `${fmtDay(x.from)} to ${fmtDay(x.to)}, ${x.status}`).join("\n")}` : ""}`;
  } }),
  tool({ name: "who_is_away", kind: "read", about: "Who is on leave on a date, or between two dates.", schema: z.object({ from: day, to: day }), title: (i) => `Checked who is away, ${fmtDay(i.from)}`, run: async (c, i) => {
    const r = (await c.leave.calendar(i)).filter((x) => x.status === "approved");
    const names = await nameOf(r.map((x) => x.employeeId));
    const span = i.from === i.to ? fmtDay(i.from) : `${fmtDay(i.from)} to ${fmtDay(i.to)}`;
    return r.length ? `Away, ${span}:\n${r.map((x, n) => `${names[n]}: ${fmtDay(x.from)} to ${fmtDay(x.to)}`).join("\n")}` : `Nobody you can see is away, ${span}.`;
  } }),
  tool({ name: "find_person", kind: "read", about: "Contact and job details of a colleague by name.", schema: z.object({ name: z.string().min(2) }), title: (i) => `Looked up ${i.name}`, run: async (c, i) => {
    const p = await findPerson(i.name);
    const l = await c.org.lookup();
    return `${p.name}, ${p.title}\nTeam: ${l.departments.find((d) => d.id === p.departmentId)?.name}\nCompany: ${l.companies.find((x) => x.id === p.companyId)?.name}\nSite: ${l.sites.find((x) => x.id === p.siteId)?.name}\nManager: ${l.people.find((x) => x.id === p.managerId)?.name ?? "None"}\nEmail: ${p.email || "Not set"}`;
  } }),
  tool({ name: "my_tasks", kind: "read", about: "The asker's open tasks.", schema: none, title: () => "Checked tasks", run: async (c, _i, v) => {
    const t = (await c.tasks.list()).tasks.filter((x) => x.assigneeId === v.id && x.status !== "done");
    return t.length ? `You have ${t.length} open tasks:\n${t.slice(0, 12).map((x) => `${x.title}${x.dueOn ? `, due ${fmtDay(x.dueOn)}` : ""}${x.risk === "overdue" ? " (overdue)" : ""}`).join("\n")}` : "You have no open tasks.";
  } }),
  tool({ name: "my_payslip", kind: "read", about: "The asker's own latest payslip and salary structure.", schema: none, title: () => "Checked latest payslip", run: async (c) => {
    const p = await c.payroll.myPayslips();
    const s = p.slips[0];
    return s ? `Your latest payslip, ${s.month}:\n${s.earnings.map((l) => `${l.label}: ${taka(l.amount)}`).join("\n")}\n${s.deductions.map((l) => `${l.label}: -${taka(l.amount)}`).join("\n")}\nNet pay: ${taka(s.net)}` : `You have no payslip yet. Your gross salary is ${taka(p.gross)} a month.`;
  } }),
  tool({ name: "my_attendance", kind: "read", about: "The asker's attendance for a month, such as 2027-01.", schema: z.object({ month: z.string().regex(/^\d{4}-\d\d$/) }), title: (i) => `Checked attendance, ${i.month}`, run: async (c, i) => {
    const { totals: t } = await c.attendance.month(i);
    return `Your attendance in ${i.month}: ${t.present} days present, ${t.late} late, ${t.absent} absent, ${t.leave} on leave. You worked ${hours(t.workedMin)}.`;
  } }),
  tool({ name: "team_today", kind: "read", about: "Who in the asker's team is working, late, away or missing today.", needs: ["attendance.approve"], schema: none, title: () => "Checked the team today", run: async (c) => {
    const b = await c.attendance.board({ date: today() });
    const names = await nameOf(b.map((x) => x.employeeId));
    const of = (s: string[]) => b.flatMap((x, i) => (s.includes(x.state) ? [`${names[i]}${x.inAt ? ` (${fmtTime(x.inAt)})` : ""}`] : []));
    const line = (l: string, xs: string[]) => `${l}: ${xs.length}${xs.length && xs.length <= 12 ? `. ${xs.join(", ")}` : ""}`;
    return [line("Working", of(["working", "finished"])), line("Not in yet", of(["not_in"])), line("On leave", of(["leave"])), line("Absent", of(["absent"])), `Late: ${b.filter((x) => x.late).length}`].join("\n");
  } }),
  tool({ name: "waiting_approvals", kind: "read", about: "Requests that wait for the asker's decision.", needs: ["leave.approve", "attendance.approve", "expenses.approve"], schema: none, title: () => "Checked approvals", run: async (c, _i, v) => {
    const [l, e] = await Promise.all([c.leave.requests({}), c.expenses.list()]);
    const leave = l.filter((x) => x.status === "pending" && x.employeeId !== v.id);
    const claims = e.rows.filter((x) => x.status === "pending" && x.employeeId !== v.id);
    const [a, b] = await Promise.all([nameOf(leave.map((x) => x.employeeId)), nameOf(claims.map((x) => x.employeeId))]);
    const rows = [...leave.map((x, i) => `Time off: ${a[i]}, ${fmtDay(x.from)} to ${fmtDay(x.to)}`), ...claims.map((x, i) => `Expense: ${b[i]}, ${taka(x.amount)}, ${x.category}`)];
    return rows.length ? `Waiting for you:\n${rows.join("\n")}` : "Nothing is waiting for your decision.";
  } }),
  tool({ name: "holidays", kind: "read", about: "Upcoming public holidays.", schema: none, title: () => "Checked holidays", run: async (c) => {
    const h = (await c.leave.holidays()).filter((x) => x.date >= today()).slice(0, 8);
    return h.length ? `Next holidays:\n${h.map((x) => `${fmtDay(x.date)}: ${x.name}${x.moon ? " (depends on the moon)" : ""}`).join("\n")}` : "No holidays are listed yet.";
  } }),
  tool({ name: "search_knowledge", kind: "read", about: "Search company policies, the handbook and FAQs. Use it for every question about rules or how things work.", schema: z.object({ query: z.string().min(2) }), title: (i) => `Searched the handbook for "${i.query}"`, run: async (_c, i) => {
    const r = await searchKnowledge(i.query);
    return r.length ? r.map((x) => `${x.title}:\n${x.text}`).join("\n\n") : "Nothing in the handbook covers this.";
  } }),
  tool({ name: "headcount", kind: "read", about: "Headcount, joiners, leavers and turnover for the company.", needs: ["reports.view"], schema: none, title: () => "Checked headcount", run: async (c) => {
    const r = await c.reports.insights({ companyId: "" });
    return `Headcount is ${r.headcount}. In the last 12 months ${r.joined} people joined and ${r.left} left, so turnover is ${num(r.turnover)}%.`;
  } }),

  tool({ name: "request_leave", kind: "change", about: "Ask for time off for the asker.", schema: z.object({ type: z.string().describe("Name of the leave type, such as Casual or Sick"), from: day, to: day, reason: z.string().default("") }), title: (i) => `Ask for ${i.type.toLowerCase()} leave, ${fmtDay(i.from)}${i.to === i.from ? "" : ` to ${fmtDay(i.to)}`}`, run: async (c, i) => {
    const t = await leaveType(c, i.type);
    const input = { typeId: t.id, from: i.from, to: i.to, reason: i.reason };
    const k = await c.leave.check(input);
    if (k.problems.length) return fail(k.problems.join(" "));
    await c.leave.request(input);
    return `Sent. ${num(k.days)} days of ${t.name.toLowerCase()}, ${fmtDay(i.from)} to ${fmtDay(i.to)}.`;
  } }),
  tool({ name: "create_task", kind: "change", about: "Create a task for the asker or a colleague.", schema: z.object({ title: z.string().min(2).max(200), dueOn: day.optional(), assignee: z.string().optional().describe("Colleague's name. Leave out for the asker.") }), title: (i) => `Create the task "${i.title}"${i.assignee ? ` for ${i.assignee}` : ""}${i.dueOn ? `, due ${fmtDay(i.dueOn)}` : ""}`, run: async (c, i, v) => {
    const p = i.assignee ? await findPerson(i.assignee) : null;
    await c.tasks.create({ title: i.title, priority: "medium", dueOn: i.dueOn ?? addDays(today(), 3), assigneeId: p?.id ?? v.id });
    return `Created "${i.title}"${p ? ` for ${p.name}` : ""}.`;
  } }),
  tool({ name: "submit_expense", kind: "change", about: "Send an expense claim in taka. Kinds: Travel, Meals, Hotel, Medical, Office supplies, Client visit, Training, Other.", schema: z.object({ category: z.enum(["Travel", "Meals", "Hotel", "Medical", "Office supplies", "Client visit", "Training", "Other"]), amount: z.number().int().min(1), date: day, note: z.string().min(3) }), title: (i) => `Claim ${taka(i.amount)} for ${i.category.toLowerCase()}`, run: async (c, i) => {
    const r = await c.expenses.submit(i);
    return `Claim sent for ${taka(i.amount)}. ${r.status === "approved" ? "It was approved automatically." : "Your manager will decide."}`;
  } }),
  tool({ name: "book_one_on_one", kind: "change", about: "Book a 1:1 with a colleague.", schema: z.object({ person: z.string(), date: day, time: z.string().regex(/^\d\d:\d\d$/), topic: z.string().default("1:1") }), title: (i) => `Book a 1:1 with ${i.person}, ${fmtDay(i.date)} at ${i.time}`, run: async (c, i) => {
    const p = await findPerson(i.person);
    await c.meetings.save({ title: i.topic === "1:1" ? `1:1 with ${p.name}` : i.topic, participantIds: [p.id], date: i.date, time: i.time, durationMin: 30, repeatDays: 0, provider: "in_person" });
    return `Booked with ${p.name}, ${fmtDateTime(new Date(`${i.date}T${i.time}:00+06:00`))}.`;
  } }),
  tool({ name: "decide_leave", kind: "change", about: "Approve or decline a colleague's waiting time off request.", needs: ["leave.approve"], schema: z.object({ person: z.string(), approve: z.boolean(), note: z.string().default("") }), title: (i) => `${i.approve ? "Approve" : "Decline"} time off for ${i.person}`, run: async (c, i) => {
    const p = await findPerson(i.person);
    const r = (await c.leave.requests({})).filter((x) => x.employeeId === p.id && x.status === "pending");
    if (r.length !== 1) return fail(r.length ? `${p.name} has ${r.length} requests waiting. Decide on the Time off page.` : `${p.name} has no request waiting.`);
    await c.leave.decide({ id: r[0].id, approve: i.approve, note: i.note });
    return `${i.approve ? "Approved" : "Declined"} ${p.name}, ${fmtDay(r[0].from)} to ${fmtDay(r[0].to)}.`;
  } }),
  tool({ name: "announce", kind: "change", about: "Post a notice on the company notice board.", needs: ["people.manage", "admin.settings"], schema: z.object({ title: z.string().min(3).max(120), body: z.string().min(3).max(2000) }), title: (i) => `Post the notice "${i.title}"`, run: async (c, i) => { await c.org.announce(i); return `Posted "${i.title}".`; } }),
  tool({ name: "create_automation", kind: "change", about: "Create a simple automation: when an event happens, notify the manager, the employee or HR. It starts switched off.", needs: ["automations.manage"], schema: z.object({ name: z.string().min(3), trigger: z.enum(["employee.joined", "leave.approved", "attendance.absent", "probation.ending", "expense.approved", "task.overdue", "licence.expiring", "certificate.expiring", "document.signed", "salary.changed"]), who: z.enum(["notify_manager", "notify_employee", "notify_department"]), message: z.string().min(3) }), title: (i) => `Create the automation "${i.name}"`, run: async (c, i) => {
    await c.automations.save({ name: i.name, trigger: i.trigger, active: false, actions: [{ type: i.who, params: { title: i.name, body: i.message, ...(i.who === "notify_department" ? { department: "Human Resources" } : {}) } }] });
    return `Created "${i.name}". It is switched off until you turn it on in Automations.`;
  } }),
];
export const toolsFor = (v: Viewer) => TOOLS.filter((t) => !t.needs || t.needs.some((p) => v.permissions.includes(p)));

const words = (s: string) => [...new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["the", "and", "how", "what", "can", "for", "are", "does", "our", "with", "when", "many", "about"].includes(w)))];
/** Ranks handbook paragraphs by the words they share with the question. */
export async function searchKnowledge(query: string) {
  const [k, p] = await Promise.all([db.select().from(knowledge).where(eq(knowledge.active, true)), db.select().from(policies).where(eq(policies.status, "published"))]);
  const q = words(query);
  const parts = [...k.map((x) => ({ title: x.title, body: x.body })), ...p.map((x) => ({ title: x.title, body: x.body }))].flatMap((d) => d.body.split(/\n\s*\n/).map((text) => ({ title: d.title, text: text.replace(/^#+\s*/gm, "").trim() }))).filter((x) => x.text.length > 20);
  return parts.map((x) => { const t = words(x.title); const b = words(x.text); const hit = (list: string[], w: string) => list.some((y) => y === w || (w.length > 4 && y.startsWith(w.slice(0, -1)))); return { ...x, score: q.reduce((a, w) => a + (hit(t, w) ? 2 : 0) + (hit(b, w) ? 1 : 0), 0) }; }).filter((x) => x.score > 1).sort((a, b) => b.score - a.score).slice(0, 3);
}

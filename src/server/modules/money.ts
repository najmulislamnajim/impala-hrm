import { and, asc, desc, eq, inArray, isNull, like, ne } from "drizzle-orm";
import { z } from "zod";
import { benefitEnrolments, benefits, companies, db, employees, expenses, files, invoices, loans, payrollHistory, payrollRuns, payrollSchedules, payslips } from "@/db";
import { profitShare, structure, yearlyTax } from "@/lib/bd-pay";
import { addDays, addMonths, fmtMonth, today } from "@/lib/dates";
import { sum, taka } from "@/lib/format";
import { emit } from "../automations";
import { notify, notifyHolders, queueEmail } from "../notify";
import { assertDecider, has, inScope } from "../scope";
import { autoApprove, getEmployee } from "../services/leave";
import { payOnFor, payRun, RUN_NAMES, runWarnings, saveRun } from "../services/payroll";
import { getSetting } from "../settings";
import { allow, authed, fail, one, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const text = z.string().trim().max(1000);
const day = z.iso.date();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const kind = z.enum(["salary", "festival", "profit_share"]);
const amount = z.number().int().min(1).max(100_000_000);
const payroll = allow("payroll.manage", "payroll.approve");
const runOf = async (rid: string) => one(await db.select().from(payrollRuns).where(eq(payrollRuns.id, rid)), "Payroll run");

export const payrollRouter = router({
  runs: payroll.query(() => db.select().from(payrollRuns).orderBy(desc(payrollRuns.month), asc(payrollRuns.kind))),
  run: payroll.input(id).query(async ({ input }) => {
    const run = await runOf(input.id);
    const [slips, history, warnings] = await Promise.all([
      db.select({ slip: payslips, payMethod: employees.payMethod }).from(payslips).innerJoin(employees, eq(payslips.employeeId, employees.id)).where(eq(payslips.runId, run.id)).orderBy(asc(employees.name)),
      db.select().from(payrollHistory).where(eq(payrollHistory.runId, run.id)).orderBy(desc(payrollHistory.at)),
      runWarnings(run),
    ]);
    return { run, slips: slips.map((s) => ({ ...s.slip, payMethod: s.payMethod })), history, warnings };
  }),
  calculate: allow("payroll.manage").input(z.object({ companyId: z.uuid(), month, kind, payOn: day.optional(), note: text.default("") })).mutation(async ({ ctx, input }) => {
    if (input.month > today().slice(0, 7)) fail("Choose this month or an earlier one.");
    const [s] = await db.select().from(payrollSchedules).where(eq(payrollSchedules.companyId, input.companyId));
    const run = await saveRun({ companyId: input.companyId, month: input.month, kind: input.kind, payOn: input.payOn ?? payOnFor(input.month, s?.payDay ?? 5) }, ctx.viewer.id, input.note);
    return { id: run.id, summary: `${RUN_NAMES[run.kind]} for ${fmtMonth(run.month)}, version ${run.version}: ${taka(run.totals.net)}` };
  }),
  /** Draft to checked to approved. Whoever prepared a run can't approve it. */
  advance: payroll.input(z.object({ id: z.uuid(), to: z.enum(["draft", "checked", "approved", "paid"]), note: text.default("") })).mutation(async ({ ctx, input }) => {
    const run = await runOf(input.id);
    const approve = input.to === "approved" || input.to === "paid";
    if (!has(ctx.viewer, approve ? "payroll.approve" : "payroll.manage") && !(input.to === "draft" && has(ctx.viewer, "payroll.approve"))) fail("Your role does not allow this step.", "FORBIDDEN");
    const from = { draft: ["checked", "approved"], checked: ["draft"], approved: ["checked"], paid: ["approved"] }[input.to];
    if (!from.includes(run.status)) fail(`A ${run.status} run can't move to ${input.to}.`);
    if (input.to === "approved" && run.createdById === ctx.viewer.id) fail("Someone else has to approve a run you prepared.", "FORBIDDEN");
    if (input.to === "draft" && !input.note) fail("Say what needs to be fixed.");
    if (input.to === "paid") await payRun(run, ctx.viewer.id);
    else {
      const [moved] = await db.update(payrollRuns).set({ status: input.to }).where(and(eq(payrollRuns.id, run.id), eq(payrollRuns.status, run.status))).returning();
      if (!moved) fail("Someone else just changed this run. Open it again.", "CONFLICT");
      await db.insert(payrollHistory).values({ runId: run.id, version: run.version, action: { draft: "Sent back", checked: "Checked", approved: "Approved" }[input.to], totals: run.totals, note: input.note, byId: ctx.viewer.id });
      if (input.to === "checked") await notifyHolders("payroll.approve", { kind: "payroll", title: "Payroll is ready to approve", body: `${RUN_NAMES[run.kind]}, ${fmtMonth(run.month)}: ${taka(run.totals.net)}`, href: "/payroll" });
      if (input.to === "draft") await notify(run.createdById, { kind: "payroll", title: "Payroll was sent back", body: input.note, href: "/payroll" });
    }
    return { id: run.id, summary: `${RUN_NAMES[run.kind]}, ${fmtMonth(run.month)}: ${input.to}` };
  }),
  remove: allow("payroll.manage").input(id).mutation(async ({ input }) => {
    const run = await runOf(input.id);
    if (run.status !== "draft") fail("Only a draft can be deleted.");
    await db.delete(payrollRuns).where(eq(payrollRuns.id, run.id));
    return { summary: `Deleted the draft ${RUN_NAMES[run.kind]}, ${fmtMonth(run.month)}` };
  }),
  /** Rows for a bank, bKash or Nagad upload. Making the file is written to the audit trail. */
  paymentFile: allow("payroll.approve").input(z.object({ id: z.uuid(), method: z.enum(["bank", "bkash", "nagad"]) })).mutation(async ({ input }) => {
    const run = await runOf(input.id);
    if (run.status !== "approved" && run.status !== "paid") fail("Approve the run first.");
    const rows = await db.select({ code: employees.code, name: employees.name, account: employees.payAccount, amount: payslips.net }).from(payslips).innerJoin(employees, eq(payslips.employeeId, employees.id)).where(and(eq(payslips.runId, run.id), eq(employees.payMethod, input.method))).orderBy(asc(employees.code));
    const ready = rows.filter((r) => r.account && r.amount > 0);
    return { id: run.id, rows: ready, skipped: rows.length - ready.length, reference: `${run.kind.toUpperCase()}-${run.month}`, summary: `${input.method} file for ${fmtMonth(run.month)}: ${ready.length} payments, ${taka(sum(ready, (r) => r.amount))}` };
  }),
  schedules: payroll.query(() => db.select().from(payrollSchedules)),
  saveSchedule: allow("payroll.manage").input(z.object({ companyId: z.uuid(), payDay: z.number().int().min(1).max(28), cutoffDay: z.number().int().min(1).max(28), remindDays: z.number().int().min(0).max(15) })).mutation(async ({ input }) => {
    await db.insert(payrollSchedules).values(input).onConflictDoUpdate({ target: payrollSchedules.companyId, set: input });
    return { id: input.companyId, summary: `Pay day ${input.payDay}, cut-off ${input.cutoffDay}` };
  }),
  /** Figures for the reports tab: months, departments, and the lines tax and provident fund returns need. */
  report: payroll.input(z.object({ year: z.number().int(), companyId: z.string().default("") })).query(async ({ input }) => {
    const rows = await db.select({ month: payrollRuns.month, kind: payrollRuns.kind, status: payrollRuns.status, companyId: payrollRuns.companyId, departmentId: employees.departmentId, employeeId: payslips.employeeId, gross: payslips.gross, net: payslips.net, deductions: payslips.deductions, employer: payslips.employer }).from(payslips).innerJoin(payrollRuns, eq(payslips.runId, payrollRuns.id)).innerJoin(employees, eq(payslips.employeeId, employees.id)).where(and(like(payrollRuns.month, `${input.year}-%`), input.companyId ? eq(payrollRuns.companyId, input.companyId) : undefined, inArray(payrollRuns.status, ["approved", "paid"])));
    const line = (r: (typeof rows)[number], key: string) => sum(r.deductions.filter((l) => l.key === key), (l) => l.amount);
    const keyed = <K extends string>(key: (r: (typeof rows)[number]) => K) => [...new Set(rows.map(key))].map((k) => { const r = rows.filter((x) => key(x) === k); return { key: k, people: new Set(r.map((x) => x.employeeId)).size, gross: sum(r, (x) => x.gross), net: sum(r, (x) => x.net), tax: sum(r, (x) => line(x, "tax")), pf: sum(r, (x) => line(x, "pf")), employer: sum(r, (x) => sum(x.employer, (l) => l.amount)) }; });
    return { months: keyed((r) => r.month).sort((a, b) => a.key.localeCompare(b.key)), departments: keyed((r) => r.departmentId).sort((a, b) => b.gross - a.gross), kinds: keyed((r) => r.kind), people: keyed((r) => r.employeeId) };
  }),
  profitShare: payroll.input(z.object({ companyId: z.uuid() })).query(async ({ input }) => {
    const c = one(await db.select().from(companies).where(eq(companies.id, input.companyId)), "Company");
    const members = (await db.select().from(employees).where(and(eq(employees.companyId, c.id), ne(employees.status, "exited")))).filter((e) => e.employmentType !== "hourly" && addMonths(e.joinedOn, 9) <= today());
    return { netProfit: c.netProfit, members: members.length, ...profitShare(c.netProfit, members.length) };
  }),
  /** Your own paid payslips. Payroll staff can also open another person's. */
  myPayslips: authed.input(z.object({ employeeId: z.uuid().optional() }).default({})).query(async ({ ctx, input }) => {
    const who = input.employeeId ?? ctx.viewer.id;
    if (who !== ctx.viewer.id && !has(ctx.viewer, "payroll.manage") && !has(ctx.viewer, "payroll.approve")) fail("You can only open your own payslips.", "FORBIDDEN");
    const [e, pay, tax] = await Promise.all([getEmployee(who), getSetting("pay"), getSetting("tax")]);
    const rows = await db.select({ slip: payslips, run: { month: payrollRuns.month, kind: payrollRuns.kind, payOn: payrollRuns.payOn, companyId: payrollRuns.companyId } }).from(payslips).innerJoin(payrollRuns, eq(payslips.runId, payrollRuns.id)).where(and(eq(payslips.employeeId, who), eq(payrollRuns.status, "paid"))).orderBy(desc(payrollRuns.month), asc(payrollRuns.kind));
    return { slips: rows.map((r) => ({ ...r.slip, ...r.run })), structure: structure(e.gross, pay), gross: e.gross, tax: yearlyTax(e, pay, tax), payMethod: e.payMethod, payAccount: e.payAccount.replace(/.(?=.{4})/g, "•") };
  }),
  payslip: authed.input(id).query(async ({ ctx, input }) => {
    const [row] = await db.select({ slip: payslips, run: payrollRuns, e: employees, c: companies }).from(payslips).innerJoin(payrollRuns, eq(payslips.runId, payrollRuns.id)).innerJoin(employees, eq(payslips.employeeId, employees.id)).innerJoin(companies, eq(payrollRuns.companyId, companies.id)).where(eq(payslips.id, input.id));
    const staff = has(ctx.viewer, "payroll.manage") || has(ctx.viewer, "payroll.approve");
    if (!row || (!staff && (row.slip.employeeId !== ctx.viewer.id || row.run.status !== "paid"))) return fail("Payslip not found.", "NOT_FOUND");
    const { e, c, run, slip } = row;
    return { ...slip, month: run.month, kind: run.kind, payOn: run.payOn, status: run.status, company: { name: c.name, address: c.address }, employee: { name: e.name, nameBn: e.nameBn, code: e.code, title: e.title, titleBn: e.titleBn, departmentId: e.departmentId, joinedOn: e.joinedOn, tin: e.tin, payMethod: e.payMethod, payAccount: e.payAccount.replace(/.(?=.{4})/g, "•") } };
  }),
});

const EXPENSE_KINDS = ["Travel", "Meals", "Hotel", "Medical", "Office supplies", "Client visit", "Training", "Other"] as const;
export const expensesRouter = router({
  list: authed.query(async ({ ctx }) => {
    const rows = await db.select({ e: expenses, file: files.name }).from(expenses).leftJoin(files, eq(expenses.fileId, files.id)).where(await inScope(ctx.viewer, expenses.employeeId)).orderBy(desc(expenses.createdAt));
    return { kinds: EXPENSE_KINDS, rows: rows.map((r) => ({ ...r.e, fileName: r.file })) };
  }),
  submit: authed.input(z.object({ category: z.enum(EXPENSE_KINDS), amount, date: day, note: text.min(3, "Say what it was for"), vatReceipt: z.boolean().default(false), fileId: z.uuid().nullish() })).mutation(async ({ ctx, input }) => {
    if (input.date > today()) fail("The date can't be in the future.");
    if (input.date < addDays(today(), -90)) fail("Claims have to be sent within 90 days.");
    if (input.amount > 2000 && !input.fileId) fail("Attach a receipt for claims over ৳2,000.");
    const e = await getEmployee(ctx.viewer.id);
    const same = await db.select({ id: expenses.id }).from(expenses).where(and(eq(expenses.employeeId, e.id), eq(expenses.amount, input.amount), eq(expenses.date, input.date), eq(expenses.category, input.category), inArray(expenses.status, ["pending", "approved"])));
    if (same.length) fail("You already sent this claim.", "CONFLICT");
    const rule = await autoApprove("expense", input.amount, e.grade);
    const [row] = await db.insert(expenses).values({ ...input, employeeId: e.id, ...(rule ? { status: "approved" as const, autoApproved: true, decidedAt: new Date(), decisionNote: `Approved by rule: ${rule}` } : {}) }).returning();
    if (!rule) await notify(e.managerId, { kind: "expense", title: "Expense to approve", body: `${e.name}: ${taka(input.amount)}, ${input.category}`, href: "/expenses" });
    return { id: row.id, status: row.status, summary: `${input.category}, ${taka(input.amount)}` };
  }),
  decide: authed.input(z.object({ id: z.uuid(), approve: z.boolean(), note: text.default("") })).mutation(async ({ ctx, input }) => {
    const x = one(await db.select().from(expenses).where(eq(expenses.id, input.id)), "Expense");
    await assertDecider(ctx.viewer, x.employeeId, "expenses.approve");
    if (!input.approve && !input.note) fail("Say why you are declining this.");
    const [done] = await db.update(expenses).set({ status: input.approve ? "approved" : "declined", decidedById: ctx.viewer.id, decidedAt: new Date(), decisionNote: input.note }).where(and(eq(expenses.id, x.id), eq(expenses.status, "pending"))).returning();
    if (!done) fail("This claim already has a decision.", "CONFLICT");
    await notify(x.employeeId, { kind: "expense", title: `Expense ${input.approve ? "approved" : "declined"}`, body: `${taka(x.amount)}, ${x.category}. ${input.note}`, href: "/expenses" });
    if (input.approve) await emit("expense.approved", { subject: `${x.category}, ${taka(x.amount)}`, employeeId: x.employeeId });
    return { id: x.id, summary: `${input.approve ? "Approved" : "Declined"} ${taka(x.amount)} for ${(await getEmployee(x.employeeId)).name}` };
  }),
  withdraw: authed.input(id).mutation(async ({ ctx, input }) => {
    const [x] = await db.update(expenses).set({ status: "cancelled" }).where(and(eq(expenses.id, input.id), eq(expenses.employeeId, ctx.viewer.id), eq(expenses.status, "pending"))).returning();
    if (!x) fail("Only your own waiting claims can be withdrawn.");
    return { id: input.id, summary: `Withdrew ${taka(x.amount)}` };
  }),
  loans: authed.query(async ({ ctx }) => db.select().from(loans).where(await inScope(ctx.viewer, loans.employeeId)).orderBy(desc(loans.createdAt))),
  requestLoan: authed.input(z.object({ kind: z.enum(["Salary advance", "Provident fund loan", "Emergency loan"]), total: amount, months: z.number().int().min(1).max(36), reason: text.min(5) })).mutation(async ({ ctx, input: { months, ...l } }) => {
    const e = await getEmployee(ctx.viewer.id);
    const open = (await db.select().from(loans).where(eq(loans.employeeId, e.id))).filter((x) => x.status === "pending" || (x.status === "approved" && x.paid < x.total));
    if (open.length) fail("You already have an open loan or request.");
    const monthly = Math.ceil(l.total / months);
    if (monthly > e.gross / 2) fail(`The instalment would be ${taka(monthly)}, over half your salary. Choose more months.`);
    if (l.kind === "Provident fund loan" && !e.pf) fail("You are not in the provident fund.");
    const [row] = await db.insert(loans).values({ ...l, monthly, employeeId: e.id }).returning();
    await notify(e.managerId, { kind: "expense", title: "Loan request", body: `${e.name}: ${taka(l.total)}`, href: "/expenses?tab=loans" });
    return { id: row.id, summary: `${l.kind}, ${taka(l.total)} over ${months} months` };
  }),
  decideLoan: authed.input(z.object({ id: z.uuid(), approve: z.boolean() })).mutation(async ({ ctx, input }) => {
    const l = one(await db.select().from(loans).where(eq(loans.id, input.id)), "Loan");
    await assertDecider(ctx.viewer, l.employeeId, "expenses.approve");
    const [done] = await db.update(loans).set({ status: input.approve ? "approved" : "declined", decidedById: ctx.viewer.id }).where(and(eq(loans.id, l.id), eq(loans.status, "pending"))).returning();
    if (!done) fail("This request already has a decision.", "CONFLICT");
    await notify(l.employeeId, { kind: "expense", title: `Loan ${input.approve ? "approved" : "declined"}`, body: `${taka(l.total)}, ${taka(l.monthly)} a month`, href: "/expenses?tab=loans" });
    return { id: l.id, summary: `${input.approve ? "Approved" : "Declined"} ${taka(l.total)} for ${(await getEmployee(l.employeeId)).name}` };
  }),
});

export const benefitsRouter = router({
  list: authed.query(async ({ ctx }) => {
    const manage = has(ctx.viewer, "benefits.manage");
    const [rows, enrolled] = await Promise.all([db.select().from(benefits).orderBy(desc(benefits.active), asc(benefits.name)), db.select().from(benefitEnrolments).where(isNull(benefitEnrolments.endOn))]);
    return rows.filter((b) => manage || b.active).map((b) => ({ ...b, employerCost: manage ? b.employerCost : 0, people: manage ? enrolled.filter((e) => e.benefitId === b.id).map((e) => e.employeeId) : [], mine: enrolled.find((e) => e.benefitId === b.id && e.employeeId === ctx.viewer.id) ?? null }));
  }),
  save: allow("benefits.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), kind: text.min(2), provider: text.default(""), description: text.default(""), employerCost: z.number().int().min(0), employeeCost: z.number().int().min(0), active: z.boolean().default(true) })).mutation(async ({ input: { id: bid, ...b } }) => {
    if (bid) await db.update(benefits).set(b).where(eq(benefits.id, bid));
    else await db.insert(benefits).values(b);
    return { id: bid, summary: `Benefit: ${b.name}` };
  }),
  enrol: authed.input(z.object({ id: z.uuid(), employeeIds: z.array(z.uuid()).optional() })).mutation(async ({ ctx, input }) => {
    const b = one(await db.select().from(benefits).where(and(eq(benefits.id, input.id), eq(benefits.active, true))), "Benefit");
    const who = input.employeeIds ?? [ctx.viewer.id];
    if (who.some((x) => x !== ctx.viewer.id) && !has(ctx.viewer, "benefits.manage")) fail("You can only join benefits yourself.", "FORBIDDEN");
    const already = (await db.select().from(benefitEnrolments).where(and(eq(benefitEnrolments.benefitId, b.id), isNull(benefitEnrolments.endOn)))).map((e) => e.employeeId);
    const fresh = who.filter((x) => !already.includes(x));
    if (fresh.length) await db.insert(benefitEnrolments).values(fresh.map((employeeId) => ({ benefitId: b.id, employeeId, startOn: today() })));
    await notify(fresh.filter((x) => x !== ctx.viewer.id), { kind: "benefit", title: `You joined ${b.name}`, href: "/benefits" });
    return { id: b.id, summary: `${b.name}: ${fresh.length} joined` };
  }),
  leave: authed.input(z.object({ id: z.uuid(), employeeId: z.uuid().optional() })).mutation(async ({ ctx, input }) => {
    const who = input.employeeId ?? ctx.viewer.id;
    if (who !== ctx.viewer.id && !has(ctx.viewer, "benefits.manage")) fail("You can only leave benefits yourself.", "FORBIDDEN");
    await db.update(benefitEnrolments).set({ endOn: today() }).where(and(eq(benefitEnrolments.benefitId, input.id), eq(benefitEnrolments.employeeId, who), isNull(benefitEnrolments.endOn)));
    return { id: input.id, summary: "Left a benefit" };
  }),
});

const item = z.object({ description: text.min(1, "Describe the item"), qty: z.number().min(0.01).max(1_000_000), rate: z.number().min(0).max(100_000_000) });
export const invoicesRouter = router({
  list: allow("invoices.manage").query(async () => (await db.select().from(invoices).orderBy(desc(invoices.issueOn), desc(invoices.number))).map((i) => ({ ...i, late: i.status === "sent" && i.dueOn < today() }))),
  save: allow("invoices.manage").input(z.object({ id: z.uuid().optional(), companyId: z.uuid(), client: text.min(2), clientEmail: z.union([z.email(), z.literal("")]).default(""), clientAddress: text.default(""), issueOn: day, dueOn: day, items: z.array(item).min(1), vatRate: z.number().int().min(0).max(100), notes: text.default("") })).mutation(async ({ input: { id: iid, ...i } }) => {
    if (i.dueOn < i.issueOn) fail("The due date is before the issue date.");
    const total = Math.round(sum(i.items, (x) => x.qty * x.rate) * (1 + i.vatRate / 100));
    if (iid) {
      if (one(await db.select().from(invoices).where(eq(invoices.id, iid)), "Invoice").status !== "draft") fail("A sent invoice can't change. Void it and make a new one.");
      await db.update(invoices).set({ ...i, total }).where(eq(invoices.id, iid));
      return { id: iid, summary: `Changed the invoice for ${i.client}` };
    }
    const year = i.issueOn.slice(0, 4);
    const last = (await db.select({ n: invoices.number }).from(invoices).where(like(invoices.number, `INV-${year}-%`)).orderBy(desc(invoices.number)).limit(1))[0]?.n;
    const [row] = await db.insert(invoices).values({ ...i, total, number: `INV-${year}-${String(Number(last?.split("-")[2] ?? 0) + 1).padStart(4, "0")}` }).returning();
    return { id: row.id, summary: `${row.number} for ${i.client}, ${taka(total)}` };
  }),
  setStatus: allow("invoices.manage").input(z.object({ id: z.uuid(), status: z.enum(["sent", "paid", "void"]), paidOn: day.nullish() })).mutation(async ({ input }) => {
    const i = one(await db.select().from(invoices).where(eq(invoices.id, input.id)), "Invoice");
    const from = { sent: ["draft"], paid: ["sent"], void: ["draft", "sent"] }[input.status];
    if (!from.includes(i.status)) fail(`A ${i.status} invoice can't become ${input.status}.`);
    await db.update(invoices).set({ status: input.status, paidOn: input.status === "paid" ? (input.paidOn ?? today()) : null }).where(eq(invoices.id, i.id));
    if (input.status === "sent" && i.clientEmail) await queueEmail(i.clientEmail, `Invoice ${i.number}`, `Dear ${i.client},\n\nInvoice ${i.number} for ${taka(i.total)} is due on ${i.dueOn}.\n\n${i.items.map((x) => `${x.description}: ${x.qty} x ${taka(x.rate)}`).join("\n")}\n\n${i.notes}`);
    return { id: i.id, summary: `${i.number}: ${input.status}` };
  }),
});

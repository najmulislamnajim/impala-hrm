"use client";

import { AlertTriangle, ArrowLeft, Banknote, Calculator, CheckCheck, FileSpreadsheet, RotateCcw, Send, Settings2, ShieldCheck, Trash2, Undo2, Users, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Bars, RankBars } from "@/components/kit/charts";
import { Choice, toOptions } from "@/components/kit/fields";
import { FormButton, type Field } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Facts, Load, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { csv, DataTable, download } from "@/components/kit/table";
import { useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { api, type Out } from "@/lib/api";
import { fmtDateTime, fmtDay, fmtMonth, fmtMonthShort, monthOf, today } from "@/lib/dates";
import { cn, plural, sum, taka, takaShort } from "@/lib/format";
import { METHOD, Slip } from "../payslips/slip";

type Run = Out["payroll"]["runs"][number];
const KIND = { salary: "Salary", festival: "Festival bonus", profit_share: "Profit share" };
const STEPS = [["draft", "Prepared"], ["checked", "Checked"], ["approved", "Approved"], ["paid", "Paid"]] as const;

function RunView({ id, onBack }: { id: string; onBack: () => void }) {
  const [me, org] = [useMe(), useOrg()];
  const [slip, setSlip] = useState("");
  const q = api.payroll.run.useQuery({ id }, { retry: false });
  const advance = api.payroll.advance.useMutation();
  const recalc = api.payroll.calculate.useMutation();
  const remove = api.payroll.remove.useMutation({ onSuccess: onBack });
  const file = api.payroll.paymentFile.useMutation({
    onSuccess: (r, v) => {
      if (!r.rows.length) return void toast.error(`Nobody in this run is paid by ${METHOD[v.method]}.`);
      download(`${v.method}-${r.reference}.csv`, csv(v.method === "bank" ? [["Employee ID", "Account name", "Account number", "Amount", "Reference"], ...r.rows.map((x) => [x.code, x.name, x.account, x.amount, r.reference])] : [["Wallet number", "Amount", "Reference", "Name"], ...r.rows.map((x) => [x.account, x.amount, `${r.reference}-${x.code}`, x.name])]));
      if (r.skipped) toast.warning(`${plural(r.skipped, "person", "people")} left out, because the account number is missing.`);
    },
  });
  const manage = me.can("payroll.manage");
  const approve = me.can("payroll.approve");
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" onClick={onBack}><ArrowLeft />All runs</Button>
      <Load q={q}>
        {({ run, slips, history, warnings }) => {
          const at = STEPS.findIndex(([k]) => k === run.status);
          const busy = advance.isPending || recalc.isPending;
          return (
            <>
              <Panel title={`${KIND[run.kind]}, ${fmtMonth(run.month)}`} hint={`${org.companyOf(run.companyId)?.name}, pay day ${fmtDay(run.payOn)}, version ${run.version}`} action={<Status value={run.status} />}>
                <ol className="grid grid-cols-4 gap-2">{STEPS.map(([k, n], i) => <li key={k} aria-current={i === at ? "step" : undefined}><div className={cn("h-1.5 rounded-full", i <= at ? "bg-primary" : "bg-muted")} /><p className={cn("mt-1.5 text-xs", i <= at ? "font-semibold" : "text-muted-foreground")}>{n}</p></li>)}</ol>
                <div className="mt-5 flex flex-wrap gap-2">
                  {manage && run.status === "draft" && <><Button disabled={busy} onClick={() => advance.mutate({ id, to: "checked" })}><Send />Mark as checked</Button><Button variant="outline" disabled={busy} onClick={() => recalc.mutate({ companyId: run.companyId, month: run.month, kind: run.kind, payOn: run.payOn, note: "Calculated again" })}><RotateCcw />{recalc.isPending ? "Working" : "Calculate again"}</Button><Confirm size="default" title="Delete this draft?" body={`${KIND[run.kind]} for ${fmtMonth(run.month)}, with ${plural(slips.length, "payslip")}. You can calculate it again later.`} onYes={() => remove.mutate({ id })}><Trash2 />Delete</Confirm></>}
                  {approve && run.status === "checked" && (run.createdById === me.id ? <p className="self-center text-sm text-muted-foreground">You prepared this run, so someone else has to approve it.</p> : <Confirm size="default" variant="default" title="Approve this payroll?" body={`${taka(run.totals.net)} to ${plural(run.totals.people, "person", "people")}.`} yes="Approve" onYes={() => advance.mutate({ id, to: "approved" })}><ShieldCheck />Approve</Confirm>)}
                  {(run.status === "checked" || run.status === "approved") && <FormButton variant="outline" title="Send back to be fixed" submit="Send back" columns={1} fields={[{ name: "note", label: "What needs to change", type: "textarea", required: true }]} onSubmit={(v) => advance.mutateAsync({ id, to: "draft", note: v.note })}><Undo2 />Send back</FormButton>}
                  {approve && run.status === "approved" && <Confirm size="default" variant="default" title="Mark as paid?" body={`This records that ${taka(run.totals.net)} was paid and sends everyone a payslip. It does not move money: use the payment files with your bank. It can't be undone.`} yes="Mark as paid" onYes={() => advance.mutate({ id, to: "paid" })}><CheckCheck />Mark as paid</Confirm>}
                  {approve && (run.status === "approved" || run.status === "paid") && (["bank", "bkash", "nagad"] as const).map((m) => <Button key={m} variant="outline" disabled={file.isPending || !slips.some((s) => s.payMethod === m)} onClick={() => file.mutate({ id, method: m })}><FileSpreadsheet />{METHOD[m]} file</Button>)}
                </div>
              </Panel>
              <Stats><Stat icon={Users} name="People" value={run.totals.people} tone="lavender" /><Stat icon={Banknote} name="Earnings" value={taka(run.totals.gross)} tone="sky" /><Stat icon={Banknote} name="Deductions" value={taka(run.totals.deductions)} tone="pink" /><Stat icon={Wallet} name="Net to pay" value={taka(run.totals.net)} sub={`${taka(run.totals.employer)} more from the company`} tone="mint" /></Stats>
              {warnings.length > 0 && run.status !== "paid" && <Panel title={<span className="flex items-center gap-2"><AlertTriangle className="size-4 text-warning" />Check these first</span>}><ul className="grid list-disc gap-x-8 gap-y-1 pl-5 text-sm md:grid-cols-2">{warnings.map((w) => <li key={w}>{w}</li>)}</ul></Panel>}
              <Panel title="Payslips" flush><DataTable rows={slips} file={`payroll-${run.kind}-${run.month}`} onRow={(s) => setSlip(s.id)} search={(s) => org.nameOf(s.employeeId)} filters={[{ key: "m", name: "Any method", options: Object.entries(METHOD).map(([value, label]) => ({ value, label })), match: (s, v) => s.payMethod === v }]} columns={[{ key: "n", head: "Person", cell: (s) => <Person id={s.employeeId} />, value: (s) => org.nameOf(s.employeeId) }, { key: "a", head: "Absent", right: true, hide: run.kind !== "salary", cell: (s) => s.facts.absentDays || "", value: (s) => s.facts.absentDays }, { key: "o", head: "Overtime", right: true, hide: run.kind !== "salary", cell: (s) => (s.facts.otHours ? `${s.facts.otHours} h` : ""), value: (s) => s.facts.otHours }, { key: "g", head: "Earnings", right: true, cell: (s) => taka(s.gross), value: (s) => s.gross }, { key: "d", head: "Deductions", right: true, cell: (s) => taka(s.gross - s.net), value: (s) => s.gross - s.net }, { key: "t", head: "Net pay", right: true, cell: (s) => <span className="font-semibold">{taka(s.net)}</span>, value: (s) => s.net }, { key: "p", head: "Paid by", cell: (s) => METHOD[s.payMethod], value: (s) => s.payMethod }]} /></Panel>
              <Panel title="History"><ul className="flex flex-col gap-3 border-l pl-4 text-sm">{history.map((h) => <li key={h.id}><p><span className="font-semibold">{h.action}</span>, version {h.version}, net {taka(h.totals.net)}{h.note && `. ${h.note}`}</p><p className="text-xs text-muted-foreground">{org.nameOf(h.byId) || "Automatic"}, {fmtDateTime(h.at)}</p></li>)}</ul></Panel>
              {slip && <Slip key={slip} id={slip} onClose={() => setSlip("")} />}
            </>
          );
        }}
      </Load>
    </>
  );
}

function Reports() {
  const org = useOrg();
  const [year, setYear] = useState(today().slice(0, 4));
  const [companyId, setCompany] = useState("");
  const q = api.payroll.report.useQuery({ year: Number(year), companyId }, { placeholderData: (o) => o });
  const now = Number(today().slice(0, 4));
  const cols = (name: (k: string) => React.ReactNode, head: string) => [{ key: "k", head, cell: (r: Row) => <span className="font-medium">{name(r.key)}</span>, value: (r: Row) => String(name(r.key)) }, { key: "c", head: "People", right: true, cell: (r: Row) => r.people, value: (r: Row) => r.people }, { key: "g", head: "Earnings", right: true, cell: (r: Row) => taka(r.gross), value: (r: Row) => r.gross }, { key: "t", head: "Income tax", right: true, cell: (r: Row) => taka(r.tax), value: (r: Row) => r.tax }, { key: "p", head: "Provident fund", right: true, cell: (r: Row) => taka(r.pf), value: (r: Row) => r.pf }, { key: "n", head: "Net", right: true, cell: (r: Row) => taka(r.net), value: (r: Row) => r.net }];
  type Row = Out["payroll"]["report"]["months"][number];
  return (
    <>
      <div className="flex gap-2"><Choice label="Year" className="w-28" value={year} options={toOptions([now, now - 1, now - 2].map(String))} onChange={setYear} /><Choice label="Company" className="w-56" none="All companies" value={companyId} options={org.companyOptions} onChange={setCompany} /></div>
      <Load q={q}>
        {(d) => !d.months.length ? <Panel><Empty title="No approved payroll in this year" /></Panel> : (
          <>
            <Stats><Stat icon={Banknote} name="Earnings" value={taka(sum(d.months, (m) => m.gross))} tone="lavender" /><Stat icon={Wallet} name="Net paid" value={taka(sum(d.months, (m) => m.net))} tone="mint" /><Stat icon={Banknote} name="Income tax held back" value={taka(sum(d.months, (m) => m.tax))} tone="yellow" /><Stat icon={Banknote} name="Provident fund" value={taka(sum(d.months, (m) => m.pf))} sub="Employee share" tone="sky" /></Stats>
            <div className="grid gap-5 lg:grid-cols-2"><Panel title="Net pay each month"><Bars x="m" fmt={takaShort} data={d.months.map((m) => ({ m: fmtMonthShort(m.key), net: m.net }))} series={[{ key: "net", name: "Net pay" }]} /></Panel><Panel title="Cost by department"><RankBars fmt={takaShort} items={d.departments.slice(0, 8).map((x) => ({ name: org.deptOf(x.key), value: x.gross + x.employer }))} /></Panel></div>
            <Panel title="Each month" flush><DataTable rows={d.months} rowKey={(r) => r.key} file={`payroll-months-${year}`} columns={cols(fmtMonth, "Month")} /></Panel>
            <Panel title="Each person" hint="For tax and provident fund returns" flush><DataTable rows={d.people} rowKey={(r) => r.key} file={`payroll-people-${year}`} search={(r) => org.nameOf(r.key)} columns={cols(org.nameOf, "Person")} /></Panel>
          </>
        )}
      </Load>
    </>
  );
}

function ProfitShare() {
  const org = useOrg();
  const [companyId, setCompany] = useState(org.companies[0]?.id ?? "");
  const q = api.payroll.profitShare.useQuery({ companyId }, { enabled: Boolean(companyId), placeholderData: (o) => o });
  return (
    <Panel title="Workers' profit share" hint="5% of net profit, split 80:10:10" action={<Choice label="Company" className="w-56" value={companyId} options={org.companyOptions} onChange={setCompany} />}>
      <Load q={q}>
        {(d) => !d.netProfit ? <Empty title="No net profit is set for this company" body="Add it on the Companies page." /> : <><Facts columns={3} items={[["Net profit", taka(d.netProfit)], ["5% pool", taka(d.pool)], ["Participation fund, 80%", taka(d.fund)], ["Welfare fund, 10%", taka(d.welfare)], ["Labour welfare foundation, 10%", taka(d.foundation)], ["Paid in cash now", taka(d.cash)], ["Invested", taka(d.invested)], ["Members with 9 months of service", d.members], ["Each member gets", <span key="e" className="text-lg font-bold">{taka(d.each)}</span>]]} /><p className="mt-4 text-xs text-muted-foreground">To pay it, prepare a profit share run on the Runs tab.</p></>}
      </Load>
    </Panel>
  );
}

function Schedules() {
  const [me, org] = [useMe(), useOrg()];
  const q = api.payroll.schedules.useQuery();
  const save = api.payroll.saveSchedule.useMutation();
  const fields: Field[] = [{ name: "payDay", label: "Pay day of the next month", type: "number", required: true, hint: "1 to 28" }, { name: "cutoffDay", label: "Cut-off day", type: "number", required: true, hint: "Changes after this go to the next month" }, { name: "remindDays", label: "Remind this many days before", type: "number", required: true }];
  return <Load q={q}>{(rows) => <Panel title="Pay day for each company" hint="A draft is prepared and a reminder goes out by itself" flush><DataTable rows={org.companies} columns={[{ key: "n", head: "Company", cell: (c) => <span className="font-medium">{c.name}</span>, value: (c) => c.name }, { key: "p", head: "Pay day", right: true, cell: (c) => rows.find((r) => r.companyId === c.id)?.payDay ?? 5 }, { key: "c", head: "Cut-off", right: true, cell: (c) => rows.find((r) => r.companyId === c.id)?.cutoffDay ?? "Not set" }, { key: "r", head: "Reminder", right: true, cell: (c) => { const r = rows.find((x) => x.companyId === c.id); return r ? `${plural(r.remindDays, "day")} before` : "Not set"; } }, { key: "e", head: "", right: true, cell: (c) => me.can("payroll.manage") && <FormButton size="sm" variant="outline" title={`Pay day, ${c.name}`} columns={1} fields={fields} initial={rows.find((r) => r.companyId === c.id) ?? { payDay: 5, cutoffDay: 25, remindDays: 3 }} onSubmit={(v) => save.mutateAsync({ companyId: c.id, payDay: v.payDay, cutoffDay: v.cutoffDay, remindDays: v.remindDays })}><Settings2 />Change</FormButton> }]} /></Panel>}</Load>;
}

export default function PayrollPage() {
  const [me, org] = [useMe(), useOrg()];
  const [open, setOpen] = useParam("run");
  const runs = api.payroll.runs.useQuery();
  const calculate = api.payroll.calculate.useMutation({ onSuccess: (r) => setOpen(r.id) });
  const months = Array.from({ length: 13 }, (_, i) => { const d = new Date(Date.UTC(Number(today().slice(0, 4)), Number(today().slice(5, 7)) - 1 - i, 1)); return d.toISOString().slice(0, 7); });
  if (open) return <Page title="Payroll"><RunView key={open} id={open} onBack={() => setOpen("")} /></Page>;
  return (
    <Page title="Payroll" about="Prepare, check, approve and pay. Attendance, leave, claims and loans come in by themselves." actions={me.can("payroll.manage") && <FormButton title="Prepare payroll" about="Preparing the same month again makes a new version of the draft." submit="Calculate" fields={[{ name: "companyId", label: "Company", type: "select", required: true, options: org.companyOptions, wide: true }, { name: "kind", label: "What to pay", type: "select", required: true, options: Object.entries(KIND).map(([value, label]) => ({ value, label })) }, { name: "month", label: "Month", type: "select", required: true, options: months.map((m) => ({ value: m, label: fmtMonth(m) })) }, { name: "payOn", label: "Pay day", type: "date", hint: "Leave empty to use the schedule" }, { name: "note", label: "Note" }]} initial={{ kind: "salary", month: monthOf(today()), companyId: org.person(me.id)?.companyId }} onSubmit={(v) => calculate.mutateAsync({ companyId: v.companyId, month: v.month, kind: v.kind, payOn: v.payOn || undefined, note: v.note })}><Calculator />Prepare payroll</FormButton>}>
      <PageTabs tabs={[
        { key: "runs", name: "Runs", body: (
          <Load q={runs}>
            {(rows) => {
              const waiting = rows.filter((r) => r.status !== "paid");
              const last = rows.find((r) => r.status === "paid");
              return (
                <>
                  <Stats><Stat icon={Calculator} name="Drafts" value={waiting.filter((r) => r.status === "draft").length} tone="yellow" /><Stat icon={ShieldCheck} name="Waiting for approval" value={waiting.filter((r) => r.status === "checked").length} tone="lavender" /><Stat icon={Wallet} name="Ready to pay" value={taka(sum(waiting.filter((r) => r.status === "approved"), (r) => r.totals.net))} tone="sky" /><Stat icon={CheckCheck} name="Last month paid" value={last ? taka(sum(rows.filter((r) => r.status === "paid" && r.month === last.month), (r) => r.totals.net)) : "None"} sub={last && fmtMonth(last.month)} tone="mint" /></Stats>
                  <Panel title="Payroll runs" flush><DataTable rows={rows} file="payroll-runs" onRow={(r: Run) => setOpen(r.id)} empty="No payroll yet" filters={[{ key: "c", name: "All companies", options: org.companyOptions, match: (r, v) => r.companyId === v }, { key: "s", name: "Any step", options: STEPS.map(([value, label]) => ({ value, label })), match: (r, v) => r.status === v }]} columns={[{ key: "m", head: "Month", cell: (r) => <span className="font-medium">{fmtMonth(r.month)}</span>, value: (r) => r.month }, { key: "k", head: "Type", cell: (r) => <Chip tone={r.kind === "salary" ? "gray" : "peach"}>{KIND[r.kind]}</Chip>, value: (r) => KIND[r.kind] }, { key: "c", head: "Company", cell: (r) => org.companyOf(r.companyId)?.name, value: (r) => org.companyOf(r.companyId)?.name }, { key: "p", head: "People", right: true, cell: (r) => r.totals.people, value: (r) => r.totals.people }, { key: "n", head: "Net", right: true, cell: (r) => <span className="font-semibold">{taka(r.totals.net)}</span>, value: (r) => r.totals.net }, { key: "d", head: "Pay day", cell: (r) => <span className={r.status !== "paid" && r.payOn < today() ? "font-semibold text-destructive" : ""}>{fmtDay(r.payOn)}</span>, value: (r) => r.payOn }, { key: "s", head: "Step", cell: (r) => <Status value={r.status} />, value: (r) => r.status }]} /></Panel>
                </>
              );
            }}
          </Load>
        ) },
        { key: "reports", name: "Reports", body: <Reports /> },
        { key: "profit", name: "Profit share", body: <ProfitShare /> },
        { key: "schedule", name: "Schedule", body: <Schedules /> },
      ]} />
    </Page>
  );
}

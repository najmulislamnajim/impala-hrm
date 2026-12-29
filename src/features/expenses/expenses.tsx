"use client";

import { Banknote, Clock, HandCoins, Paperclip, Plus, Receipt, Undo2, Wallet } from "lucide-react";
import { RankBars } from "@/components/kit/charts";
import { Decide } from "@/components/kit/decide";
import { toOptions } from "@/components/kit/fields";
import { FormButton, FormModal } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { useNew } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { api, type Out } from "@/lib/api";
import { addDays, fmtDay, monthOf, today } from "@/lib/dates";
import { pct, plural, sum, taka, takaShort } from "@/lib/format";

type Claim = Out["expenses"]["list"]["rows"][number];
const Bill = ({ c }: { c: Claim }) => c.fileId && <a href={`/api/files/${c.fileId}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Paperclip className="size-3.5" />Receipt</a>;

export default function ExpensesPage() {
  const [me, org] = [useMe(), useOrg()];
  const [adding, setAdding] = useNew();
  const q = api.expenses.list.useQuery();
  const loans = api.expenses.loans.useQuery();
  const submit = api.expenses.submit.useMutation();
  const decide = api.expenses.decide.useMutation();
  const withdraw = api.expenses.withdraw.useMutation();
  const ask = api.expenses.requestLoan.useMutation();
  const decideLoan = api.expenses.decideLoan.useMutation();
  const team = me.role.scope !== "self" || me.can("expenses.approve");
  const loanForm = <FormButton size="sm" title="Ask for a loan or advance" about="It is taken back from your salary each month." submit="Send request" fields={[{ name: "kind", label: "Type", type: "select", required: true, wide: true, options: toOptions(["Salary advance", "Provident fund loan", "Emergency loan"]) }, { name: "total", label: "Amount", type: "money", required: true }, { name: "months", label: "Pay back over (months)", type: "number", required: true }, { name: "reason", label: "Reason", type: "textarea", required: true }]} initial={{ kind: "Salary advance", months: 6 }} onSubmit={(v) => ask.mutateAsync({ kind: v.kind, total: v.total, months: v.months, reason: v.reason })} extra={(v) => Number(v.total) > 0 && Number(v.months) > 0 && <p className="rounded-xl bg-lavender px-3 py-2 text-sm text-lavender-ink">{taka(Math.ceil(Number(v.total) / Number(v.months)))} a month</p>}><HandCoins />Ask for a loan</FormButton>;
  return (
    <Page title="Expenses" about="Claims are paid with your next salary." actions={<Button onClick={() => setAdding(true)}><Plus />New claim</Button>}>
      <Load q={q}>
        {({ rows }) => {
          const mine = rows.filter((r) => r.employeeId === me.id);
          const waiting = rows.filter((r) => r.status === "pending" && r.employeeId !== me.id);
          const open = (loans.data ?? []).filter((l) => l.status === "pending" && l.employeeId !== me.id);
          const month = rows.filter((r) => r.status === "approved" && monthOf(r.date) >= monthOf(addDays(today(), -180)));
          return (
            <PageTabs tabs={[
              { key: "mine", name: "Yours", body: (
                <>
                  <Stats><Stat icon={Clock} name="Waiting" value={taka(sum(mine.filter((r) => r.status === "pending"), (r) => r.amount))} tone="yellow" /><Stat icon={Wallet} name="Approved, to be paid" value={taka(sum(mine.filter((r) => r.status === "approved" && !r.paidRunId), (r) => r.amount))} tone="lavender" /><Stat icon={Banknote} name="Paid this year" value={taka(sum(mine.filter((r) => r.paidRunId && r.date.slice(0, 4) === today().slice(0, 4)), (r) => r.amount))} tone="mint" /><Stat icon={Receipt} name="Claims" value={mine.length} tone="sky" /></Stats>
                  <Panel title="Your claims" flush><DataTable rows={mine} empty="No claims yet" columns={[{ key: "d", head: "Date", cell: (r) => fmtDay(r.date), value: (r) => r.date }, { key: "k", head: "Type", cell: (r) => <span className="font-medium">{r.category}</span>, value: (r) => r.category }, { key: "n", head: "For", cell: (r) => <span className="block max-w-xs truncate" title={r.note}>{r.note}</span>, value: (r) => r.note }, { key: "f", head: "", cell: (r) => <Bill c={r} /> }, { key: "a", head: "Amount", right: true, cell: (r) => <span className="font-semibold">{taka(r.amount)}</span>, value: (r) => r.amount }, { key: "s", head: "Status", cell: (r) => <span title={r.decisionNote}><Status value={r.paidRunId ? "paid" : r.status} /></span>, value: (r) => r.status }, { key: "x", head: "", right: true, cell: (r) => r.status === "pending" && <Confirm size="sm" title="Withdraw this claim?" body={`${r.category}, ${taka(r.amount)}`} yes="Withdraw" onYes={() => withdraw.mutate({ id: r.id })}><Undo2 />Withdraw</Confirm> }]} /></Panel>
                </>
              ) },
              { key: "approvals", name: "To approve", count: waiting.length, show: team, body: <Panel title="Claims waiting for a decision">{!waiting.length ? <Empty icon={Receipt} title="Nothing to approve" /> : <ul className="divide-y">{waiting.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3"><div className="w-52"><Person id={r.employeeId} link /></div><div className="min-w-48 flex-1 text-sm"><p className="font-medium">{r.category}, {fmtDay(r.date)}</p><p className="text-muted-foreground">{r.note}</p><span className="mt-1 flex gap-2"><Bill c={r} />{r.vatReceipt && <Chip tone="sky">VAT receipt</Chip>}{!r.fileId && r.amount > 1000 && <Chip tone="yellow">No receipt</Chip>}</span></div><p className="text-lg font-bold">{taka(r.amount)}</p><Decide onDecide={(d) => decide.mutateAsync({ id: r.id, ...d })} /></li>)}</ul>}</Panel> },
              { key: "all", name: "All claims", show: team, body: (
                <>
                  <Panel title="Approved spend" hint="Last 6 months"><RankBars fmt={takaShort} items={[...new Set(month.map((r) => r.category))].map((k) => ({ name: k, value: sum(month.filter((r) => r.category === k), (r) => r.amount) })).sort((a, b) => b.value - a.value)} /></Panel>
                  <Panel title="All claims" flush><DataTable rows={rows} file="expenses" search={(r) => `${org.nameOf(r.employeeId)} ${r.note}`} filters={[{ key: "s", name: "Any status", options: ["pending", "approved", "declined", "cancelled"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })), match: (r, v) => r.status === v }, { key: "k", name: "Any type", options: toOptions([...new Set(rows.map((r) => r.category))]), match: (r, v) => r.category === v }]} columns={[{ key: "d", head: "Date", cell: (r) => fmtDay(r.date), value: (r) => r.date }, { key: "p", head: "Person", cell: (r) => <Person id={r.employeeId} size="sm" sub={null} link />, value: (r) => org.nameOf(r.employeeId) }, { key: "k", head: "Type", cell: (r) => r.category, value: (r) => r.category }, { key: "f", head: "", cell: (r) => <Bill c={r} /> }, { key: "a", head: "Amount", right: true, cell: (r) => <span className="font-semibold">{taka(r.amount)}</span>, value: (r) => r.amount }, { key: "s", head: "Status", cell: (r) => <span className="flex gap-1"><Status value={r.paidRunId ? "paid" : r.status} />{r.autoApproved && <Chip>By rule</Chip>}</span>, value: (r) => (r.paidRunId ? "paid" : r.status) }]} /></Panel>
                </>
              ) },
              { key: "loans", name: "Loans", count: open.length, body: (
                <Load q={loans}>
                  {(all) => (
                    <>
                      {open.length > 0 && <Panel title="Requests waiting for a decision"><ul className="divide-y">{open.map((l) => <li key={l.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3"><div className="w-52"><Person id={l.employeeId} link /></div><div className="min-w-48 flex-1 text-sm"><p className="font-medium">{l.kind}, {taka(l.monthly)} a month for {plural(Math.ceil(l.total / l.monthly), "month")}</p><p className="text-muted-foreground">{l.reason}</p></div><p className="text-lg font-bold">{taka(l.total)}</p><Decide onDecide={(d) => decideLoan.mutateAsync({ id: l.id, approve: d.approve })} /></li>)}</ul></Panel>}
                      <Panel title="Loans and advances" action={loanForm} flush><DataTable rows={all} file="loans" empty="No loans" columns={[{ key: "p", head: "Person", cell: (l) => <Person id={l.employeeId} size="sm" sub={null} />, value: (l) => org.nameOf(l.employeeId) }, { key: "k", head: "Type", cell: (l) => l.kind, value: (l) => l.kind }, { key: "t", head: "Amount", right: true, cell: (l) => taka(l.total), value: (l) => l.total }, { key: "m", head: "Each month", right: true, cell: (l) => taka(l.monthly), value: (l) => l.monthly }, { key: "b", head: "Paid back", cell: (l) => l.status === "approved" && <span className="flex w-44 items-center gap-2"><Meter value={pct(l.paid, l.total)} /><span className="text-xs">{pct(l.paid, l.total)}%</span></span>, value: (l) => l.paid }, { key: "s", head: "Status", cell: (l) => <Status value={l.status === "approved" && l.paid >= l.total ? "completed" : l.status} name={l.status === "approved" && l.paid >= l.total ? "Paid back" : undefined} />, value: (l) => l.status }]} /></Panel>
                    </>
                  )}
                </Load>
              ) },
            ]} />
          );
        }}
      </Load>
      <FormModal open={adding} onClose={() => setAdding(false)} title="New claim" about="Claims over ৳2,000 need a receipt." submit="Send claim" fields={[{ name: "category", label: "Type", type: "select", required: true, options: toOptions(q.data?.kinds ?? []) }, { name: "amount", label: "Amount", type: "money", required: true }, { name: "date", label: "Date", type: "date", required: true, min: addDays(today(), -90) }, { name: "file", label: "Receipt", type: "file", scope: "expense", accept: "image/*,.pdf" }, { name: "note", label: "What was it for", type: "textarea", rows: 2, required: true }, { name: "vatReceipt", label: "It is a VAT receipt", type: "switch", wide: true }]} initial={{ date: today() }} onSubmit={(v) => submit.mutateAsync({ category: v.category, amount: v.amount, date: v.date, note: v.note, vatReceipt: v.vatReceipt, fileId: v.file?.id ?? null })} />
    </Page>
  );
}

"use client";

import { Pencil, Plus, Trash2, TrendingUp, UserPlus, Users } from "lucide-react";
import { Bars } from "@/components/kit/charts";
import { FormButton, type Field, type Values } from "@/components/kit/form";
import { useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Load, Panel, Stat, Stats } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { api } from "@/lib/api";
import { fmtDay, fmtMonthShort } from "@/lib/dates";
import { pct, sum, taka, takaShort } from "@/lib/format";

/** Seats we plan to fill, what people will cost, and each department's pay budget. */
export function Planning() {
  const [me, org] = [useMe(), useOrg()];
  const manage = me.can("people.manage");
  const q = api.admin.planning.useQuery();
  const save = api.admin.savePlan.useMutation();
  const remove = api.admin.deletePlan.useMutation();
  const budget = api.admin.saveBudget.useMutation();
  const fields: Field[] = [{ name: "companyId", label: "Company", type: "select", required: true, options: org.companyOptions }, { name: "departmentId", label: "Department", type: "select", required: true, options: org.deptOptions }, { name: "title", label: "Job title", required: true }, { name: "planned", label: "People we need in total", type: "number", required: true }, { name: "salary", label: "Gross salary each", type: "money" }, { name: "neededBy", label: "Needed by", type: "date" }, { name: "note", label: "Note", wide: true }];
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, companyId: v.companyId, departmentId: v.departmentId, title: v.title, planned: v.planned ?? 0, salary: v.salary ?? 0, neededBy: v.neededBy || null, note: v.note });
  return (
    <Load q={q}>
      {(d) => {
        const open = sum(d.rows, (r) => Math.max(0, r.gap));
        return (
          <>
            <Stats><Stat icon={Users} name="Planned roles" value={d.rows.length} tone="lavender" /><Stat icon={UserPlus} name="People still to hire" value={open} tone="yellow" />{d.forecast.length > 0 && <Stat icon={TrendingUp} name="Pay in the next 12 months" value={takaShort(sum(d.forecast, (f) => f.current + f.planned))} sub="With bonuses and provident fund" tone="mint" />}</Stats>
            <Panel title="Workforce plan" flush action={manage && <FormButton size="sm" title="Plan a role" fields={fields} initial={{ planned: 1 }} onSubmit={send()}><Plus />Plan a role</FormButton>}><DataTable rows={d.rows} file="workforce-plan" empty="No planned roles yet" columns={[{ key: "t", head: "Role", cell: (r) => <span><span className="font-medium">{r.title}</span><span className="block text-xs text-muted-foreground">{org.deptOf(r.departmentId)}, {org.companyOf(r.companyId)?.short}</span></span>, value: (r) => r.title }, { key: "p", head: "Needed", right: true, cell: (r) => r.planned, value: (r) => r.planned }, { key: "a", head: "Now", right: true, cell: (r) => r.actual, value: (r) => r.actual }, { key: "g", head: "Gap", cell: (r) => <Chip tone={r.gap > 0 ? "yellow" : r.gap < 0 ? "pink" : "mint"}>{r.gap > 0 ? `Hire ${r.gap}` : r.gap < 0 ? `${-r.gap} over` : "Full"}</Chip>, value: (r) => r.gap }, { key: "s", head: "Salary each", right: true, hide: !d.forecast.length, cell: (r) => r.salary !== null && taka(r.salary), value: (r) => r.salary }, { key: "d", head: "Needed by", cell: (r) => r.neededBy && fmtDay(r.neededBy), value: (r) => r.neededBy }, { key: "x", head: "", right: true, hide: !manage, cell: (r) => <span className="flex justify-end"><FormButton size="icon-sm" variant="ghost" title="Edit planned role" fields={fields} initial={r} onSubmit={send(r.id)}><Pencil /><span className="sr-only">Edit</span></FormButton><Confirm size="icon-sm" title="Remove this planned role?" body={r.title} yes="Remove" onYes={() => remove.mutate({ id: r.id })}><Trash2 /><span className="sr-only">Remove</span></Confirm></span> }]} /></Panel>
            {d.forecast.length > 0 && <Panel title="Pay forecast" hint="People you have now, plus the roles you plan to fill"><Bars stacked x="month" fmt={takaShort} data={d.forecast.map((f) => ({ month: fmtMonthShort(f.month), current: f.current, planned: f.planned }))} series={[{ key: "current", name: "People now" }, { key: "planned", name: "Planned hires" }]} /></Panel>}
            {d.budgets.length > 0 && <Panel title={`Pay budget for ${d.year}`} flush><DataTable rows={d.budgets} rowKey={(b) => b.departmentId} size={20} file="pay-budget" columns={[{ key: "n", head: "Department", cell: (b) => <span className="font-medium">{b.name}</span>, value: (b) => b.name }, { key: "c", head: "Yearly cost now", right: true, cell: (b) => taka(b.cost), value: (b) => b.cost }, { key: "b", head: "Budget", right: true, cell: (b) => (b.budget ? taka(b.budget) : "Not set"), value: (b) => b.budget }, { key: "u", head: "Used", cell: (b) => b.budget > 0 && <Chip tone={b.cost > b.budget ? "pink" : pct(b.cost, b.budget) > 95 ? "yellow" : "mint"}>{pct(b.cost, b.budget)}%</Chip>, value: (b) => (b.budget ? pct(b.cost, b.budget) : null) }, { key: "x", head: "", right: true, hide: !me.can("payroll.manage", "admin.settings"), cell: (b) => <FormButton size="icon-sm" variant="ghost" title={`Budget for ${b.name}`} columns={1} fields={[{ name: "amount", label: "For the year", type: "money", required: true }]} initial={{ amount: b.budget }} onSubmit={(v) => budget.mutateAsync({ departmentId: b.departmentId, amount: v.amount })}><Pencil /><span className="sr-only">Set the budget</span></FormButton> }]} /></Panel>}
          </>
        );
      }}
    </Load>
  );
}

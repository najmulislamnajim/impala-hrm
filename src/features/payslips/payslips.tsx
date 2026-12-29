"use client";

import { Banknote, FileText, Percent, Wallet } from "lucide-react";
import { Bars } from "@/components/kit/charts";
import { Person, useMe } from "@/components/kit/org";
import { Facts, Load, Page, Panel, Stat, Stats } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { useParam } from "@/components/kit/use-new";
import { api } from "@/lib/api";
import { fmtDay, fmtMonth, fmtMonthShort } from "@/lib/dates";
import { sum, taka, takaShort } from "@/lib/format";
import { METHOD, Slip } from "./slip";

const KIND = { salary: "Salary", festival: "Festival bonus", profit_share: "Profit share" };
export default function PayslipsPage() {
  const me = useMe();
  const [person] = useParam("person");
  const [open, setOpen] = useParam("slip");
  const other = person && person !== me.id ? person : "";
  const q = api.payroll.myPayslips.useQuery(other ? { employeeId: other } : {});
  return (
    <Page title="Payslips" about={other ? "Paid payslips for this person." : "What you were paid, and how it adds up."}>
      {other && <Person id={other} link />}
      <Load q={q}>
        {(d) => {
          const last = d.slips[0];
          const year = d.slips.filter((s) => s.month.slice(0, 4) === last?.month.slice(0, 4));
          const months = [...new Set(d.slips.map((s) => s.month))].slice(0, 6).reverse();
          return (
            <>
              <Stats>
                <Stat icon={Wallet} name="Last net pay" value={last ? taka(last.net) : "None yet"} sub={last && `${KIND[last.kind]}, ${fmtMonth(last.month)}`} tone="mint" />
                <Stat icon={Banknote} name="Gross salary a month" value={taka(d.gross)} tone="lavender" />
                <Stat icon={FileText} name={`Net paid in ${last?.month.slice(0, 4) ?? "this year"}`} value={taka(sum(year, (s) => s.net))} tone="sky" />
                <Stat icon={Percent} name="Income tax this year" value={taka(d.tax.tax)} sub="Estimate for the full tax year" tone="yellow" />
              </Stats>
              <div className="grid items-start gap-5 lg:grid-cols-3">
                <Panel title="All payslips" className="lg:col-span-2" flush><DataTable rows={d.slips} onRow={(s) => setOpen(s.id)} empty="No payslips yet" emptyBody="They appear here after payroll is paid." columns={[{ key: "m", head: "Month", cell: (s) => <span className="font-medium">{fmtMonth(s.month)}</span>, value: (s) => s.month }, { key: "k", head: "Type", cell: (s) => KIND[s.kind] }, { key: "p", head: "Paid on", cell: (s) => fmtDay(s.payOn), value: (s) => s.payOn }, { key: "g", head: "Earnings", right: true, cell: (s) => taka(s.gross), value: (s) => s.gross }, { key: "d", head: "Deductions", right: true, cell: (s) => taka(s.gross - s.net), value: (s) => s.gross - s.net }, { key: "n", head: "Net pay", right: true, cell: (s) => <span className="font-semibold">{taka(s.net)}</span>, value: (s) => s.net }]} /></Panel>
                <div className="flex flex-col gap-5">
                  {months.length > 1 && <Panel title="Net pay"><Bars height={180} x="month" fmt={takaShort} data={months.map((m) => ({ month: fmtMonthShort(m), net: sum(d.slips.filter((s) => s.month === m), (s) => s.net) }))} series={[{ key: "net", name: "Net pay" }]} /></Panel>}
                  <Panel title="Salary parts"><Facts items={[["Basic", taka(d.structure.basic)], ["House rent", taka(d.structure.house)], ["Medical", taka(d.structure.medical)], ["Transport", taka(d.structure.transport)], ["Paid by", METHOD[d.payMethod]], ["Account", d.payAccount]]} /></Panel>
                </div>
              </div>
            </>
          );
        }}
      </Load>
      {open && <Slip key={open} id={open} onClose={() => setOpen("")} />}
    </Page>
  );
}

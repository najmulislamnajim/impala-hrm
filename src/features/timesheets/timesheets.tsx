"use client";

import { CheckCheck, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { useState } from "react";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, Panel } from "@/components/kit/page";
import { csv, download } from "@/components/kit/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { addDays, fmtShort, fmtWeekday, today, weekStart } from "@/lib/dates";
import { hours, plural } from "@/lib/format";

export default function TimesheetsPage() {
  const [me, org] = [useMe(), useOrg()];
  const [week, setWeek] = useState(addDays(weekStart(today()), -7));
  const [picked, setPicked] = useState<string[]>([]);
  const q = api.attendance.timesheets.useQuery({ week }, { placeholderData: (old) => old });
  const approve = api.attendance.approveTimesheets.useMutation({ onSuccess: () => setPicked([]) });
  const can = me.can("attendance.approve");
  const go = (n: number) => { setWeek(addDays(week, n)); setPicked([]); };
  const save = () => {
    if (!q.data) return;
    download(`timesheets-${week}.csv`, csv([["Employee ID", "Name", "Company", ...q.data.days, "Total hours", "Approved overtime hours", "Approved"], ...q.data.rows.map((r) => [r.code, org.nameOf(r.employeeId), org.companyOf(org.person(r.employeeId)?.companyId)?.name, ...r.min.map((m) => (m / 60).toFixed(2)), (r.total / 60).toFixed(2), r.overtime, r.approved ? "Yes" : "No"])]));
  };
  return (
    <Page title="Timesheets" about="Hours from clock-in data, ready for payroll." actions={
      <>
        <Button variant="outline" size="icon" aria-label="Previous week" onClick={() => go(-7)}><ChevronLeft /></Button>
        <span className="min-w-36 text-center text-sm font-semibold">{fmtShort(week)} to {fmtShort(addDays(week, 6))}</span>
        <Button variant="outline" size="icon" aria-label="Next week" disabled={week >= weekStart(today())} onClick={() => go(7)}><ChevronRight /></Button>
        <Button variant="outline" onClick={save} disabled={!q.data?.rows.length}><Download />Payroll file</Button>
        {can && <Button disabled={!picked.length || approve.isPending} onClick={() => approve.mutate({ week, employeeIds: picked })}><CheckCheck />Approve {picked.length || ""}</Button>}
      </>
    }>
      <Load q={q}>
        {({ rows, days }) => {
          const open = rows.filter((r) => !r.approved && r.employeeId !== me.id).map((r) => r.employeeId);
          return (
            <Panel title={plural(rows.length, "timesheet")} hint={`${rows.filter((r) => r.approved).length} approved`} flush>
              {!rows.length ? <Empty title="No timesheets" /> : (
                <div className="thin-scroll overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow className="bg-muted/60">
                      {can && <TableHead className="pl-5"><Checkbox aria-label="Choose everyone" checked={open.length > 0 && picked.length === open.length} onCheckedChange={(v) => setPicked(v ? open : [])} /></TableHead>}
                      <TableHead className="px-5">Person</TableHead>{days.map((d) => <TableHead key={d} className="text-right">{fmtWeekday(d)} {Number(d.slice(8))}</TableHead>)}<TableHead className="text-right">Total</TableHead><TableHead className="text-right">Overtime</TableHead><TableHead className="px-5" />
                    </TableRow></TableHeader>
                    <TableBody>
                      {rows.map((r) => (
                        <TableRow key={r.employeeId}>
                          {can && <TableCell className="pl-5">{open.includes(r.employeeId) && <Checkbox aria-label={`Choose ${org.nameOf(r.employeeId)}`} checked={picked.includes(r.employeeId)} onCheckedChange={(v) => setPicked(v ? [...picked, r.employeeId] : picked.filter((x) => x !== r.employeeId))} />}</TableCell>}
                          <TableCell className="px-5"><Person id={r.employeeId} size="sm" sub={r.code} /></TableCell>
                          {r.min.map((m, i) => <TableCell key={i} className="text-right text-muted-foreground tabular-nums">{m ? hours(m) : "-"}</TableCell>)}
                          <TableCell className="text-right font-semibold tabular-nums">{hours(r.total)}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.overtime ? `${r.overtime} h` : "-"}</TableCell>
                          <TableCell className="px-5 text-right"><Chip tone={r.approved ? "mint" : "yellow"}>{r.approved ? "Approved" : "Open"}</Chip></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Panel>
          );
        }}
      </Load>
    </Page>
  );
}

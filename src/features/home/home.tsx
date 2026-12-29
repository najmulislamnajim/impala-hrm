"use client";

import { CalendarDays, Check, CheckCircle2, Clock, FileSignature, GraduationCap, Megaphone, MessageSquare, Plus, Trash2, TrendingUp, Users, X } from "lucide-react";
import Link from "next/link";
import { Bars, Lines } from "@/components/kit/charts";
import { FormButton } from "@/components/kit/form";
import { Person, useMe } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, Panel, Stat, Stats } from "@/components/kit/page";
import { tone } from "@/components/kit/tone";
import { ClockCard } from "@/features/attendance/clock";
import { MoodCard } from "@/features/wellbeing/mood";
import { Button } from "@/components/ui/button";
import { api, type Out } from "@/lib/api";
import { ago, fmtDateTime, fmtDay, fmtMonthShort, fmtShort, fmtWeekday, today } from "@/lib/dates";
import { cn, num } from "@/lib/format";

type Team = NonNullable<Out["org"]["home"]["team"]>;
const KIND = { leave: ["Time off", "sky"], correction: ["Attendance", "yellow"], overtime: ["Overtime", "peach"], expense: ["Expense", "mint"], loan: ["Loan", "lavender"] } as const;

function Approvals({ items }: { items: Team["approvals"] }) {
  const leave = api.leave.decide.useMutation();
  const correction = api.attendance.decideCorrection.useMutation();
  const overtime = api.attendance.decideOvertime.useMutation();
  const expense = api.expenses.decide.useMutation();
  const loan = api.expenses.decideLoan.useMutation();
  const act = (a: Team["approvals"][number], approve: boolean) => {
    if (a.kind === "leave") leave.mutate({ id: a.id, approve });
    else if (a.kind === "expense") expense.mutate({ id: a.id, approve });
    else if (a.kind === "loan") loan.mutate({ id: a.id, approve });
    else if (a.kind === "overtime") overtime.mutate({ id: a.id, approve });
    else correction.mutate({ id: a.id, approve });
  };
  const busy = leave.isPending || correction.isPending || overtime.isPending || expense.isPending || loan.isPending;
  if (!items.length) return <Empty small icon={CheckCircle2} title="Nothing is waiting for you" />;
  return (
    <ul className="thin-scroll flex max-h-[22rem] flex-col divide-y overflow-y-auto">
      {items.map((a) => (
        <li key={`${a.kind}${a.id}`} className="flex items-center gap-3 py-2.5">
          <div className="min-w-0 flex-1"><Person id={a.employeeId} sub={a.detail} /></div>
          <Chip tone={KIND[a.kind][1]} className="hidden sm:inline-flex">{KIND[a.kind][0]}</Chip>
          <Button size="icon-sm" variant="secondary" aria-label="Approve" disabled={busy} onClick={() => act(a, true)}><Check /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Decline" disabled={busy} onClick={() => act(a, false)}><X /></Button>
        </li>
      ))}
    </ul>
  );
}

export default function HomePage() {
  const me = useMe();
  const home = api.org.home.useQuery();
  const announce = api.org.announce.useMutation();
  const removeNotice = api.org.removeAnnouncement.useMutation();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Dhaka" }).format(new Date()));
  const editor = me.can("admin.settings", "people.manage");
  return (
    <Page title={`Good ${hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, ${me.name.split(" ")[0]}`} about={fmtDay(today())}>
      <Load q={home}>
        {({ mine, notices, team }) => {
          const todo = [
            ...mine.sign.map((s) => ({ key: s.id, icon: FileSignature, tone: "lavender", title: `Sign: ${s.title}`, sub: s.dueOn ? `Due ${fmtShort(s.dueOn)}` : "", href: `/esign/${s.id}` })),
            ...mine.surveys.map((s) => ({ key: s.id, icon: MessageSquare, tone: "sky", title: s.title, sub: s.dueOn ? `Open until ${fmtShort(s.dueOn)}` : "", href: "/surveys" })),
            ...mine.tasks.map((t) => ({ key: t.id, icon: CheckCircle2, tone: t.dueOn && t.dueOn < today() ? "pink" : "mint", title: t.title, sub: t.dueOn ? (t.dueOn < today() ? `Overdue since ${fmtShort(t.dueOn)}` : `Due ${fmtShort(t.dueOn)}`) : "", href: `/tasks?task=${t.id}` })),
          ];
          return (
            <div className="flex min-w-0 flex-col gap-5">
              {team && (
                <Stats>
                  <Stat icon={Users} name="People" value={num(team.active)} sub={`${team.joinedThisMonth} joined this month`} tone="lavender" href="/people" />
                  <Stat icon={Clock} name="At work now" value={num(team.inNow)} sub={`${team.late} came late today`} good={team.late === 0 ? true : undefined} tone="mint" href="/attendance" />
                  <Stat icon={CalendarDays} name="Off today" value={num(team.away.length)} sub={`${team.awaySoon} more in the next 7 days`} tone="sky" href="/time-off" />
                  <Stat icon={TrendingUp} name="Retention, 12 months" value={`${num(team.retention)}%`} sub={team.retention >= 90 ? "Above 90%" : "Below 90%"} good={team.retention >= 90} tone="yellow" href={me.can("reports.view") ? "/reports" : undefined} />
                </Stats>
              )}
              <div className="grid gap-5 lg:grid-cols-3">
                <ClockCard />
                <MoodCard today={mine.mood} />
                <Panel title="Your days off" action={<Button size="sm" variant="secondary" asChild><Link href="/time-off?new=1"><Plus />Ask</Link></Button>}>
                  <ul className="flex flex-col gap-3">
                    {mine.balances.filter((b) => ["casual", "sick", "earned"].includes(b.key)).map((b) => (
                      <li key={b.typeId}>
                        <div className="mb-1 flex justify-between text-sm"><span>{b.name}</span><span className="font-semibold tabular-nums">{num(b.left)} <span className="font-normal text-muted-foreground">of {b.entitled}</span></span></div>
                        <Meter value={b.entitled ? (b.left / b.entitled) * 100 : 0} />
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
              <div className="grid items-start gap-5 lg:grid-cols-3">
                <div className="flex min-w-0 flex-col gap-5 lg:col-span-2">
                  {team && <Panel title="Waiting for you" hint="Requests from your people" action={team.approvals.length > 0 && <Chip tone="pink">{team.approvals.length}</Chip>}><Approvals items={team.approvals} /></Panel>}
                  <Panel title="Your to-do list">
                    {!todo.length ? <Empty small icon={CheckCircle2} title="All done" body="New tasks and documents show up here." /> : (
                      <ul className="flex flex-col divide-y">
                        {todo.map(({ key, icon: Icon, tone: t, title, sub, href }) => <li key={key}><Link href={href} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-secondary"><span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", tone(t))}><Icon className="size-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{title}</span><span className="block text-xs text-muted-foreground">{sub}</span></span></Link></li>)}
                      </ul>
                    )}
                  </Panel>
                  {team && (
                    <div className="grid gap-5 md:grid-cols-2">
                      <Panel title="Attendance" hint="Last two weeks"><Bars data={team.byDay.map((d) => ({ day: `${fmtWeekday(d.date)} ${Number(d.date.slice(8))}`, present: d.present - d.late, late: d.late, absent: d.absent }))} x="day" series={[{ key: "present", name: "On time" }, { key: "late", name: "Late" }, { key: "absent", name: "Absent" }]} stacked height={230} /></Panel>
                      <Panel title="Headcount" hint="End of each month"><Lines data={team.headcount.map((h) => ({ month: fmtMonthShort(h.month), people: h.people }))} x="month" series={[{ key: "people", name: "People" }]} height={230} /></Panel>
                    </div>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-5">
                  <Panel title="Notice board" action={editor && <FormButton size="sm" variant="secondary" title="Post a notice" submit="Post" columns={1} fields={[{ name: "title", label: "Title", required: true }, { name: "body", label: "Message", type: "textarea", required: true }]} onSubmit={(v) => announce.mutateAsync({ title: v.title, body: v.body })}><Plus />Post</FormButton>}>
                    {!notices.length ? <Empty small icon={Megaphone} title="No notices yet" /> : (
                      <ul className="flex flex-col gap-4">
                        {notices.map((n) => (
                          <li key={n.id} className="group relative border-l-2 border-primary/40 pl-3">
                            <p className="pr-7 text-sm font-semibold">{n.title}</p>
                            <p className="mt-0.5 text-sm text-muted-foreground">{n.body}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{ago(n.createdAt)}</p>
                            {editor && <Confirm size="icon-xs" className="absolute top-0 right-0" title="Delete this notice?" body={n.title} onYes={() => removeNotice.mutate({ id: n.id })}><Trash2 /><span className="sr-only">Delete</span></Confirm>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                  <Panel title="Your next 1:1s">
                    {!mine.meetings.length ? <Empty small icon={MessageSquare} title="No meetings planned" /> : <ul className="flex flex-col gap-3">{mine.meetings.map((m) => <li key={m.id}><Link href={`/one-on-ones?meeting=${m.id}`} className="block hover:underline"><Person id={m.hostId === me.id ? m.participantIds[0] : m.hostId} sub={fmtDateTime(m.startsAt)} /></Link></li>)}</ul>}
                  </Panel>
                  {team && team.away.length > 0 && <Panel title="Off today"><ul className="flex flex-col gap-3">{team.away.map((a) => <li key={a.employeeId} className="flex items-center justify-between gap-2"><Person id={a.employeeId} sub={`Back after ${fmtShort(a.to)}`} /><Chip tone={a.color}>{a.name}</Chip></li>)}</ul></Panel>}
                  {team && team.dates.length > 0 && <Panel title="Dates to watch"><ul className="flex flex-col gap-2.5 text-sm">{team.dates.slice(0, 6).map((d, i) => <li key={i}><Link href={d.href} className="flex items-center justify-between gap-3 hover:underline"><span className="min-w-0 truncate">{"employeeId" in d ? <Person id={d.employeeId as string} sub={d.title} /> : d.title}</span><span className={cn("shrink-0 text-xs font-semibold", d.date < today() ? "text-destructive" : "text-muted-foreground")}>{fmtShort(d.date)}</span></Link></li>)}</ul></Panel>}
                  {!team && <Panel title="Learn something new" action={<GraduationCap className="size-5 text-primary" />}><p className="text-sm text-muted-foreground">Short courses for work and for you.</p><Button asChild size="sm" className="mt-3"><Link href="/learning">Open your courses</Link></Button></Panel>}
                </div>
              </div>
            </div>
          );
        }}
      </Load>
    </Page>
  );
}

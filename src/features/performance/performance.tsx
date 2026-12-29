"use client";

import { AlertTriangle, CalendarClock, CheckCircle2, Star, Target } from "lucide-react";
import Link from "next/link";
import { RankBars } from "@/components/kit/charts";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Meter, Page, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { daysBetween, fmtDay, today } from "@/lib/dates";
import { avg, num, pct, plural } from "@/lib/format";

export default function PerformancePage() {
  const [me, org] = [useMe(), useOrg()];
  const q = api.performance.dashboard.useQuery();
  const goals = api.goals.list.useQuery();
  const kpis = api.kpis.list.useQuery();
  const reviews = api.reviews.list.useQuery();
  const alerts = kpis.data?.kpis.filter((k) => k.alert) ?? [];
  return (
    <Page title="Performance" about="Goals, KPIs, reviews and surveys at a glance.">
      <Load q={q}>
        {(d) => (
          <>
            <Stats>
              <Stat icon={Target} name="Average goal progress" value={`${num(d.goals.average, 0)}%`} sub={plural(d.goals.total, "goal")} tone="lavender" href="/goals" />
              <Stat icon={CheckCircle2} name="Goals reached" value={d.goals.achieved} sub={`${d.goals.onTrack} on track`} tone="mint" href="/goals" />
              <Stat icon={AlertTriangle} name="Goals at risk" value={d.goals.atRisk} tone="pink" href="/goals" />
              <Stat icon={Star} name="Average review score" value={d.scores.length ? `${num(avg(d.scores.map((s) => s.score)))} of 5` : "None yet"} tone="yellow" href="/reviews" />
            </Stats>
            <div className="grid items-start gap-5 lg:grid-cols-3">
              <div className="flex flex-col gap-5 lg:col-span-2">
                {(reviews.data?.todo.length ?? 0) > 0 && <Panel title="Reviews waiting for you"><ul className="divide-y">{reviews.data!.todo.map((t) => <li key={t.responseId} className="flex items-center justify-between gap-3 py-2.5"><Person id={t.employeeId} sub={t.relation === "self" ? "Your own review" : t.cycle} /><Button size="sm" asChild><Link href={`/reviews?form=${t.responseId}`}>Write</Link></Button></li>)}</ul></Panel>}
                <Panel title="Company goals" action={<Button size="sm" variant="ghost" asChild><Link href="/goals">See all</Link></Button>}>
                  <ul className="flex flex-col gap-4">{goals.data?.filter((g) => g.level === "company").slice(0, 5).map((g) => <li key={g.id}><div className="mb-1.5 flex items-center justify-between gap-3 text-sm"><Link href={`/goals?goal=${g.id}`} className="font-medium hover:underline">{g.title}</Link><span className="flex items-center gap-2"><Status value={g.status} /><span className="w-10 text-right font-semibold tabular-nums">{g.progress}%</span></span></div><Meter value={g.progress} /></li>)}</ul>
                </Panel>
                {d.scores.length > 0 && me.role.scope !== "self" && <Panel title="Review scores" hint={d.cycle?.name}><RankBars max={5} items={d.scores.sort((a, b) => b.score - a.score).slice(0, 10).map((s) => ({ name: org.nameOf(s.employeeId), value: s.score }))} /></Panel>}
              </div>
              <div className="flex flex-col gap-5">
                <Panel title="Review cycle" action={<CalendarClock className="size-4 text-muted-foreground" />}>{!d.cycle ? <Empty small title="No cycle yet" /> : <><p className="font-semibold">{d.cycle.name}</p><p className="text-xs text-muted-foreground">{d.cycle.status === "closed" ? "Closed" : d.cycle.dueOn < today() ? `Was due ${fmtDay(d.cycle.dueOn)}` : `Due ${fmtDay(d.cycle.dueOn)}, ${plural(daysBetween(today(), d.cycle.dueOn), "day")} left`}</p><Meter className="mt-3" value={pct(d.cycle.completed, d.cycle.total)} /><p className="mt-1.5 text-xs">{d.cycle.completed} of {d.cycle.total} finished</p></>}</Panel>
                <Panel title="KPI alerts">{!alerts.length ? <Empty small icon={CheckCircle2} title="Every KPI is in range" /> : <ul className="flex flex-col gap-3">{alerts.map((k) => <li key={k.id} className="flex items-center justify-between gap-2 text-sm"><Link href="/kpis" className="font-medium hover:underline">{k.name}</Link><Chip tone="pink">{num(k.last!.value)}{k.unit}</Chip></li>)}</ul>}</Panel>
                <Panel title="Survey answers" hint="Share of people who answered">{!d.surveys.length ? <Empty small title="No surveys yet" /> : <RankBars max={100} fmt={(n) => `${n}%`} items={d.surveys.map((s) => ({ name: s.title, value: s.rate }))} />}</Panel>
              </div>
            </div>
          </>
        )}
      </Load>
    </Page>
  );
}

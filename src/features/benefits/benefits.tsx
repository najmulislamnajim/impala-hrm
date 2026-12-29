"use client";

import { Check, Gift, HeartPulse, Pencil, Plus, UserPlus, Users, Wallet } from "lucide-react";
import { useState } from "react";
import { FormButton, Modal, type Field, type Values } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Page, Panel, Stat, Stats } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { tone } from "@/components/kit/tone";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtDay } from "@/lib/dates";
import { cn, plural, sum, taka } from "@/lib/format";

const FIELDS: Field[] = [{ name: "name", label: "Name", required: true, wide: true }, { name: "kind", label: "Type", required: true, placeholder: "Health" }, { name: "provider", label: "Provider" }, { name: "employeeCost", label: "Employee pays a month", type: "money" }, { name: "employerCost", label: "Company pays a month", type: "money" }, { name: "description", label: "What it covers", type: "textarea" }, { name: "active", label: "People can join", type: "switch", wide: true }];
const TONES = ["lavender", "mint", "sky", "peach", "yellow", "pink"];
export default function BenefitsPage() {
  const [me, org] = [useMe(), useOrg()];
  const [people, setPeople] = useState("");
  const manage = me.can("benefits.manage");
  const q = api.benefits.list.useQuery();
  const save = api.benefits.save.useMutation();
  const enrol = api.benefits.enrol.useMutation();
  const leave = api.benefits.leave.useMutation();
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, name: v.name, kind: v.kind, provider: v.provider, description: v.description, employerCost: v.employerCost ?? 0, employeeCost: v.employeeCost ?? 0, active: v.active });
  return (
    <Page title="Benefits" about="Your share comes out of your salary by itself." actions={manage && <FormButton title="New benefit" fields={FIELDS} initial={{ active: true, employeeCost: 0, employerCost: 0 }} onSubmit={send()}><Plus />New benefit</FormButton>}>
      <Load q={q}>
        {(rows) => {
          const mine = rows.filter((b) => b.mine);
          const b = rows.find((x) => x.id === people);
          return (
            <>
              <Stats><Stat icon={Gift} name="Your benefits" value={mine.length} tone="lavender" /><Stat icon={Wallet} name="You pay a month" value={taka(sum(mine, (x) => x.employeeCost))} tone="yellow" />{manage && <><Stat icon={Users} name="Enrolments" value={sum(rows, (x) => x.people.length)} tone="sky" /><Stat icon={HeartPulse} name="Company pays a month" value={taka(sum(rows, (x) => x.people.length * x.employerCost))} tone="mint" /></>}</Stats>
              {!rows.length && <Panel><Empty icon={Gift} title="No benefits yet" /></Panel>}
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {rows.map((x, i) => (
                  <article key={x.id} className={cn("flex flex-col rounded-2xl border bg-card p-5 shadow-card", !x.active && "opacity-70")}>
                    <div className="flex items-start justify-between"><span className={cn("grid size-10 place-items-center rounded-xl", tone(TONES[i % TONES.length]))}><Gift className="size-5" /></span><span className="flex gap-1">{x.mine && <Chip tone="mint"><Check className="size-3" />Joined</Chip>}{!x.active && <Chip>Closed</Chip>}</span></div>
                    <h2 className="mt-3 font-semibold">{x.name}</h2><p className="text-xs text-muted-foreground">{[x.kind, x.provider].filter(Boolean).join(", ")}</p><p className="mt-2 text-sm">{x.description}</p>
                    <p className="mt-auto pt-4 text-sm"><span className="text-lg font-bold">{x.employeeCost ? taka(x.employeeCost) : "Free"}</span>{x.employeeCost > 0 && <span className="text-muted-foreground"> a month</span>}{manage && x.employerCost > 0 && <span className="block text-xs text-muted-foreground">Company adds {taka(x.employerCost)}</span>}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">{x.mine ? <Confirm size="sm" variant="outline" title={`Leave ${x.name}?`} body="Your cover ends today." yes="Leave" onYes={() => leave.mutate({ id: x.id })}>Leave</Confirm> : x.active && <Confirm size="sm" variant="default" title={`Join ${x.name}?`} body={x.employeeCost ? `${taka(x.employeeCost)} comes out of your salary each month.` : "It is free for you."} yes="Join" onYes={() => enrol.mutate({ id: x.id })}>Join</Confirm>}{manage && <><Button size="sm" variant="ghost" onClick={() => setPeople(x.id)}><Users />{plural(x.people.length, "person", "people")}</Button><FormButton size="icon-sm" variant="ghost" title="Edit benefit" fields={FIELDS} initial={x} onSubmit={send(x.id)}><Pencil /><span className="sr-only">Edit {x.name}</span></FormButton></>}</div>
                    {x.mine && <p className="mt-2 text-xs text-muted-foreground">Since {fmtDay(x.mine.startOn)}</p>}
                  </article>
                ))}
              </div>
              {b && <Modal open wide onClose={() => setPeople("")} title={b.name} about={`${plural(b.people.length, "person", "people")} joined`}><div className="flex justify-end"><FormButton size="sm" title={`Add people to ${b.name}`} columns={1} submit="Add" fields={[{ name: "ids", label: "People", type: "people", required: true }]} onSubmit={(v) => enrol.mutateAsync({ id: b.id, employeeIds: v.ids })}><UserPlus />Add people</FormButton></div><DataTable rows={b.people.map((id) => ({ id }))} search={(r) => org.nameOf(r.id)} empty="Nobody joined yet" columns={[{ key: "p", head: "Person", cell: (r) => <Person id={r.id} />, value: (r) => org.nameOf(r.id) }, { key: "x", head: "", right: true, cell: (r) => <Confirm size="sm" title="End this cover?" body={`${org.nameOf(r.id)} leaves ${b.name} today.`} yes="End cover" onYes={() => leave.mutate({ id: b.id, employeeId: r.id })}>Remove</Confirm> }]} /></Modal>}
            </>
          );
        }}
      </Load>
    </Page>
  );
}

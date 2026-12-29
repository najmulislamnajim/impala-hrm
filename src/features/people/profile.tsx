"use client";

import { ArrowRightLeft, CalendarDays, Check, FileSignature, KeyRound, Laptop, LogOut, Mail, MapPin, Pencil, Phone, Printer } from "lucide-react";
import Link from "next/link";
import { use } from "react";
import { FormButton } from "@/components/kit/form";
import { Face, Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Facts, Load, Meter, PageTabs, Panel, Status } from "@/components/kit/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtDay, fmtService, today } from "@/lib/dates";
import { label, num, taka } from "@/lib/format";
import { BLOOD, CONTRACTS, LEVELS, PAY_METHODS, personFields, personValues } from "./fields";

const EVENT: Record<string, string> = { joined: "mint", promotion: "lavender", increment: "yellow", transfer: "sky", confirmed: "mint", exit: "pink" };

export default function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [me, org] = [useMe(), useOrg()];
  const q = api.people.get.useQuery({ id });
  const update = api.people.update.useMutation();
  const self = api.people.updateSelf.useMutation();
  const confirm = api.people.confirm.useMutation();
  const transfer = api.people.transfer.useMutation();
  const exit = api.people.startExit.useMutation();
  const finish = api.people.finishExit.useMutation();
  const isMe = id === me.id;
  const manage = me.can("people.manage");
  return (
    <Load q={q}>
      {({ basic: b, detail: d, pay }) => (
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
          <title>{`${b.name} | Impala HRM`}</title>
          <section className="overflow-hidden rounded-3xl border bg-card shadow-card">
            <div className="bg-aurora h-24" />
            <div className="flex flex-wrap items-end gap-4 px-6 pb-5">
              <Face name={b.name} size="lg" className="-mt-10 size-20! ring-4 ring-card [&_span]:text-2xl" />
              <div className="min-w-0 flex-1 pt-3">
                <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold">{b.name}<Status value={b.status} name={b.status === "exited" ? "Left" : undefined} /></h1>
                <p className="text-sm text-muted-foreground">{[b.nameBn, b.title, org.companyOf(b.companyId)?.name].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="no-print flex flex-wrap gap-2">
                {isMe && <FormButton variant="outline" title="Update your profile" fields={[{ name: "phone", label: "Phone" }, { name: "dob", label: "Date of birth", type: "date" }, { name: "address", label: "Address", wide: true }, { name: "emergencyName", label: "Emergency contact" }, { name: "emergencyPhone", label: "Their phone" }, { name: "blood", label: "Blood group", type: "select", none: "Not set", options: BLOOD }, { name: "bio", label: "About you", type: "textarea" }, { name: "skills", label: "Skills", type: "tags" }, { name: "languages", label: "Languages", type: "tags" }, { name: "interests", label: "Interests", type: "tags" }]} initial={{ ...b, ...d }} onSubmit={(v) => self.mutateAsync({ phone: v.phone, address: v.address, emergencyName: v.emergencyName, emergencyPhone: v.emergencyPhone, bio: v.bio, blood: v.blood, skills: v.skills, languages: v.languages, interests: v.interests, dob: v.dob || null })}><Pencil />Edit your profile</FormButton>}
                {d && b.status === "probation" && !isMe && me.can("people.manage", "performance.team") && <Button variant="secondary" disabled={confirm.isPending} onClick={() => confirm.mutate({ id })}><Check />Confirm job</Button>}
                {me.can("people.transfer") && b.status !== "exited" && <FormButton variant="outline" title={`Transfer ${b.name}`} about="Service years, leave and provident fund move with them." submit="Transfer" fields={[{ name: "companyId", label: "New company", type: "select", required: true, options: org.companyOptions.filter((c) => c.value !== b.companyId) }, { name: "siteId", label: "Site", type: "select", required: true, options: org.siteOptions }, { name: "departmentId", label: "Department", type: "select", required: true, options: org.deptOptions }, { name: "managerId", label: "Manager", type: "person", required: true }, { name: "title", label: "Job title", required: true }, { name: "on", label: "From", type: "date", required: true }, { name: "letter", label: "Send a transfer letter to sign", type: "switch" }]} initial={{ siteId: b.siteId, departmentId: b.departmentId, managerId: b.managerId, title: b.title, on: today(), letter: true }} onSubmit={(v) => transfer.mutateAsync({ ...(v as Parameters<typeof transfer.mutateAsync>[0]), id })}><ArrowRightLeft />Transfer</FormButton>}
                {manage && d && <FormButton wide variant="outline" title={`Edit ${b.name}`} fields={personFields(org, { isNew: false, money: me.can("people.salary") })} initial={{ ...b, ...d, ...pay }} onSubmit={(v) => { const { name, nameBn, title, gender, departmentId, siteId, managerId, joinedOn, grade, seniority, employmentType, gross, hourlyRate, payMethod, payAccount, nid, tin, taxInvestment, pf, email, phone, dob, blood, skills, languages } = personValues(v) as unknown as Record<string, never>; return update.mutateAsync({ id, name, nameBn, title, gender, departmentId, siteId, managerId, joinedOn, grade, seniority, employmentType, email, phone, dob, blood, skills, languages, ...(me.can("people.salary") ? { gross, hourlyRate, payMethod, payAccount, nid, tin, taxInvestment, pf } : {}) }); }}><Pencil />Edit</FormButton>}
                {me.can("onboarding.manage") && !isMe && b.status !== "exited" && d && (d.exitOn
                  ? <Confirm variant="destructive" size="default" title={`Close the record of ${b.name}?`} body="Their login and app access stop now. Their history stays." yes="Close the record" onYes={() => finish.mutate({ id })}><LogOut />Finish exit</Confirm>
                  : <FormButton variant="ghost" title={`${b.name} is leaving`} about="This starts the exit checklist." submit="Set exit date" columns={1} fields={[{ name: "exitOn", label: "Last working day", type: "date", required: true }, { name: "reason", label: "Reason", type: "select", required: true, options: ["Resigned", "Contract ended", "Retired", "Retrenched", "Dismissed"].map((x) => ({ value: x, label: x })) }]} onSubmit={(v) => exit.mutateAsync({ id, exitOn: v.exitOn, reason: v.reason })}><LogOut />Exit</FormButton>)}
              </div>
            </div>
          </section>
          {d?.exitOn && <p className="rounded-xl bg-pink px-4 py-2 text-sm text-pink-ink">Last working day: {fmtDay(d.exitOn)}. Reason: {d.exitReason}</p>}
          <div className="grid items-start gap-5 lg:grid-cols-[20rem_1fr]">
            <div className="flex flex-col gap-5">
              <Panel title="Contact">
                <ul className="flex flex-col gap-3 text-sm">
                  {b.email && <li className="flex items-center gap-2.5"><Mail className="size-4 text-muted-foreground" /><a href={`mailto:${b.email}`} className="truncate hover:underline">{b.email}</a></li>}
                  {d?.phone && <li className="flex items-center gap-2.5"><Phone className="size-4 text-muted-foreground" /><a href={`tel:${d.phone}`} className="hover:underline">{d.phone}</a></li>}
                  <li className="flex items-center gap-2.5"><MapPin className="size-4 text-muted-foreground" />{org.siteOf(b.siteId)}</li>
                </ul>
                <p className="mt-4 mb-2 text-xs text-muted-foreground">Manager</p>
                <Person id={b.managerId} link />
              </Panel>
              <Panel title="About">
                {b.bio && <p className="mb-3 text-sm">{b.bio}</p>}
                {([["Skills", b.skills, "lavender"], ["Languages", b.languages, "sky"], ["Interests", b.interests, "peach"]] as const).map(([k, v, t]) => v.length > 0 && <div key={k} className="mb-3 last:mb-0"><p className="mb-1.5 text-xs text-muted-foreground">{k}</p><div className="flex flex-wrap gap-1">{v.map((x) => <Chip key={x} tone={t}>{x}</Chip>)}</div></div>)}
                {!b.bio && !b.skills.length && !b.languages.length && !b.interests.length && <p className="text-sm text-muted-foreground">Nothing here yet.</p>}
              </Panel>
            </div>
            <PageTabs tabs={[
              { key: "job", name: "Job", body: (
                <>
                  <Panel title="Job details"><Facts columns={3} items={[["Employee ID", b.code], ["Company", org.companyOf(b.companyId)?.name], ["Department", org.deptOf(b.departmentId)], ["Joined", fmtDay(b.joinedOn)], ["Service", fmtService(b.joinedOn, d?.exitOn && d.exitOn < today() ? d.exitOn : undefined)], ["Level", LEVELS.find((l) => l.value === b.seniority)?.label], ["Contract", CONTRACTS.find((c) => c.value === b.employmentType)?.label], ["Group", b.grade === "worker" ? "Plant worker" : "Office staff"], ...(d?.probationEndsOn ? [["Probation ends", fmtDay(d.probationEndsOn)] as [string, string]] : [])]} /></Panel>
                  {d && <Panel title="Career history">{!d.history.length ? <Empty small title="No events yet" /> : <ol className="relative flex flex-col gap-5 border-l pl-5">{d.history.map((h) => <li key={h.id} className="relative"><span className="absolute top-1.5 -left-[25px] size-2.5 rounded-full bg-primary ring-4 ring-card" /><div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">{h.title}</span><Chip tone={EVENT[h.type]}>{label(h.type)}</Chip></div><p className="text-xs text-muted-foreground">{fmtDay(h.date)}{h.detail && `. ${h.detail}`}</p></li>)}</ol>}</Panel>}
                </>
              ) },
              { key: "pay", name: "Pay", show: Boolean(pay), body: pay && (
                <div className="grid gap-5 md:grid-cols-2">
                  <Panel title="Monthly salary" hint={`Paid by ${PAY_METHODS.find((m) => m.value === pay.payMethod)?.label}${pay.payAccount ? `, ${pay.payAccount}` : ""}`}>
                    <p className="text-3xl font-bold">{taka(pay.gross)}</p>
                    <ul className="mt-3 text-sm">{([["Basic", pay.structure.basic], ["House rent", pay.structure.house], ["Medical", pay.structure.medical], ["Transport", pay.structure.transport]] as const).map(([k, v]) => <li key={k} className="flex justify-between border-b py-1.5 last:border-0"><span>{k}</span><span className="tabular-nums">{taka(v)}</span></li>)}</ul>
                  </Panel>
                  <Panel title="Income tax estimate" hint="Current NBR rates from Admin"><Facts columns={1} items={[["Tax for the year", taka(pay.tax.tax)], ["Held back each month", taka(pay.tax.tax / 12)], ["TIN", pay.tin], ["National ID", d?.nid], ["Provident fund", pay.pf ? "Member" : "Not a member"]]} /><Button asChild size="sm" variant="outline" className="mt-4"><Link href={`/payslips${isMe ? "" : `?person=${id}`}`}><Printer />Payslips</Link></Button></Panel>
                </div>
              ) },
              { key: "personal", name: "Personal", show: Boolean(d), body: d && <Panel title="Personal details"><Facts items={[["Date of birth", fmtDay(d.dob)], ["Blood group", d.blood], ["Address", d.address], ["Emergency contact", [d.emergencyName, d.emergencyPhone].filter(Boolean).join(", ")], ...(d.login ? [["Login", d.login.active ? (d.login.hasPassword ? "Active" : "Waiting for a password") : "Closed"], ["Role", label(d.login.roleId)]] as [string, string][] : [])]} />{d.login && <Button asChild size="sm" variant="outline" className="mt-4"><Link href="/admin?tab=users"><KeyRound />Manage login</Link></Button>}</Panel> },
              { key: "time", name: "Time off", show: Boolean(d), body: d && <Panel title="Leave balances" action={<CalendarDays className="size-4 text-muted-foreground" />}><ul className="grid gap-4 sm:grid-cols-2">{d.balances.map((x) => <li key={x.typeId}><div className="mb-1 flex justify-between text-sm"><span>{x.name}</span><span className="font-semibold">{num(x.left)} of {num(x.entitled)}</span></div><Meter value={x.entitled ? (x.left / x.entitled) * 100 : 0} /></li>)}</ul></Panel> },
              { key: "growth", name: "Growth", show: Boolean(d), body: d && (
                <>
                  <Panel title="Goals">{!d.goals.length ? <Empty small title="No goals yet" /> : <ul className="flex flex-col gap-4">{d.goals.map((g) => <li key={g.id}><div className="mb-1 flex justify-between gap-3 text-sm"><Link href={`/goals?goal=${g.id}`} className="font-medium hover:underline">{g.title}</Link><span className="shrink-0 text-xs text-muted-foreground">Due {fmtDay(g.dueOn)}</span></div></li>)}</ul>}</Panel>
                  <Panel title="Finished reviews">{!d.reviews.length ? <Empty small title="No reviews yet" /> : <ul className="divide-y">{d.reviews.map((r) => <li key={r.id} className="flex items-center justify-between py-2 text-sm"><Link href={`/reviews?review=${r.id}`} className="font-medium hover:underline">{fmtDay(r.completedAt?.toISOString().slice(0, 10))}</Link>{r.score !== null && <Chip tone="lavender">{num(r.score)} of 5</Chip>}</li>)}</ul>}</Panel>
                </>
              ) },
              { key: "files", name: "Files and gear", show: Boolean(d), body: d && (
                <>
                  <Panel title="Documents">{!d.docs.length ? <Empty small icon={FileSignature} title="No documents" /> : <ul className="divide-y text-sm">{d.docs.map((x) => <li key={x.id} className="flex items-center justify-between py-2"><Link href={`/documents?doc=${x.id}`} className="font-medium hover:underline">{x.title}</Link><span className="text-xs text-muted-foreground">Version {x.version}</span></li>)}</ul>}</Panel>
                  <Panel title="Devices and apps">{!d.gear.length && !d.apps.length ? <Empty small icon={Laptop} title="Nothing assigned" /> : <ul className="divide-y text-sm">{d.gear.map((x) => <li key={x.id} className="flex items-center justify-between py-2"><span className="font-medium">{x.name}</span><span className="text-xs text-muted-foreground">{x.serial}</span></li>)}{d.apps.map((x) => <li key={x.id} className="flex items-center justify-between py-2"><span className="font-medium">{x.name}</span><Status value={x.status} /></li>)}</ul>}</Panel>
                </>
              ) },
            ]} />
          </div>
        </div>
      )}
    </Load>
  );
}

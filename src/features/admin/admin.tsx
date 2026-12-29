"use client";

import { ChevronLeft, ChevronRight, KeyRound, Lock, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { Choice, DatePick, SearchBox } from "@/components/kit/fields";
import { Form, FormButton, Modal, type Field, type Values } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Load, Page, PageTabs, Panel, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { NAV } from "@/components/shell/nav";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api, type Out } from "@/lib/api";
import { fmtDateTime } from "@/lib/dates";
import { num, plural, taka } from "@/lib/format";
import { PERMISSIONS } from "@/lib/permissions";

type Role = Out["admin"]["roles"]["roles"][number];
type Settings = Out["admin"]["settings"];
const SCOPES = [{ value: "all", label: "Everyone in the group" }, { value: "team", label: "Their own team" }, { value: "self", label: "Only themselves" }];

function RoleEdit({ role, onClose }: { role?: Role; onClose: () => void }) {
  const [v, setV] = useState({ name: role?.name ?? "", description: role?.description ?? "", scope: role?.scope ?? "team", includeIndirect: role?.includeIndirect ?? true });
  const [set, setSet] = useState(() => new Set<string>(role?.permissions));
  const save = api.admin.saveRole.useMutation({ onSuccess: onClose });
  const locked = role?.full;
  const flip = (p: string) => setSet((s) => { const n = new Set(s); if (!n.delete(p)) n.add(p); return n; });
  return (
    <Modal open wide onClose={onClose} title={role ? role.name : "New role"} about={locked ? "This role can do everything and can't be changed." : undefined}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5"><Label htmlFor="rn">Name</Label><Input id="rn" className="h-9 bg-card" disabled={locked} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="rs">Whose data they see</Label><Choice id="rs" disabled={locked} value={v.scope} options={SCOPES} onChange={(scope) => setV({ ...v, scope: scope as "all" })} /></div>
        <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="rd">Description</Label><Input id="rd" className="h-9 bg-card" disabled={locked} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></div>
        {v.scope === "team" && <label className="flex items-center gap-2 text-sm sm:col-span-2"><Switch disabled={locked} checked={v.includeIndirect} onCheckedChange={(includeIndirect) => setV({ ...v, includeIndirect })} />Include the teams of their team</label>}
      </div>
      <div className="grid gap-5 sm:grid-cols-2">{PERMISSIONS.map((g) => <fieldset key={g.group}><legend className="mb-2 text-sm font-semibold">{g.group}</legend><div className="flex flex-col gap-2">{g.items.map(([key, name]) => <label key={key} className="flex items-start gap-2.5 text-sm"><Checkbox className="mt-0.5" disabled={locked} checked={set.has(key)} onCheckedChange={() => flip(key)} />{name}</label>)}</div></fieldset>)}</div>
      {!locked && <div className="flex items-center justify-between border-t pt-4"><span className="text-sm text-muted-foreground">{plural(set.size, "permission")}</span><Button disabled={v.name.trim().length < 2 || save.isPending} onClick={() => save.mutate({ id: role?.id, ...v, permissions: [...set] })}>Save role</Button></div>}
    </Modal>
  );
}

function Users() {
  const org = useOrg();
  const q = api.admin.roles.useQuery();
  const set = api.admin.setAccess.useMutation();
  return (
    <Load q={q}>
      {({ roles, users }) => {
        const rows = org.people.map((p) => ({ ...p, user: users.find((u) => u.employeeId === p.id) }));
        const options = roles.map((r) => ({ value: r.id, label: r.name }));
        return (
          <Panel title="Who can sign in" hint={`${users.filter((u) => u.active).length} active accounts`} flush>
            <DataTable rows={rows} file="access" search={(r) => `${r.name} ${r.user?.email ?? ""}`} filters={[{ key: "r", name: "Any role", options, match: (r, v) => r.user?.roleId === v }, { key: "a", name: "Any access", options: [{ value: "on", label: "Can sign in" }, { value: "off", label: "Blocked" }, { value: "none", label: "No account" }], match: (r, v) => (r.user ? (r.user.active ? "on" : "off") : "none") === v }]} columns={[
              { key: "p", head: "Person", cell: (r) => <Person id={r.id} />, value: (r) => r.name }, { key: "e", head: "Email", cell: (r) => r.user?.email, value: (r) => r.user?.email }, { key: "r", head: "Role", cell: (r) => roles.find((x) => x.id === r.user?.roleId)?.name, value: (r) => roles.find((x) => x.id === r.user?.roleId)?.name },
              { key: "l", head: "Last sign-in", cell: (r) => (r.user?.lastLoginAt ? fmtDateTime(r.user.lastLoginAt) : r.user ? "Never" : ""), value: (r) => r.user?.lastLoginAt?.toISOString() }, { key: "s", head: "Access", cell: (r) => <Status value={r.user ? (r.user.active ? "active" : "blocked") : "none"} name={r.user ? (r.user.active ? "Can sign in" : "Blocked") : "No account"} />, value: (r) => (r.user?.active ? "Yes" : "No") },
              { key: "x", head: "", right: true, cell: (r) => <FormButton size="sm" variant="outline" title={`Access for ${r.name}`} columns={1} fields={[{ name: "email", label: "Sign-in email", type: "email", required: true }, { name: "roleId", label: "Role", type: "select", required: true, options }, { name: "active", label: "Can sign in", type: "switch" }, { name: "password", label: r.user?.hasPassword ? "New password" : "Password", type: "password", hint: r.user?.hasPassword ? "Leave empty to keep the old one. A new one signs them out everywhere." : "10 characters or more. Leave empty if they use company SSO." }]} initial={{ email: r.user?.email ?? "", roleId: r.user?.roleId ?? "employee", active: r.user?.active ?? true }} onSubmit={(v) => set.mutateAsync({ employeeId: r.id, email: v.email, roleId: v.roleId, active: v.active, password: v.password || undefined })}><KeyRound />Access</FormButton> },
            ]} />
          </Panel>
        );
      }}
    </Load>
  );
}

function Roles() {
  const [edit, setEdit] = useState<Role | "new" | null>(null);
  const q = api.admin.roles.useQuery();
  const remove = api.admin.deleteRole.useMutation();
  return (
    <Load q={q}>
      {({ roles, users }) => (
        <>
          <div className="flex justify-end"><Button onClick={() => setEdit("new")}><Plus />New role</Button></div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{roles.map((r) => <article key={r.id} className="flex flex-col rounded-2xl border bg-card p-5 shadow-card"><div className="flex items-start justify-between"><ShieldCheck className="size-6 text-primary" />{r.isSystem && <Chip>Built in</Chip>}</div><h3 className="mt-3 font-semibold">{r.name}</h3><p className="text-sm text-muted-foreground">{r.description}</p><p className="mt-3 text-xs">Sees: {SCOPES.find((s) => s.value === r.scope)?.label.toLowerCase()}<br />{r.full ? "Every permission" : plural(r.permissions.length, "permission")}, {plural(users.filter((u) => u.roleId === r.id).length, "person", "people")}</p><div className="mt-auto flex gap-1.5 pt-4"><Button size="sm" variant="outline" onClick={() => setEdit(r)}>{r.full ? <Lock /> : <Pencil />}{r.full ? "View" : "Edit"}</Button>{!r.isSystem && <Confirm size="sm" title={`Delete ${r.name}?`} body="Nobody may still have this role." onYes={() => remove.mutate({ id: r.id })}><Trash2 />Delete</Confirm>}</div></article>)}</div>
          {edit && <RoleEdit role={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
        </>
      )}
    </Load>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((label, i) => ({ value: String(i), label }));
const SITE: Field[] = [{ name: "name", label: "Name", required: true }, { name: "address", label: "Address" }, { name: "startTime", label: "Work starts", type: "time", required: true }, { name: "endTime", label: "Work ends", type: "time", required: true }, { name: "weekend", label: "Weekly holidays", type: "multi", options: DAYS }, { name: "graceMin", label: "Late after (minutes)", type: "number" }, { name: "lat", label: "Latitude", type: "number" }, { name: "lng", label: "Longitude", type: "number" }, { name: "radiusM", label: "Clock-in distance (metres)", type: "number", required: true }, { name: "isFactory", label: "It is a factory", type: "switch" }];
const COMPANY: Field[] = [{ name: "name", label: "Name", required: true }, { name: "short", label: "Short name", required: true }, { name: "work", label: "What it does" }, { name: "address", label: "Address" }, { name: "netProfit", label: "Net profit last year", type: "money", hint: "Used for the 5% workers' profit share" }];
function Company({ s }: { s: Settings }) {
  const save = api.admin.saveCompany.useMutation();
  const site = api.admin.saveSite.useMutation();
  const company = api.admin.saveCompanyRow.useMutation();
  const dept = api.admin.saveDepartment.useMutation();
  const sendSite = (id?: string) => (v: Values) => site.mutateAsync({ id, name: v.name, address: v.address, startTime: v.startTime, endTime: v.endTime, weekend: v.weekend.map(Number), graceMin: v.graceMin ?? 0, lat: v.lat ?? null, lng: v.lng ?? null, radiusM: v.radiusM, isFactory: v.isFactory });
  const sendCompany = (id?: string) => (v: Values) => company.mutateAsync({ id, name: v.name, short: v.short, work: v.work, address: v.address, netProfit: v.netProfit ?? 0 });
  return (
    <>
      <Panel title="Company details"><Form pending={save.isPending} initial={s.company} fields={[{ name: "name", label: "Name", required: true }, { name: "tagline", label: "Line under the name" }, { name: "address", label: "Address" }, { name: "noticeDays", label: "Notice period (days)", type: "number", required: true }]} onSubmit={(v) => save.mutate({ name: v.name, tagline: v.tagline, address: v.address, noticeDays: v.noticeDays })} /></Panel>
      <Panel title="Sites" flush action={<FormButton size="sm" variant="outline" title="Add a site" fields={SITE} initial={{ startTime: "09:00", endTime: "18:00", weekend: ["5"], graceMin: 10, radiusM: 200 }} onSubmit={sendSite()}><Plus />Add</FormButton>}><DataTable rows={s.sites} columns={[{ key: "n", head: "Site", cell: (x) => <span><span className="font-medium">{x.name}</span><span className="block text-xs text-muted-foreground">{x.address}</span></span>, value: (x) => x.name }, { key: "h", head: "Hours", cell: (x) => `${x.startTime} to ${x.endTime}`, value: (x) => x.startTime }, { key: "w", head: "Weekly holiday", cell: (x) => x.weekend.map((d) => DAYS[d].label).join(", ") }, { key: "g", head: "Clock-in area", cell: (x) => (x.lat ? `${num(x.radiusM)} m` : "Not set") }, { key: "x", head: "", right: true, cell: (x) => <FormButton size="icon-sm" variant="ghost" title={`Edit ${x.name}`} fields={SITE} initial={{ ...x, weekend: x.weekend.map(String) }} onSubmit={sendSite(x.id)}><Pencil /><span className="sr-only">Edit</span></FormButton> }]} /></Panel>
      <div className="grid items-start gap-5 lg:grid-cols-[2fr_1fr]">
        <Panel title="Companies" flush action={<FormButton size="sm" variant="outline" title="Add a company" fields={COMPANY} initial={{ netProfit: 0 }} onSubmit={sendCompany()}><Plus />Add</FormButton>}><DataTable rows={s.companies} columns={[{ key: "n", head: "Company", cell: (x) => <span><span className="font-medium">{x.name}</span><span className="block text-xs text-muted-foreground">{x.work}</span></span>, value: (x) => x.name }, { key: "p", head: "Net profit", right: true, cell: (x) => (x.netProfit ? taka(x.netProfit) : ""), value: (x) => x.netProfit }, { key: "x", head: "", right: true, cell: (x) => <FormButton size="icon-sm" variant="ghost" title={`Edit ${x.short}`} fields={COMPANY} initial={x} onSubmit={sendCompany(x.id)}><Pencil /><span className="sr-only">Edit</span></FormButton> }]} /></Panel>
        <Panel title="Departments" action={<FormButton size="sm" variant="outline" title="Add a department" columns={1} fields={[{ name: "name", label: "Name", required: true }]} onSubmit={(v) => dept.mutateAsync({ name: v.name })}><Plus />Add</FormButton>}><ul className="divide-y text-sm">{s.departments.map((d) => <li key={d.id} className="flex items-center justify-between py-1.5">{d.name}<FormButton size="icon-xs" variant="ghost" title="Rename department" columns={1} fields={[{ name: "name", label: "Name", required: true }]} initial={d} onSubmit={(v) => dept.mutateAsync({ id: d.id, name: v.name })}><Pencil /><span className="sr-only">Rename {d.name}</span></FormButton></li>)}</ul></Panel>
      </div>
    </>
  );
}

function Modules({ s }: { s: Settings }) {
  const save = api.admin.saveModules.useMutation();
  const flip = (href: string, on: boolean) => save.mutate({ off: on ? s.modules.off.filter((x) => x !== href) : [...s.modules.off, href] });
  return <Panel title="Modules" hint="Turn off what you don't use. The data stays."><div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">{NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.fixed) })).filter((g) => g.items.length).map((g) => <div key={g.group}><h3 className="mb-2 text-xs font-semibold text-muted-foreground">{g.group || "Start"}</h3><ul className="flex flex-col gap-1">{g.items.map((i) => <li key={i.href}><label className="flex items-center gap-3 py-1 text-sm"><i.icon className="size-4 text-primary" /><span className="flex-1 font-medium">{i.name}</span><Switch disabled={save.isPending} checked={!s.modules.off.includes(i.href)} onCheckedChange={(on) => flip(i.href, on)} /></label></li>)}</ul></div>)}</div></Panel>;
}

const RULE: Field[] = [{ name: "name", label: "Name", required: true, wide: true }, { name: "entity", label: "For", type: "select", required: true, options: [{ value: "leave", label: "Time off, in days" }, { value: "expense", label: "Expenses, in taka" }, { value: "overtime", label: "Overtime, in hours" }, { value: "correction", label: "Attendance corrections" }] }, { name: "limit", label: "Approve up to", type: "number", required: true }, { name: "grade", label: "Who", type: "select", required: true, options: [{ value: "any", label: "Everyone" }, { value: "staff", label: "Staff" }, { value: "worker", label: "Workers" }] }, { name: "active", label: "On", type: "switch" }];
function Rules() {
  const q = api.admin.approvalRules.useQuery();
  const save = api.admin.saveApprovalRule.useMutation();
  const remove = api.admin.deleteApprovalRule.useMutation();
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, name: v.name, entity: v.entity, limit: v.limit ?? 0, grade: v.grade, active: v.active });
  return <Panel title="Approve small requests by rule" hint="A request at or below the limit needs no manager" flush action={<FormButton size="sm" title="New rule" fields={RULE} initial={{ entity: "expense", grade: "any", limit: 1000, active: true }} onSubmit={send()}><Plus />New rule</FormButton>}><Load q={q}>{(rows) => <DataTable rows={rows} empty="No rules. A manager decides on everything." columns={[{ key: "n", head: "Rule", cell: (r) => <span className="font-medium">{r.name}</span>, value: (r) => r.name }, { key: "e", head: "For", cell: (r) => RULE[1].options?.find((o) => o.value === r.entity)?.label.split(",")[0], value: (r) => r.entity }, { key: "l", head: "Up to", cell: (r) => r.entity === "expense" ? taka(r.limit) : r.entity === "leave" ? plural(r.limit, "day") : r.entity === "overtime" ? plural(r.limit, "hour") : "Any", value: (r) => r.limit }, { key: "g", head: "Who", cell: (r) => RULE[3].options?.find((o) => o.value === r.grade)?.label, value: (r) => r.grade }, { key: "a", head: "", cell: (r) => <Status value={r.active ? "active" : "off"} name={r.active ? "On" : "Off"} /> }, { key: "x", head: "", right: true, cell: (r) => <span className="flex justify-end"><FormButton size="icon-sm" variant="ghost" title="Edit rule" fields={RULE} initial={r} onSubmit={send(r.id)}><Pencil /><span className="sr-only">Edit</span></FormButton><Confirm size="icon-sm" title="Delete this rule?" body={r.name} onYes={() => remove.mutate({ id: r.id })}><Trash2 /><span className="sr-only">Delete</span></Confirm></span> }]} />}</Load></Panel>;
}

function PayRates({ s }: { s: Settings }) {
  const pay = api.admin.savePay.useMutation();
  const tax = api.admin.saveTax.useMutation();
  const [bands, setBands] = useState(s.tax.bands.map(([w, r]) => [String(w), String(r)]));
  const n = (name: string, label: string, hint?: string): Field => ({ name, label, type: "number", hint });
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Panel title="Pay rates" hint="The next payroll uses these"><Form pending={pay.isPending} initial={s.pay} fields={[n("basicPct", "Basic, % of gross"), n("housePct", "House rent, %"), n("medicalPct", "Medical, %"), n("pfPct", "Provident fund, % of basic"), { name: "attendanceBonus", label: "Attendance bonus", type: "money" }, n("otMultiplier", "Overtime rate, times basic"), n("otHoursBase", "Hours in a month for overtime"), n("otDailyLimit", "Overtime limit a day, hours")]} onSubmit={(v) => pay.mutate(Object.fromEntries(Object.keys(s.pay).map((k) => [k, v[k] ?? 0])) as Settings["pay"])} /></Panel>
      <Panel title="Income tax" hint="Check these against the finance act each July">
        <div className="mb-5"><h3 className="mb-2 text-sm font-semibold">Tax bands</h3><ul className="flex flex-col gap-2">{bands.map(([w, r], i) => <li key={i} className="flex items-center gap-2 text-sm">{i === bands.length - 1 ? <span className="flex-1">On the rest</span> : <><span className="w-16">{i ? "Next ৳" : "First ৳"}</span><Input aria-label="Amount" type="number" className="h-9 flex-1 bg-card" value={w} onChange={(e) => setBands(bands.map((b, x) => (x === i ? [e.target.value, b[1]] : b)))} /></>}<Input aria-label="Percent" type="number" className="h-9 w-20 bg-card" value={r} onChange={(e) => setBands(bands.map((b, x) => (x === i ? [b[0], e.target.value] : b)))} />%<Button size="icon-xs" variant="ghost" aria-label="Remove band" disabled={bands.length < 2} onClick={() => setBands(bands.filter((_, x) => x !== i))}><Trash2 /></Button></li>)}</ul><Button size="sm" variant="ghost" className="mt-2" onClick={() => setBands([...bands.slice(0, -1), ["500000", "20"], ...bands.slice(-1)])}><Plus />Band</Button></div>
        <Form pending={tax.isPending} initial={s.tax} fields={[{ name: "freeMale", label: "Tax free, men", type: "money" }, { name: "freeFemale", label: "Tax free, women", type: "money" }, { name: "exemptCap", label: "Largest salary exemption", type: "money" }, { name: "minimum", label: "Smallest tax", type: "money" }]} onSubmit={(v) => tax.mutate({ freeMale: v.freeMale ?? 0, freeFemale: v.freeFemale ?? 0, exemptCap: v.exemptCap ?? 0, minimum: v.minimum ?? 0, bands: bands.map(([w, r], i) => [i === bands.length - 1 ? 0 : Number(w), Number(r)]) })} />
      </Panel>
    </div>
  );
}

function Security({ s }: { s: Settings }) {
  const save = api.admin.saveSecurity.useMutation();
  return <Panel title="Sign-in rules" className="max-w-3xl"><Form pending={save.isPending} initial={{ ...s.security, ssoClientSecret: "", domains: s.domains }} fields={[{ name: "sessionHours", label: "Sign out after (hours)", type: "number", required: true }, { name: "passwordLogin", label: "People can use a password", type: "switch" }, { name: "domains", label: "Allowed email domains", type: "tags", wide: true, placeholder: "company.com", hint: "Empty means any domain" }, { name: "allowedIps", label: "Allowed network addresses", type: "tags", wide: true, hint: "Empty means people can sign in from anywhere" }, { name: "ssoLabel", label: "SSO button name" }, { name: "ssoIssuer", label: "SSO address (OpenID Connect)", type: "url", placeholder: "https://login.company.com" }, { name: "ssoClientId", label: "SSO client ID" }, { name: "ssoClientSecret", label: "SSO client secret", type: "password", placeholder: s.security.ssoClientSecret ? "Saved. Leave empty to keep it" : "" }]} onSubmit={(v) => save.mutate({ sessionHours: v.sessionHours, allowedIps: v.allowedIps, domains: v.domains, passwordLogin: v.passwordLogin, ssoIssuer: v.ssoIssuer, ssoClientId: v.ssoClientId, ssoClientSecret: v.ssoClientSecret || s.security.ssoClientSecret, ssoLabel: v.ssoLabel })} /></Panel>;
}

const SOURCE = [{ value: "web", label: "A person" }, { value: "ai", label: "AI assistant" }, { value: "automation", label: "Automation" }, { value: "system", label: "System" }];
function Audit() {
  const [f, setF] = useState({ q: "", module: "", source: "", from: "", to: "", page: 0 });
  const q = api.admin.audit.useQuery(f, { placeholderData: (p) => p });
  const set = (p: Partial<typeof f>) => setF({ ...f, page: 0, ...p });
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / 50));
  return (
    <Panel title="Audit trail" hint="Every change, who made it and when" flush>
      <div className="flex flex-wrap gap-2 border-b p-4"><SearchBox value={f.q} onChange={(x) => set({ q: x })} /><Choice className="w-40" label="Module" none="Any module" value={f.module} options={(q.data?.modules ?? []).map((m) => ({ value: m, label: m }))} onChange={(module) => set({ module })} /><Choice className="w-40" label="Made by" none="Made by anyone" value={f.source} options={SOURCE} onChange={(source) => set({ source })} /><DatePick className="w-40" clear label="From" placeholder="From" value={f.from} onChange={(from) => set({ from })} /><DatePick className="w-40" clear label="To" placeholder="To" value={f.to} onChange={(to) => set({ to })} /></div>
      <Load q={q}>{(d) => <><DataTable rows={d.rows} size={50} empty="Nothing matches" columns={[{ key: "at", head: "Time", cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.at)}</span> }, { key: "w", head: "Who", cell: (r) => <span><span className="font-medium">{r.actorName}</span>{r.source !== "web" && <Chip tone="lavender" className="ml-2">{SOURCE.find((x) => x.value === r.source)?.label}</Chip>}</span> }, { key: "m", head: "Module", cell: (r) => <Chip>{r.module}</Chip> }, { key: "s", head: "What", cell: (r) => <span className="block max-w-xl whitespace-normal">{r.summary || r.action}</span> }]} /><div className="flex items-center justify-between border-t px-5 py-3 text-sm text-muted-foreground"><span>{plural(d.total, "entry", "entries")}</span><span className="flex items-center gap-2"><Button size="icon-sm" variant="outline" aria-label="Newer" disabled={!f.page} onClick={() => set({ page: f.page - 1 })}><ChevronLeft /></Button>{f.page + 1} of {pages}<Button size="icon-sm" variant="outline" aria-label="Older" disabled={f.page + 1 >= pages} onClick={() => set({ page: f.page + 1 })}><ChevronRight /></Button></span></div></>}</Load>
    </Panel>
  );
}

export default function AdminPage() {
  const me = useMe();
  const settings = me.can("admin.settings");
  const roles = me.can("admin.roles");
  const q = api.admin.settings.useQuery(undefined, { enabled: settings });
  const tab = (key: string, name: string, body: (s: Settings) => React.ReactNode) => ({ key, name, show: settings, body: <Load q={q}>{body}</Load> });
  return (
    <Page title="Admin" about="People's access, rules and company settings.">
      <PageTabs tabs={[{ key: "users", name: "Users", show: roles, body: <Users /> }, { key: "roles", name: "Roles", show: roles, body: <Roles /> }, tab("company", "Company", (s) => <Company s={s} />), tab("modules", "Modules", (s) => <Modules s={s} />), { key: "rules", name: "Approval rules", show: settings, body: <Rules /> }, tab("pay", "Pay and tax", (s) => <PayRates s={s} />), tab("security", "Sign-in", (s) => <Security s={s} />), { key: "audit", name: "Audit trail", show: me.can("admin.audit"), body: <Audit /> }]} />
    </Page>
  );
}

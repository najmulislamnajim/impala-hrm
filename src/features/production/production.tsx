"use client";

import { AlertTriangle, CheckCircle2, UserMinus } from "lucide-react";
import { Combo } from "@/components/kit/fields";
import { FormButton } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, PageTabs, Panel } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { addDays, fmtDay, today } from "@/lib/dates";

export default function ProductionPage() {
  const [me, org] = [useMe(), useOrg()];
  const q = api.production.overview.useQuery();
  const place = api.production.place.useMutation();
  const renew = api.production.renew.useMutation();
  const manage = me.can("rota.manage");
  return (
    <Page title="Production areas" about="Only operators with every certificate in date can work in an area.">
      <Load q={q}>
        {({ areas, certTypes, people }) => {
          const nameOf = (k: string) => certTypes.find((c) => c.key === k)?.name ?? k;
          const certs = people.flatMap((p) => p.certs.map((c) => ({ ...c, id: `${c.employeeId}${c.certKey}` })));
          const soon = addDays(today(), 30);
          return (
            <PageTabs tabs={[
              { key: "areas", name: "Areas", body: !areas.length ? <Panel><Empty title="No production areas" /></Panel> : (
                <div className="grid gap-5 md:grid-cols-2">
                  {areas.map((a) => (
                    <Panel key={a.id} title={a.name} hint={org.siteOf(a.siteId)} action={<Chip tone={a.ok ? "mint" : "pink"}>{a.ok ? <CheckCircle2 className="size-3" /> : <AlertTriangle className="size-3" />}{a.ready} of {a.need} ready</Chip>}>
                      <div className="mb-3 flex flex-wrap gap-1.5">{a.certKeys.map((k) => <Chip key={k} tone="lavender">{nameOf(k)}</Chip>)}</div>
                      <ul className="flex flex-col divide-y">
                        {a.placed.map((p) => <li key={p.employeeId} className="flex items-center justify-between gap-2 py-2"><Person id={p.employeeId} sub={p.missing.length ? <span className="text-destructive">Missing: {p.missing.map(nameOf).join(", ")}</span> : undefined} />{manage && <Button size="icon-sm" variant="ghost" aria-label={`Remove ${org.nameOf(p.employeeId)}`} disabled={place.isPending} onClick={() => place.mutate({ areaId: a.id, employeeId: p.employeeId, remove: true })}><UserMinus /></Button>}</li>)}
                      </ul>
                      {manage && <div className="mt-3"><Combo label={`Add someone to ${a.name}`} placeholder="Add an operator" value={[]} onChange={(v) => v[0] && place.mutate({ areaId: a.id, employeeId: v[0] })} options={a.candidates.map((c) => ({ value: c.employeeId, label: org.nameOf(c.employeeId), hint: c.missing.length ? `Can't work here. Missing: ${c.missing.map(nameOf).join(", ")}` : "Ready" }))} /></div>}
                    </Panel>
                  ))}
                </div>
              ) },
              { key: "certs", name: "Certificates", count: certs.filter((c) => c.expiresOn < today()).length, body: (
                <Panel title="GMP certificates" flush action={<FormButton size="sm" title="Record a certificate" columns={1} fields={[{ name: "employeeId", label: "Operator", type: "combo", required: true, options: people.map((p) => ({ value: p.employeeId, label: org.nameOf(p.employeeId) })) }, { name: "certKey", label: "Certificate", type: "select", required: true, options: certTypes.map((c) => ({ value: c.key, label: `${c.name}, ${c.months} months` })) }, { name: "from", label: "Passed on", type: "date", required: true }]} initial={{ from: today() }} onSubmit={(v) => renew.mutateAsync(v as Parameters<typeof renew.mutateAsync>[0])}>Record a certificate</FormButton>}>
                  <DataTable rows={certs} file="certificates" search={(c) => `${org.nameOf(c.employeeId)} ${nameOf(c.certKey)}`} filters={[{ key: "s", name: "Any date", options: [{ value: "expired", label: "Expired" }, { value: "soon", label: "Ends within 30 days" }], match: (c, v) => (v === "expired" ? c.expiresOn < today() : c.expiresOn >= today() && c.expiresOn <= soon) }]} columns={[
                    { key: "who", head: "Operator", cell: (c) => <Person id={c.employeeId} link />, value: (c) => org.nameOf(c.employeeId) },
                    { key: "cert", head: "Certificate", cell: (c) => nameOf(c.certKey), value: (c) => nameOf(c.certKey) },
                    { key: "end", head: "Valid until", cell: (c) => fmtDay(c.expiresOn), value: (c) => c.expiresOn },
                    { key: "state", head: "", cell: (c) => <Chip tone={c.expiresOn < today() ? "pink" : c.expiresOn <= soon ? "yellow" : "mint"}>{c.expiresOn < today() ? "Expired" : c.expiresOn <= soon ? "Ends soon" : "In date"}</Chip> },
                    { key: "act", head: "", right: true, cell: (c) => <Button size="sm" variant="ghost" disabled={renew.isPending} onClick={() => renew.mutate({ employeeId: c.employeeId, certKey: c.certKey, from: today() })}>Renew today</Button> },
                  ]} />
                </Panel>
              ) },
            ]} />
          );
        }}
      </Load>
    </Page>
  );
}

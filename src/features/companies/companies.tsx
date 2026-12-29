"use client";

import { Building2, HandCoins, Plus, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormButton } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { api } from "@/lib/api";
import { pct, sum, taka, takaShort } from "@/lib/format";
import { companyFields, companyValues, NEW_COMPANY } from "./fields";
import { Departments, Sites } from "./lists";

export default function CompaniesPage() {
  const [me, org, router] = [useMe(), useOrg(), useRouter()];
  const q = api.people.companyStats.useQuery();
  const save = api.companies.save.useMutation({ onSuccess: (r) => router.push(`/companies/${r.id}`) });
  const manage = me.can("companies.manage", "admin.settings");
  const add = manage && <FormButton wide title="Add a company" about="Next you choose its departments and sites." submit="Add company" fields={companyFields(me.can("people.salary"))} initial={NEW_COMPANY} onSubmit={(v) => save.mutateAsync(companyValues(v))}><Plus />Add company</FormButton>;
  return (
    <Page title="Companies" about="Every company in the group, with its departments, sites and people." actions={add}>
      <Load q={q}>
        {({ companies, crossCompany }) => {
          const people = sum(companies, (c) => c.people);
          const money = companies.some((c) => c.monthly !== null);
          return (
            <>
              <Stats>
                <Stat icon={Building2} name="Companies" value={companies.length} tone="lavender" />
                <Stat icon={Users} name="People" value={people} sub={`${pct(sum(companies, (c) => c.women), people)}% women`} tone="mint" />
                {money && <Stat icon={Wallet} name="Salaries a month" value={takaShort(sum(companies, (c) => c.monthly ?? 0))} tone="yellow" />}
                {money && <Stat icon={HandCoins} name="Profit share pool" value={takaShort(sum(companies, (c) => c.share?.pool ?? 0))} sub="5% of net profit" tone="peach" />}
              </Stats>
              <PageTabs tabs={[
                { key: "all", name: "Companies", body: (
                  !companies.length ? <Panel><Empty icon={Building2} title="No companies yet" body="Add your first company, then its departments and sites." action={add} /></Panel> : (
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      {companies.map((c) => {
                        const own = org.companyOf(c.id);
                        return (
                          <Link key={c.id} href={`/companies/${c.id}`} className="flex flex-col rounded-2xl border bg-card p-5 shadow-card transition hover:-translate-y-0.5 hover:border-ring">
                            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-semibold">{c.name}</h2><p className="text-xs text-muted-foreground">{c.address}</p></div>{c.closed ? <Status value="closed" /> : <Chip tone={c.color}>{c.short}</Chip>}</div>
                            <p className="mt-2 text-sm text-muted-foreground">{c.work}</p>
                            <p className="mt-2 text-xs text-muted-foreground">{own?.departmentIds.length ? own.departmentIds.map(org.deptOf).sort().slice(0, 4).join(", ") + (own.departmentIds.length > 4 ? ` and ${own.departmentIds.length - 4} more` : "") : "No departments yet"}</p>
                            <div className="mt-auto pt-4"><div className="flex gap-6 border-t pt-3 text-sm"><span><span className="block text-lg font-bold">{c.people}</span><span className="text-xs text-muted-foreground">{c.people === 1 ? "person" : "people"}</span></span><span><span className="block text-lg font-bold">{own?.departmentIds.length ?? 0}</span><span className="text-xs text-muted-foreground">departments</span></span><span><span className="block text-lg font-bold">{own?.siteIds.length ?? 0}</span><span className="text-xs text-muted-foreground">sites</span></span>{c.monthly !== null && <span><span className="block text-lg font-bold">{takaShort(c.monthly)}</span><span className="text-xs text-muted-foreground">salaries a month</span></span>}</div></div>
                          </Link>
                        );
                      })}
                    </div>
                  )
                ) },
                { key: "departments", name: "Departments", body: <Departments manage={manage} /> },
                { key: "sites", name: "Sites", body: <Sites manage={manage} /> },
                { key: "profit", name: "Profit share", show: money, body: (
                  <Panel title="Workers' profit share" hint="5% of net profit: 80% to the participation fund, 10% to the welfare fund, 10% to the government foundation. The whole fund is shared equally by everyone with 9 months of service." flush>
                    <DataTable rows={companies.filter((c) => c.share)} file="profit-share" size={20} columns={[
                      { key: "name", head: "Company", cell: (c) => <span className="font-medium">{c.name}</span>, value: (c) => c.name },
                      { key: "profit", head: "Net profit", right: true, cell: (c) => takaShort(c.netProfit ?? 0), value: (c) => c.netProfit },
                      { key: "pool", head: "5% pool", right: true, cell: (c) => taka(c.share!.pool), value: (c) => c.share!.pool },
                      { key: "fund", head: "Fund 80%", right: true, cell: (c) => taka(c.share!.fund), value: (c) => c.share!.fund },
                      { key: "welfare", head: "Welfare 10%", right: true, cell: (c) => taka(c.share!.welfare), value: (c) => c.share!.welfare },
                      { key: "gov", head: "Foundation 10%", right: true, cell: (c) => taka(c.share!.foundation), value: (c) => c.share!.foundation },
                      { key: "members", head: "People who get it", right: true, cell: (c) => c.share!.members, value: (c) => c.share!.members },
                      { key: "each", head: "Cash for each person", right: true, cell: (c) => taka(c.share!.each), value: (c) => c.share!.each },
                    ]} />
                  </Panel>
                ) },
                { key: "across", name: "Managers across companies", body: (
                  <Panel title="People whose manager works in another company" flush>
                    <DataTable rows={crossCompany} rowKey={(r) => r.employeeId} empty="Every manager works in the same company as their team" columns={[
                      { key: "who", head: "Person", cell: (r) => <Person id={r.employeeId} link />, value: (r) => org.nameOf(r.employeeId) },
                      { key: "co", head: "Works in", cell: (r) => org.companyOf(r.companyId)?.name, value: (r) => org.companyOf(r.companyId)?.name },
                      { key: "boss", head: "Manager", cell: (r) => <Person id={r.managerId} link />, value: (r) => org.nameOf(r.managerId) },
                      { key: "bossco", head: "Manager works in", cell: (r) => org.companyOf(org.person(r.managerId)?.companyId)?.name },
                    ]} />
                  </Panel>
                ) },
              ]} />
            </>
          );
        }}
      </Load>
    </Page>
  );
}

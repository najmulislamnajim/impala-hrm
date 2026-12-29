"use client";

import { createContext, useContext, useMemo } from "react";
import Link from "next/link";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { api } from "@/lib/api";
import { cn, initials } from "@/lib/format";
import type { Permission } from "@/lib/permissions";
import type { Viewer } from "@/server/session";
import { tone, toneOf } from "./tone";

const Me = createContext<Viewer | null>(null);
export const MeProvider = ({ viewer, children }: { viewer: Viewer; children: React.ReactNode }) => <Me.Provider value={viewer}>{children}</Me.Provider>;
export function useMe() {
  const me = useContext(Me);
  if (!me) throw new Error("useMe needs a signed-in page.");
  return { ...me, can: (...any: Permission[]) => any.some((p) => me.permissions.includes(p)) };
}

/** Names of people, companies, sites and departments. Loaded once and shared by every screen. */
export function useOrg() {
  const { data } = api.org.lookup.useQuery(undefined, { staleTime: 300_000 });
  return useMemo(() => {
    const people = data?.people ?? [];
    const map = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));
    const [p, c, s, d] = [map(people), map(data?.companies ?? []), map(data?.sites ?? []), map(data?.departments ?? [])];
    const options = <T extends { id: string; name: string }>(xs: T[]) => xs.map((x) => ({ value: x.id, label: x.name }));
    const open = (data?.companies ?? []).filter((x) => !x.closed);
    return {
      ready: Boolean(data), company: data?.company, modulesOff: data?.modulesOff ?? [], people, companies: data?.companies ?? [], sites: data?.sites ?? [], departments: data?.departments ?? [],
      person: (id?: string | null) => (id ? p.get(id) : undefined), nameOf: (id?: string | null) => (id ? (p.get(id)?.name ?? "") : ""), companyOf: (id?: string | null) => (id ? c.get(id) : undefined), siteOf: (id?: string | null) => (id ? (s.get(id)?.name ?? "") : ""), deptOf: (id?: string | null) => (id ? (d.get(id)?.name ?? "") : ""),
      companyOptions: options(data?.companies ?? []), siteOptions: options(data?.sites ?? []), deptOptions: options(data?.departments ?? []),
      /** For forms that put someone or something new in a company. */
      openCompanyOptions: options(open),
      deptOptionsIn: (companyId?: string | null) => { const has = companyId ? c.get(companyId)?.departmentIds : undefined; return options((data?.departments ?? []).filter((x) => has?.includes(x.id))); },
      siteOptionsIn: (companyId?: string | null) => { const has = companyId ? c.get(companyId)?.siteIds : undefined; return options((data?.sites ?? []).filter((x) => has?.includes(x.id))); },
    };
  }, [data]);
}

export const Face = ({ name, size = "default", className }: { name: string; size?: "sm" | "default" | "lg"; className?: string }) => (
  <Avatar size={size} className={className}>
    <AvatarFallback className={cn("text-[0.7rem] font-bold", tone(toneOf(name)))}>{initials(name) || "?"}</AvatarFallback>
  </Avatar>
);
export function Person({ id, sub, link, size }: { id?: string | null; sub?: React.ReactNode; link?: boolean; size?: "sm" | "default" }) {
  const p = useOrg().person(id);
  if (!p) return <span className="text-sm text-muted-foreground">{id ? "" : "Nobody"}</span>;
  const body = (
    <span className="flex min-w-0 items-center gap-2.5">
      <Face name={p.name} size={size} />
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-sm font-semibold">{p.name}</span>
        {sub !== null && <span className="block truncate text-xs text-muted-foreground">{sub ?? p.title}</span>}
      </span>
    </span>
  );
  return link ? <Link href={`/people/${p.id}`} className="min-w-0 hover:underline">{body}</Link> : body;
}
export function Faces({ ids, max = 4 }: { ids: string[]; max?: number }) {
  const { nameOf } = useOrg();
  return (
    <span className="flex items-center -space-x-2" title={ids.map(nameOf).join(", ")}>
      {ids.slice(0, max).map((id) => <Face key={id} name={nameOf(id)} size="sm" className="ring-2 ring-card" />)}
      {ids.length > max && <span className="pl-3 text-xs text-muted-foreground">+{ids.length - max}</span>}
    </span>
  );
}

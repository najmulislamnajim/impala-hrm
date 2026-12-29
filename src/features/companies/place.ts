"use client";

import type { Field, Values } from "@/components/kit/form";
import { useMe, useOrg } from "@/components/kit/org";
import { api } from "@/lib/api";
import { NEW_SITE } from "./fields";

const AFTER = { name: "companyId", label: "company" };
/** Company first, then only the departments and sites that company uses. */
export function usePlaceFields() {
  const [me, org] = [useMe(), useOrg()];
  const add = api.companies.addDepartments.useMutation();
  const addSite = api.companies.saveSite.useMutation();
  const manage = me.can("companies.manage", "admin.settings");
  /** `companyId` fixes the company for records that can't change it. */
  return (o: { companyId?: string; keep?: { departmentId?: string; siteId?: string } } = {}) => {
    const at = (v: Values) => o.companyId ?? (v.companyId as string);
    // An older record keeps its own place on the list, even if the company no longer uses it.
    const withOld = (all: typeof org.deptOptions, list: typeof org.deptOptions, old?: string) => (old && !list.some((x) => x.value === old) ? [...all.filter((x) => x.value === old), ...list] : list);
    const after = o.companyId ? undefined : AFTER;
    const company: Field = { name: "companyId", label: "Company", type: "select", required: true, options: org.openCompanyOptions };
    const department: Field = {
      name: "departmentId", label: "Department", type: "select", required: true, after, optionsFor: (v) => withOld(org.deptOptions, org.deptOptionsIn(at(v)), o.keep?.departmentId),
      ...(manage ? { add: { label: "New department", placeholder: "Department name", run: async (name: string, v: Values) => (await add.mutateAsync({ companyId: at(v), names: [name] })).ids[0] } } : {}),
    };
    const site: Field = {
      name: "siteId", label: "Site", type: "select", required: true, after, optionsFor: (v) => withOld(org.siteOptions, org.siteOptionsIn(at(v)), o.keep?.siteId),
      ...(manage ? { add: { label: "New site", placeholder: "Site name", run: async (name: string, v: Values) => (await addSite.mutateAsync({ ...NEW_SITE, companyId: at(v), name })).id } } : {}),
    };
    return { company, department, site };
  };
}

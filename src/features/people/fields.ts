import type { Field } from "@/components/kit/form";
import type { useOrg } from "@/components/kit/org";
import { toOptions } from "@/components/kit/fields";

export const LEVELS = [{ value: "junior", label: "Junior" }, { value: "mid", label: "Mid" }, { value: "senior", label: "Senior" }, { value: "lead", label: "Lead" }];
export const CONTRACTS = [{ value: "permanent", label: "Permanent" }, { value: "contract", label: "Contract" }, { value: "hourly", label: "Hourly" }];
export const GENDERS = [{ value: "F", label: "Woman" }, { value: "M", label: "Man" }, { value: "O", label: "Other" }];
export const PAY_METHODS = [{ value: "bank", label: "Bank transfer" }, { value: "bkash", label: "bKash" }, { value: "nagad", label: "Nagad" }];
export const BLOOD = toOptions(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);

/** Every field HR can fill in for an employee. The company is fixed after the first save, because Transfer moves people. */
export const personFields = (org: ReturnType<typeof useOrg>, o: { isNew: boolean; money: boolean }): Field[] => [
  { name: "name", label: "Full name", required: true }, { name: "nameBn", label: "Name in Bangla" },
  { name: "title", label: "Job title", required: true }, { name: "gender", label: "Gender", type: "select", options: GENDERS, required: true },
  ...(o.isNew ? [{ name: "companyId", label: "Company", type: "select" as const, options: org.companyOptions, required: true }] : []),
  { name: "departmentId", label: "Department", type: "select", options: org.deptOptions, required: true }, { name: "siteId", label: "Site", type: "select", options: org.siteOptions, required: true },
  { name: "managerId", label: "Manager", type: "person" }, { name: "joinedOn", label: "Joined on", type: "date", required: true },
  { name: "grade", label: "Group", type: "select", options: [{ value: "staff", label: "Office staff" }, { value: "worker", label: "Plant worker" }], required: true }, { name: "seniority", label: "Level", type: "select", options: LEVELS, required: true },
  { name: "employmentType", label: "Contract", type: "select", options: CONTRACTS, required: true },
  ...(o.money ? [
    { name: "gross", label: "Gross salary a month (৳)", type: "money" as const, required: true }, { name: "hourlyRate", label: "Hourly rate (৳)", type: "money" as const, show: (v: Record<string, unknown>) => v.employmentType === "hourly" },
    { name: "payMethod", label: "Paid by", type: "select" as const, options: PAY_METHODS, required: true }, { name: "payAccount", label: "Account or wallet number" },
    { name: "nid", label: "National ID" }, { name: "tin", label: "Tax ID (TIN)" }, { name: "taxInvestment", label: "Yearly tax investment (৳)", type: "money" as const }, { name: "pf", label: "Provident fund member", type: "switch" as const },
  ] : []),
  { name: "email", label: "Work email", type: "email", hint: o.isNew ? "Needed for a login" : undefined }, { name: "phone", label: "Phone" },
  { name: "dob", label: "Date of birth", type: "date" }, { name: "blood", label: "Blood group", type: "select", none: "Not known", options: BLOOD },
  { name: "skills", label: "Skills", type: "tags" }, { name: "languages", label: "Languages", type: "tags", suggestions: ["Bangla", "English", "Hindi", "Arabic"] },
];
export const personValues = (v: Record<string, unknown>) => ({ ...v, managerId: v.managerId || null, dob: v.dob || null, hourlyRate: v.hourlyRate ?? 0, taxInvestment: v.taxInvestment ?? 0, gross: v.gross ?? 0 });

import type { Field, Values } from "@/components/kit/form";
import { TONE_OPTIONS } from "@/components/kit/tone";

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((label, i) => ({ value: String(i), label }));

export const companyFields = (money: boolean): Field[] => [
  { name: "name", label: "Company name", required: true }, { name: "short", label: "Short name", required: true, hint: "Used in lists and tables" },
  { name: "work", label: "What it does", wide: true }, { name: "address", label: "Address", wide: true },
  { name: "phone", label: "Phone" }, { name: "email", label: "Email", type: "email" }, { name: "website", label: "Website" }, { name: "color", label: "Colour", type: "select", options: TONE_OPTIONS },
  { name: "tradeLicence", label: "Trade licence number" }, { name: "bin", label: "VAT number (BIN)" },
  ...(money ? [{ name: "netProfit", label: "Net profit last year", type: "money" as const, hint: "Used for the 5% workers' profit share" }] : []),
];
export const NEW_COMPANY: Values = { color: "lavender", netProfit: 0 };
export const companyValues = (v: Values) => ({ name: v.name, short: v.short, work: v.work, address: v.address, phone: v.phone, email: v.email, website: v.website, color: v.color || "lavender", tradeLicence: v.tradeLicence, bin: v.bin, netProfit: v.netProfit ?? undefined });

export const SITE: Field[] = [
  { name: "name", label: "Name", required: true }, { name: "address", label: "Address" }, { name: "startTime", label: "Work starts", type: "time", required: true }, { name: "endTime", label: "Work ends", type: "time", required: true },
  { name: "weekend", label: "Weekly holidays", type: "multi", options: DAYS }, { name: "graceMin", label: "Late after (minutes)", type: "number" }, { name: "lat", label: "Latitude", type: "number" }, { name: "lng", label: "Longitude", type: "number" },
  { name: "radiusM", label: "Clock-in distance (metres)", type: "number", required: true }, { name: "isFactory", label: "It is a factory", type: "switch" },
];
export const siteValues = (v: Values) => ({ name: v.name, address: v.address, startTime: v.startTime, endTime: v.endTime, weekend: v.weekend.map(Number), graceMin: v.graceMin ?? 0, lat: v.lat ?? null, lng: v.lng ?? null, radiusM: v.radiusM ?? 0, isFactory: v.isFactory });
/** Office hours for a new site until someone changes them. */
export const NEW_SITE = { address: "", startTime: "09:00", endTime: "18:00", weekend: [5], graceMin: 10, radiusM: 200, isFactory: false };
export const siteStart = (s: { weekend: number[] } & Values): Values => ({ ...s, weekend: s.weekend.map(String) });

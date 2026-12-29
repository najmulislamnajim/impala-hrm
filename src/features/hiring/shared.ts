import type { Out } from "@/lib/api";

export type Job = Out["hiring"]["jobs"][number];
export type Candidate = Out["hiring"]["candidates"][number];
export type Stage = Out["hiring"]["stages"][number];
export const CHANNELS = ["Careers page", "Bdjobs", "LinkedIn", "Facebook", "Internal"] as const;
export const SOURCES = ["Careers page", "Bdjobs", "LinkedIn", "Facebook", "Internal", "Referral", "Added by HR"];
export const MODES = [{ value: "in_person", label: "In person" }, { value: "meet", label: "Google Meet" }, { value: "teams", label: "Microsoft Teams" }, { value: "phone", label: "Phone" }];
export const scoreTone = (n: number | null) => (n === null ? "gray" : n >= 75 ? "mint" : n >= 50 ? "yellow" : "pink");

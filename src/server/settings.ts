import { eq } from "drizzle-orm";
import { db, settings } from "@/db";

/** Defaults for every settings group. A saved value replaces the matching fields. */
export const DEFAULTS = {
  company: { name: "Impala HRMS", tagline: "People, pay and care in one place", address: "SKS Tower, Mohakhali, Dhaka 1206", noticeDays: 60 },
  modules: { off: [] as string[] },
  security: { sessionHours: 72, allowedIps: [] as string[], passwordLogin: true, ssoIssuer: "", ssoClientId: "", ssoClientSecret: "", ssoLabel: "Company SSO" },
  tax: { freeMale: 400000, freeFemale: 450000, bands: [[300000, 10], [400000, 15], [500000, 20], [2000000, 25], [0, 30]] as [number, number][], exemptCap: 500000, minimum: 5000 },
  pay: { basicPct: 50, housePct: 25, medicalPct: 10, pfPct: 8, attendanceBonus: 500, otMultiplier: 2, otHoursBase: 208, otDailyLimit: 2 },
  careers: { headline: "Build something people rely on", intro: "Join a team that makes medicines, moves them across Bangladesh and looks after the people who do it.", color: "violet", perks: ["Provident fund and gratuity", "Two festival bonuses", "Free counselling", "Paid training"], published: true },
  assistant: { name: "Ava", tone: "friendly", instructions: "", escalateTo: "Human Resources", confirmChanges: true },
  trustline: { publicKey: "", lockedPrivateKey: "", committee: [] as string[] },
  insights: { minutesPerAiAction: 6 },
  attendance: { autoAbsent: false },
};
export type Settings = typeof DEFAULTS;

export async function getSetting<K extends keyof Settings>(key: K): Promise<Settings[K]> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return { ...DEFAULTS[key], ...(row?.value as Partial<Settings[K]> | undefined) };
}
export async function saveSetting<K extends keyof Settings>(key: K, value: Partial<Settings[K]>) {
  const next = { ...(await getSetting(key)), ...value };
  await db.insert(settings).values({ key, value: next }).onConflictDoUpdate({ target: settings.key, set: { value: next } });
  return next;
}

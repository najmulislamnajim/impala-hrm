// Bangladesh pay, income tax and labour-law arithmetic. Pure functions with no database access.
// Rates come from Settings because each Finance Act and labour-law amendment can change them.
// Have a tax adviser and a labour lawyer confirm them before real use.
import { addDays, addMonths, serviceLength } from "./dates";

export type PayRates = { basicPct: number; housePct: number; medicalPct: number; pfPct: number; attendanceBonus: number; otMultiplier: number; otHoursBase: number; otDailyLimit: number };
export type TaxRates = { freeMale: number; freeFemale: number; bands: [number, number][]; exemptCap: number; minimum: number };
export type PayPerson = { gross: number; gender: "F" | "M" | "O"; grade: "worker" | "staff"; pf: boolean; taxInvestment: number; employmentType: "permanent" | "contract" | "hourly"; hourlyRate: number };

const r = Math.round;

export function structure(gross: number, p: PayRates) {
  const basic = r((gross * p.basicPct) / 100);
  const house = r((gross * p.housePct) / 100);
  const medical = r((gross * p.medicalPct) / 100);
  return { basic, house, medical, transport: gross - basic - house - medical };
}

/** Yearly income tax: twelve months plus two festival bonuses, less the salary exemption and the investment rebate. */
export function yearlyTax(e: Pick<PayPerson, "gross" | "gender" | "taxInvestment">, pay: PayRates, tax: TaxRates) {
  const income = e.gross * 12 + structure(e.gross, pay).basic * 2;
  const exempt = r(Math.min(income / 3, tax.exemptCap));
  const taxable = income - exempt;
  const free = e.gender === "F" ? tax.freeFemale : tax.freeMale;
  let left = Math.max(0, taxable - free);
  const slabs: { size: number; rate: number; tax: number }[] = [];
  for (const [size, rate] of tax.bands) {
    if (left <= 0) break;
    const part = size ? Math.min(left, size) : left;
    slabs.push({ size: part, rate, tax: r((part * rate) / 100) });
    left -= part;
  }
  const before = slabs.reduce((a, s) => a + s.tax, 0);
  const rebate = before ? r(Math.min(taxable * 0.03, e.taxInvestment * 0.1, 750_000)) : 0;
  return { income, exempt, taxable, free, slabs, before, rebate, tax: before ? Math.max(before - rebate, tax.minimum) : 0 };
}

export type MonthFacts = {
  /** Share of the month employed, from 0 to 1. Joiners and leavers get less than 1. */
  share: number;
  absentDays: number;
  unpaidDays: number;
  lateDays: number;
  otHours: number;
  workedHours: number;
  claims: number;
  loan: number;
  benefits: { label: string; employee: number; employer: number }[];
};
export type Line = { key: string; label: string; amount: number };

export function payslip(e: PayPerson, f: MonthFacts, pay: PayRates, tax: TaxRates) {
  const hourly = e.employmentType === "hourly";
  const gross = hourly ? r(e.hourlyRate * f.workedHours) : r(e.gross * f.share);
  const s = structure(gross, pay);
  const full = structure(e.gross, pay);
  const earnings: Line[] = hourly
    ? [{ key: "hours", label: `Hours worked (${f.workedHours})`, amount: gross }]
    : [
        { key: "basic", label: "Basic", amount: s.basic },
        { key: "house", label: "House rent", amount: s.house },
        { key: "medical", label: "Medical", amount: s.medical },
        { key: "transport", label: "Transport", amount: s.transport },
      ];
  const worker = e.grade === "worker" && !hourly;
  const otRate = (full.basic / pay.otHoursBase) * pay.otMultiplier;
  if (worker && f.otHours) earnings.push({ key: "overtime", label: `Overtime (${f.otHours} h)`, amount: r(otRate * f.otHours) });
  if (worker && f.share === 1 && !f.absentDays && !f.unpaidDays && f.lateDays <= 2) earnings.push({ key: "attendance", label: "Attendance bonus", amount: pay.attendanceBonus });
  if (f.claims) earnings.push({ key: "expenses", label: "Expense claims", amount: f.claims });

  const deductions: Line[] = [];
  const cut = (key: string, label: string, amount: number) => amount > 0 && deductions.push({ key, label, amount });
  if (!hourly) {
    cut("absence", `Absence and unpaid leave (${f.absentDays + f.unpaidDays} d)`, r((e.gross / 30) * (f.absentDays + f.unpaidDays)));
    if (e.pf) cut("pf", `Provident fund (${pay.pfPct}% of basic)`, r((s.basic * pay.pfPct) / 100));
    cut("tax", "Income tax", r((yearlyTax(e, pay, tax).tax / 12) * f.share));
  }
  cut("loan", "Loan or advance", f.loan);
  for (const b of f.benefits) cut("benefit", b.label, b.employee);

  const employer: Line[] = [];
  if (e.pf && !hourly) employer.push({ key: "pf", label: "Provident fund, company share", amount: r((s.basic * pay.pfPct) / 100) });
  for (const b of f.benefits) if (b.employer) employer.push({ key: "benefit", label: b.label, amount: b.employer });

  const total = earnings.reduce((a, l) => a + l.amount, 0);
  const less = deductions.reduce((a, l) => a + l.amount, 0);
  return { earnings, deductions, employer, gross: total, net: total - less };
}

/** End-of-service money, on basic pay. Whichever of service benefit and gratuity is larger is paid. */
export function settlement(e: { gross: number; joinedOn: string }, end: string, kind: "resign" | "retrench", earnedLeft: number, pay: PayRates) {
  const { years, months } = serviceLength(e.joinedOn, end);
  const daily = structure(e.gross, pay).basic / 30;
  const gratuityYears = years + (months > 6 ? 1 : 0);
  const gratuityDays = years >= 10 ? 45 : 30;
  const gratuity = years >= 1 ? r(daily * gratuityDays * gratuityYears) : 0;
  const serviceDays = kind === "retrench" ? (years >= 1 ? 30 : 0) : years >= 10 ? 30 : years >= 3 ? 15 : years >= 1 ? 7 : 0;
  const service = r(daily * serviceDays * years);
  const useGratuity = (kind === "retrench" || years >= 10) && gratuity > service;
  const leavePay = r((e.gross / 30) * earnedLeft);
  return { years, months, daily: Math.round(daily * 100) / 100, serviceDays, service, gratuityDays, gratuityYears, gratuity, useGratuity, leavePay, total: (useGratuity ? gratuity : service) + leavePay };
}

export function maternity(gross: number, dueOn: string) {
  const daily = gross / 26;
  const total = r(daily * 120);
  return { from: addDays(dueOn, -60), to: addDays(dueOn, 59), daily: Math.round(daily * 100) / 100, total, half: r(total / 2) };
}

/** Who shares the profit: everyone with nine months of service, except people paid by the hour. */
export const sharesProfit = (e: { joinedOn: string; employmentType: string }, on: string) => e.employmentType !== "hourly" && addMonths(e.joinedOn, 9) <= on;

/** Workers' profit share: 5% of net profit, split 80:10:10. The whole 80% is paid out equally (section 242, as changed in 2026). */
export function profitShare(profit: number, members: number) {
  const pool = profit * 0.05;
  const fund = pool * 0.8;
  return { pool: r(pool), fund: r(fund), welfare: r(pool * 0.1), foundation: r(pool * 0.1), each: members ? Math.floor(fund / members) : 0 };
}

/** One month of basic for everyone with a full year of service. */
export const festivalBonus = (e: { gross: number; joinedOn: string; employmentType: string }, on: string, pay: PayRates) =>
  e.employmentType !== "hourly" && serviceLength(e.joinedOn, on).years >= 1 ? structure(e.gross, pay).basic : 0;

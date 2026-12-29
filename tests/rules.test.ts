import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { festivalBonus, maternity, payslip, profitShare, settlement, sharesProfit, structure, yearlyTax, type MonthFacts, type PayPerson } from "@/lib/bd-pay";
import { addMonths, daysBetween, eachDay, serviceLength } from "@/lib/dates";
import { caseKeyForCommittee, caseKeyForReporter, codeHash, makeCommitteeKeys, openCommitteeKey, openText, sealReport, sealText } from "@/lib/trust-crypto";
import { findDates, understand } from "@/server/assistant/rules";
import { clean } from "@/server/audit";
import { DEFAULTS } from "@/server/settings";

const { pay, tax } = DEFAULTS;
const person: PayPerson = { gross: 60000, gender: "M", grade: "staff", pf: true, taxInvestment: 0, employmentType: "permanent", hourlyRate: 0 };
const month: MonthFacts = { share: 1, absentDays: 0, unpaidDays: 0, lateDays: 0, otHours: 0, workedHours: 0, claims: 0, loan: 0, benefits: [] };

describe("pay", () => {
  test("the salary parts add up to the gross", () => {
    for (const g of [12345, 16500, 60000, 333333]) assert.equal(Object.values(structure(g, pay)).reduce((a, b) => a + b), g);
  });
  test("income tax by hand: 60,000 a month", () => {
    // Income 780,000, less a third (260,000) is 520,000. The first 400,000 is free, so 120,000 at 10%.
    const t = yearlyTax(person, pay, tax);
    assert.deepEqual([t.income, t.exempt, t.taxable, t.tax], [780000, 260000, 520000, 12000]);
  });
  test("tax is at least the minimum, and nothing under the free limit", () => {
    assert.equal(yearlyTax({ ...person, gross: 47000 }, pay, tax).tax, tax.minimum);
    assert.equal(yearlyTax({ ...person, gross: 20000 }, pay, tax).tax, 0);
  });
  test("a payslip balances and takes absence, fund and loan", () => {
    const s = payslip(person, { ...month, absentDays: 2, loan: 5000, claims: 1500 }, pay, tax);
    const sum = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);
    assert.equal(s.net, sum(s.earnings) - sum(s.deductions));
    assert.equal(s.deductions.find((d) => d.key === "absence")?.amount, 4000);
    assert.equal(s.deductions.find((d) => d.key === "pf")?.amount, 2400);
    assert.equal(s.deductions.find((d) => d.key === "tax")?.amount, 1000);
  });
  test("a worker gets double overtime and loses the attendance bonus after an absence", () => {
    const w: PayPerson = { ...person, gross: 16640, grade: "worker", pf: false };
    const good = payslip(w, { ...month, otHours: 10 }, pay, tax);
    assert.equal(good.earnings.find((l) => l.key === "overtime")?.amount, 800);
    assert.ok(good.earnings.some((l) => l.key === "attendance"));
    assert.ok(!payslip(w, { ...month, absentDays: 1 }, pay, tax).earnings.some((l) => l.key === "attendance"));
  });
  test("hourly people are paid for the hours they worked", () => {
    assert.equal(payslip({ ...person, employmentType: "hourly", hourlyRate: 150 }, { ...month, workedHours: 80 }, pay, tax).net, 12000);
  });
  test("settlement, maternity, profit share and bonus", () => {
    const s = settlement({ gross: 30000, joinedOn: "2020-01-01" }, "2026-01-01", "resign", 10, pay);
    assert.deepEqual([s.years, s.serviceDays, s.service, s.leavePay], [6, 15, 45000, 10000]);
    const m = maternity(26000, "2027-03-01");
    assert.equal(m.total, 120000);
    assert.equal(daysBetween(m.from, m.to) + 1, 120);
    assert.equal(sharesProfit({ joinedOn: "2026-03-31", employmentType: "permanent" }, "2026-12-31"), true);
    assert.equal(sharesProfit({ joinedOn: "2026-04-01", employmentType: "permanent" }, "2026-12-31"), false);
    assert.equal(sharesProfit({ joinedOn: "2020-01-01", employmentType: "hourly" }, "2026-12-31"), false);
    const p = profitShare(1_000_000, 10);
    assert.deepEqual([p.pool, p.fund, p.welfare, p.foundation], [50000, 40000, 5000, 5000]);
    assert.equal(p.each, 4000);
    assert.equal(festivalBonus({ gross: 30000, joinedOn: "2026-06-01", employmentType: "permanent" }, "2026-12-01", pay), 0);
    assert.equal(festivalBonus({ gross: 30000, joinedOn: "2025-06-01", employmentType: "permanent" }, "2026-12-01", pay), 15000);
  });
});

test("dates keep to the calendar", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(eachDay("2026-02-27", "2026-03-02").length, 4);
  assert.equal(serviceLength("2024-03-15", "2026-03-14").years, 1);
});

describe("Trustline encryption", () => {
  test("the committee and the reporter can read a case, and nobody else can", async () => {
    const keys = await makeCommitteeKeys("a long test phrase");
    const r = await sealReport(keys.publicKey, "Cash is missing", "file text");
    assert.ok(!JSON.stringify(r).includes("Cash"));
    const committee = await caseKeyForCommittee(await openCommitteeKey(keys.lockedPrivateKey, "a long test phrase"), r.committeeKey);
    const reporter = await caseKeyForReporter(r.reporterKey, r.code.toLowerCase());
    assert.equal(await openText(committee, r.cipher), "Cash is missing");
    assert.equal(await openText(committee, r.fileCipher!), "file text");
    assert.equal(await openText(reporter, await sealText(committee, "Thank you")), "Thank you");
    assert.equal(await codeHash(r.code), r.codeHash);
    await assert.rejects(openCommitteeKey(keys.lockedPrivateKey, "a wrong phrase"));
    const other = await sealReport(keys.publicKey, "Another");
    await assert.rejects(caseKeyForReporter(r.reporterKey, other.code));
  });
});

describe("assistant without the AI service", () => {
  test("finds dates in English and Banglish", () => {
    assert.deepEqual(findDates("from 12 January to 14 January", "2026-12-29"), ["2027-01-12", "2027-01-14"]);
    assert.deepEqual(findDates("agamikal", "2026-12-29"), ["2026-12-30"]);
  });
  test("understands common requests", () => {
    const tool = (s: string) => { const i = understand(s); return i && "tool" in i ? i.tool : i ? "ask" : null; };
    assert.equal(tool("How many leave days do I have left?"), "my_leave");
    assert.equal(tool("I need casual leave on 12 January"), "request_leave");
    assert.equal(tool("I want to take leave"), "ask");
    assert.equal(tool("Approve Sumi's leave"), "decide_leave");
    assert.equal(tool("claim 850 taka for taxi"), "submit_expense");
  });
});

test("the audit trail hides secrets, also inside nested settings", () => {
  const s = JSON.stringify(clean({ key: "slack", values: { webhookUrl: "https://hooks.example/abc" }, a: { password: "p4ss", list: [{ apiToken: "tok" }] }, name: "Slack" }));
  for (const x of ["hooks.example", "p4ss", "tok\""]) assert.ok(!s.includes(x), x);
  assert.ok(s.includes("Slack"));
});

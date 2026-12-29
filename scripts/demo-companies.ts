/**
 * Adds made-up data for every company, so no company page is empty. It only adds rows and fills blank company fields.
 * Nothing is cleared, everything happens in one transaction, and a second run changes nothing.
 * Run it after the seed: npx tsx --env-file=.env.local scripts/demo-companies.ts
 */
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { addDays, addMonths, eachDay, instant, lastMonths, monthEnd, monthOf, monthStart, today, weekday, weekStart } from "@/lib/dates";

const url = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error(`Demo data is only for a local database, not ${url.hostname}.`);

// One connection for the whole script, so a single transaction also covers the payroll code that uses the shared pool.
const pool = new Pool({ connectionString: url.href, max: 1, idleTimeoutMillis: 0 });
(globalThis as unknown as { __pool?: Pool }).__pool = pool;
const t = await import("@/db");
const { db } = t;
const { calculate, payOnFor, totalsOf } = await import("@/server/services/payroll");
const { screenByRules } = await import("@/server/ai");

type Grade = "worker" | "staff";
/** Company, name, Bangla name, gender, department, title, Bangla title, site, joined, grade, gross, paid by. The first person of a new company runs it. */
type Row = [string, string, string, "F" | "M", string, string, string, string, string, Grade, number, "bank" | "bkash" | "nagad"];

const [HQ, LAB, PORT, MILL, PRESS, AIR, TONGI] = ["HQ Mohakhali", "Molecular lab, Mohakhali", "Chattogram port office", "Khulna jute mill", "Tejgaon press", "Aviation office, Kurmitola", "Tongi plant"];
const NEW_PEOPLE: Row[] = [
  ["Oncos Molbiol", "Lubna Rahman", "লুবনা রহমান", "F", "Laboratory", "Head of Laboratory", "ল্যাবরেটরি প্রধান", LAB, "2019-02-03", "staff", 115000, "bank"],
  ["Oncos Molbiol", "Shafin Ahmed", "শাফিন আহমেদ", "M", "Laboratory", "Molecular Biologist", "মলিকুলার বায়োলজিস্ট", LAB, "2021-07-11", "staff", 62000, "bank"],
  ["Oncos Molbiol", "Nabila Tasnim", "নাবিলা তাসনিম", "F", "Laboratory", "Lab Technologist", "ল্যাব টেকনোলজিস্ট", LAB, "2023-03-05", "staff", 38000, "bank"],
  ["Oncos Molbiol", "Rashedul Karim", "রাশেদুল করিম", "M", "Quality Control", "QC Officer", "কিউসি অফিসার", LAB, "2022-01-16", "staff", 43000, "bank"],
  ["Oncos Molbiol", "Jesmin Ara", "জেসমিন আরা", "F", "Laboratory", "Sample Collector", "নমুনা সংগ্রহকারী", LAB, "2023-08-20", "worker", 17500, "bkash"],
  ["Business Consortium", "Tanvir Siddique", "তানভীর সিদ্দিক", "M", "Business Development", "Head of Business Development", "বিজনেস ডেভেলপমেন্ট প্রধান", HQ, "2017-09-10", "staff", 138000, "bank"],
  ["Business Consortium", "Mahmuda Khanam", "মাহমুদা খানম", "F", "Business Development", "Business Analyst", "বিজনেস অ্যানালিস্ট", HQ, "2022-06-05", "staff", 58000, "bank"],
  ["Business Consortium", "Fahim Shahriar", "ফাহিম শাহরিয়ার", "M", "Business Development", "Business Development Executive", "বিজনেস ডেভেলপমেন্ট এক্সিকিউটিভ", HQ, "2023-10-01", "staff", 46000, "bank"],
  ["Business Consortium", "Sanjida Haque", "সানজিদা হক", "F", "Finance", "Accounts Officer", "অ্যাকাউন্টস অফিসার", HQ, "2021-11-14", "staff", 41000, "bank"],
  ["Export Import", "Golam Mostafa", "গোলাম মোস্তফা", "M", "Import and Export", "Commercial Manager", "কমার্শিয়াল ম্যানেজার", HQ, "2016-04-17", "staff", 104000, "bank"],
  ["Export Import", "Ayesha Siddiqua", "আয়েশা সিদ্দিকা", "F", "Import and Export", "Import Officer", "ইমপোর্ট অফিসার", HQ, "2020-09-06", "staff", 47000, "bank"],
  ["Export Import", "Biplob Barua", "বিপ্লব বড়ুয়া", "M", "Import and Export", "Shipping Officer", "শিপিং অফিসার", PORT, "2021-05-23", "staff", 44000, "bank"],
  ["Export Import", "Rokeya Sultana", "রোকেয়া সুলতানা", "F", "Import and Export", "Documentation Officer", "ডকুমেন্টেশন অফিসার", PORT, "2023-02-12", "staff", 36000, "bank"],
  ["Export Import", "Abul Kashem", "আবুল কাশেম", "M", "Distribution", "Cargo Supervisor", "কার্গো সুপারভাইজার", PORT, "2019-12-08", "worker", 19500, "nagad"],
  ["Jute Mills", "Anwar Parvez", "আনোয়ার পারভেজ", "M", "Spinning", "Mill Manager", "মিল ম্যানেজার", MILL, "2014-03-09", "staff", 112000, "bank"],
  ["Jute Mills", "Shahnaz Parvin", "শাহনাজ পারভীন", "F", "Spinning", "Spinning Supervisor", "স্পিনিং সুপারভাইজার", MILL, "2018-08-19", "staff", 34000, "bank"],
  ["Jute Mills", "Mokbul Hossain", "মকবুল হোসেন", "M", "Spinning", "Spinning Operator", "স্পিনিং অপারেটর", MILL, "2020-01-12", "worker", 16800, "bkash"],
  ["Jute Mills", "Hasina Begum", "হাসিনা বেগম", "F", "Spinning", "Spinning Operator", "স্পিনিং অপারেটর", MILL, "2021-10-03", "worker", 15900, "bkash"],
  ["Jute Mills", "Ruhul Amin", "রুহুল আমিন", "M", "Weaving", "Loom Operator", "লুম অপারেটর", MILL, "2019-05-26", "worker", 17400, "nagad"],
  ["Jute Mills", "Selina Khatun", "সেলিনা খাতুন", "F", "Weaving", "Loom Operator", "লুম অপারেটর", MILL, "2022-09-11", "worker", 15700, "bkash"],
  ["Jute Mills", "Nur Islam", "নূর ইসলাম", "M", "Maintenance", "Maintenance Technician", "মেইনটেন্যান্স টেকনিশিয়ান", MILL, "2017-11-05", "worker", 21500, "bkash"],
  ["Shamutshuk", "Ishtiaque Ahmed", "ইশতিয়াক আহমেদ", "M", "Printing", "Press Manager", "প্রেস ম্যানেজার", PRESS, "2015-06-21", "staff", 86000, "bank"],
  ["Shamutshuk", "Farhana Yasmin", "ফারহানা ইয়াসমিন", "F", "Prepress", "Graphic Designer", "গ্রাফিক ডিজাইনার", PRESS, "2021-03-07", "staff", 45000, "bank"],
  ["Shamutshuk", "Masud Rana", "মাসুদ রানা", "M", "Printing", "Offset Machine Operator", "অফসেট মেশিন অপারেটর", PRESS, "2018-10-14", "worker", 22500, "bkash"],
  ["Shamutshuk", "Liton Das", "লিটন দাস", "M", "Printing", "Assistant Machine Operator", "সহকারী মেশিন অপারেটর", PRESS, "2022-04-03", "worker", 16600, "nagad"],
  ["Shamutshuk", "Kohinoor Begum", "কোহিনূর বেগম", "F", "Binding", "Binding Operator", "বাইন্ডিং অপারেটর", PRESS, "2021-08-29", "worker", 15400, "bkash"],
  ["Aeromate", "Shamima Nasrin", "শামীমা নাসরিন", "F", "Facility Services", "Service Manager", "সার্ভিস ম্যানেজার", HQ, "2018-01-28", "staff", 78000, "bank"],
  ["Aeromate", "Arafat Hossain", "আরাফাত হোসেন", "M", "Facility Services", "Service Coordinator", "সার্ভিস কোঅর্ডিনেটর", AIR, "2022-07-17", "staff", 39000, "bank"],
  ["Aeromate", "Monira Begum", "মনিরা বেগম", "F", "Facility Services", "Housekeeping Supervisor", "হাউসকিপিং সুপারভাইজার", HQ, "2020-06-14", "worker", 18200, "bkash"],
  ["Aeromate", "Jewel Rana", "জুয়েল রানা", "M", "Maintenance", "Electrician", "ইলেকট্রিশিয়ান", AIR, "2021-01-31", "worker", 20800, "bkash"],
  ["Aerowing", "Zubair Rahman", "জুবায়ের রহমান", "M", "Flight Operations", "Head of Flight Operations", "ফ্লাইট অপারেশনস প্রধান", AIR, "2016-10-30", "staff", 210000, "bank"],
  ["Aerowing", "Samira Chowdhury", "সামিরা চৌধুরী", "F", "Flight Operations", "Flight Dispatcher", "ফ্লাইট ডিসপ্যাচার", AIR, "2020-02-23", "staff", 72000, "bank"],
  ["Aerowing", "Towhid Islam", "তৌহিদ ইসলাম", "M", "Engineering", "Aircraft Maintenance Engineer", "এয়ারক্রাফট মেইনটেন্যান্স ইঞ্জিনিয়ার", AIR, "2019-07-28", "staff", 96000, "bank"],
  ["Aerowing", "Priya Saha", "প্রিয়া সাহা", "F", "Ground Services", "Ground Services Officer", "গ্রাউন্ড সার্ভিসেস অফিসার", AIR, "2022-12-04", "staff", 42000, "bank"],
  ["Aerowing", "Alamgir Kabir", "আলমগীর কবির", "M", "Ground Services", "Ramp Assistant", "র‍্যাম্প অ্যাসিস্ট্যান্ট", AIR, "2023-05-21", "worker", 18600, "nagad"],
];
/** New joiners for companies that already have people. They join this month, because the payroll of earlier months is already paid. */
const JOINERS: [...Row, string][] = [
  ["Pharmacil", "Rezaul Karim", "রেজাউল করিম", "M", "Quality Control", "QC Officer", "কিউসি অফিসার", TONGI, "01", "staff", 38000, "bank", "RG-251"],
  ["Pharmacil", "Shiuly Akter", "শিউলি আক্তার", "F", "Packaging", "Packaging Operator", "প্যাকেজিং অপারেটর", TONGI, "06", "worker", 15500, "bkash", "RG-251"],
  ["Pharmacil", "Nafisa Anjum", "নাফিসা আনজুম", "F", "Marketing", "Product Executive", "প্রোডাক্ট এক্সিকিউটিভ", HQ, "06", "staff", 45000, "bank", "RG-251"],
  ["Care", "Rina Akter", "রিনা আক্তার", "F", "Packaging", "Packaging Operator", "প্যাকেজিং অপারেটর", "Sonargaon factory", "01", "worker", 15200, "bkash", "RG-261"],
  ["Care", "Saiful Islam", "সাইফুল ইসলাম", "M", "Quality Assurance", "QA Officer", "কিউএ অফিসার", "Sonargaon factory", "07", "staff", 37000, "bank", "RG-261"],
  ["Distributions", "Bappi Sarkar", "বাপ্পি সরকার", "M", "Distribution", "Van Driver", "ভ্যান চালক", "Distribution depot", "01", "worker", 18000, "nagad", "RG-064"],
  ["Distributions", "Sabiha Khatun", "সাবিহা খাতুন", "F", "Distribution", "Order Officer", "অর্ডার অফিসার", "Distribution depot", "07", "staff", 32000, "bank", "RG-064"],
  ["Nutraceuticals", "Mitu Sarkar", "মিতু সরকার", "F", "Quality Control", "QC Analyst", "কিউসি অ্যানালিস্ট", "Tongi Nutra plant", "01", "staff", 36000, "bank", "RG-241"],
  ["Nutraceuticals", "Faruk Hossain", "ফারুক হোসেন", "M", "Production", "Mixing Operator", "মিক্সিং অপারেটর", "Tongi Nutra plant", "06", "worker", 17000, "bkash", "RG-241"],
  ["Nevian", "Sajjad Hossain", "সাজ্জাদ হোসেন", "M", "Packaging", "Packaging Operator", "প্যাকেজিং অপারেটর", "Nevian Tongi plant", "06", "worker", 16100, "bkash", "RG-221"],
];
const NEW_SITES: (typeof t.sites.$inferInsert)[] = [
  { name: LAB, address: "Mohakhali, Dhaka", startTime: "09:00", endTime: "18:00", lat: 23.779, lng: 90.404, radiusM: 200 },
  { name: PORT, address: "Agrabad, Chattogram", weekend: [5, 6], startTime: "09:00", endTime: "18:00", lat: 22.325, lng: 91.811, radiusM: 200 },
  { name: MILL, address: "Khalishpur, Khulna", startTime: "06:00", endTime: "14:00", lat: 22.8456, lng: 89.5403, radiusM: 500, isFactory: true },
  { name: PRESS, address: "Tejgaon Industrial Area, Dhaka", startTime: "08:00", endTime: "17:00", lat: 23.765, lng: 90.402, radiusM: 200, isFactory: true },
  { name: AIR, address: "Kurmitola, Dhaka", startTime: "09:00", endTime: "18:00", lat: 23.8433, lng: 90.403, radiusM: 400 },
];
const SKILLS: Record<string, string[]> = { Laboratory: ["PCR", "Sample handling", "Lab safety"], "Quality Control": ["HPLC", "Stability testing"], "Business Development": ["Partnerships", "Market research", "Excel"], Finance: ["Accounts", "VAT and tax", "Excel"], "Import and Export": ["Letters of credit", "Customs papers", "Shipping"], Distribution: ["Route planning", "Loading safety"], Spinning: ["Spinning frames", "Yarn quality"], Weaving: ["Loom setting", "Fabric checks"], Maintenance: ["Electrical repair", "Preventive maintenance"], Prepress: ["Illustrator", "Colour proofing"], Printing: ["Offset printing", "Colour matching"], Binding: ["Folding", "Cutting"], "Facility Services": ["Service planning", "Housekeeping"], "Flight Operations": ["Flight planning", "Crew briefing"], Engineering: ["Line maintenance", "Inspection"], "Ground Services": ["Ramp safety", "Passenger care"], Packaging: ["Carton packing", "Line clearance"], Marketing: ["Product launch", "Market research"], Production: ["GMP", "Mixing"], "Quality Assurance": ["GMP documents", "Audits"] };

/** Company, title, department, site, manager, grade, seats, lowest and highest salary, years needed. */
const JOBS: [string, string, string, string, string, Grade, number, number, number, number][] = [
  ["Oncos Molbiol", "Lab Technologist", "Laboratory", LAB, "Lubna Rahman", "staff", 2, 32000, 42000, 1],
  ["Business Consortium", "Business Analyst", "Business Development", HQ, "Tanvir Siddique", "staff", 1, 50000, 65000, 2],
  ["Export Import", "Shipping Officer", "Import and Export", PORT, "Golam Mostafa", "staff", 1, 36000, 46000, 2],
  ["Jute Mills", "Loom Operator", "Weaving", MILL, "Anwar Parvez", "worker", 5, 14500, 17500, 1],
  ["Shamutshuk", "Offset Machine Operator", "Printing", PRESS, "Ishtiaque Ahmed", "worker", 2, 18000, 23000, 3],
  ["Aeromate", "Service Coordinator", "Facility Services", AIR, "Shamima Nasrin", "staff", 1, 34000, 42000, 2],
  ["Aerowing", "Ground Services Officer", "Ground Services", AIR, "Zubair Rahman", "staff", 2, 36000, 46000, 1],
  ["Pharmacil", "Production Officer", "Production", TONGI, "RG-251", "staff", 1, 34000, 42000, 2],
  ["Nevian", "QC Analyst", "Quality Control", "Nevian Tongi plant", "RG-221", "staff", 1, 42000, 52000, 3],
  ["Care", "Filling Operator", "Packaging", "Sonargaon factory", "RG-261", "worker", 3, 14500, 16500, 0],
  ["Distributions", "Delivery Supervisor", "Distribution", "Distribution depot", "RG-064", "worker", 2, 18000, 22000, 2],
];
const APPLICANTS: [string, "F" | "M", string][] = [["Tasmia Hoque", "F", "Mirpur, Dhaka"], ["Mahfuz Rahman", "M", "Uttara, Dhaka"], ["Nusaiba Karim", "F", "Dhanmondi, Dhaka"], ["Rakibul Hasan", "M", "Banani, Dhaka"], ["Sudipta Barua", "M", "Agrabad, Chattogram"], ["Farzana Yeasmin", "F", "Halishahar, Chattogram"], ["Kamal Sheikh", "M", "Khalishpur, Khulna"], ["Rahela Khatun", "F", "Daulatpur, Khulna"], ["Sumon Mia", "M", "Tejgaon, Dhaka"], ["Bablu Mridha", "M", "Badda, Dhaka"], ["Tania Islam", "F", "Khilkhet, Dhaka"], ["Mamun Sikder", "M", "Uttara, Dhaka"], ["Anika Rahman", "F", "Nikunja, Dhaka"], ["Sakib Al Mahmud", "M", "Uttara, Dhaka"], ["Hafizur Rahman", "M", "Tongi, Gazipur"], ["Lamia Sultana", "F", "Tongi, Gazipur"], ["Shuvo Dey", "M", "Uttara, Dhaka"], ["Israt Jahan", "F", "Gazipur"], ["Kulsum Begum", "F", "Sonargaon, Narayanganj"], ["Alamin Hossain", "M", "Sonargaon, Narayanganj"], ["Nazrul Mollah", "M", "Tejgaon, Dhaka"], ["Polash Ahmed", "M", "Mohammadpur, Dhaka"]];

/** Company, client, days since the bill, status, lines of text, quantity and rate. */
const BILLS: [string, string, number, "draft" | "sent" | "paid", [string, number, number][]][] = [
  ["Oncos Molbiol", "Lakeside Clinic", 48, "paid", [["PCR test panel", 120, 1850]]], ["Oncos Molbiol", "City General Hospital", 9, "sent", [["Gene test, single sample", 35, 6200]]],
  ["Business Consortium", "Meghna Holdings", 38, "paid", [["Market study, two districts", 1, 420000]]], ["Export Import", "Eastern Traders", 41, "paid", [["Customs clearing, 20 ft container", 6, 28500]]], ["Export Import", "Padma Chemicals", 14, "sent", [["Freight booking, sea", 4, 46000]]],
  ["Jute Mills", "Green Bag Exports", 52, "paid", [["Jute sacks, bale of 300", 40, 21500]]], ["Jute Mills", "Rupsha Packaging", 11, "sent", [["Hessian cloth, 100 m roll", 65, 5400]]],
  ["Shamutshuk", "Family Care Stores", 35, "paid", [["Printed cartons, 1,000", 80, 3900]]], ["Shamutshuk", "Daily Shop Ltd", 5, "sent", [["Product leaflets, 1,000", 150, 850]]],
  ["Aeromate", "Banani Business Centre", 29, "sent", [["Facility service, monthly", 1, 265000]]], ["Aerowing", "Delta Charter Travel", 33, "paid", [["Charter flight, Dhaka to Cox's Bazar", 2, 310000]]], ["Aerowing", "Shapla Tours", 4, "draft", [["Charter flight, Dhaka to Sylhet", 1, 245000]]],
  ["Pharmacil", "Green Life Pharmacy", 26, "sent", [["Antacid syrup 200 ml, box of 24", 160, 1450]]], ["Nevian", "City General Hospital", 31, "paid", [["Metformin 500 mg, box of 100", 420, 390]]], ["Jenphar", "Lakeside Clinic", 17, "sent", [["Cefuroxime dry syrup, box of 20", 210, 1900]]],
];
/** Company, title, number, unit, start, now, target. */
const GOALS: [string, string, string, string, number, number, number, "on_track" | "at_risk"][] = [
  ["Oncos Molbiol", "Give test reports within 24 hours", "Reports on time", "%", 70, 88, 95, "on_track"], ["Business Consortium", "Sign six new business partners", "Partners", "partners", 0, 4, 6, "on_track"], ["Export Import", "Clear containers faster at the port", "Containers cleared in 5 days", "%", 55, 68, 90, "at_risk"],
  ["Jute Mills", "Raise loom efficiency", "Loom efficiency", "%", 58, 66, 72, "on_track"], ["Shamutshuk", "Cut paper waste on the press", "Paper used well", "%", 88, 93, 96, "on_track"], ["Aeromate", "Close service calls the same day", "Calls closed the same day", "%", 60, 71, 90, "at_risk"], ["Aerowing", "Leave on time, every flight", "Flights on time", "%", 80, 91, 94, "on_track"],
];
/** Person, task, days from now, status. */
const TASKS: [string, string, number, "todo" | "in_progress" | "blocked" | "done"][] = [
  ["Shafin Ahmed", "Validate the new PCR kit", 6, "in_progress"], ["Nabila Tasnim", "Count the reagent stock", 2, "todo"], ["Rashedul Karim", "Calibrate the lab balance", -4, "done"],
  ["Mahmuda Khanam", "Prepare the partner shortlist", 5, "in_progress"], ["Fahim Shahriar", "Book meetings with two hospitals", 3, "todo"], ["Sanjida Haque", "Match November bank statements", -6, "done"],
  ["Ayesha Siddiqua", "Open the letter of credit for raw material", 4, "in_progress"], ["Biplob Barua", "Release container at Chattogram port", 1, "blocked"], ["Rokeya Sultana", "File the export papers for December", 7, "todo"],
  ["Shahnaz Parvin", "Train two operators on the new spinning frame", 9, "in_progress"], ["Nur Islam", "Grease and check looms on line 2", 2, "todo"], ["Anwar Parvez", "Send the winter jute buying plan", -3, "done"],
  ["Farhana Yasmin", "Design the new vitamin carton", 4, "in_progress"], ["Masud Rana", "Change the blanket on the offset machine", 1, "todo"], ["Ishtiaque Ahmed", "Compare paper prices from three suppliers", -5, "done"],
  ["Arafat Hossain", "Plan the January cleaning rota", 3, "todo"], ["Jewel Rana", "Check the backup generator", -2, "done"], ["Shamima Nasrin", "Renew the lift service contract", 8, "in_progress"],
  ["Samira Chowdhury", "Update the winter fog plan", 2, "in_progress"], ["Towhid Islam", "Close the open items from the hangar check", 6, "todo"], ["Priya Saha", "Refresh the passenger help guide", -4, "done"],
  ["Rezaul Karim", "Read the QC lab procedures", 5, "in_progress"], ["Saiful Islam", "Walk the filling line with the supervisor", 3, "todo"], ["Sabiha Khatun", "Update the pharmacy order list", 2, "in_progress"], ["Mitu Sarkar", "Test the new vitamin C batch", 4, "todo"], ["Sajjad Hossain", "Finish the packing line induction", 6, "in_progress"],
];
const PROFIT: Record<string, number> = { "Oncos Molbiol": 5_200_000, "Business Consortium": 3_800_000, "Export Import": 8_600_000, "Jute Mills": 4_900_000, Shamutshuk: 3_100_000, Aeromate: 2_700_000, Aerowing: 11_500_000 };

// The same numbers on every run.
let state = 20261229;
const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
const now = today();
const year = Number(now.slice(0, 4));
const ago = (n: number) => addDays(now, -n);
const ahead = (n: number) => addDays(now, n);
const past = (d: string, time: string) => { const at = instant(d, time); return at > new Date() ? new Date() : at; };
const need = <T,>(x: T | undefined, what: string): T => { if (x === undefined) throw new Error(`${what} is missing, so the demo data does not fit this database.`); return x; };
const chunked = async <T,>(xs: T[], save: (part: T[]) => Promise<unknown>) => { for (let i = 0; i < xs.length; i += 1000) await save(xs.slice(i, i + 1000)); };

async function add() {
  const [companies, oldPeople] = [await db.select().from(t.companies), await db.select().from(t.employees)];
  if (oldPeople.some((e) => e.email === "lubna.rahman@radiant.example")) return console.log("The demo data is already there. Nothing changed.");
  const co = (short: string) => need(companies.find((c) => c.short === short), `Company ${short}`);
  const old = (code: string) => need(oldPeople.find((e) => e.code === code), `Employee ${code}`);
  const [boss, hr, hrOfficer, finance, it] = ["RG-001", "RG-014", "RG-058", "RG-031", "RG-037"].map((c) => old(c).id);

  /* ---------- companies, sites and departments ---------- */
  for (const [i, c] of companies.sort((a, b) => a.name.localeCompare(b.name)).entries()) {
    const slug = c.short.toLowerCase().replace(/\W+/g, "");
    const n = String(i + 1).padStart(3, "0");
    await db.update(t.companies).set({ phone: c.phone || `02-XXXX-X${n}`, email: c.email || `info@${slug}.example`, website: c.website || `https://${slug}.example`, tradeLicence: c.tradeLicence || `DEMO-TL-${n}`, bin: c.bin || `DEMO-BIN-${n}`, netProfit: c.netProfit || PROFIT[c.short] || 0 }).where(sql`id = ${c.id}`);
  }
  const all = [...NEW_PEOPLE, ...JOINERS] as Row[];
  const haveSites = new Set((await db.select().from(t.sites)).map((s) => s.name));
  const freshSites = NEW_SITES.filter((s) => !haveSites.has(s.name));
  if (freshSites.length) await db.insert(t.sites).values(freshSites);
  const siteRows = await db.select().from(t.sites);
  const site = (name: string) => need(siteRows.find((s) => s.name === name), `Site ${name}`);
  const haveDepts = new Set((await db.select().from(t.departments)).map((d) => d.name));
  const freshDepts = [...new Set(all.map((p) => p[4]))].filter((d) => !haveDepts.has(d));
  if (freshDepts.length) await db.insert(t.departments).values(freshDepts.map((name) => ({ name })));
  const deptRows = await db.select().from(t.departments);
  const dept = (name: string) => need(deptRows.find((d) => d.name === name), `Department ${name}`).id;
  const places = [...all.map((p) => [p[0], p[4], p[7]]), ...JOBS.map((j) => [j[0], j[2], j[3]])];
  await db.insert(t.companyDepartments).values(places.map(([c, d]) => ({ companyId: co(c).id, departmentId: dept(d) }))).onConflictDoNothing();
  await db.insert(t.companySites).values(places.map(([c, , s]) => ({ companyId: co(c).id, siteId: site(s).id }))).onConflictDoNothing();

  /* ---------- people ---------- */
  let code = Math.max(300, ...oldPeople.map((e) => Number(e.code.slice(3)) || 0));
  const heads = new Map<string, string>();
  const month = monthOf(now);
  const people = all.map((row, i) => {
    const [company, name, nameBn, gender, department, title, titleBn, s, joined, grade, gross, payMethod] = row;
    const manager = (row as unknown as string[])[12];
    const id = crypto.randomUUID();
    const isHead = !manager && !heads.has(company);
    if (isHead) heads.set(company, id);
    // Joiners start this month, but never after today.
    const joinedOn = manager ? [`${month}-${joined}`, now].sort()[0] : joined;
    const account = { bank: `${pick(["City Bank", "BRAC Bank", "EBL", "Islami Bank"])} XX`, bkash: "bKash XX", nagad: "Nagad XX" }[payMethod];
    return {
      id, code: `RG-${String(++code).padStart(3, "0")}`, name, nameBn, gender, companyId: co(company).id, departmentId: dept(department), siteId: site(s).id, title, titleBn, managerId: manager ? old(manager).id : isHead ? boss : heads.get(company)!, joinedOn, grade, gross,
      seniority: isHead ? ("lead" as const) : manager || gross < 17000 ? ("junior" as const) : gross >= 60000 ? ("senior" as const) : ("mid" as const), status: manager ? ("probation" as const) : ("active" as const), probationEndsOn: manager ? addDays(addMonths(joinedOn, 6), -1) : null,
      payMethod, payAccount: `${account}${int(1000, 9999)}`, phone: `01XXX-XXX${300 + i}`, email: `${name.toLowerCase().split(" ").slice(0, 2).join(".")}@radiant.example`, blood: pick(["A+", "B+", "O+", "AB+", "O-"]), pf: !manager && joinedOn < "2023", taxInvestment: gross > 60000 ? Math.round(gross * 1.5) : 0,
      dob: `${1976 + ((i * 7) % 25)}-${String(1 + ((i * 5) % 12)).padStart(2, "0")}-${String(1 + ((i * 11) % 28)).padStart(2, "0")}`, nid: `XXXX XXX ${600 + i * 3}`, tin: grade === "staff" ? `XXXXXXXX ${5000 + i * 17}` : "", address: site(s).address, emergencyName: pick(["Brother", "Sister", "Spouse", "Father", "Mother"]), emergencyPhone: `01XXX-XXX${500 + i}`,
      skills: SKILLS[department] ?? [], languages: grade === "staff" ? ["Bangla", "English"] : ["Bangla"], interests: [pick(["Cricket", "Cooking", "Gardening", "Music"]), pick(["Travel", "Reading", "Football", "Photography"])], bio: `${title} in ${department}.`,
    };
  });
  const isHead = (id: string) => [...heads.values()].includes(id);
  await db.insert(t.employees).values(people.filter((p) => isHead(p.id)));
  await db.insert(t.employees).values(people.filter((p) => !isHead(p.id)));
  // These logins have no password yet, the same as when HR adds a person.
  await db.insert(t.users).values(people.map((p) => ({ email: p.email, employeeId: p.id, roleId: isHead(p.id) ? "manager" : "employee" })));
  await db.insert(t.employeeEvents).values([...people.map((p) => ({ employeeId: p.id, date: p.joinedOn, type: "joined", title: `Joined as ${p.title}`, byId: hr })), ...people.filter((p) => p.joinedOn < "2022").map((p) => ({ employeeId: p.id, date: `${year}-07-01`, type: "increment", title: "Yearly increment", detail: "7% increase", byId: hr }))]);
  const who = (name: string) => need(people.find((p) => p.name === name), name);
  const anyone = (key: string) => (key.startsWith("RG-") ? old(key).id : who(key).id);

  /* ---------- time off, shifts and attendance ---------- */
  const types = await db.select().from(t.leaveTypes);
  const type = (key: string) => need(types.find((x) => x.key === key), `Leave type ${key}`).id;
  const holidays = new Set((await db.select().from(t.holidays)).map((h) => h.date));
  const siteOf = new Map(siteRows.map((s) => [s.id, s]));
  const works = (p: (typeof people)[number], d: string) => !holidays.has(d) && !siteOf.get(p.siteId)!.weekend.includes(weekday(d));
  const nextWork = (p: (typeof people)[number], d: string) => { while (!works(p, d)) d = addDays(d, 1); return d; };
  const leave: (typeof t.leaveRequests.$inferInsert)[] = [];
  const book = (p: (typeof people)[number], key: string, start: string, days: number, reason: string, pending = false) => {
    const from = nextWork(p, start);
    let to = from;
    for (let n = 1; n < days; n++) to = nextWork(p, addDays(to, 1));
    if (from < p.joinedOn || leave.some((l) => l.employeeId === p.id && l.from <= to && l.to >= from)) return;
    leave.push({ employeeId: p.id, typeId: type(key), from, to, days, reason, createdAt: past(addDays(from, -5), "10:00"), ...(pending ? { status: "pending" as const } : { status: "approved" as const, decidedById: p.managerId, decidedAt: past(addDays(from, -3), "11:00") }) });
  };
  for (const [name, key, start, days, reason] of [["Nabila Tasnim", "casual", 4, 2, "Family programme"], ["Biplob Barua", "earned", 8, 4, "Visiting my home in Rangamati"], ["Selina Khatun", "casual", 2, 1, "Child's school admission"], ["Farhana Yasmin", "earned", 12, 3, "Trip with family"], ["Priya Saha", "casual", 5, 1, "Personal work"], ["Fahim Shahriar", "sick", 1, 1, "Dental appointment"]] as const) book(who(name), key, ahead(start), days, reason, true);
  const history = lastMonths(6);
  const begin = monthStart(history[0]);
  for (const p of people) if (p.status === "active") for (let n = 0; n < int(1, 3); n++) { const key = pick(["casual", "sick", "earned"]); book(p, key, addDays(begin, int(0, 165)), key === "earned" ? int(2, 4) : int(1, 2), pick(["Personal work", "Family programme", "Not feeling well", "Home visit", "Doctor's visit"])); }
  const booked = leave.filter((l) => l.to < now || l.status === "pending");
  await db.insert(t.leaveRequests).values(booked);
  const onLeave = (id: string, d: string) => booked.some((l) => l.status === "approved" && l.employeeId === id && l.from <= d && l.to >= d);

  const shifts = await db.select().from(t.shifts);
  const shiftOf = (p: (typeof people)[number]) => need(shifts.find((s) => s.code === (siteOf.get(p.siteId)!.startTime === "06:00" ? "M" : "G")), "Shift");
  const workers = people.filter((p) => p.grade === "worker");
  const firstRota = addDays(weekStart(now), -14);
  await db.insert(t.rotaEntries).values(workers.flatMap((p) => eachDay(firstRota, addDays(firstRota, 34)).filter((d) => d >= p.joinedOn).map((date) => ({ employeeId: p.id, date, siteId: p.siteId, shiftId: works(p, date) ? shiftOf(p).id : null, published: date < addDays(firstRota, 28) }))));

  const days: (typeof t.attendanceDays.$inferInsert)[] = [];
  const events: (typeof t.attendanceEvents.$inferInsert)[] = [];
  for (const p of people) {
    const s = siteOf.get(p.siteId)!;
    for (const date of eachDay(p.joinedOn > begin ? p.joinedOn : begin, now)) {
      if (!works(p, date) || onLeave(p.id, date)) continue;
      const hours = p.grade === "worker" && date >= firstRota ? { start: shiftOf(p).start, end: shiftOf(p).end } : { start: s.startTime, end: s.endTime };
      const roll = rnd();
      if (roll < 0.015) { if (date < now) days.push({ employeeId: p.id, date, status: "absent" }); continue; }
      const lateMin = roll < 0.06 ? int(18, 50) : 0;
      const inAt = new Date(instant(date, hours.start).getTime() + (lateMin || int(-14, 8)) * 60_000);
      if (inAt > new Date()) continue;
      const outAt = new Date(instant(date, hours.end).getTime() + int(-4, 25) * 60_000);
      const open = outAt > new Date();
      days.push({ employeeId: p.id, date, inAt, outAt: open ? null : outAt, method: s.isFactory ? "fingerprint" : s.name === "Distribution depot" ? "mobile" : "face", status: lateMin ? "late" : "present", lateMin, workedMin: open ? 0 : Math.round((outAt.getTime() - inAt.getTime()) / 60_000), onSite: true, lateReviewed: lateMin && date < ago(4) ? pick(["excused", "confirmed"] as const) : null });
      if (date >= ago(7)) { events.push({ employeeId: p.id, at: inAt, type: "Clocked in", detail: lateMin ? `${lateMin} min late` : "" }); if (!open) events.push({ employeeId: p.id, at: outAt, type: "Clocked out" }); }
    }
  }
  await chunked(days, (part) => db.insert(t.attendanceDays).values(part));
  await db.insert(t.attendanceEvents).values(events);
  const overtime: (typeof t.overtimeRequests.$inferInsert)[] = [];
  for (const p of workers) for (const m of history) {
    const mine = days.filter((d) => d.employeeId === p.id && d.date.startsWith(m) && d.status !== "absent" && d.date < ago(4)).map((d) => d.date);
    for (const date of new Set(Array.from({ length: Math.min(mine.length, int(2, 7)) }, () => pick(mine)))) overtime.push({ employeeId: p.id, date, hours: pick([1, 2, 2]), reason: pick(["Urgent order", "Line ran late", "Covering a shift", "Loading for dispatch"]), status: "approved", decidedById: p.managerId, decidedAt: instant(date, "20:00") });
  }
  const waiting = (name: string, hours: number, reason: string) => ({ employeeId: who(name).id, date: need(days.filter((d) => d.employeeId === who(name).id && d.status !== "absent" && d.date < now).at(-1), "Work day").date, hours, reason, status: "pending" as const });
  await db.insert(t.overtimeRequests).values([...overtime, waiting("Ruhul Amin", 2, "Urgent hessian order"), waiting("Masud Rana", 3, "Carton print ran late")]);
  await db.insert(t.corrections).values([{ employeeId: who("Biplob Barua").id, date: nextWork(who("Biplob Barua"), ago(8)), inTime: "09:00", reason: "I was at the port gate before office", status: "pending" }]);

  /* ---------- factory floors and licences ---------- */
  const floors: [string, string, number, string[]][] = [[MILL, "Spinning floor", 2, ["Mokbul Hossain", "Hasina Begum"]], [MILL, "Weaving floor", 2, ["Ruhul Amin", "Selina Khatun"]], [PRESS, "Offset printing", 2, ["Masud Rana", "Liton Das"]], [PRESS, "Folding and binding", 1, ["Kohinoor Begum"]]];
  for (const [s, name, count, names] of floors) {
    const [area] = await db.insert(t.areas).values({ siteId: site(s).id, name, need: count, certKeys: ["health"] }).returning();
    await db.insert(t.placements).values(names.map((n) => ({ areaId: area.id, employeeId: who(n).id })));
    await db.insert(t.employeeCerts).values(names.map((n) => ({ employeeId: who(n).id, certKey: "health", expiresOn: ahead(n === "Liton Das" ? 12 : int(70, 320)) })));
  }
  await db.insert(t.licences).values([{ name: "Factory licence", siteId: site(MILL).id, expiresOn: ahead(142) }, { name: "Fire licence", siteId: site(MILL).id, expiresOn: ahead(33), note: "Book the inspection first" }, { name: "Fire licence", siteId: site(PRESS).id, expiresOn: ahead(210) }, { name: "Laboratory licence", siteId: site(LAB).id, expiresOn: ahead(96) }, { name: "Trade licence, Chattogram", siteId: site(PORT).id, expiresOn: ahead(183) }, { name: "Trade licence, Kurmitola", siteId: site(AIR).id, expiresOn: ahead(183) }]);

  /* ---------- pay ---------- */
  const newCompanies = [...heads.keys()].map(co);
  await db.insert(t.payrollSchedules).values(newCompanies.map((c) => ({ companyId: c.id, payDay: 5, cutoffDay: 28, remindDays: 3 }))).onConflictDoNothing();
  const benefits = await db.select().from(t.benefits);
  const [health, life] = ["Group health cover", "Life cover"].map((n) => benefits.find((b) => b.name === n)?.id);
  const covers = people.filter((p) => p.status === "active").flatMap((p) => { const startOn = p.joinedOn > `${year}-01-01` ? p.joinedOn : `${year}-01-01`; return [...(health && p.grade === "staff" ? [{ benefitId: health, employeeId: p.id, startOn }] : []), ...(life && p.pf ? [{ benefitId: life, employeeId: p.id, startOn }] : [])]; });
  if (covers.length) await db.insert(t.benefitEnrolments).values(covers);
  const paidMonths = history.filter((m) => m < month);
  const claim = (name: string, category: string, amount: number, date: string, note: string, approved: boolean) => ({ employeeId: who(name).id, category, amount, date, note, ...(approved ? { status: "approved" as const, decidedById: finance, decidedAt: instant(addDays(date, 1), "12:00") } : {}) });
  await db.insert(t.expenses).values([
    ...paidMonths.flatMap((m) => [claim("Biplob Barua", "Travel", int(2800, 5200), addDays(monthStart(m), 18), "Port visits", true), claim("Fahim Shahriar", "Client meeting", int(2500, 6000), addDays(monthStart(m), 20), "Partner meetings", true), claim("Arafat Hossain", "Transport", int(1200, 2600), addDays(monthStart(m), 16), "Visits to client sites", true)]),
    claim("Biplob Barua", "Travel", 4100, ago(6), "Two trips to the port", false), claim("Samira Chowdhury", "Mobile and internet", 1200, ago(5), "Monthly bill", false), claim("Anwar Parvez", "Travel", 6400, ago(9), "Khulna to Dhaka, group meeting", false), claim("Shafin Ahmed", "Training", 7500, ago(4), "One-day PCR workshop", false),
  ]);
  // The amounts come from the app's own payroll code. The rows are saved here, because the app would also notify people and start automations.
  const run = async (companyId: string, m: string, paid: boolean) => {
    const payOn = payOnFor(m, 5);
    const made = paid ? instant(addDays(payOn, -3), "10:00") : new Date();
    const slips = await calculate(companyId, m, "salary");
    const totals = totalsOf(slips);
    const [r] = await db.insert(t.payrollRuns).values({ companyId, month: m, kind: "salary", status: paid ? "paid" : "draft", payOn, totals, createdById: finance, createdAt: made, paidAt: paid ? instant(payOn, "11:00") : null }).returning();
    await db.insert(t.payslips).values(slips.map((s) => ({ ...s, runId: r.id, sentAt: paid ? instant(payOn, "11:00") : null })));
    const steps: [string, string, Date][] = paid ? [["Created", finance, made], ["Checked", finance, instant(addDays(payOn, -2), "11:00")], ["Approved", hr, instant(addDays(payOn, -1), "15:00")], ["Paid", finance, instant(payOn, "11:00")]] : [["Created", finance, made]];
    await db.insert(t.payrollHistory).values(steps.map(([action, byId, at]) => ({ runId: r.id, version: 1, action, totals, byId, at })));
    if (paid) await db.update(t.expenses).set({ paidRunId: r.id }).where(sql`status = 'approved' and paid_run_id is null and date <= ${monthEnd(m)} and employee_id in (select id from employees where company_id = ${companyId})`);
  };
  for (const m of paidMonths) for (const c of newCompanies) await run(c.id, m, true);
  if (Number(now.slice(8)) > 15) for (const c of ["Jute Mills", "Shamutshuk"]) await run(co(c).id, month, false);

  const lastBill = Math.max(0, ...(await db.select({ n: t.invoices.number }).from(t.invoices)).filter((x) => x.n.startsWith(`INV-${year}-`)).map((x) => Number(x.n.split("-")[2]) || 0));
  await db.insert(t.invoices).values(BILLS.map(([c, client, since, status, items], i) => ({ number: `INV-${year}-${String(lastBill + i + 1).padStart(4, "0")}`, companyId: co(c).id, client, clientEmail: "accounts@client.example", clientAddress: "Dhaka", issueOn: ago(since), dueOn: addDays(ago(since), 30), items: items.map(([description, qty, rate]) => ({ description, qty, rate })), vatRate: 15, total: Math.round(items.reduce((a, [, q, r]) => a + q * r, 0) * 1.15), status, paidOn: status === "paid" ? addDays(ago(since), 21) : null })));

  /* ---------- hiring and planning ---------- */
  const about = (title: string, c: string, s: string, grade: Grade) => `${c} is looking for a ${title} at ${s}.\n\nWhat you will do\n- Do the daily work of a ${title} with care\n- Work closely with your team and your manager\n- Keep your work area safe and tidy\n\nWhat we offer\n- ${grade === "worker" ? "Overtime at twice the basic rate" : "Health cover for you and your family"}\n- Two festival bonuses a year`;
  const jobs = await db.insert(t.jobs).values(JOBS.map(([c, title, d, s, manager, grade, seats, salaryMin, salaryMax, minExp], i) => ({ slug: `${title} ${c}`.toLowerCase().replace(/\W+/g, "-"), title, companyId: co(c).id, departmentId: dept(d), siteId: site(s).id, managerId: anyone(manager), grade, seniority: minExp < 2 ? ("junior" as const) : ("mid" as const), seats, skills: SKILLS[d], minExp, salaryMin, salaryMax, description: about(title, co(c).name, s, grade), status: "open" as const, channels: ["Careers page", grade === "worker" ? "Facebook" : "LinkedIn"], openedOn: ago(12 + i), closesOn: ahead(20 + i * 2) }))).returning();
  const stages = await db.select().from(t.hiringStages);
  for (const [i, [name, gender, location]] of APPLICANTS.entries()) {
    const job = jobs[Math.floor(i / 2)];
    const stageKey = i % 2 ? "applied" : (["shortlist", "interview", "shortlist"] as const)[(i / 2) % 3];
    need(stages.find((s) => s.key === stageKey), `Hiring stage ${stageKey}`);
    const skills = i % 2 ? job.skills.slice(0, 1) : job.skills;
    const experience = Math.max(0, job.minExp + (i % 2 ? -1 : 2));
    const note = `${experience ? `${experience} years` : "No"} experience in similar work.`;
    const applied = instant(ago(int(6, 11)), "12:00");
    const moved = instant(ago(int(2, 5)), "12:00");
    const c = { jobId: job.id, stageKey, name, gender, location, experience, expectedSalary: Math.round((job.salaryMin + (job.salaryMax - job.salaryMin) * rnd()) / 500) * 500, skills, source: pick(["Careers page", "LinkedIn", "Bdjobs", "Referral"]), email: `${name.toLowerCase().split(" ").slice(0, 2).join(".")}@mail.example`, phone: `01XXX-XXX${700 + i}`, cvText: `${note} Skills: ${skills.join(", ")}.`, ownerId: hrOfficer, createdAt: applied, movedAt: stageKey === "applied" ? applied : moved };
    const [row] = await db.insert(t.candidates).values(c).returning();
    const s = screenByRules(job, row);
    await db.update(t.candidates).set({ score: s.score, scoreNotes: s.notes }).where(sql`id = ${row.id}`);
    await db.insert(t.candidateEvents).values([{ candidateId: row.id, type: "Applied", body: `From ${c.source}`, toStage: "applied", at: applied }, { candidateId: row.id, type: "Screened", body: `Match score ${s.score}. ${s.notes.join(". ")}`, at: applied }, ...(stageKey === "applied" ? [] : [{ candidateId: row.id, type: "Moved", body: `Moved to ${stageKey}`, fromStage: "applied", toStage: stageKey, byId: hrOfficer, at: moved }])]);
    if (stageKey === "interview") { let d = ahead(3 + (i % 5)); while ([5, 6].includes(weekday(d)) || holidays.has(d)) d = addDays(d, 1); await db.insert(t.interviews).values({ candidateId: row.id, startsAt: instant(d, "11:00"), interviewerIds: [job.managerId!] }); }
  }
  const planned = new Set((await db.select({ c: t.workforcePlan.companyId }).from(t.workforcePlan)).map((x) => x.c));
  const plans = [...JOBS.map(([c, title, d, , , , seats, , salary]) => ({ c, title, d, seats, salary })), { c: "Nutraceuticals", title: "Brand Manager", d: "Marketing", seats: 1, salary: 110000 }].filter((p) => !planned.has(co(p.c).id));
  const headcount = (companyId: string, departmentId: string, title: string) => [...oldPeople.filter((e) => e.status !== "exited"), ...people].filter((e) => e.companyId === companyId && e.departmentId === departmentId && e.title === title).length;
  if (plans.length) await db.insert(t.workforcePlan).values(plans.map((p, i) => ({ companyId: co(p.c).id, departmentId: dept(p.d), title: p.title, planned: p.seats + headcount(co(p.c).id, dept(p.d), p.title), salary: p.salary, neededBy: ahead(30 + i * 5) })));
  const budgets = freshDepts.flatMap((name) => { const gross = people.filter((p) => p.departmentId === dept(name)).reduce((a, p) => a + p.gross, 0); return [year, year + 1].map((y) => ({ departmentId: dept(name), year: y, amount: Math.round((gross * 13.6 * (0.96 + rnd() * 0.16)) / 10000) * 10000 })); });
  if (budgets.length) await db.insert(t.costBudgets).values(budgets).onConflictDoNothing();

  /* ---------- goals, tasks, courses, mood and laptops ---------- */
  for (const [c, title, metric, unit, startValue, current, target, status] of GOALS) {
    const head = need(people.find((p) => p.id === heads.get(c)), `Head of ${c}`);
    const [g] = await db.insert(t.goals).values({ title, description: co(c).name, level: "department", ownerId: head.id, departmentId: head.departmentId, metric, unit, startValue, current, target, status, year, dueOn: ahead(80) }).returning();
    await db.insert(t.goalUpdates).values([{ goalId: g.id, value: Math.round((startValue + current) / 2), note: "Mid-term check", byId: head.id, at: instant(ago(45), "11:00") }, { goalId: g.id, value: current, note: status === "at_risk" ? "We are behind the plan" : "Going well", byId: head.id, at: instant(ago(6), "11:00") }]);
  }
  await db.insert(t.tasks).values(TASKS.map(([name, title, due, status]) => { const p = who(name); return { title, assigneeId: p.id, createdById: p.managerId, dueOn: ahead(due), status, blocker: status === "blocked" ? "Waiting for the customs assessment" : "", priority: pick(["medium", "medium", "high"] as const), estimateHours: int(2, 8), createdAt: instant(ago(12), "10:00"), completedAt: status === "done" ? instant(ahead(due - 1), "16:00") : null }; }));
  const [courses, lessons] = [await db.select().from(t.courses), await db.select().from(t.lessons)];
  const enrolments = courses.filter((c) => c.required && c.published).flatMap((c) => {
    const ls = lessons.filter((l) => l.courseId === c.id).sort((a, b) => a.sort - b.sort);
    return people.map((p) => {
      const isNew = p.status === "probation";
      const part = rnd() < (isNew ? 0.3 : 0.75) ? ls.length : int(0, Math.max(0, ls.length - 1));
      const full = ls.length > 0 && part === ls.length;
      const made = isNew ? p.joinedOn : ago(int(40, 120));
      return { courseId: c.id, employeeId: p.id, assignedById: hr, dueOn: ahead(int(4, 28)), doneLessonIds: ls.slice(0, part).map((l) => l.id), progress: ls.length ? Math.round((part / ls.length) * 100) : 0, score: full && ls.some((l) => l.kind === "quiz") ? 100 : null, lastActiveAt: part ? instant(ago(int(1, 15)), "12:00") : null, completedAt: full ? instant(ago(int(1, 15)), "12:00") : null, createdAt: past(made, "10:00") };
    });
  });
  if (enrolments.length) await db.insert(t.enrolments).values(enrolments);
  const moods = people.flatMap((p) => eachDay(p.joinedOn > ago(60) ? p.joinedOn : ago(60), ago(1)).filter(() => rnd() < 0.25).map((date) => { const mood = Math.min(5, Math.max(1, Math.round(3.6 + (rnd() - 0.5) * 2.4))); return { employeeId: p.id, date, mood, productivity: Math.min(5, Math.max(1, mood + int(-1, 1))) }; }));
  await chunked(moods, (part) => db.insert(t.moods).values(part));
  const laptops = await db.insert(t.devices).values([...heads.values()].map((employeeId, i) => ({ tag: `RG-LT-${101 + i}`, name: pick(["ThinkPad E14", "HP ProBook 440", "Dell Latitude 5440"]), kind: "Laptop", serial: `SNDEMO${101 + i}`, os: "Windows 11", status: "assigned" as const, employeeId, since: ago(300 + i * 20), purchasedOn: ago(305 + i * 20), warrantyUntil: ahead(790 - i * 20), value: pick([86000, 98000, 112000]), diskEncrypted: i !== 3, screenLock: true, osUpdated: i !== 5, lastSeenAt: instant(ago(1), "17:30") }))).returning();
  await db.insert(t.deviceEvents).values(laptops.map((d) => ({ deviceId: d.id, action: "Assigned", detail: `To ${people.find((p) => p.id === d.employeeId)!.name}`, byId: it, at: instant(d.since!, "11:00") })));
  await db.insert(t.announcements).values([{ title: "All group companies are now in one place", body: "Every company, with its departments and sites, is on the Companies page. Tell HR if something about your team is wrong.", byId: hr, createdAt: past(now, "09:30") }, { title: "Khulna mill open day", body: "Families are welcome at the Khulna jute mill on the first Friday of next month, from 10 AM.", byId: who("Anwar Parvez").id, createdAt: instant(ago(4), "12:00") }]);

  console.log(`Added ${people.length} people, ${freshDepts.length} departments, ${freshSites.length} sites, ${days.length} attendance days, ${paidMonths.length * newCompanies.length} paid payrolls, ${jobs.length} jobs and ${APPLICANTS.length} candidates.`);
}

const connection = async () => (await pool.query("select pg_backend_pid() pid, pg_current_xact_id()::text xact")).rows[0] as { pid: number; xact: string };
await pool.query("begin");
try {
  const before = await connection();
  await add();
  const after = await connection();
  if (before.pid !== after.pid || before.xact !== after.xact) throw new Error("The transaction was interrupted.");
  await pool.query("commit");
} catch (e) {
  await pool.query("rollback");
  console.error("Nothing was saved.", e);
  process.exitCode = 1;
} finally {
  await pool.end();
}

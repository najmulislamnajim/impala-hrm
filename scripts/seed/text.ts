/** Longer texts for the demo: letters, policies, courses and knowledge. */
const head = "{{company}}\n{{company_address}}\n\n{{today}}\n\n";
export const LETTERS: [string, string, string][] = [
  ["Appointment letter", "Hiring", `${head}Dear {{name}},\n\nWe are pleased to appoint you as {{title}} in the {{department}} department at {{site}}, starting {{joining_date}}.\n\n1. Your gross salary is {{salary}} a month. Basic pay is {{basic}}.\n2. Your probation ends on {{probation_end}}. We confirm your job in writing after a review.\n3. You receive leave, festival bonuses, provident fund and gratuity under company policy and the Bangladesh Labour Act 2006.\n4. Either side can end this contract with the notice the law requires.\n5. Please keep company information private during and after your employment.\n\nYour manager is {{manager}}.\n\nWelcome to the team.`],
  ["Confirmation letter", "Employment", `${head}Dear {{name}},\n\nYou have completed your probation. We are happy to confirm you as {{title}} in {{department}}.\n\nYour other terms stay the same. Thank you for your work so far.`],
  ["Transfer letter", "Employment", `${head}Dear {{name}},\n\nYou are transferred from {{from_company}} to {{to_company}}, effective {{transfer_date}}.\n\nYour service continues without a break. Your leave balance, provident fund and gratuity move with you. Your gross salary is {{salary}} a month.\n\nPlease sign to confirm that you accept this transfer.`],
  ["Increment letter", "Pay", `${head}Dear {{name}},\n\nThank you for your work this year. Your gross salary is now {{salary}} a month.\n\nYour job title is {{title}}. All other terms stay the same.`],
  ["Device handover form", "IT", `${head}Received by: {{name}}, {{employee_id}}\nDepartment: {{department}}\n\nI received company equipment in good condition. I will use it for work, keep it safe and return it when I leave.`],
  ["Non-disclosure agreement", "Legal", `${head}This agreement is between {{company}} and {{name}}.\n\n1. Private information means formulas, batch records, prices, customer lists and employee data.\n2. {{name}} will not share it outside the company, during or after employment.\n3. {{name}} will return every copy when asked.\n4. This does not stop anyone from reporting a crime or a safety risk.`],
  ["Release letter", "Exit", `${head}To whom it may concern,\n\n{{name}} ({{employee_id}}) worked with us as {{title}} in {{department}} from {{joining_date}}.\n\nAll dues are settled and company property is returned. We wish them well.`],
];

export const POLICIES: [string, string, string, "published" | "review" | "draft"][] = [
  ["Leave policy", "Time off", "## Casual leave\nEveryone gets 10 paid days a year. Take up to 3 days at a time. Casual leave does not carry forward.\n\n## Sick leave\nEveryone gets 14 paid days a year. Bring a doctor's note for more than 2 days in a row.\n\n## Earned leave\nYou can take earned leave after one year of service. Office staff earn 20 days a year and plant staff earn 24. Up to 40 days carry forward.\n\n## Maternity leave\nMothers get 120 paid days, 60 before and 60 after the birth, after six months of service.\n\n## How to ask\nOpen Time off and choose the dates. Your manager gets a message right away. Ask at least 3 days ahead for casual leave and 2 weeks ahead for earned leave.", "published"],
  ["Attendance and overtime", "Time", "## Clocking in\nClock in when your shift starts. You have 15 minutes of grace. After that you are marked late.\n\n## Missed a punch\nSend a correction with the real time. Your manager approves it.\n\n## Overtime\nOvertime is for plant and depot workers. It is paid at twice the basic hourly rate. The limit is 2 hours a day, and your supervisor approves it first.\n\n## Attendance bonus\nWorkers with no absence and no more than two late days get 500 taka that month.", "published"],
  ["Code of conduct", "Conduct", "## Respect\nWe treat everyone with respect. Harassment, bullying and discrimination are never accepted.\n\n## Safety\nFollow GMP and safety rules at all times. Stop work if something is not safe.\n\n## Honesty\nDo not take gifts worth more than 1,000 taka. Tell HR about any conflict of interest.\n\n## Speaking up\nYou can report a concern in Trustline. You choose if you give your name. Nobody may punish a person who reports in good faith.", "published"],
  ["Harassment prevention", "Conduct", "## What it covers\nThis covers words, touch, messages and pictures that make someone feel unsafe or ashamed.\n\n## What to do\nTell your manager, HR or the committee, or use Trustline. Every report is read within one working day.\n\n## The committee\nThe committee has at least five members and most are women. It gives its findings within 30 working days.", "published"],
  ["Expense policy", "Money", "## What we pay for\nWe pay for travel, client meetings, fuel, toll and mobile bills that you need for work.\n\n## Receipts\nAdd a photo of the receipt. For more than 2,000 taka we need a VAT (Mushak) receipt.\n\n## When you are paid\nApproved claims are paid with your next salary. Send each claim within 30 days.", "published"],
  ["Working from home", "Time", "## Who can use it\nOffice staff can work from home up to 2 days a week if their manager agrees.\n\n## What we expect\nBe online from 10 AM to 4 PM. Clock in from the web. Keep company data on your work laptop only.", "review"],
  ["Shift policy 2027", "Time", "## Shifts\nMorning runs from 6 AM to 2 PM, evening from 2 PM to 10 PM and night from 10 PM to 6 AM.\n\n## Rota\nThe rota is published at least 7 days before it starts. You can swap a shift if your supervisor agrees.\n\n## Rest\nEveryone gets one full day off each week and at least 11 hours between shifts.", "draft"],
];

type L = { title: string; body?: string; video?: string; quiz?: { q: string; options: string[]; answer: number }[] };
export type C = { title: string; about: string; category: string; minutes: number; language: string; required: boolean; renew?: number; color: string; lessons: L[] };
const quiz = (...q: [string, string[], number][]): L => ({ title: "Check what you learned", quiz: q.map(([q, options, answer]) => ({ q, options, answer })) });
export const COURSES: C[] = [
  { title: "Fire safety and evacuation", about: "What to do in the first two minutes of a fire.", category: "Safety", minutes: 25, language: "Bangla, English", required: true, renew: 12, color: "pink", lessons: [
    { title: "When the alarm rings", body: "Stop your machine and leave right away. Do not go back for your bag or phone.\n\nUse the stairs, never the lift. Keep one hand on the rail and walk in a line. If there is smoke, stay low." },
    { title: "Using an extinguisher", body: "Remember four steps: pull the pin, aim at the base of the fire, squeeze the handle and sweep from side to side.\n\nOnly use it on a small fire, and only when your way out is behind you." },
    { title: "The assembly point", body: "Go to the green sign outside your building. Stand with your team so your supervisor can count everyone. Do not go back inside until the fire officer says so." },
    quiz(["The alarm rings. What do you do first?", ["Finish the batch", "Stop the machine and leave", "Call a friend"], 1], ["Where do you aim an extinguisher?", ["At the flames", "At the base of the fire", "At the ceiling"], 1])] },
  { title: "Preventing harassment at work", about: "Know the signs, know the rules and know how to help.", category: "Compliance", minutes: 30, language: "Bangla, English", required: true, renew: 12, color: "lavender", lessons: [
    { title: "What harassment looks like", body: "It can be a comment, a message, a look or a touch. What matters is how it affects the other person, not what someone meant.\n\nOne serious act is enough. It does not have to happen twice." },
    { title: "How to help", body: "If you see something, check on the person first. Offer to go with them to HR.\n\nYou can also write a report in Trustline without your name. The committee reads it within one working day." },
    quiz(["Does it have to happen more than once?", ["Yes", "No"], 1], ["Can you report without giving your name?", ["Yes, in Trustline", "No"], 0])] },
  { title: "GMP basics for production", about: "The habits that keep every batch safe.", category: "GMP", minutes: 35, language: "Bangla, English", required: false, renew: 12, color: "mint", lessons: [
    { title: "Write it when you do it", body: "Fill in the batch record at the moment you do the step. Never write from memory later.\n\nIf you make a mistake, draw one line through it, write the right value, then sign and date it." },
    { title: "Line clearance", body: "Before a new batch, take away every item from the last one: labels, cartons, tablets and papers. A second person checks and signs." },
    quiz(["You wrote a wrong number. What now?", ["Use correction fluid", "Draw one line, correct it, sign and date", "Tear out the page"], 1], ["Who checks line clearance?", ["The same person", "A second person"], 1])] },
  { title: "Gowning and hygiene", about: "How to dress for a clean area, step by step.", category: "GMP", minutes: 20, language: "Bangla", required: false, renew: 12, color: "sky", lessons: [
    { title: "Before you enter", body: "Take off your watch, rings and make-up. Wash your hands for 20 seconds. Put on the hair cover first, then the mask, gown, shoe covers and gloves." },
    quiz(["What goes on first?", ["Gloves", "Hair cover", "Shoe covers"], 1])] },
  { title: "Reading your payslip", about: "See what each line on your payslip means.", category: "Money", minutes: 10, language: "Bangla, English", required: false, color: "yellow", lessons: [
    { title: "What you earn", body: "Your gross salary has four parts: basic pay, house rent, medical and transport. Basic is half of the total. Overtime and bonuses come on top." },
    { title: "What is taken off", body: "You may see provident fund, income tax, a loan payment or absent days. The company adds the same amount to your provident fund that you do." }] },
  { title: "Blister machine basics", about: "Set up, run and clean a blister packing machine.", category: "Skills", minutes: 45, language: "Bangla", required: false, color: "peach", lessons: [
    { title: "Parts of the machine", body: "The film heats up, the forming plate makes the pockets and the feeder drops the tablets in. Then the foil seals on top and the punch cuts each strip." },
    { title: "Common problems", body: "Weak seal: check the sealing temperature first.\nEmpty pockets: check the feeder and the brush.\nWrinkled foil: check the tension." },
    quiz(["The seal is weak. What do you check first?", ["The temperature", "The punch", "The cartons"], 0])] },
  { title: "First-time supervisor", about: "Move from doing the work to leading the people who do it.", category: "Leadership", minutes: 60, language: "English", required: false, color: "lavender", lessons: [
    { title: "Your first month", body: "Talk to each person alone for 20 minutes. Ask what helps them, what slows them down and what they would change. Write it down and act on one thing quickly." },
    { title: "Giving feedback", body: "Say what you saw, what it caused and what you want next time. Do it soon and in private. Praise in public." },
    { title: "Sharing out work", body: "Say what a good result looks like, when you need it and how much the person can decide alone. Then check in halfway, not every hour." },
    quiz(["Where do you give difficult feedback?", ["In front of the team", "In private"], 1])] },
  { title: "Business email in English", about: "Short, clear and polite emails that get an answer.", category: "Skills", minutes: 40, language: "English", required: false, color: "sky", lessons: [
    { title: "Start with the point", body: "Put your request in the first two lines. Say what you need and by when. Put the background after that." },
    { title: "Useful sentences", body: "Could you send the report by Tuesday?\nThank you for the quick reply.\nI have attached the file you asked for.\nPlease let me know if anything is missing." }] },
];

export const KNOWLEDGE: [string, "faq" | "handbook" | "policy", string][] = [
  ["When is salary paid?", "faq", "Salary is paid by the 5th of the next month. It goes to your bank, bKash or Nagad account. Your payslip opens in Payslips on the same day."],
  ["How do I fix a missed punch?", "faq", "Open Attendance, choose Requests and send a correction with the right time. Your manager approves it."],
  ["How do festival bonuses work?", "faq", "There are two festival bonuses a year, one for each Eid. Each one equals one month of basic pay after a year of service. If you have worked for less than a year, you get a share."],
  ["What is the provident fund?", "faq", "You put in 8% of your basic pay each month and the company adds the same. You can join once your job is confirmed."],
  ["How do I change my bank account?", "faq", "Open your profile, choose Edit and enter the new account. HR checks it before the next salary."],
  ["Who do I ask for a new laptop or phone?", "faq", "Create a task for IT, or ask the assistant to do it. Say what you need and why."],
  ["Your first week", "handbook", "On day one you get your ID card, laptop and accounts. In the first week you meet your manager, finish fire safety training and set your first goals. Your manager books check-ins at one, three and five months."],
  ["Office hours and sites", "handbook", "Head office in Mohakhali works Sunday to Thursday, 9 AM to 6 PM. Plants work Saturday to Thursday in shifts. The depot works Saturday to Thursday, 9 AM to 6 PM."],
];

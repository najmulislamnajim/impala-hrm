/** Word rules that file and tag a document from its name and text. Works without any AI service. */
const RULES: { folder: string; tag: string; words: RegExp }[] = [
  { folder: "Contracts", tag: "contract", words: /\b(contract|agreement|appointment|offer letter|nda|non-disclosure)\b/i },
  { folder: "Policies and handbook", tag: "policy", words: /\b(policy|policies|handbook|code of conduct|procedure|sop|guideline)\b/i },
  { folder: "Pay and tax", tag: "payroll", words: /\b(payroll|payslip|salary|tax|tin|bonus|provident|gratuity|bank)\b/i },
  { folder: "Certificates and training", tag: "training", words: /\b(certificate|training|gmp|course|qualification|licen[cs]e)\b/i },
  { folder: "Personal records", tag: "identity", words: /\b(nid|passport|birth|photo|nominee|cv|resume|curriculum)\b/i },
  { folder: "Health and safety", tag: "safety", words: /\b(safety|fire|medical|health|accident|risk assessment|evacuation)\b/i },
];
const EXTRA: [string, RegExp][] = [["leave", /\b(leave|holiday|absence|maternity)\b/i], ["shift", /\b(shift|roster|rota|overtime)\b/i], ["remote work", /\b(remote|work from home|wfh)\b/i], ["finance", /\b(invoice|expense|budget|finance)\b/i], ["harassment", /\bharassment\b/i]];

const space = (s: string) => s.replace(/[_\-.]+/g, " ");
export const autoTags = (s: string) => {
  const t = space(s);
  const year = t.match(/\b20[2-4]\d\b/)?.[0];
  return [...RULES.filter((r) => r.words.test(t)).map((r) => r.tag), ...EXTRA.filter(([, w]) => w.test(t)).map(([tag]) => tag), ...(year ? [year] : [])].slice(0, 6);
};
export const autoFolder = (s: string) => RULES.find((r) => r.words.test(space(s)))?.folder ?? "General";

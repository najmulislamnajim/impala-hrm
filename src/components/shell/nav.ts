import type { LucideIcon } from "lucide-react";
import { AppWindow, Award, BadgeCheck, BarChart3, Bot, Building2, CalendarDays, CalendarRange, ClipboardList, Clock, Factory, FileSignature, FileText, FolderOpen, GraduationCap, Handshake, HeartPulse, Home, Laptop, LineChart, MessagesSquare, Plug, Receipt, Scale, Settings, ShieldCheck, Sparkles, Star, Target, Timer, UserPlus, Users, Wallet, Workflow, Zap } from "lucide-react";
import type { Permission } from "@/lib/permissions";

/** Remembers a menu that is folded to icons. */
export const MENU_COOKIE = "impala_menu";

export type NavItem = { href: string; name: string; icon: LucideIcon; needs?: Permission[]; /** Can't be turned off in Admin. */ fixed?: boolean };
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "", items: [{ href: "/", name: "Home", icon: Home, fixed: true }, { href: "/assistant", name: "AI assistant", icon: Sparkles }] },
  { group: "HR", items: [
    { href: "/people", name: "People", icon: Users, fixed: true }, { href: "/companies", name: "Companies", icon: Building2, needs: ["companies.manage", "admin.settings", "people.manage", "reports.view"] }, { href: "/documents", name: "Documents", icon: FolderOpen }, { href: "/esign", name: "eSignatures", icon: FileSignature },
    { href: "/tasks", name: "Tasks", icon: ClipboardList }, { href: "/time-off", name: "Time off", icon: CalendarDays }, { href: "/one-on-ones", name: "1:1s", icon: MessagesSquare }, { href: "/automations", name: "Automations", icon: Zap, needs: ["automations.manage"] }, { href: "/reports", name: "Reports", icon: BarChart3, needs: ["reports.view"] },
  ] },
  { group: "Time", items: [{ href: "/attendance", name: "Attendance", icon: Clock }, { href: "/rotas", name: "Rota", icon: CalendarRange }, { href: "/timesheets", name: "Timesheets", icon: Timer }, { href: "/production", name: "Production areas", icon: Factory, needs: ["rota.manage", "compliance.manage"] }] },
  { group: "Growth", items: [{ href: "/performance", name: "Performance", icon: LineChart }, { href: "/goals", name: "Goals", icon: Target }, { href: "/kpis", name: "KPIs", icon: Award }, { href: "/reviews", name: "Reviews", icon: Star }, { href: "/surveys", name: "Surveys", icon: BadgeCheck }, { href: "/learning", name: "Learning", icon: GraduationCap }] },
  { group: "Hiring", items: [{ href: "/hiring", name: "Hiring", icon: UserPlus, needs: ["hiring.manage", "hiring.interview"] }, { href: "/onboarding", name: "Onboarding", icon: Workflow, needs: ["onboarding.manage"] }] },
  { group: "Money", items: [{ href: "/payroll", name: "Payroll", icon: Wallet, needs: ["payroll.manage", "payroll.approve"] }, { href: "/payslips", name: "Payslips", icon: FileText }, { href: "/expenses", name: "Expenses", icon: Receipt }, { href: "/invoices", name: "Invoices", icon: FileText, needs: ["invoices.manage"] }, { href: "/benefits", name: "Benefits", icon: Handshake }] },
  { group: "Care", items: [{ href: "/wellbeing", name: "Wellbeing", icon: HeartPulse }, { href: "/trustline", name: "Trustline", icon: ShieldCheck }, { href: "/services", name: "Service partners", icon: Bot }] },
  { group: "Tech", items: [{ href: "/devices", name: "Devices", icon: Laptop }, { href: "/apps", name: "Apps", icon: AppWindow }, { href: "/integrations", name: "Integrations", icon: Plug, needs: ["tech.manage"] }] },
  { group: "Company", items: [{ href: "/compliance", name: "Compliance", icon: Scale, needs: ["compliance.manage"] }, { href: "/admin", name: "Admin", icon: Settings, needs: ["admin.settings", "admin.roles", "admin.audit"], fixed: true }] },
];
export const visibleNav = (permissions: readonly string[], off: readonly string[]) =>
  NAV.map((g) => ({ ...g, items: g.items.filter((i) => (!i.needs || i.needs.some((p) => permissions.includes(p))) && (i.fixed || !off.includes(i.href))) })).filter((g) => g.items.length);

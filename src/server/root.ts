import { adminRouter } from "./modules/admin";
import { assistantRouter } from "./modules/assistant";
import { authRouter } from "./modules/auth";
import { learningRouter, servicesRouter, trustlineRouter, wellbeingRouter } from "./modules/care";
import { documentsRouter, esignRouter, policiesRouter } from "./modules/documents";
import { goalsRouter, kpisRouter, meetingsRouter, performanceRouter, reviewsRouter, surveysRouter } from "./modules/growth";
import { companiesRouter } from "./modules/companies";
import { careersRouter, hiringRouter } from "./modules/hiring";
import { benefitsRouter, expensesRouter, invoicesRouter, payrollRouter } from "./modules/money";
import { orgRouter } from "./modules/org";
import { peopleRouter } from "./modules/people";
import { reportsRouter } from "./modules/reports";
import { techRouter } from "./modules/tech";
import { attendanceRouter, complianceRouter, leaveRouter, productionRouter, rotaRouter } from "./modules/time";
import { automationsRouter, onboardingRouter, tasksRouter } from "./modules/work";
import { router, type Context } from "./trpc";

export const appRouter = router({
  auth: authRouter, org: orgRouter, people: peopleRouter, companies: companiesRouter, admin: adminRouter,
  documents: documentsRouter, policies: policiesRouter, esign: esignRouter, tasks: tasksRouter, onboarding: onboardingRouter, automations: automationsRouter,
  leave: leaveRouter, attendance: attendanceRouter, rota: rotaRouter, production: productionRouter, compliance: complianceRouter,
  meetings: meetingsRouter, goals: goalsRouter, kpis: kpisRouter, reviews: reviewsRouter, surveys: surveysRouter, performance: performanceRouter,
  wellbeing: wellbeingRouter, learning: learningRouter, hiring: hiringRouter, careers: careersRouter,
  payroll: payrollRouter, expenses: expensesRouter, benefits: benefitsRouter, invoices: invoicesRouter,
  trustline: trustlineRouter, services: servicesRouter, tech: techRouter, assistant: assistantRouter, reports: reportsRouter,
});
export type AppRouter = typeof appRouter;
export const createCaller = (ctx: Context) => appRouter.createCaller(ctx);
export type Caller = ReturnType<typeof createCaller>;

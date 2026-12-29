CREATE TABLE "company_departments" (
	"company_id" uuid NOT NULL,
	"department_id" uuid NOT NULL,
	CONSTRAINT "company_departments_company_id_department_id_pk" PRIMARY KEY("company_id","department_id")
);
--> statement-breakpoint
CREATE TABLE "company_sites" (
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	CONSTRAINT "company_sites_company_id_site_id_pk" PRIMARY KEY("company_id","site_id")
);
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "website" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "trade_licence" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "bin" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "closed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "company_departments" ADD CONSTRAINT "company_departments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_departments" ADD CONSTRAINT "company_departments_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_sites" ADD CONSTRAINT "company_sites_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_sites" ADD CONSTRAINT "company_sites_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "company_departments" ("company_id", "department_id") SELECT "company_id", "department_id" FROM "employees" UNION SELECT "company_id", "department_id" FROM "jobs" UNION SELECT "company_id", "department_id" FROM "workforce_plan" ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "company_sites" ("company_id", "site_id") SELECT "company_id", "site_id" FROM "employees" UNION SELECT "company_id", "site_id" FROM "jobs" ON CONFLICT DO NOTHING;

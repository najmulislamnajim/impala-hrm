# Impala HRMS

A people platform for a group of companies in Bangladesh: HR, time, growth, hiring, pay, care and IT in one place.

Built with Next.js, Postgres (Drizzle), tRPC with React Query, shadcn/ui and Tailwind CSS.

## Run it locally

You need Node.js 22 or newer (tested on 24) and PostgreSQL 14 or newer installed. The project starts its own small database cluster in `.local/pgdata` on port 5440, so your main Postgres service is left alone.

```bash
npm install
cp .env.example .env.local
npm run setup
npm run dev
```

Open http://localhost:3000.

`npm run setup` starts the database, creates the tables and fills in sample data. If the Postgres programs are not found, set `PG_BIN` to their folder.

To use another Postgres server, change `DATABASE_URL` in `.env.local` and run `npm run db:migrate`. The format is `postgresql://USER:PASSWORD@HOST:PORT/DATABASE`. Write special characters in the password as URL codes, for example `@` as `%40`.

> `npm run db:seed` **clears every Impala HRM table** before it adds the sample data. For a database on another machine it asks you to name the host: `SEED_HOST=db.example.com npm run db:seed`.
>
> The demo password in `.env.example` is public. Set your own `SEED_PASSWORD` before you seed a server that other people can reach.

## Demo accounts

All of them share the password in `SEED_PASSWORD` (see `.env.example`). It is also the Trustline committee passphrase.

| Email | Role |
|---|---|
| `nusrat.jahan@radiant.example` | HR admin |
| `mahbub.alam@radiant.example` | Director |
| `farzana.akter@radiant.example` | HR officer |
| `tasnim.rahman@radiant.example` | Finance |
| `arif.hossain@radiant.example` | IT admin |
| `rafiqul.islam@radiant.example` | Manager |
| `sumi.akter@radiant.example` | Employee |

Codes for following the sample Trustline cases are written to `.local/demo-trustline-codes.txt`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build and server |
| `npm test` | Creates a separate test database, fills it and runs every test |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run db:start`, `npm run db:stop` | The project's own database |
| `npm run db:generate` | New migration after a schema change |

## Modules

| Group | Pages |
|---|---|
| HR | People, Companies, Documents, eSignatures, Tasks, Time off, 1:1s, Automations, Reports |
| Time | Attendance, Rota, Timesheets, Production areas |
| Growth | Performance, Goals, KPIs, Reviews, Surveys, Learning |
| Hiring | Hiring with a public careers page, Onboarding |
| Money | Payroll, Payslips, Expenses and loans, Invoices, Benefits |
| Care | Wellbeing, Trustline, Service partners |
| Tech | Devices, Apps, Integrations |
| Company | Compliance, Admin |

Public pages: `/careers`, `/speak-up`, `/sign/[token]` and the job feed at `/api/jobs.xml`.

## Where things are

| Folder | Contents |
|---|---|
| `src/app` | Routes. Each file only points to a feature |
| `src/features` | One folder per module |
| `src/components/ui` | shadcn/ui components |
| `src/components/kit` | Shared page, form, table and chart parts |
| `src/server/modules` | The API, one router per area |
| `src/server/services` | Pay, tax, leave and other rules without any UI |
| `src/db/schema` | Tables |
| `tests` | Rule tests and API tests |

Every API call checks the person's permissions and which people they may see. Roles can be edited in Admin.

## Services that need your own accounts

The app works without these. Each one starts when its details are added.

| Service | Without it |
|---|---|
| `SMTP_URL` | Emails wait in Integrations, under Messages out |
| `ANTHROPIC_API_KEY` | The assistant answers from built-in rules. The model it uses needs 30-day data retention on your Anthropic account |
| Google Workspace, Microsoft Entra ID, Okta | No directory import or automatic meeting links |
| Slack, Microsoft Teams | Notices stay inside the app |
| Single sign-on (OIDC) | People sign in with a password |

Active Directory, ADManager Plus and Productive only store their settings for now.

## Before using it for real

- **Pay and law.** Tax bands, provident fund, gratuity, overtime and leave rules are settings with starting values. Have an accountant and a labour-law adviser confirm them.
- **Payments.** "Mark as paid" records a payment. It does not move money. Download the bank, bKash or Nagad file and upload it to your provider.
- **Secrets.** Set a long random `APP_SECRET`, never use the demo accounts and serve the app over HTTPS.
- **Trustline.** Reports are encrypted in the browser. If the committee loses its passphrase, nobody can open them.
- **Daily jobs.** They run inside the server process, so keep at least one server running all the time. Several servers can share the work.
- **Files.** Uploads are kept in `STORAGE_DIR`. Back it up together with the database.

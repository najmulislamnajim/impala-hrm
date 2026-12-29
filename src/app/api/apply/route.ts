import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { candidates, db, jobs } from "@/db";
import { today } from "@/lib/dates";
import { addCandidate, applied } from "@/server/modules/hiring";
import { clientIp } from "@/server/session";
import { store } from "@/server/storage";

const input = z.object({ slug: z.string().max(200), name: z.string().trim().min(2).max(120), email: z.email(), phone: z.string().trim().min(6).max(30), location: z.string().trim().max(120), experience: z.coerce.number().int().min(0).max(60), expectedSalary: z.coerce.number().int().min(0).max(100_000_000), skills: z.string().max(600), source: z.string().max(40).default("Careers page") });
/** Ten applications an hour from one address. Kept in memory, so it resets with the server. */
const seen = new Map<string, number[]>();

export async function POST(req: Request) {
  const no = (error: string, status = 400) => Response.json({ error }, { status });
  const ip = await clientIp();
  const recent = (seen.get(ip) ?? []).filter((t) => t > Date.now() - 3_600_000);
  if (recent.length >= 10) return no("Too many applications from this connection. Try again in an hour.", 429);
  seen.set(ip, [...recent, Date.now()]);
  const form = await req.formData();
  const parsed = input.safeParse(Object.fromEntries([...form].filter(([k]) => k !== "cv")));
  if (!parsed.success) return no(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const { slug, skills, ...a } = parsed.data;
  const [job] = await db.select().from(jobs).where(and(eq(jobs.slug, slug), eq(jobs.status, "open")));
  if (!job || (job.closesOn && job.closesOn < today())) return no("This job is closed.", 404);
  if ((await db.select({ id: candidates.id }).from(candidates).where(and(eq(candidates.jobId, job.id), eq(candidates.email, a.email.toLowerCase())))).length) return no("You already applied for this job.", 409);
  const cv = form.get("cv");
  try {
    const saved = cv instanceof File && cv.size ? await store(cv, "cv", null, ["pdf", "docx", "txt"]) : null;
    await addCandidate({ ...a, email: a.email.toLowerCase(), jobId: job.id, skills: skills.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20), cvFileId: saved?.file.id, cvText: saved?.text ?? "" }, null);
    await applied(a.name, job.title);
    return Response.json({ ok: true });
  } catch (e) {
    return no(e instanceof Error ? e.message : "Something went wrong.");
  }
}

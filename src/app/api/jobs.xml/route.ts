import { createCaller } from "@/server/root";

const x = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Open jobs in the feed format job boards read. */
export async function GET(req: Request) {
  const base = process.env.APP_URL ?? new URL(req.url).origin;
  const c = createCaller({ viewer: null, ip: "feed" });
  const { jobs, company } = await c.careers.page();
  const full = await Promise.all(jobs.map((j) => c.careers.job({ slug: j.slug })));
  const body = `<?xml version="1.0" encoding="utf-8"?>\n<source><publisher>${x(company)}</publisher>${full.map((j) => `<job><title>${x(j.title)}</title><referencenumber>${x(j.slug)}</referencenumber><url>${x(`${base}/careers/${j.slug}`)}</url><company>${x(j.company)}</company><city>${x(j.site)}</city><country>BD</country><description>${x(j.description)}</description>${j.closesOn ? `<expirationdate>${j.closesOn}</expirationdate>` : ""}</job>`).join("")}</source>`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}

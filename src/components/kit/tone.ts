export const TONES = ["lavender", "sky", "mint", "yellow", "pink", "peach"] as const;
export type Tone = (typeof TONES)[number] | "gray";
const CLASSES: Record<Tone, string> = { lavender: "bg-lavender text-lavender-ink", sky: "bg-sky text-sky-ink", mint: "bg-mint text-mint-ink", yellow: "bg-yellow text-yellow-ink", pink: "bg-pink text-pink-ink", peach: "bg-peach text-peach-ink", gray: "bg-muted text-muted-foreground" };
export const tone = (t?: string | null) => CLASSES[(t === "violet" ? "lavender" : t) as Tone] ?? CLASSES.gray;
/** The same name always gets the same colour. */
export const toneOf = (s: string) => TONES[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];
export const TONE_OPTIONS = TONES.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));

const STATUS: Record<string, Tone> = {
  active: "mint", approved: "mint", present: "mint", paid: "mint", done: "mint", completed: "mint", signed: "mint", published: "mint", connected: "mint", installed: "mint", accepted: "mint", achieved: "mint", hired: "mint", open: "mint", ok: "mint", excused: "mint",
  pending: "yellow", late: "yellow", probation: "yellow", waiting: "yellow", checked: "yellow", in_progress: "sky", viewed: "sky", sent: "sky", live: "sky", review: "sky", scheduled: "sky", assigned: "sky", booked: "sky", investigation: "sky", proposed: "yellow", queued: "yellow", at_risk: "yellow", on_track: "sky", repair: "yellow", medium: "yellow", paused: "yellow", planned: "lavender", new: "lavender",
  declined: "pink", absent: "pink", rejected: "pink", blocked: "pink", failed: "pink", error: "pink", overdue: "pink", lost: "pink", confirmed: "pink", urgent: "pink", high: "peach", cancelled: "gray", exited: "gray", closed: "gray", draft: "gray", retired: "gray", void: "gray", off: "gray", low: "gray",
};
export const statusTone = (s: string): Tone => STATUS[s] ?? "lavender";

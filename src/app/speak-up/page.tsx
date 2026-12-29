import type { Metadata } from "next";
import { SpeakUp } from "@/features/trustline/speak-up";

export const metadata: Metadata = { title: "Trustline", description: "Report a problem at work in private.", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function SpeakUpPage() {
  return <SpeakUp />;
}

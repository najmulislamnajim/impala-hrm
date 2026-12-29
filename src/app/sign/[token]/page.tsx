import type { Metadata } from "next";
import { ExternalSign } from "@/features/esign/external";

export const metadata: Metadata = { title: "Sign a document", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default async function SignPage({ params }: { params: Promise<{ token: string }> }) {
  return <ExternalSign token={(await params).token} />;
}

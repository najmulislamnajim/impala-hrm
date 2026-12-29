import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/features/auth/login";
import { getViewer } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getViewer()) redirect("/");
  const { error } = await searchParams;
  return <LoginForm error={typeof error === "string" ? error : ""} demo={process.env.NODE_ENV !== "production" || Boolean(process.env.SEED_PASSWORD)} />;
}

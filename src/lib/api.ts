import { createTRPCReact } from "@trpc/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/server/root";

export const api = createTRPCReact<AppRouter>();
export type Out = inferRouterOutputs<AppRouter>;

import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "@/server/root";
import { clientIp, getViewer } from "@/server/session";

const handler = (req: Request) =>
  fetchRequestHandler({
    endpoint: "/api/trpc", req, router: appRouter,
    createContext: async () => ({ viewer: await getViewer(), ip: await clientIp() }),
    onError: ({ error, path }) => { if (error.code === "INTERNAL_SERVER_ERROR") console.error(path, error.cause ?? error); },
  });
export { handler as GET, handler as POST };

import { auth, authEnabled } from "@/lib/server/auth";
import { ensureUserTables } from "@/lib/server/users";

export const dynamic = "force-dynamic";

async function handle(req: Request) {
  if (!authEnabled()) return Response.json({ message: "Sign-in needs a database" }, { status: 503 });
  await ensureUserTables();
  return auth().handler(req);
}

export { handle as GET, handle as POST };

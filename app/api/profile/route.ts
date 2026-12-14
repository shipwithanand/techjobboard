import { aiUser, jsonBody, noStore } from "@/lib/server/api-guard";
import { FEATURES } from "@/lib/features";
import { deleteProfile, getProfile, saveProfile } from "@/lib/server/profiles";
import { deleteResume } from "@/lib/server/resume-store";

export const dynamic = "force-dynamic";

/** The signed-in person's matching profile (AI matching), or { profile: null } before onboarding. */
export async function GET() {
  const user = await aiUser();
  if (user instanceof Response) return user;
  return Response.json({ profile: await getProfile(user.id) }, { headers: noStore });
}

/** Save the whole profile: { profile: {...} }. */
export async function PUT(req: Request) {
  const user = await aiUser();
  if (user instanceof Response) return user;
  const body = await jsonBody<{ profile?: unknown }>(req, 20_000);
  if (body instanceof Response) return body;
  const profile = await saveProfile(user.id, body.profile);
  if (!profile) return Response.json({ error: "Bad profile" }, { status: 400, headers: noStore });
  return Response.json({ profile }, { headers: noStore });
}

/** Remove the profile and everything the AI read about this person. */
export async function DELETE() {
  const user = await aiUser();
  if (user instanceof Response) return user;
  await deleteProfile(user.id);
  if (FEATURES.resumeTailor) await deleteResume(user.id);
  return Response.json({ ok: true }, { headers: noStore });
}

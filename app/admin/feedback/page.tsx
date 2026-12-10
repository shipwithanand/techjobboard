import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { FEEDBACK_KINDS, type FeedbackKind } from "@/lib/feedback";
import { isFeedbackAdmin } from "@/lib/server/feedback-admin";
import { hasDb, readyDb } from "@/lib/server/db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Feedback inbox · TechJobBoard", robots: { index: false, follow: false } };

const KIND: Record<FeedbackKind, { label: string; plural: string; tone: string }> = {
  idea: { label: "💡 Feature idea", plural: "💡 Ideas", tone: "var(--sun-soft)" },
  problem: { label: "🐞 Something's wrong", plural: "🐞 Problems", tone: "var(--bad-bg)" },
  other: { label: "💬 Other", plural: "💬 Other", tone: "var(--lil-soft)" },
};

interface Row {
  id: string;
  kind: FeedbackKind;
  message: string;
  email: string | null;
  user_id: string | null;
  page: string | null;
  status: "new" | "done";
  created_at: Date;
}

async function setStatus(form: FormData) {
  "use server";
  if (!isFeedbackAdmin(form.get("key"))) return;
  const id = String(form.get("id") ?? "");
  const status = form.get("status") === "done" ? "done" : "new";
  if (!/^\d+$/.test(id)) return;
  const sql = await readyDb();
  await sql`update feedback set status = ${status} where id = ${id}`;
  revalidatePath("/admin/feedback");
}

function ago(d: Date) {
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** Private list of notes from the Feedback button. Open with /admin/feedback?key=FEEDBACK_ADMIN_KEY. */
export default async function FeedbackInbox({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  if (!isFeedbackAdmin(sp.key) || !hasDb()) notFound();
  const key = sp.key!;
  const kind = FEEDBACK_KINDS.includes(sp.kind as FeedbackKind) ? (sp.kind as FeedbackKind) : null;
  const show = sp.show === "all" ? "all" : sp.show === "done" ? "done" : "new";

  const sql = await readyDb();
  const counts = await sql<{ kind: FeedbackKind; status: string; n: number }[]>`
    select kind, status, count(*)::int as n from feedback group by kind, status`;
  const rows = await sql<Row[]>`
    select id::text, kind, message, email, user_id, page, status, created_at from feedback
    where (${kind}::text is null or kind = ${kind})
      and (${show} = 'all' or status = ${show})
    order by created_at desc limit 200`;

  const count = (k: FeedbackKind | null, s: string) =>
    counts.filter((c) => (!k || c.kind === k) && (s === "all" || c.status === s)).reduce((t, c) => t + c.n, 0);
  const href = (p: { kind?: FeedbackKind | null; show?: string }) => {
    const q = new URLSearchParams({ key });
    const k = p.kind === undefined ? kind : p.kind;
    const s = p.show ?? show;
    if (k) q.set("kind", k);
    if (s !== "new") q.set("show", s);
    return `/admin/feedback?${q}`;
  };

  return (
    <div className="fb-inbox">
      <h1>Feedback inbox</h1>
      <p className="c fb-meta">
        Private page: only people with this link can see it. {count(null, "all")} notes, {count(null, "new")} new.
      </p>
      <div className="fb-filter">
        <a className={"chip" + (show === "new" ? " on" : "")} href={href({ show: "new" })}>New {count(kind, "new")}</a>
        <a className={"chip" + (show === "done" ? " on" : "")} href={href({ show: "done" })}>Done {count(kind, "done")}</a>
        <a className={"chip" + (show === "all" ? " on" : "")} href={href({ show: "all" })}>All {count(kind, "all")}</a>
      </div>
      <div className="fb-filter">
        <a className={"chip" + (!kind ? " on" : "")} href={href({ kind: null })}>Every type</a>
        {FEEDBACK_KINDS.map((k) => (
          <a key={k} className={"chip" + (kind === k ? " on" : "")} href={href({ kind: k })}>
            {KIND[k].plural} {count(k, show)}
          </a>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="fb-empty">Nothing here yet.</p>
      ) : (
        <div className="fb-list">
          {rows.map((r) => (
            <div key={r.id} className={"fb-row" + (r.status === "done" ? " done" : "")}>
              <div className="fb-row-top">
                <span className="fb-tag" style={{ background: KIND[r.kind].tone }}>{KIND[r.kind].label}</span>
                <span className="fb-meta" title={r.created_at.toISOString()}>
                  {ago(r.created_at)}
                  {r.page && <> · on <a href={r.page} target="_blank" rel="noreferrer"><b>{r.page}</b></a></>}
                </span>
                <form action={setStatus} className="fb-act">
                  <input type="hidden" name="key" value={key} />
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="status" value={r.status === "done" ? "new" : "done"} />
                  <button className="btn sm">{r.status === "done" ? "Mark new" : "Mark done"}</button>
                </form>
              </div>
              <p className="fb-msg">{r.message}</p>
              <div className="fb-meta">
                {r.email ? (
                  <>Reply to <a className="lnk" style={{ padding: 0 }} href={`mailto:${r.email}?subject=${encodeURIComponent("Re: your TechJobBoard feedback")}`}>{r.email}</a></>
                ) : (
                  "No email given"
                )}
                {r.user_id && " · signed in"}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

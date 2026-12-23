import type { Metadata } from "next";
import Link from "next/link";
import { checkEmailToken, SETTING_CHOICES } from "@/lib/server/alerts";
import { CHECKED_OFTEN } from "@/lib/schedule";
import type { AlertFrequency } from "@/lib/types";

export const metadata: Metadata = { title: "Alert emails · TechJobBoard", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const ASK: Record<AlertFrequency, { icon: string; title: string; body: string; button: string; done: string }> = {
  Off: { icon: "🔕", title: "Stop alert emails?", body: "We'll pause every alert. They stay saved, so you can switch them back on any time from your Alerts page.", button: "Turn off alert emails", done: "Alert emails are off. Your alerts are still saved." },
  Instant: { icon: "⚡", title: "Switch to instant emails?", body: `We'll email you right after we check for new jobs. That's ${CHECKED_OFTEN} at the moment.`, button: "Yes, send instantly", done: "Done. You'll hear about new jobs after our next check." },
  "Daily digest": { icon: "☀️", title: "Switch to one email a day?", body: `At most one email a day, on days we find new jobs. We check ${CHECKED_OFTEN} at the moment.`, button: "Yes, once a day", done: "Done. You'll get at most one email a day." },
  Weekly: { icon: "📅", title: "Switch to one email a week?", body: "One email on Monday mornings with the week's new jobs.", button: "Yes, once a week", done: "Done. You'll get one email each Monday." },
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Where the email's frequency and unsubscribe links land. Changing needs a tap on the button
 * (a POST), because mail scanners open every link in an email.
 */
export default async function EmailSettingsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const u = one(sp.u);
  const t = one(sp.t);
  const f = one(sp.f) as AlertFrequency;
  const ok = (SETTING_CHOICES as readonly string[]).includes(f) && checkEmailToken(u, t);
  const ask = ok ? ASK[f] : null;

  return (
    <section className="view job-page gone">
      <div className="box">
        {!ask ? (
          <>
            <h1 className="dt">This link doesn&apos;t work</h1>
            <p className="c">It may be cut off. You can change alert emails on your Alerts page after logging in.</p>
            <div className="acts"><Link href="/alerts" className="btn p">Go to Alerts</Link></div>
          </>
        ) : one(sp.done) ? (
          <>
            <h1 className="dt">{ask.icon} {ask.done}</h1>
            <div className="acts">
              <Link href="/alerts" className="btn p">Manage alerts</Link>
              <Link href="/search" className="btn">Search jobs</Link>
            </div>
          </>
        ) : (
          <>
            <h1 className="dt">{ask.icon} {ask.title}</h1>
            <p className="c">{ask.body} This changes all your alerts.</p>
            <form method="post" action="/api/email/settings" className="acts">
              <input type="hidden" name="u" value={u} />
              <input type="hidden" name="t" value={t} />
              <input type="hidden" name="f" value={f} />
              <button type="submit" className="btn p">{ask.button}</button>
              <Link href="/alerts" className="btn">Manage alerts one by one</Link>
            </form>
          </>
        )}
      </div>
    </section>
  );
}

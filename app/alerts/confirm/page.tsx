import type { Metadata } from "next";
import Link from "next/link";
import { guestAlertForConfirm } from "@/lib/server/guest-alerts";
import { searchHref } from "@/lib/search-url";

export const metadata: Metadata = { title: "Confirm your alert · TechJobBoard", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const WHEN: Record<string, string> = {
  Instant: "You'll hear about new jobs within about 2 hours of them going live.",
  "Daily digest": "Your first email comes the next morning around 7:30 AM Eastern, if there's anything new.",
  Weekly: "Your first email comes next Monday morning, if there's anything new.",
};

/** Where the confirm email's link lands. Turning the alert on needs a tap (a POST): mail scanners open every link. */
export default async function ConfirmAlertPage({ searchParams }: Props) {
  const sp = await searchParams;
  const a = one(sp.a);
  const t = one(sp.t);
  const alert = await guestAlertForConfirm(a, t).catch(() => null);
  const usable = alert && (alert.confirmed || alert.fresh);

  return (
    <section className="view">
      <div className="ok-box">
        {!usable ? (
          <>
            <div className="modal-ic" style={{ background: "var(--bad-bg)" }} aria-hidden="true">🔗</div>
            <h1>This link doesn&apos;t work</h1>
            <p className="c">It may be cut off, or more than a week old. Save the search again and we&apos;ll send a fresh one.</p>
            <div className="modal-acts left">
              <Link href="/search" className="btn p">Search jobs</Link>
            </div>
          </>
        ) : alert.confirmed ? (
          <>
            <div className="modal-ic" aria-hidden="true">🎉</div>
            <h1>Your alert is on</h1>
            <p className="c">
              We&apos;ll email <b style={{ color: "var(--ink)" }}>{alert.email}</b> when new jobs match. {alert.frequency === "Off" ? "It's paused right now." : WHEN[alert.frequency]}
            </p>
            <div className="ok-alert">
              <div>
                <b>{alert.name}</b>
                <div className="c">{alert.frequency === "Off" ? "Paused" : alert.frequency}</div>
              </div>
            </div>
            <div className="modal-acts left">
              <Link href={searchHref(alert.filters)} className="btn p">See the jobs now</Link>
              <Link href="/alerts" className="btn">My alerts</Link>
            </div>
            <p className="c" style={{ marginTop: "1rem" }}>Every alert email has links to change how often, or to unsubscribe in one tap.</p>
          </>
        ) : (
          <form method="post" action="/api/guest-alerts/confirm">
            <input type="hidden" name="a" value={a} />
            <input type="hidden" name="t" value={t} />
            <div className="modal-ic" style={{ background: "var(--sun)" }} aria-hidden="true">🔔</div>
            <h1>Turn on this alert?</h1>
            <p className="c">We&apos;ll email <b style={{ color: "var(--ink)" }}>{alert.email}</b> when new jobs match.</p>
            <div className="ok-alert">
              <div>
                <b>{alert.name}</b>
                <div className="c">{alert.frequency}</div>
              </div>
            </div>
            <div className="modal-acts left">
              <button type="submit" className="btn p">Yes, send me these jobs</button>
              <Link href="/search" className="btn">Not now</Link>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

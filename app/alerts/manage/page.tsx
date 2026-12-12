import type { Metadata } from "next";
import Link from "next/link";
import { ManageAlerts } from "@/components/ManageAlerts";
import { checkEmailToken, emailSettingsUrl } from "@/lib/server/alerts";
import { listForEmailLink } from "@/lib/server/guest-alerts";

export const metadata: Metadata = { title: "Your job alerts · TechJobBoard", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** "Manage alerts" from any alert email: every alert for that address, no sign-in needed. */
export default async function ManageAlertsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const u = one(sp.u);
  const t = one(sp.t);
  const data = checkEmailToken(u, t) ? await listForEmailLink(u).catch(() => null) : null;
  if (!data) {
    return (
      <section className="view">
        <div className="ok-box">
          <h1>This link doesn&apos;t work</h1>
          <p className="c">It may be cut off. Open &quot;Manage alerts&quot; from your latest alert email, or see the alerts made in this browser.</p>
          <div className="modal-acts left"><Link href="/alerts" className="btn p">Go to Alerts</Link></div>
        </div>
      </section>
    );
  }
  return <ManageAlerts u={u} t={t} email={data.email} initial={data.alerts} unsubscribeAll={emailSettingsUrl(u, "Off")} />;
}

// DESIGN MOCKUP: where the confirm link lands (after the tap on the button, see email).
import Link from "next/link";

export default function Confirmed() {
  return (
    <section className="view">
      <div className="ok-box">
        <div className="modal-ic" aria-hidden="true">🎉</div>
        <h1>Your alert is on</h1>
        <p className="c">We&apos;ll email <b style={{ color: "var(--ink)" }}>dana@gmail.com</b> when new jobs match. Your first email comes tomorrow around 7:30 AM Eastern.</p>
        <div className="ok-alert">
          <div>
            <b>&quot;backend&quot; · Remote</b>
            <div className="c">4 jobs right now · 4 new this week</div>
          </div>
          <select aria-label="How often" defaultValue="Daily digest">
            <option>Instant</option><option>Daily digest</option><option>Weekly</option>
          </select>
        </div>
        <div className="modal-acts left">
          <Link href="/search?q=backend&setting=Remote" className="btn p">See the jobs now</Link>
          <Link href="/mock/manage" className="btn">Manage my alerts</Link>
        </div>
        <div className="ok-acc">
          <span aria-hidden="true" style={{ fontSize: "1.375rem" }}>💜</span>
          <div>
            <b>Want saved jobs and your tracker on every device?</b>
            <div className="c">Totally optional. Same email, no password.</div>
          </div>
          <Link href="/login?mode=signup" className="btn sm">Make it an account</Link>
        </div>
      </div>
    </section>
  );
}

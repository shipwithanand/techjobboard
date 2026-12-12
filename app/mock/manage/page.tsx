// DESIGN MOCKUP: manage alerts without an account (opened from "Manage alerts" in any alert email).
import Link from "next/link";

const ALERTS = [
  { name: '"backend" · Remote', now: 4, week: 4, freq: "Daily digest", on: true },
  { name: "Senior · Data Engineer · $150k+", now: 37, week: 9, freq: "Weekly", on: true },
  { name: "Internships · Sponsors visas", now: 12, week: 0, freq: "Daily digest", on: false },
];

export default function Manage() {
  return (
    <section className="view">
      <div className="mg-head">
        <div>
          <h2>Your job alerts</h2>
          <p className="sub" style={{ margin: 0 }}>For <b style={{ color: "var(--ink)" }}>dana@gmail.com</b>. Changes save right away.</p>
        </div>
        <Link href="/search" className="btn sm p">+ New alert from a search</Link>
      </div>
      <div style={{ height: "1.25rem" }} />
      {ALERTS.map((a) => (
        <div className={`al ${a.on ? "" : "off"}`} key={a.name}>
          <div>
            <b style={{ fontSize: "1rem" }}>{a.name}</b>
            {a.week > 0 && a.on && <span className="new">{a.week} new this week</span>}
            <div className="c">{a.on ? `${a.now} jobs right now` : "Paused. No emails for this one."}</div>
          </div>
          <div className="al-actions mg">
            <select aria-label="How often" defaultValue={a.on ? a.freq : "Off"}>
              <option>Instant</option><option>Daily digest</option><option>Weekly</option><option>Off</option>
            </select>
            <Link href="/search" className="btn sm">See jobs</Link>
            <button className="btn sm">Delete</button>
          </div>
        </div>
      ))}
      <div className="mg-foot">
        <span className="c">Lost this page? Every alert email has a &quot;Manage alerts&quot; link. No password needed.</span>
        <button className="lnk">Unsubscribe from all alerts</button>
      </div>
    </section>
  );
}

import Link from "next/link";

// Any address the site doesn't have.
export default function NotFound() {
  return (
    <section className="view job-page gone">
      <div className="box">
        <h1 className="dt">We couldn&apos;t find that page</h1>
        <p className="c">The link may be old or mistyped. Fresh tech jobs are a click away.</p>
        <div className="acts">
          <Link href="/search" className="btn p">Search open jobs</Link>
          <Link href="/" className="btn">Go to home</Link>
        </div>
      </div>
    </section>
  );
}

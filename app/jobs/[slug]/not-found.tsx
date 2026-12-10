import Link from "next/link";

// A job that was deleted (14 days after it closed) or never existed. Still a 404 for
// search engines, but people get a way back to open jobs instead of a dead end.
export default function JobNotFound() {
  return (
    <section className="view job-page gone">
      <div className="box closed-note">
        <h1 className="dt">This job is no longer available</h1>
        <p className="c">
          The company has filled the position or taken the posting down. We only list jobs that are still open on the company&apos;s own hiring site, so it&apos;s been removed here too.
        </p>
        <div className="acts">
          <Link href="/search" className="btn p">Search open jobs</Link>
          <Link href="/" className="btn">Go to home</Link>
        </div>
      </div>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent } from "react";
import { LEVELS, SETTINGS } from "@/lib/constants";
import { emptyFilters } from "@/lib/filters";
import { useJobSearch } from "@/lib/jobs-client";
import { profileFromText, readResumeText } from "@/lib/resume";
import { ALL_SKILLS } from "@/lib/skills";
import { useStore } from "@/lib/store";
import type { Level, Profile, WorkSetting } from "@/lib/types";

const PAY = [0, 100, 120, 150, 180, 200, 250];

export function ResumeView() {
  const router = useRouter();
  const { profile, setProfile, matchFor, setSort, hydrated, authReady, showToast, user } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [paste, setPaste] = useState(false);
  const [pasted, setPasted] = useState("");
  const [newSkill, setNewSkill] = useState("");
  const input = useRef<HTMLInputElement>(null);

  // Scores the newest jobs; a server-side matcher will score everything later.
  const [noFilters] = useState(emptyFilters);
  const newest = useJobSearch(noFilters, [], "new", !!profile);
  const scores = newest.jobs.map((j) => matchFor(j)?.score ?? 0);
  const great = scores.filter((s) => s >= 75).length;

  const load = async (file: File) => {
    setError("");
    if (file.size > 10 * 1024 * 1024) {
      setError("That file is over 10 MB. Try a smaller PDF or a .docx.");
      return;
    }
    setBusy(true);
    try {
      const text = await readResumeText(file);
      if (text.trim().length < 40) throw new Error("We couldn't find text in that file. If it's a scanned PDF, try a .docx or paste the text instead.");
      const p = profileFromText(text, file.name);
      setProfile(p);
      showToast(`Found ${p.skills.length} skills in your resume`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong reading that file.");
    } finally {
      setBusy(false);
    }
  };

  const loadPasted = () => {
    if (pasted.trim().length < 40) {
      setError("Paste a bit more of your resume so we can read it.");
      return;
    }
    setError("");
    const p = profileFromText(pasted, "Pasted resume");
    setProfile(p);
    setPaste(false);
    setPasted("");
    showToast(`Found ${p.skills.length} skills in your resume`);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files[0];
    if (f) load(f);
  };

  const patch = (p: Partial<Profile>) => profile && setProfile({ ...profile, ...p });
  const addSkill = (raw: string) => {
    if (!profile) return;
    const v = raw.trim();
    if (!v) return;
    const canon = ALL_SKILLS.find((s) => s.toLowerCase() === v.toLowerCase()) ?? v;
    if (!profile.skills.some((s) => s.toLowerCase() === canon.toLowerCase())) patch({ skills: [...profile.skills, canon].sort((a, b) => a.localeCompare(b)) });
    setNewSkill("");
  };

  if (hydrated && authReady && !user) {
    return (
      <section className="view resume">
        <div className="gate">
          <div className="drop-ic" aria-hidden="true">🔒</div>
          <h2>Log in to see your match</h2>
          <p className="sub" style={{ margin: "0 auto 18px" }}>
            Resume matching is free for members. Add your resume once and every job shows a match %, with a breakdown of the skills you have and the ones you&apos;re missing.
          </p>
          <ul className="weights gate-list">
            <li><b>%</b> A match score on every job card</li>
            <li><b>↕</b> Sort by best match, or show only 70%+ matches</li>
            <li><b>🔒</b> Your resume is read on your device and never uploaded</li>
          </ul>
          <div className="acts center">
            <Link href="/login?next=/resume" className="btn p">Log in or sign up free</Link>
            <Link href="/search" className="btn">Keep browsing</Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="view resume">
      <h2>Your resume and match</h2>
      <p className="sub">
        Add your resume and every job gets a match score from your skills, level, location and pay. Check what we found below and fix anything we got wrong.
      </p>

      <div className="resume-grid">
        <div>
          <div
            className={`drop ${drag ? "on" : ""} ${busy ? "busy" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
          >
            <div className="drop-ic" aria-hidden="true">{busy ? "⏳" : "📄"}</div>
            <b>{busy ? "Reading your resume…" : profile ? "Replace your resume" : "Drop your resume here"}</b>
            <span className="c">PDF, Word (.docx) or text, up to 10 MB</span>
            <div className="acts center" style={{ margin: "10px 0 0" }}>
              <button className="btn p" onClick={() => input.current?.click()} disabled={busy}>Choose a file</button>
              <button className="btn" onClick={() => setPaste((v) => !v)} disabled={busy}>Paste text instead</button>
            </div>
            <input
              ref={input}
              type="file"
              accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) load(f);
                e.target.value = "";
              }}
            />
          </div>
          {paste && (
            <div className="box" style={{ marginTop: 14 }}>
              <label className="field-label" htmlFor="pt">Paste your resume</label>
              <textarea id="pt" className="inp" rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Experience, skills, education…" />
              <button className="btn sm p" onClick={loadPasted}>Read it</button>
            </div>
          )}
          {error && <p className="err" style={{ marginTop: 10 }} role="alert">{error}</p>}

          <div className="privacy">
            <b>🔒 Your resume stays private</b>
            <ul>
              <li>It&apos;s read right here in your browser. The file is never uploaded.</li>
              <li>We keep only the skills and preferences below, on this device.</li>
              <li>Employers can&apos;t see it. Remove it any time.</li>
            </ul>
          </div>
        </div>

        <div>
          {!hydrated ? null : profile ? (
            <div className="box profile">
              <div className="profile-head">
                <div>
                  <h3 style={{ margin: 0 }}>What we found</h3>
                  <p className="c" style={{ margin: 0 }}>From {profile.fileName}</p>
                </div>
                <div className="score-sum">
                  <b>{great}</b>
                  <span>great matches in the newest {newest.jobs.length}</span>
                </div>
              </div>

              <h4>Skills ({profile.skills.length})</h4>
              <div className="opts">
                {profile.skills.map((s) => (
                  <span key={s} className="tag lil">
                    {s}
                    <button onClick={() => patch({ skills: profile.skills.filter((x) => x !== s) })} aria-label={`Remove ${s}`}>×</button>
                  </span>
                ))}
                {profile.skills.length === 0 && <span className="c">No skills found yet. Add some below.</span>}
              </div>
              <form
                className="add-skill"
                onSubmit={(e) => {
                  e.preventDefault();
                  addSkill(newSkill);
                }}
              >
                <input className="inp" list="all-skills" placeholder="Add a skill, e.g. Kubernetes" aria-label="Add a skill" value={newSkill} onChange={(e) => setNewSkill(e.target.value)} />
                <datalist id="all-skills">{ALL_SKILLS.map((s) => <option key={s} value={s} />)}</datalist>
                <button className="btn sm" type="submit">Add</button>
              </form>

              <div className="prefs">
                <label>
                  <span>Years of experience</span>
                  <input className="inp" type="number" min={0} max={40} value={profile.years} onChange={(e) => patch({ years: Math.max(0, Math.min(40, Number(e.target.value) || 0)) })} />
                </label>
                <label>
                  <span>Level</span>
                  <select className="inp" value={profile.level} onChange={(e) => patch({ level: e.target.value as Level })}>
                    {LEVELS.map((l) => <option key={l}>{l}</option>)}
                  </select>
                </label>
                <label>
                  <span>Where you want to work</span>
                  <select className="inp" value={profile.setting} onChange={(e) => patch({ setting: e.target.value as WorkSetting | "" })}>
                    <option value="">No preference</option>
                    {SETTINGS.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label>
                  <span>Lowest pay you&apos;d take</span>
                  <select className="inp" value={profile.minPay} onChange={(e) => patch({ minPay: Number(e.target.value) })}>
                    {PAY.map((p) => <option key={p} value={p}>{p ? `$${p}k` : "No minimum"}</option>)}
                  </select>
                </label>
              </div>

              <div className="acts">
                <button
                  className="btn p"
                  onClick={() => {
                    setSort("match");
                    router.push("/search");
                  }}
                >
                  See my best matches
                </button>
                <button
                  className="btn sm"
                  onClick={() => {
                    setProfile(null);
                    showToast("Resume removed from this device");
                  }}
                >
                  Remove resume
                </button>
              </div>
            </div>
          ) : (
            <div className="box how">
              <h3>How the match % works</h3>
              <ul className="weights">
                <li><b>50</b> Must-have skills you have</li>
                <li><b>10</b> Nice-to-have skills you have</li>
                <li><b>20</b> Level fits your experience</li>
                <li><b>10</b> Remote, hybrid or onsite fits you</li>
                <li><b>10</b> Pay meets your minimum</li>
              </ul>
              <p className="hint">You can edit everything we read before it&apos;s used. Smarter matching that understands similar skills is on the way.</p>
              <Link href="/search" className="lnk" style={{ padding: 0 }}>Or keep browsing without a resume →</Link>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

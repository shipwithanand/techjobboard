"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { MAX_AVOID, MAX_ROLES, MAX_SKILLS, MAX_TITLES } from "@/lib/ai-match";
import { FAMILIES, LEVELS, SETTINGS } from "@/lib/constants";
import { FEATURES } from "@/lib/features";
import { MAX_RESUME_CHARS, readResumeText } from "@/lib/resume";
import { saveResumeFile } from "@/lib/tailor/client";
import type { ResumeMeta } from "@/lib/tailor/types";
import { ALL_SKILLS } from "@/lib/skills";
import { CHECKED_OFTEN } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import type { Level, Profile, WorkSetting } from "@/lib/types";
import { US_STATES } from "@/lib/us-states";
import { MatchProfileCard } from "./MatchProfileCard";

const PAY = [0, 80, 100, 120, 150, 180, 200, 250];
const STEPS = ["Your resume", "Check what we found", "Your must-haves", "Rather skip", "Your daily top 10"];
const LAST = STEPS.length - 1;

const blank = (): Profile => ({
  resumeName: "",
  roles: [],
  titles: [],
  level: "Mid",
  years: 0,
  skills: [],
  setting: "",
  minPay: 0,
  needsVisa: false,
  noClearance: false,
  noContract: false,
  dailyEmail: true,
  summary: "",
  avoidSkills: [],
  homeState: "",
  relocate: false,
});

/**
 * AI matching setup (/profile). First time: 5 short steps (resume, check what the AI found,
 * must-haves, what to skip, daily email) with the profile filling in on the right as you go.
 * After that: the same answers on one page to edit, with Save in the right rail.
 */
export function ProfileView() {
  const router = useRouter();
  const { user, authReady, hydrated, profile, profileReady, saveProfile, removeProfile, showToast } = useStore();
  const [draft, setDraft] = useState<Profile>(blank);
  // null = editing everything on one page (has a profile); 0-4 = onboarding step.
  const [step, setStep] = useState<number | null>(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (!profileReady || started.current) return;
    started.current = true;
    if (profile) {
      setDraft({ ...blank(), ...profile });
      setStep(null);
    }
  }, [profileReady, profile]);

  if (hydrated && authReady && !user) {
    return (
      <section className="view resume">
        <div className="gate">
          <div className="drop-ic" aria-hidden="true">🔒</div>
          <h2>Log in to see your matches</h2>
          <p className="sub" style={{ margin: "0 auto 18px" }}>
            Free for members. Add your resume once and every job shows how well you match, with your top 10 new matches in your inbox.
          </p>
          <ul className="weights gate-list">
            <li><b>%</b> A match score on every job</li>
            <li><b>⭐</b> Your best matches first, across every open job</li>
            <li><b>✉</b> Your top 10 new matches by email</li>
          </ul>
          <div className="acts center">
            <Link href="/login?next=/profile" className="btn p">Log in or sign up free</Link>
            <Link href="/search" className="btn">Keep browsing</Link>
          </div>
        </div>
      </section>
    );
  }
  if (!profileReady) return <section className="view resume"><p className="c">Loading…</p></section>;

  const patch = (p: Partial<Profile>) => setDraft((d) => ({ ...d, ...p }));

  const finish = async () => {
    setSaving(true);
    setError("");
    try {
      await saveProfile(draft);
      if (step !== null) {
        showToast("You're all set. Here are your best matches.", 3000);
        router.push("/for-you");
      } else showToast("Profile saved");
    } catch {
      setError("Couldn't save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  if (step === null) {
    return (
      <section className="view mp-page">
        <header className="lp-head mp-head">
          <div className="crumbs"><Link href="/for-you">For you</Link> / Profile</div>
          <h1 className="dt">Your matching profile</h1>
          <p className="lp-sub c">Every match % and your daily email come from these answers. Change anything, then save.</p>
        </header>
        <div className="lp-grid mp-grid">
          <div className="lp-main mp-main">
            <div className="box mp-box">
              <ResumeStep
                compact
                current={draft.resumeName}
                onRead={(r, name) => {
                  patch({ ...r, titles: r.titles?.length ? r.titles : draft.titles, resumeName: name });
                  showToast(`Read ${name}. Check the answers below, then save.`, 3000);
                }}
              />
            </div>
            <div className="box mp-box"><CheckStep draft={draft} patch={patch} /></div>
            <div className="box mp-box"><MustHavesStep draft={draft} patch={patch} /></div>
            <div className="box mp-box"><AvoidStep draft={draft} patch={patch} /></div>
            <div className="box mp-box"><EmailStep draft={draft} patch={patch} /></div>
          </div>
          <aside className="lp-aside mp-aside">
            <MatchProfileCard profile={draft} title="Your profile">
              {error && <p className="err" role="alert">{error}</p>}
              <div className="mp-save">
                <button className="btn p" onClick={finish} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
                <Link href="/for-you" className="btn">See my matches</Link>
              </div>
            </MatchProfileCard>
            <button
              className="lnk mp-del"
              onClick={async () => {
                if (!confirm("Delete your matching profile? Match % and the daily email stop until you set it up again.")) return;
                await removeProfile().catch(() => showToast("Couldn't delete. Try again."));
                setDraft(blank());
                setStep(0);
                showToast("Profile deleted");
              }}
            >
              Delete my profile
            </button>
          </aside>
        </div>
      </section>
    );
  }

  return (
    <section className="view mp-page onboarding">
      <header className="lp-head mp-head">
        <h1 className="dt">Set up your matches</h1>
        <p className="lp-sub c">About a minute. Step {step + 1} of {STEPS.length}.</p>
        <ol className="ob-steps" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "on" : i < step ? "done" : ""} aria-current={i === step ? "step" : undefined}>
              <span>{i < step ? "✓" : i + 1}</span> {s}
            </li>
          ))}
        </ol>
      </header>
      <div className="lp-grid mp-grid">
        <div className="lp-main">
          <div className="box mp-box ob-box">
            {step === 0 && (
              <ResumeStep
                onRead={(r, name) => {
                  patch({ ...r, titles: r.titles?.length ? r.titles : draft.titles, resumeName: name });
                  setStep(1);
                }}
                onSkip={() => setStep(1)}
              />
            )}
            {step === 1 && <CheckStep draft={draft} patch={patch} />}
            {step === 2 && <MustHavesStep draft={draft} patch={patch} />}
            {step === 3 && <AvoidStep draft={draft} patch={patch} />}
            {step === 4 && <EmailStep draft={draft} patch={patch} />}
            {error && <p className="err" role="alert">{error}</p>}
            {step > 0 && (
              <div className="acts mp-nav">
                <button className="btn" onClick={() => setStep(step - 1)} disabled={saving}>← Back</button>
                {step < LAST ? (
                  <button className="btn p" onClick={() => setStep(step + 1)}>Next →</button>
                ) : (
                  <button className="btn p" onClick={finish} disabled={saving}>{saving ? "Saving…" : "Show my matches →"}</button>
                )}
              </div>
            )}
          </div>
        </div>
        <aside className="lp-aside mp-aside">
          {step === 0 ? (
            <section className="box lp-side">
              <h2 className="bh">What you get</h2>
              <ul className="mp-get">
                <li><b>%</b><span>A match score on every job, with what fits and what&apos;s missing</span></li>
                <li><b>⭐</b><span>Your best matches first, across every open job</span></li>
                <li><b>👍</b><span>Tell us &quot;more like this&quot; or &quot;not for me&quot; and the list gets sharper</span></li>
                <li><b>✉</b><span>Your top 10 new matches by email</span></li>
              </ul>
            </section>
          ) : (
            <MatchProfileCard profile={draft} title="Your profile so far" />
          )}
        </aside>
      </div>
    </section>
  );
}

/* ---------- step 1: resume ---------- */

type Reading = Pick<Profile, "skills" | "years" | "level" | "roles" | "summary"> & { titles?: string[] };

function ResumeStep({ onRead, onSkip, compact, current }: { onRead: (r: Reading, name: string) => void; onSkip?: () => void; compact?: boolean; current?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [paste, setPaste] = useState(false);
  const [pasted, setPasted] = useState("");
  const [savedAt, setSavedAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const read = async (text: string, name: string) => {
    if (text.trim().length < 40) throw new Error("We couldn't find text in that file. If it's a scanned PDF, try a .docx or paste the text instead.");
    const res = await fetch("/api/profile/resume", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text.slice(0, MAX_RESUME_CHARS) }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || "We couldn't read that resume just now.");
    onRead(d as Reading, name);
  };
  const run = async (fn: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong reading that resume.");
    } finally {
      setBusy(false);
    }
  };
  // Resume tailoring keeps the person's one current resume (a new one replaces it).
  const keep = async (src: File | { text: string; name: string }) => {
    if (!FEATURES.resumeTailor) return;
    await saveResumeFile(src)
      .then(() => setSavedAt(Date.now()))
      .catch((e) => console.warn("resume file not saved", e));
  };
  const load = (file: File) =>
    run(async () => {
      if (file.size > 10 * 1024 * 1024) throw new Error("That file is over 10 MB. Try a smaller PDF or a .docx.");
      await read(await readResumeText(file), file.name);
      await keep(file);
    });
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files[0];
    if (f) load(f);
  };

  return (
    <div>
      {compact ? (
        <>
          <h3 style={{ margin: "0 0 4px" }}>Resume</h3>
          <p className="c" style={{ margin: "0 0 10px" }}>{current ? `Last read: ${current}.` : "No resume read yet."} A new one refills the answers below.</p>
          {FEATURES.resumeTailor && <SavedResume key={savedAt} />}
        </>
      ) : (
        <>
          <h2 style={{ margin: "0 0 4px" }}>Add your resume</h2>
          <p className="sub" style={{ margin: "0 0 14px" }}>Our AI reads it in a few seconds and fills in the next step for you. You can change everything it finds.</p>
        </>
      )}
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
        <b>{busy ? "Reading your resume…" : "Drop your resume here"}</b>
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
        <div style={{ marginTop: 14 }}>
          <label className="field-label" htmlFor="pt">Paste your resume</label>
          <textarea id="pt" className="inp" rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Experience, skills, education…" />
          <button className="btn sm p" disabled={busy} onClick={() => run(async () => { await read(pasted, "Pasted resume"); await keep({ text: pasted, name: "Pasted resume" }); })}>Read it</button>
        </div>
      )}
      {error && <p className="err" style={{ marginTop: 10 }} role="alert">{error}</p>}
      <div className="privacy">
        <b>🔒 Your resume stays private</b>
        {FEATURES.resumeTailor ? (
          <ul>
            <li>Only you can see it. Employers can&apos;t.</li>
            <li>Delete it any time on your profile.</li>
          </ul>
        ) : (
          <ul>
            <li>The file never leaves your device. Only its text is read, once, by our AI.</li>
            <li>We keep just your skills, experience and answers, never the resume itself.</li>
            <li>Employers can&apos;t see it. Delete your profile any time.</li>
          </ul>
        )}
      </div>
      {onSkip && (
        <button className="lnk" style={{ padding: 0, marginTop: 10 }} onClick={onSkip} disabled={busy}>
          Skip, I&apos;ll fill it in myself →
        </button>
      )}
    </div>
  );
}

/** The saved resume file (resume tailoring), with "Delete my resume". */
function SavedResume() {
  const { showToast } = useStore();
  const [meta, setMeta] = useState<ResumeMeta | null | undefined>(undefined);
  useEffect(() => {
    fetch("/api/profile/resume/file")
      .then((r) => (r.ok ? r.json() : { resume: null }))
      .then((d) => setMeta(d.resume ?? null))
      .catch(() => setMeta(null));
  }, []);
  if (!meta) return null;
  return (
    <div className="from-file">
      <div className="fi" aria-hidden="true">▤</div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <b>{meta.name}</b>
        <span className="c">Saved {new Date(meta.uploadedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · used for tailoring</span>
      </div>
      <button
        className="lnk"
        style={{ padding: 0 }}
        onClick={async () => {
          if (!confirm("Delete your saved resume and every tailored version?")) return;
          const r = await fetch("/api/profile/resume/file", { method: "DELETE" }).catch(() => null);
          if (r?.ok) {
            setMeta(null);
            showToast("Resume deleted");
          } else showToast("Couldn't delete. Try again.");
        }}
      >
        Delete my resume
      </button>
    </div>
  );
}

/* ---------- step 2: check what we found ---------- */

function CheckStep({ draft, patch }: { draft: Profile; patch: (p: Partial<Profile>) => void }) {
  const [newSkill, setNewSkill] = useState("");
  const toggleRole = (r: string) =>
    patch({ roles: draft.roles.includes(r) ? draft.roles.filter((x) => x !== r) : draft.roles.length >= MAX_ROLES ? draft.roles : [...draft.roles, r] });
  // Free text; "Go, Rust" adds both. Known names get their usual spelling ("postgres" -> "Postgres").
  const addSkill = (raw: string) => {
    const next = [...draft.skills];
    for (const v of raw.split(/[,;\n]/).map((x) => x.trim().slice(0, 40)).filter(Boolean)) {
      const canon = ALL_SKILLS.find((s) => s.toLowerCase() === v.toLowerCase()) ?? v;
      if (!next.some((s) => s.toLowerCase() === canon.toLowerCase())) next.push(canon);
    }
    if (next.length !== draft.skills.length) patch({ skills: next.slice(0, MAX_SKILLS) });
    setNewSkill("");
  };
  return (
    <div>
      <h2 style={{ margin: "0 0 4px" }}>Check what we found</h2>
      <p className="sub" style={{ margin: "0 0 14px" }}>{draft.resumeName ? `From ${draft.resumeName}. ` : ""}Fix anything that&apos;s off. This is what every match % is based on.</p>

      <h4>Roles you want <span className="c">(up to {MAX_ROLES})</span></h4>
      <div className="opts">
        {FAMILIES.map((r) => (
          <button key={r} className={`opt ${draft.roles.includes(r) ? "on" : ""}`} aria-pressed={draft.roles.includes(r)} onClick={() => toggleRole(r)}>{r}</button>
        ))}
      </div>

      <TitlesInput draft={draft} patch={patch} />

      <div className="prefs">
        <label>
          <span>Your level</span>
          <select className="inp" value={draft.level} onChange={(e) => patch({ level: e.target.value as Level })}>
            {LEVELS.map((l) => <option key={l}>{l}</option>)}
          </select>
        </label>
        <label>
          <span>Years of experience</span>
          <input className="inp" type="number" min={0} max={50} value={draft.years} onChange={(e) => patch({ years: Math.max(0, Math.min(50, Number(e.target.value) || 0)) })} />
        </label>
      </div>

      <h4>Your skills ({draft.skills.length})</h4>
      <div className="opts">
        {draft.skills.map((s) => (
          <span key={s} className="tag lil">
            {s}
            <button onClick={() => patch({ skills: draft.skills.filter((x) => x !== s) })} aria-label={`Remove ${s}`}>×</button>
          </span>
        ))}
        {draft.skills.length === 0 && <span className="c">No skills yet. Add a few below: languages, frameworks, clouds, tools.</span>}
      </div>
      <form
        className="add-skill"
        onSubmit={(e) => {
          e.preventDefault();
          addSkill(newSkill);
        }}
      >
        <input className="inp" autoComplete="off" placeholder="Type a skill and press Enter, e.g. Kubernetes" aria-label="Add a skill" value={newSkill} onChange={(e) => setNewSkill(e.target.value)} />
        <button className="btn sm" type="submit">Add</button>
      </form>
    </div>
  );
}

/** "Job titles you want": optional free text, like skills. Jobs with a matching title rank higher. */
function TitlesInput({ draft, patch }: { draft: Profile; patch: (p: Partial<Profile>) => void }) {
  const [add, setAdd] = useState("");
  const addTitle = (raw: string) => {
    const next = [...draft.titles];
    for (const v of raw.split(/[,;\n]/).map((x) => x.trim().replace(/\s+/g, " ").slice(0, 80)).filter(Boolean)) {
      if (!next.some((t) => t.toLowerCase() === v.toLowerCase())) next.push(v);
    }
    if (next.length !== draft.titles.length) patch({ titles: next.slice(0, MAX_TITLES) });
    setAdd("");
  };
  const full = draft.titles.length >= MAX_TITLES;
  return (
    <>
      <h4>Job titles you want <span className="c">(optional, up to {MAX_TITLES})</span></h4>
      <div className="opts">
        {draft.titles.map((t) => (
          <span key={t} className="tag lil">
            {t}
            <button onClick={() => patch({ titles: draft.titles.filter((x) => x !== t) })} aria-label={`Remove ${t}`}>×</button>
          </span>
        ))}
        {draft.titles.length === 0 && <span className="c">None yet. Jobs with these titles go to the top of your matches.</span>}
      </div>
      <form
        className="add-skill"
        onSubmit={(e) => {
          e.preventDefault();
          addTitle(add);
        }}
      >
        <input
          className="inp"
          autoComplete="off"
          placeholder={full ? `That's ${MAX_TITLES}. Remove one to add another.` : "Type a title, e.g. Java Developer"}
          aria-label="Add a job title"
          value={add}
          disabled={full}
          onChange={(e) => setAdd(e.target.value)}
        />
        <button className="btn sm" type="submit" disabled={full}>Add</button>
      </form>
      {draft.titles.length > 0 && <p className="hint" style={{ margin: "6px 0 0" }}>Senior, Lead and the like don&apos;t matter here: your level is scored on its own.</p>}
    </>
  );
}

/* ---------- step 3: must-haves ---------- */

function MustHavesStep({ draft, patch }: { draft: Profile; patch: (p: Partial<Profile>) => void }) {
  return (
    <div>
      <h2 style={{ margin: "0 0 4px" }}>Your must-haves</h2>
      <p className="sub" style={{ margin: "0 0 14px" }}>A few quick taps.</p>

      <h4>Where do you want to work?</h4>
      <div className="opts">
        {(["", ...SETTINGS] as (WorkSetting | "")[]).map((v) => (
          <button key={v || "any"} className={`opt ${draft.setting === v ? "on" : ""}`} aria-pressed={draft.setting === v} onClick={() => patch({ setting: v })}>{v || "Any"}</button>
        ))}
      </div>

      {draft.setting === "Remote" && <p className="hint" style={{ margin: "6px 0 0" }}>Only remote jobs will be in your matches.</p>}

      <h4>Where do you live?</h4>
      <div className="mp-where">
        <select className="inp" aria-label="Your state" value={draft.homeState} onChange={(e) => patch({ homeState: e.target.value })}>
          <option value="">Rather not say</option>
          {Object.entries(US_STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        {draft.homeState && draft.setting !== "Remote" && (
          <div className="opts">
            <button className={`opt ${!draft.relocate ? "on" : ""}`} aria-pressed={!draft.relocate} onClick={() => patch({ relocate: false })}>Stay in {draft.homeState}</button>
            <button className={`opt ${draft.relocate ? "on" : ""}`} aria-pressed={draft.relocate} onClick={() => patch({ relocate: true })}>Open to moving</button>
          </div>
        )}
      </div>
      {draft.homeState && draft.setting !== "Remote" && (
        <p className="hint" style={{ margin: "6px 0 0" }}>
          {draft.relocate ? "Office jobs anywhere in the US count." : `Office and hybrid jobs outside ${draft.homeState} rank lower. Remote jobs always count.`}
        </p>
      )}

      <h4>Lowest pay you&apos;d take</h4>
      <div className="opts">
        {PAY.map((p) => (
          <button key={p} className={`opt ${draft.minPay === p ? "on" : ""}`} aria-pressed={draft.minPay === p} onClick={() => patch({ minPay: p })}>{p ? `$${p}k` : "No minimum"}</button>
        ))}
      </div>

      {draft.minPay > 0 && <p className="hint" style={{ margin: "6px 0 0" }}>We&apos;ll leave out jobs whose top pay is under ${draft.minPay}k. Jobs that don&apos;t list pay stay in.</p>}

      <h4>Do you need visa sponsorship?</h4>
      <div className="opts">
        <button className={`opt ${draft.needsVisa ? "on" : ""}`} aria-pressed={draft.needsVisa} onClick={() => patch({ needsVisa: true })}>Yes</button>
        <button className={`opt ${!draft.needsVisa ? "on" : ""}`} aria-pressed={!draft.needsVisa} onClick={() => patch({ needsVisa: false })}>No</button>
      </div>
      {draft.needsVisa && <p className="hint" style={{ margin: "6px 0 0" }}>We&apos;ll hide jobs that say they can&apos;t sponsor. Jobs that don&apos;t say stay in.</p>}
    </div>
  );
}

/* ---------- step 4: rather skip ---------- */

/** Stacks people most often want to steer clear of; their own skills are left out of the list. */
const OFTEN_SKIPPED = ["Java", "C#", ".NET", "PHP", "Ruby", "Angular", "Salesforce", "SAP", "Perl", "COBOL", "Mainframe", "Embedded C", "Blockchain", "Selenium"];

function AvoidStep({ draft, patch }: { draft: Profile; patch: (p: Partial<Profile>) => void }) {
  const [add, setAdd] = useState("");
  const mine = new Set(draft.skills.map((s) => s.toLowerCase()));
  const skipping = new Set(draft.avoidSkills.map((s) => s.toLowerCase()));
  const suggest = OFTEN_SKIPPED.filter((s) => !mine.has(s.toLowerCase()) && !skipping.has(s.toLowerCase()));
  const toggle = (s: string) =>
    patch({ avoidSkills: skipping.has(s.toLowerCase()) ? draft.avoidSkills.filter((x) => x.toLowerCase() !== s.toLowerCase()) : [...draft.avoidSkills, s].slice(0, MAX_AVOID) });
  const addOne = (raw: string) => {
    const next = [...draft.avoidSkills];
    for (const v of raw.split(/[,;\n]/).map((x) => x.trim().slice(0, 40)).filter(Boolean)) {
      const canon = ALL_SKILLS.find((s) => s.toLowerCase() === v.toLowerCase()) ?? v;
      if (!next.some((s) => s.toLowerCase() === canon.toLowerCase())) next.push(canon);
    }
    if (next.length !== draft.avoidSkills.length) patch({ avoidSkills: next.slice(0, MAX_AVOID) });
    setAdd("");
  };
  return (
    <div>
      <h2 style={{ margin: "0 0 4px" }}>Anything you&apos;d rather skip?</h2>
      <p className="sub" style={{ margin: "0 0 14px" }}>Jobs that need these won&apos;t show in your matches or your email. Skip this step if nothing comes to mind.</p>

      <h4>Skills or stacks you don&apos;t want to work with</h4>
      <div className="opts">
        {draft.avoidSkills.map((s) => (
          <span key={s} className="tag no">
            {s}
            <button onClick={() => toggle(s)} aria-label={`Stop skipping ${s}`}>×</button>
          </span>
        ))}
        {suggest.map((s) => (
          <button key={s} className="opt" onClick={() => toggle(s)}>+ {s}</button>
        ))}
      </div>
      <form
        className="add-skill"
        onSubmit={(e) => {
          e.preventDefault();
          addOne(add);
        }}
      >
        <input className="inp" autoComplete="off" placeholder="Type one and press Enter, e.g. WordPress" aria-label="Add a skill to skip" value={add} onChange={(e) => setAdd(e.target.value)} />
        <button className="btn sm" type="submit">Add</button>
      </form>

      <h4>Deal-breakers</h4>
      <div className="opts">
        <button className={`opt ${draft.noClearance ? "on" : ""}`} aria-pressed={draft.noClearance} onClick={() => patch({ noClearance: !draft.noClearance })}>No security clearance jobs</button>
        <button className={`opt ${draft.noContract ? "on" : ""}`} aria-pressed={draft.noContract} onClick={() => patch({ noContract: !draft.noContract })}>No contract jobs</button>
      </div>
      <p className="hint" style={{ margin: "10px 0 0" }}>Companies you don&apos;t want: tap &quot;Not for me&quot; on any of their jobs in your matches.</p>
    </div>
  );
}

/* ---------- step 5: daily email ---------- */

function EmailStep({ draft, patch }: { draft: Profile; patch: (p: Partial<Profile>) => void }) {
  return (
    <div>
      <h2 style={{ margin: "0 0 4px" }}>Your daily top 10</h2>
      <p className="sub" style={{ margin: "0 0 14px" }}>
        After each check for new jobs ({CHECKED_OFTEN} at the moment), we email the 10 new ones that fit you best. Nothing new that fits? No email.
      </p>
      <div className="opts">
        <button className={`opt ${draft.dailyEmail ? "on" : ""}`} aria-pressed={draft.dailyEmail} onClick={() => patch({ dailyEmail: true })}>✉ Yes, email me my top 10</button>
        <button className={`opt ${!draft.dailyEmail ? "on" : ""}`} aria-pressed={!draft.dailyEmail} onClick={() => patch({ dailyEmail: false })}>No emails</button>
      </div>
      <p className="hint" style={{ margin: "8px 0 0" }}>One tap in any email turns it off.</p>
    </div>
  );
}

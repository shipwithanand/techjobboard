"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { MAX_ROLES } from "@/lib/ai-match";
import { FAMILIES, LEVELS, SETTINGS } from "@/lib/constants";
import { MAX_RESUME_CHARS, readResumeText } from "@/lib/resume";
import { ALL_SKILLS } from "@/lib/skills";
import { useStore } from "@/lib/store";
import type { Level, Profile, WorkSetting } from "@/lib/types";

const PAY = [0, 80, 100, 120, 150, 180, 200, 250];
const STEPS = ["Your resume", "Check what we found", "Your must-haves", "Your daily top 10"];

const blank = (): Profile => ({
  resumeName: "",
  roles: [],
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
});

/**
 * AI matching setup (/profile). First time: 4 short steps (resume, check what the AI found,
 * must-haves, daily email). After that: the same answers on one page to edit.
 */
export function ProfileView() {
  const router = useRouter();
  const { user, authReady, hydrated, profile, profileReady, saveProfile, removeProfile, showToast } = useStore();
  const [draft, setDraft] = useState<Profile>(blank);
  // null = editing everything on one page (has a profile); 0-3 = onboarding step.
  const [step, setStep] = useState<number | null>(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (!profileReady || started.current) return;
    started.current = true;
    if (profile) {
      setDraft(profile);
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
            Free for members. Add your resume once and every job shows how well you match, with your top 10 new matches in your inbox each morning.
          </p>
          <ul className="weights gate-list">
            <li><b>%</b> A match score on every job</li>
            <li><b>⭐</b> Your best matches first, across every open job</li>
            <li><b>✉</b> Your top 10 new matches every morning</li>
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
      <section className="view resume">
        <h2>Your matching profile</h2>
        <p className="sub">Every job&apos;s match % comes from these answers. Change anything, then save.</p>
        <div className="box profile">
          <ResumeStep
            compact
            current={draft.resumeName}
            onRead={(r, name) => {
              patch({ ...r, resumeName: name });
              showToast(`Read ${name}. Check the answers below, then save.`, 3000);
            }}
          />
        </div>
        <div className="box profile"><CheckStep draft={draft} patch={patch} /></div>
        <div className="box profile"><MustHavesStep draft={draft} patch={patch} /></div>
        <div className="box profile"><EmailStep draft={draft} patch={patch} /></div>
        {error && <p className="err" role="alert">{error}</p>}
        <div className="acts">
          <button className="btn p" onClick={finish} disabled={saving}>{saving ? "Saving…" : "Save"}</button>
          <Link href="/for-you" className="btn">See my matches</Link>
          <button
            className="btn sm"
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
        </div>
      </section>
    );
  }

  return (
    <section className="view resume onboarding">
      <ol className="ob-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "on" : i < step ? "done" : ""} aria-current={i === step ? "step" : undefined}>
            <span>{i < step ? "✓" : i + 1}</span> {s}
          </li>
        ))}
      </ol>
      <div className="box profile ob-box">
        {step === 0 && (
          <ResumeStep
            onRead={(r, name) => {
              patch({ ...r, resumeName: name });
              setStep(1);
            }}
            onSkip={() => setStep(1)}
          />
        )}
        {step === 1 && <CheckStep draft={draft} patch={patch} />}
        {step === 2 && <MustHavesStep draft={draft} patch={patch} />}
        {step === 3 && <EmailStep draft={draft} patch={patch} />}
        {error && <p className="err" role="alert">{error}</p>}
        {step > 0 && (
          <div className="acts">
            <button className="btn" onClick={() => setStep(step - 1)} disabled={saving}>← Back</button>
            {step < 3 ? (
              <button className="btn p" onClick={() => setStep(step + 1)}>Next →</button>
            ) : (
              <button className="btn p" onClick={finish} disabled={saving}>{saving ? "Saving…" : "Show my matches →"}</button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/* ---------- step 1: resume ---------- */

type Reading = Pick<Profile, "skills" | "years" | "level" | "roles" | "summary">;

function ResumeStep({ onRead, onSkip, compact, current }: { onRead: (r: Reading, name: string) => void; onSkip?: () => void; compact?: boolean; current?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [paste, setPaste] = useState(false);
  const [pasted, setPasted] = useState("");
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
  const load = (file: File) =>
    run(async () => {
      if (file.size > 10 * 1024 * 1024) throw new Error("That file is over 10 MB. Try a smaller PDF or a .docx.");
      await read(await readResumeText(file), file.name);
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
          <button className="btn sm p" disabled={busy} onClick={() => run(() => read(pasted, "Pasted resume"))}>Read it</button>
        </div>
      )}
      {error && <p className="err" style={{ marginTop: 10 }} role="alert">{error}</p>}
      <div className="privacy">
        <b>🔒 Your resume stays private</b>
        <ul>
          <li>The file never leaves your device. Only its text is read, once, by our AI.</li>
          <li>We keep just your skills, experience and answers, never the resume itself.</li>
          <li>Employers can&apos;t see it. Delete your profile any time.</li>
        </ul>
      </div>
      {onSkip && (
        <button className="lnk" style={{ padding: 0, marginTop: 10 }} onClick={onSkip} disabled={busy}>
          Skip, I&apos;ll fill it in myself →
        </button>
      )}
    </div>
  );
}

/* ---------- step 2: check what we found ---------- */

function CheckStep({ draft, patch }: { draft: Profile; patch: (p: Partial<Profile>) => void }) {
  const [newSkill, setNewSkill] = useState("");
  const toggleRole = (r: string) =>
    patch({ roles: draft.roles.includes(r) ? draft.roles.filter((x) => x !== r) : draft.roles.length >= MAX_ROLES ? draft.roles : [...draft.roles, r] });
  const addSkill = (raw: string) => {
    const v = raw.trim();
    if (!v) return;
    const canon = ALL_SKILLS.find((s) => s.toLowerCase() === v.toLowerCase()) ?? v;
    if (!draft.skills.some((s) => s.toLowerCase() === canon.toLowerCase())) patch({ skills: [...draft.skills, canon] });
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
        <input className="inp" list="all-skills" placeholder="Add a skill, e.g. Kubernetes" aria-label="Add a skill" value={newSkill} onChange={(e) => setNewSkill(e.target.value)} />
        <datalist id="all-skills">{ALL_SKILLS.map((s) => <option key={s} value={s} />)}</datalist>
        <button className="btn sm" type="submit">Add</button>
      </form>
    </div>
  );
}

/* ---------- step 3: must-haves ---------- */

function MustHavesStep({ draft, patch }: { draft: Profile; patch: (p: Partial<Profile>) => void }) {
  return (
    <div>
      <h2 style={{ margin: "0 0 4px" }}>Your must-haves</h2>
      <p className="sub" style={{ margin: "0 0 14px" }}>Four quick taps.</p>

      <h4>Where do you want to work?</h4>
      <div className="opts">
        {(["", ...SETTINGS] as (WorkSetting | "")[]).map((v) => (
          <button key={v || "any"} className={`opt ${draft.setting === v ? "on" : ""}`} aria-pressed={draft.setting === v} onClick={() => patch({ setting: v })}>{v || "Any"}</button>
        ))}
      </div>

      <h4>Lowest pay you&apos;d take</h4>
      <div className="opts">
        {PAY.map((p) => (
          <button key={p} className={`opt ${draft.minPay === p ? "on" : ""}`} aria-pressed={draft.minPay === p} onClick={() => patch({ minPay: p })}>{p ? `$${p}k` : "No minimum"}</button>
        ))}
      </div>

      <h4>Do you need visa sponsorship?</h4>
      <div className="opts">
        <button className={`opt ${draft.needsVisa ? "on" : ""}`} aria-pressed={draft.needsVisa} onClick={() => patch({ needsVisa: true })}>Yes</button>
        <button className={`opt ${!draft.needsVisa ? "on" : ""}`} aria-pressed={!draft.needsVisa} onClick={() => patch({ needsVisa: false })}>No</button>
      </div>
      {draft.needsVisa && <p className="hint" style={{ margin: "6px 0 0" }}>We&apos;ll hide jobs that say they can&apos;t sponsor.</p>}

      <h4>Deal-breakers</h4>
      <div className="opts">
        <button className={`opt ${draft.noClearance ? "on" : ""}`} aria-pressed={draft.noClearance} onClick={() => patch({ noClearance: !draft.noClearance })}>No security clearance jobs</button>
        <button className={`opt ${draft.noContract ? "on" : ""}`} aria-pressed={draft.noContract} onClick={() => patch({ noContract: !draft.noContract })}>No contract jobs</button>
      </div>
    </div>
  );
}

/* ---------- step 4: daily email ---------- */

function EmailStep({ draft, patch }: { draft: Profile; patch: (p: Partial<Profile>) => void }) {
  return (
    <div>
      <h2 style={{ margin: "0 0 4px" }}>Your daily top 10</h2>
      <p className="sub" style={{ margin: "0 0 14px" }}>
        Every morning around 7:30 AM Eastern, we email the 10 new jobs from the last day that fit you best. Nothing new that fits? No email.
      </p>
      <div className="opts">
        <button className={`opt ${draft.dailyEmail ? "on" : ""}`} aria-pressed={draft.dailyEmail} onClick={() => patch({ dailyEmail: true })}>✉ Yes, email me my top 10</button>
        <button className={`opt ${!draft.dailyEmail ? "on" : ""}`} aria-pressed={!draft.dailyEmail} onClick={() => patch({ dailyEmail: false })}>No emails</button>
      </div>
      <p className="hint" style={{ margin: "8px 0 0" }}>One tap in any email turns it off.</p>
    </div>
  );
}

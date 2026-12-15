"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { MAX_RESUME_CHARS, readResumeText } from "@/lib/resume";
import { useStore } from "@/lib/store";
import { track } from "@/lib/track";
import { addedWords, downloadPdf, downloadWord, plainText, saveResumeFile } from "@/lib/tailor/client";
import { changeCounts, type Layout, type OutBlock, type ResumeMeta, type Tailored } from "@/lib/tailor/types";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";

type Step = "loading" | "start" | "working" | "result";
const STEPS = ["Your resume", "Tailoring", "Review and download"];
const LAYOUT_KEY = "tjb.tailorLayout";
const WORK_STEPS = ["Read the job's must-haves", "Found your best-fitting work", "Rewriting your resume in the job's terms", "Writing your cover note"];

const idNum = (id: string) => (id.startsWith("b") ? Number(id.slice(1)) : Infinity);

/** Undo one change: back to the person's own words and place. */
function undoBlock(list: OutBlock[], id: string): OutBlock[] {
  const i = list.findIndex((b) => b.id === id);
  if (i < 0) return list;
  const b = list[i];
  if (b.change === "added") return list.filter((x) => x.id !== id);
  let out = [...list];
  if (b.was != null) out[i] = { ...b, text: b.was, was: undefined, change: b.change === "reworded" ? "same" : b.change };
  if (out[i].change === "moved") {
    const [m] = out.splice(i, 1);
    const at = out.findIndex((x) => idNum(x.id) > idNum(m.id) && x.id.startsWith("b"));
    out.splice(at < 0 ? out.length : at, 0, { ...m, change: "same" });
    out = [...out];
  }
  return out;
}

function undoAll(list: OutBlock[]): OutBlock[] {
  return list
    .filter((b) => b.change !== "added")
    .map((b) => ({ ...b, text: b.was ?? b.text, was: undefined, change: "same" as const }))
    .sort((a, b) => idNum(a.id) - idNum(b.id));
}

/**
 * "Tailor my resume" (FEATURES.resumeTailor): one big window over the job page. Step 1 picks the
 * resume (the saved one, or a new upload that replaces it) and the layout; step 2 waits for the AI;
 * step 3 shows the tailored resume with every change marked, to edit, undo and download.
 */
export function TailorModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const { profile, saveProfile, showToast } = useStore();
  const [step, setStep] = useState<Step>("loading");
  const [resume, setResume] = useState<ResumeMeta | null>(null);
  const [t, setT] = useState<Tailored | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [layout, setLayout] = useState<Layout>("theirs");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [work, setWork] = useState(0);
  const [tab, setTab] = useState<"resume" | "keywords" | "note">("resume");
  const ref = useRef<HTMLDivElement>(null);
  const co = job.company;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    const saved = localStorage.getItem(LAYOUT_KEY);
    if (saved === "ours" || saved === "theirs") setLayout(saved);
    fetch(`/api/tailor?jobId=${job.id}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) throw new Error(d.error || "Couldn't open resume tailoring.");
        setResume(d.resume);
        setLeft(d.left);
        if (d.tailored) {
          setT(d.tailored);
          setStep("result");
        } else setStep("start");
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : "Couldn't open resume tailoring.");
        setStep("start");
      });
  }, [job.id]);

  const pickLayout = (l: Layout) => {
    setLayout(l);
    localStorage.setItem(LAYOUT_KEY, l);
  };
  const effLayout: Layout = resume?.kind === "text" ? "ours" : layout;

  // A new resume replaces the saved one, and refreshes the matching profile's skills from it.
  const upload = async (file: File) => {
    setError("");
    setBusy(true);
    try {
      const meta = await saveResumeFile(file);
      setResume(meta);
      setT(null);
      if (profile) {
        (async () => {
          const text = (await readResumeText(file)).slice(0, MAX_RESUME_CHARS);
          const res = await fetch("/api/profile/resume", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
          if (res.ok) await saveProfile({ ...profile, ...(await res.json()), resumeName: file.name });
        })().catch(() => undefined);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't save that resume.");
    } finally {
      setBusy(false);
    }
  };

  const tailor = async () => {
    setError("");
    setStep("working");
    setWork(0);
    const timer = setInterval(() => setWork((w) => Math.min(w + 1, WORK_STEPS.length - 1)), 2600);
    try {
      const res = await fetch("/api/tailor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId: job.id }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "The AI couldn't tailor your resume just now.");
      setT(d.tailored);
      setLeft(d.left);
      setTab("resume");
      setStep("result");
      track("tailor", { jobId: job.id, company: co.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setStep("start");
    } finally {
      clearInterval(timer);
    }
  };

  // The person's own edits are saved a moment after they stop typing.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const update = useCallback(
    (next: Tailored) => {
      setT(next);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        fetch("/api/tailor", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId: job.id, blocks: next.blocks, coverNote: next.coverNote }) }).catch(() => undefined);
      }, 800);
    },
    [job.id],
  );

  const stepIdx = step === "result" ? 2 : step === "working" ? 1 : 0;
  const fit = step === "start" || step === "working" || step === "loading";

  return (
    <div className="bigm-wrap" onClick={onClose}>
      <div ref={ref} className={`bigm ${fit ? "fit" : ""}`} role="dialog" aria-modal="true" aria-label="Tailor your resume" onClick={(e) => e.stopPropagation()}>
        <div className="bigm-head">
          <CompanyLogo company={co} />
          <div className="ttl">
            <b>Tailor your resume</b>
            <span className="c">{job.title} · {co.name}</span>
          </div>
          <ol className="bigm-steps" aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i === stepIdx ? "on" : i < stepIdx ? "done" : ""}>{i < stepIdx ? "✓ " : ""}{s}</li>
            ))}
          </ol>
          <button className="theme-btn" onClick={onClose} aria-label="Close">×</button>
        </div>

        {step === "loading" && <div className="bigm-body"><p className="c" style={{ textAlign: "center", margin: "3rem 0" }}>Loading…</p></div>}

        {step === "start" && (
          <StartStep resume={resume} layout={effLayout} pickLayout={pickLayout} busy={busy} error={error} upload={upload} left={left} onCancel={onClose} onGo={tailor} />
        )}

        {step === "working" && (
          <>
            <div className="bigm-body">
              <div className="working">
                <div className="modal-ic" style={{ background: "var(--lil)" }} aria-hidden="true">✎</div>
                <h2>Tailoring your resume…</h2>
                <p className="c">Reading {co.name}&apos;s must-haves and matching them to your experience. About 15 seconds.</p>
                <ul className="steps">
                  {WORK_STEPS.map((s, i) => (
                    <li key={s}>
                      <span className={`d ${i < work ? "" : i === work ? "now" : "wait"}`}>{i < work ? "✓" : i === work ? "…" : i + 1}</span>
                      <span className={i > work ? "wait-t" : ""}>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="bigm-foot">
              <span className="c">This takes a few seconds.</span>
              <span className="sp" />
            </div>
          </>
        )}

        {step === "result" && t && resume && (
          <ResultStep
            t={t}
            update={update}
            resume={resume}
            layout={effLayout}
            pickLayout={pickLayout}
            tab={tab}
            setTab={setTab}
            left={left}
            job={job}
            again={() => setStep("start")}
            showToast={showToast}
          />
        )}
        {step === "result" && (!t || !resume) && (
          <div className="bigm-body"><p className="c">Your saved resume changed. <button className="lnk" onClick={() => setStep("start")}>Tailor it again</button></p></div>
        )}
      </div>
    </div>
  );
}

/* ---------- step 1 ---------- */

function LayoutPick({ resume, layout, pickLayout, inline }: { resume: ResumeMeta | null; layout: Layout; pickLayout: (l: Layout) => void; inline?: boolean }) {
  const text = resume?.kind === "text";
  const opt = (l: Layout, title: ReactNode, desc: string, thumb: string, disabled = false) => (
    <label className={`${layout === l ? "on" : ""} ${disabled ? "off" : ""}`}>
      <input type="radio" name="tl-layout" checked={layout === l} disabled={disabled} onChange={() => pickLayout(l)} />
      <span className="rd" aria-hidden="true" />
      <span className={`thumb ${thumb}`} aria-hidden="true"><i className="n" /><i /><i className="h" /><i /><i className="s" /><i className="h" /><i /><i className="s" /></span>
      <span><b>{title}</b><span className="c">{desc}</span></span>
    </label>
  );
  return (
    <div className={`lay ${inline ? "inline" : ""}`} role="radiogroup" aria-label="Layout">
      {opt(
        "theirs",
        <>Your layout <span className="def">Default</span></>,
        text ? "Pasted text has no layout of its own. Upload a Word file or PDF to keep yours." : resume?.kind === "pdf" ? "Your own PDF, same design and fonts. Only the words change." : resume?.kind === "docx" ? "Your Word file, same fonts and spacing. Only the words change." : "Keeps the look of your own resume. Only the words change.",
        "t",
        text,
      )}
      {opt("ours", "Clean template", "One column. Reads best in hiring software.", "")}
    </div>
  );
}

function StartStep(p: {
  resume: ResumeMeta | null;
  layout: Layout;
  pickLayout: (l: Layout) => void;
  busy: boolean;
  error: string;
  upload: (f: File) => void;
  left: number | null;
  onCancel: () => void;
  onGo: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const fileInput = (
    <input
      ref={input}
      type="file"
      hidden
      accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) p.upload(f);
        e.target.value = "";
      }}
    />
  );
  const out = p.left === 0;
  return (
    <>
      <div className="bigm-body">
        <div className="start-grid">
          <div>
            <h3>1. Your resume</h3>
            {p.resume ? (
              <div className="from-file">
                <div className="fi" aria-hidden="true">▤</div>
                <div>
                  <b>{p.resume.name}</b>
                  <span className="c">
                    {p.busy ? "Saving…" : <>Added {new Date(p.resume.uploadedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · <button className="lnk" style={{ padding: 0 }} onClick={() => input.current?.click()}>Use a different one</button></>}
                  </span>
                </div>
              </div>
            ) : (
              <div
                className={`drop ${drag ? "on" : ""} ${p.busy ? "busy" : ""}`}
                style={{ padding: "1.25rem" }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  const f = e.dataTransfer.files[0];
                  if (f) p.upload(f);
                }}
              >
                <div className="drop-ic" aria-hidden="true">{p.busy ? "⏳" : "▤"}</div>
                <b>{p.busy ? "Saving your resume…" : "Drop your resume here"}</b>
                <span className="c">
                  or <button className="lnk" style={{ padding: 0 }} onClick={() => input.current?.click()} disabled={p.busy}>choose a file</button> · Word or PDF
                </span>
              </div>
            )}
            {fileInput}
            <p className="lay-note">Word files and PDFs both keep your design. Only the words change.</p>
            <h3 style={{ marginTop: "1.25rem" }}>What you get</h3>
            <ul className="what">
              <li>Your bullets reworded in this job&apos;s terms</li>
              <li>Your best-fitting work moved up</li>
              <li>Every skill and keyword the job asks for, worked in</li>
              <li>A short cover note</li>
            </ul>
          </div>
          <div>
            <h3>2. Layout</h3>
            <LayoutPick resume={p.resume} layout={p.layout} pickLayout={p.pickLayout} />
            <p className="lay-note">You can switch after it&apos;s done, at no extra cost.</p>
          </div>
        </div>
        {p.error && <p className="err" role="alert" style={{ textAlign: "center" }}>{p.error}</p>}
      </div>
      <div className="bigm-foot">
        <span className="c">{p.left == null ? "Free" : `Free · ${p.left} of 5 left today`}</span>
        <span className="sp" />
        <button className="btn" onClick={p.onCancel}>Cancel</button>
        <button className="btn p" onClick={p.onGo} disabled={!p.resume || p.busy || out}>
          {out ? "No tailors left today" : "✦ Tailor it (about 15 sec)"}
        </button>
      </div>
    </>
  );
}

/* ---------- step 3 ---------- */

function ResultStep(p: {
  t: Tailored;
  update: (t: Tailored) => void;
  resume: ResumeMeta;
  layout: Layout;
  pickLayout: (l: Layout) => void;
  tab: "resume" | "keywords" | "note";
  setTab: (t: "resume" | "keywords" | "note") => void;
  left: number | null;
  job: Job;
  again: () => void;
  showToast: (s: string, ms?: number) => void;
}) {
  const { t, update } = p;
  const [marks, setMarks] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [dl, setDl] = useState("");
  const n = changeCounts(t.blocks);
  const setBlocks = (blocks: OutBlock[]) => update({ ...t, blocks });
  const company = p.job.company.name;

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      p.showToast(`${what} copied`);
    } catch {
      p.showToast("Couldn't copy. Select the text and copy it instead.");
    }
  };
  const get = async (kind: "pdf" | "word") => {
    setDl(kind);
    try {
      if (kind === "pdf") {
        const missed = await downloadPdf(t, p.layout, company, p.resume);
        if (missed) p.showToast(`${missed === 1 ? "1 edited line was" : `${missed} edited lines were`} too long for your PDF's design and kept the old words.`);
      }
      else await downloadWord(t, p.layout, p.resume, company);
      track("tailor_download", { jobId: p.job.id, q: `${kind}:${p.layout}` });
    } catch (e) {
      p.showToast(e instanceof Error ? e.message : "Download failed. Try again.");
    } finally {
      setDl("");
    }
  };

  const keywords = (
    <div className="rail">
      <h3>Job keywords <span className="cnt">{t.keywords.length}</span></h3>
      <p className="covered" style={{ margin: "0 0 .625rem" }}>These skills and keywords from the job are now in your resume.</p>
      <div className="sk">{t.keywords.map((k) => <span key={k} className="have">✓ {k}</span>)}</div>
      {!!t.gaps?.length && (
        <>
          <h3 style={{ marginTop: "1rem" }}>Not in your resume <span className="cnt">{t.gaps.length}</span></h3>
          <p className="c" style={{ margin: "0 0 .625rem" }}>
            The job asks for these, and we didn&apos;t write them in. Add one yourself only if it&apos;s true for you: a screener will ask about it.
          </p>
          <div className="sk">{t.gaps.map((k) => <span key={k} className="miss">○ {k}</span>)}</div>
        </>
      )}
    </div>
  );
  const note = (
    <div className="rail">
      <h3>Short cover note</h3>
      <textarea className="note-edit" value={t.coverNote} onChange={(e) => update({ ...t, coverNote: e.target.value })} rows={12} aria-label="Cover note" />
      <div className="row2" style={{ gridTemplateColumns: "1fr" }}>
        <button className="btn sm" onClick={() => copy(t.coverNote, "Cover note")}>⧉ Copy</button>
      </div>
    </div>
  );

  return (
    <>
      <div className="bigm-body" data-tab={p.tab}>
        <ul className="tl-stats">
          {n.reworded > 0 && <li className="tg rew">✎ {n.reworded} lines reworded</li>}
          {n.added > 0 && <li className="tg addc">+ {n.added} new {n.added === 1 ? "bullet" : "bullets"}</li>}
          {n.moved > 0 && <li className="tg">↑ {n.moved} moved up</li>}
          {t.keywords.length > 0 && <li className="tg kw">✓ {t.keywords.length} job keywords</li>}
          {!!t.gaps?.length && <li className="tg">○ {t.gaps.length} not in your resume</li>}
        </ul>
        <div className="tabs tl-tabs" role="tablist">
          {(["resume", "keywords", "note"] as const).map((k) => (
            <button key={k} role="tab" aria-selected={p.tab === k} className={p.tab === k ? "on" : ""} onClick={() => p.setTab(k)}>
              {k === "resume" ? "Resume" : k === "keywords" ? "Keywords" : "Cover note"}
            </button>
          ))}
        </div>
        <div className="tl-grid">
          <div className="tl-col-resume">
            <div className="tl-phone-lay"><LayoutPick resume={p.resume} layout={p.layout} pickLayout={p.pickLayout} inline /></div>
            <div className="tl-tools">
              <span className="c tl-hint">Click any line to edit it. <b>Yellow</b> lines were reworded from your own words, nothing new was added; click one to see the old text.</span>
              <span className="tl-tools-r">
                <label className="sw">
                  <input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} />
                  <i aria-hidden="true" />
                  Show changes
                </label>
                <button className="btn sm" onClick={() => setBlocks(undoAll(t.blocks))}>Undo all</button>
              </span>
            </div>
            <div className="paper-wrap">
              <Paper
                blocks={t.blocks}
                layout={p.layout}
                marks={marks}
                open={open}
                setOpen={setOpen}
                editing={editing}
                setEditing={setEditing}
                onText={(id, text) =>
                  setBlocks(t.blocks.map((b) => (b.id !== id || b.text === text ? b : { ...b, text, was: b.was ?? b.text, change: b.change === "same" || b.change === "moved" ? "reworded" : b.change })))
                }
                onUndo={(id) => {
                  setBlocks(undoBlock(t.blocks, id));
                  setOpen(null);
                }}
              />
              <div className="legend">
                <span className="l1">Reworded for this job</span>
                <span className="l2">Added from the job</span>
                <span className="l3">Moved up</span>
                <span>Marks never show in the file.</span>
              </div>
            </div>
          </div>
          <aside className="tl-aside">
            <div className="rail tl-lay">
              <h3>Layout</h3>
              <LayoutPick resume={p.resume} layout={p.layout} pickLayout={p.pickLayout} />
              {p.resume.kind === "pdf" && p.layout === "theirs" && <p className="lay-note">The PDF download is your own file with the new words in place. The preview here is a close sketch of it.</p>}
            </div>
            <div className="tl-kw">{keywords}</div>
            <div className="tl-note">{note}</div>
          </aside>
        </div>
      </div>
      <div className="bigm-foot">
        <span className="c">
          Saved here for this job{p.left != null ? ` · ${p.left} of 5 left today` : ""} · <button className="lnk" style={{ padding: 0 }} onClick={p.again}>Tailor again</button>
        </span>
        <span className="sp" />
        <button className="btn sm tl-copy" onClick={() => copy(plainText(t.blocks), "Resume text")}>⧉ Copy text</button>
        <button className="btn" onClick={() => get("word")} disabled={!!dl}>{dl === "word" ? "…" : "⤓ Word"}</button>
        <button className="btn" onClick={() => get("pdf")} disabled={!!dl}>{dl === "pdf" ? "…" : "⤓ PDF"}</button>
        <a className="btn p tl-apply" href={p.job.applyUrl} target="_blank" rel="noopener noreferrer">
          Apply<span className="on-site">{` on ${company}'s site`}</span>{" ↗"}
        </a>
      </div>
    </>
  );
}

/* ---------- the resume page ---------- */

function Paper(p: {
  blocks: OutBlock[];
  layout: Layout;
  marks: boolean;
  open: string | null;
  setOpen: (id: string | null) => void;
  editing: string | null;
  setEditing: (id: string | null) => void;
  onText: (id: string, text: string) => void;
  onUndo: (id: string) => void;
}) {
  const theirs = p.layout === "theirs";
  return (
    <div className={`paper ${theirs ? "theirs" : "ours"}`}>
      {p.blocks.map((b) => {
        const s = b.style;
        const css = theirs
          ? {
              fontFamily: `${s.font ? `"${s.font}", ` : ""}${s.serif ? "Georgia, 'Times New Roman', serif" : "Arial, Helvetica, sans-serif"}`,
              fontSize: `calc(var(--pt) * ${s.size})`,
              fontWeight: s.bold ? 700 : 400,
              fontStyle: s.italic ? "italic" : undefined,
              color: s.color || undefined,
              textAlign: s.align,
              textTransform: s.caps ? ("uppercase" as const) : undefined,
            }
          : undefined;
        const changed = p.marks && b.change !== "same";
        const parts = p.marks && b.change === "reworded" && b.was != null ? addedWords(b.was, b.text) : null;
        const mark = !changed ? "" : b.change === "added" ? "add" : b.change === "moved" ? "moved" : parts ? "" : "chg";
        const isOpen = p.open === b.id;
        const body =
          p.editing === b.id ? (
            <span
              className="ed"
              contentEditable
              suppressContentEditableWarning
              ref={(el) => el?.focus()}
              onBlur={(e) => {
                p.onText(b.id, (e.currentTarget.textContent ?? "").replace(/ {2}\| {2}/g, "\t").trim() || b.text);
                p.setEditing(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  (e.currentTarget as HTMLElement).blur();
                }
              }}
            >
              {b.text.replace(/\t/g, "  |  ")}
            </span>
          ) : b.text.includes("\t") ? (
            <span className="split">{b.text.split(/\t+/).map((x, i) => <span key={i}>{x}</span>)}</span>
          ) : parts ? (
            parts.map((x, i) => (x.added && x.text.trim() ? <span key={i} className="add">{x.text}</span> : x.text))
          ) : (
            b.text
          );
        return (
          <div key={b.id} className={`pb k-${b.kind}`}>
            <div
              className={`tln ${mark} ${isOpen ? "open" : ""}`}
              style={css}
              role="button"
              tabIndex={0}
              onClick={() => p.editing !== b.id && p.setOpen(isOpen ? null : b.id)}
              onKeyDown={(e) => e.key === "Enter" && p.editing !== b.id && p.setOpen(isOpen ? null : b.id)}
            >
              {body}
              {changed && b.change === "moved" && <span className="moved-tag">Moved up</span>}
            </div>
            {isOpen && p.editing !== b.id && (
              <div className="was">
                <span>
                  {b.was != null ? (
                    <><b>Was:</b> <s>{b.was.replace(/\t/g, "  ")}</s></>
                  ) : b.change === "added" ? (
                    <b>Added from the job.</b>
                  ) : b.change === "moved" ? (
                    <b>Moved up because it fits the job.</b>
                  ) : (
                    <b>Your words.</b>
                  )}
                </span>
                <span className="acts">
                  <button className="lnk k" onClick={() => p.setEditing(b.id)}>Edit</button>
                  {b.change !== "same" && <button className="lnk" onClick={() => p.onUndo(b.id)}>{b.change === "added" ? "Remove" : "Undo"}</button>}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

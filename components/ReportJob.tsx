"use client";

import { useEffect, useState } from "react";
import { REPORT_NOTE_MAX, REPORT_REASONS, type ReportReason } from "@/lib/report-reasons";
import { useStore } from "@/lib/store";
import type { Job } from "@/lib/types";
import { Modal } from "./Modal";

const KEY = "tjb-reported";
const readReported = (): number[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
};

/** "Report this job" link + form. Anyone can report; no account needed. */
export function ReportJob({ job }: { job: Job }) {
  const { showToast } = useStore();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => setDone(readReported().includes(job.id)), [job.id]);

  const close = () => {
    setOpen(false);
    setError(null);
  };

  const submit = async () => {
    if (!reason || busy) return;
    if (reason === "other" && !note.trim()) {
      setError("Add a short note so we know what's wrong.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: job.id, reason, note: note.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && data.status !== "rate_limited") throw new Error(data.error ?? data.message ?? "Couldn't send the report.");
      if (res.ok) {
        localStorage.setItem(KEY, JSON.stringify([...readReported().filter((id) => id !== job.id), job.id].slice(-500)));
        setDone(true);
        setOpen(false);
        setReason(null);
        setNote("");
      }
      showToast(data.message ?? "Thanks for the report.");
    } catch (e) {
      setError((e as Error).message || "Couldn't send the report. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="btn sm" onClick={() => setOpen(true)} disabled={done} aria-label={done ? "You reported this job" : "Report this job"}>
        {done ? "⚑ Reported" : "⚑ Report this job"}
      </button>
      <Modal open={open} onClose={close} label="Report this job">
        <button className="x modal-x" onClick={close} aria-label="Close">×</button>
        <div className="modal-ic" aria-hidden="true" style={{ background: "var(--sun)" }}>⚑</div>
        <h2>Report this job</h2>
        <p className="c">
          {job.title} at <b style={{ color: "var(--ink)" }}>{job.company.name}</b>. What&apos;s wrong?
        </p>
        <form
          className="report-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <fieldset>
            <legend className="sr-only">Reason</legend>
            {REPORT_REASONS.map((r, i) => (
              <label key={r.id} className={`report-opt ${reason === r.id ? "on" : ""}`}>
                <input type="radio" name="reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} data-autofocus={i === 0 ? true : undefined} />
                <span>
                  <b>{r.label}</b>
                  <small>{r.hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="report-note">
            <small>Note {reason === "other" ? "" : "(optional)"}</small>
            <textarea
              className="inp"
              rows={3}
              maxLength={REPORT_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={reason === "expired" ? "e.g. the apply page says the role is filled" : "Anything that helps us check"}
            />
          </label>
          {error && <p className="report-err" role="alert">{error}</p>}
          <div className="modal-acts">
            <button type="submit" className="btn p" disabled={!reason || busy}>{busy ? (reason === "expired" ? "Checking…" : "Sending…") : "Send report"}</button>
            <button type="button" className="btn" onClick={close}>Cancel</button>
          </div>
          <p className="fine">
            {reason === "expired"
              ? "We'll check the company's site right now and take it down if it's gone."
              : "Reports are anonymous. Jobs that several people report are hidden."}
          </p>
        </form>
      </Modal>
    </>
  );
}

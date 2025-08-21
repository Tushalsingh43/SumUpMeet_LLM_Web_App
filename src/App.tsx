import React, { useEffect, useState } from "react";
import { analyze, refine, upload, uploadAudio } from "./api";

/* ===== Backend base (used for PDF) ===== */
const API: string =
  (import.meta as any).env?.VITE_API_BASE ?? "http://127.0.0.1:8000";

/* ==== Minimal Web Speech API typings ==== */
declare global {
  interface Window {
    webkitSpeechRecognition?: { new (): SpeechRecognition };
    SpeechRecognition?: { new (): SpeechRecognition };
  }
  interface SpeechRecognition extends EventTarget {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    start(): void;
    stop(): void;
    onresult: (event: SpeechRecognitionEvent) => void;
    onerror: (event: any) => void;
  }
  interface SpeechRecognitionEvent extends Event {
    resultIndex: number;
    results: SpeechRecognitionResultList;
  }
}

/* ---------------- Types ---------------- */
type Result = {
  summary: string;
  action_items: string[];
  decisions: string[];
  risks: string[];
  sentiment: string;
  highlights: string[];
};

/* ---------  helpers ---------- */
function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* --------- Top Nav ---------- */
function TopNav() {
  return (
    <header className="navglass">
      <a
        className="brandline"
        href="#"
        onClick={(e) => {
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        <span className="brand-name">
          <span className="brand-dark">SumUp</span>
          <span className="brand-gradient">Meet</span>
        </span>
      </a>

      <nav className="links">
        <button className="link" onClick={() => scrollToId("minutes")}>
          Minutes
        </button>
        <button className="link" onClick={() => scrollToId("output")}>
          Output
        </button>
      </nav>
    </header>
  );
}

/* ------------ Recorder hook ------------ */
function useRecorder() {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [chunks, setChunks] = useState<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);

  async function start() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(stream, { mimeType: "audio/webm" });
    setChunks([]);
    mr.ondataavailable = (e: BlobEvent) => {
      if (e.data && e.data.size) setChunks((prev) => [...prev, e.data]);
    };
    mr.onstop = () => stream.getTracks().forEach((t) => t.stop());
    mr.start(200);
    setRec(mr);
    setSeconds(0);
    setRecording(true);
  }

  function stop(): Promise<Blob> {
    return new Promise<Blob>((resolve) => {
      if (!rec) return resolve(new Blob());
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: "audio/webm" });
        setRecording(false);
        resolve(blob);
      };
      rec.stop();
    });
  }

  return { start, stop, recording, seconds };
}

/* ------------ Recorder UI ------------ */
function Recorder({
  onTextChunk,
  onSaved,
}: {
  onTextChunk: (text: string) => void;
  onSaved: (info: { ok: boolean; filename: string }) => void;
}) {
  const { start, stop, recording, seconds } = useRecorder();
  const [sttOn, setSttOn] = useState(true);
  const [recognizer, setRecognizer] = useState<SpeechRecognition | null>(null);

  function startSTT() {
    const SR =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      alert("Speech Recognition not supported in this browser.");
      return;
    }
    const rec: SpeechRecognition = new SR();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e: SpeechRecognitionEvent) => {
      let finalChunk = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const alt = (r.length > 0 ? r.item(0) : null) as any;
        if ((r as any).isFinal && alt) finalChunk += alt.transcript + " ";
      }
      if (finalChunk.trim()) onTextChunk(finalChunk.trim() + "\n");
    };
    rec.onerror = () => {};
    rec.start();
    setRecognizer(rec);
  }

  function stopSTT() {
    try {
      recognizer?.stop();
    } catch {}
    setRecognizer(null);
  }

  const handleStart = async () => {
    await start();
    if (sttOn) startSTT();
  };

  const handleStop = async () => {
    const blob = await stop();
    stopSTT();
    try {
      const res = await uploadAudio(blob);
      onSaved({ ok: res.ok, filename: res.filename });
    } catch {
      onSaved({ ok: false, filename: "" });
    }
  };

  return (
    <div className="record-row">
      <button
        className={`mic-btn-modern ${recording ? "recording" : ""}`}
        onClick={recording ? handleStop : handleStart}
        title={recording ? "Stop recording" : "Start recording"}
      >
        {recording ? (
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="red" viewBox="0 0 24 24">
            <rect x="6" y="6" width="12" height="12" rx="2" />
          </svg>
        ) : (
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 14 0h-2z"/>
            <path d="M19 11h2a9 9 0 0 1-18 0h2a7 7 0 0 0 14 0z"/>
          </svg>
        )}
      </button>

      <div className="timer-pill">
        {String(Math.floor(seconds / 60)).padStart(2, "0")}:
        {String(seconds % 60).padStart(2, "0")}
      </div>
    </div>
  );
}

/* =================== MAIN APP =================== */
export default function App() {
  // Inputs
  const [meetingTitle, setMeetingTitle] = useState<string>("");
  const [meetingDate, setMeetingDate] = useState<string>(
    new Date().toISOString().slice(0, 16)
  );
  const [transcript, setTranscript] = useState<string>("");
  const [quickNote, setQuickNote] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const [err, setErr] = useState<string | null>(null);

  // Output
  const [summaryText, setSummaryText] = useState<string>("");
  const [refineInput, setRefineInput] = useState<string>("");

  // ---------- Analyze ----------
  async function onAnalyze() {
    setBusy(true);
    setErr(null);
    try {
      const combined = [
        meetingTitle ? `Title: ${meetingTitle}` : "",
        meetingDate ? `Date: ${meetingDate}` : "",
        transcript,
        quickNote ? `Note: ${quickNote}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const data: Result = await analyze(combined, "en");
      setSummaryText(data.summary || "");
    } catch (e: any) {
      setErr(e.message || "Request failed");
    } finally {
      setBusy(false);
    }
  }

  // ---------- Upload .txt ----------
  async function onUploadFile(f?: File) {
    if (!f) return;
    setBusy(true);
    setErr(null);
    try {
      const data = await upload(f);
      setTranscript(data.transcript);
    } catch (e: any) {
      setErr(e.message || "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  // ---------- Refine summary ----------
  async function onRefine(inst: string) {
    if (!summaryText.trim() || !inst.trim()) return;
    try {
      const { result } = await refine(summaryText, inst);
      setSummaryText(result);
    } catch (e: any) {
      setErr(e.message || "Refine failed");
    }
  }

  // ---------- Export (Plain text + PDF) ----------
  function buildPlainExport(): string {
    const lines: string[] = [];
    lines.push("SumUpMeet");
    if (meetingTitle) lines.push(`Meeting: ${meetingTitle}`);
    if (meetingDate) lines.push(`Date:    ${meetingDate}`);
    lines.push("");
    lines.push("Summary:");
    lines.push(summaryText || "(no summary)");
    lines.push("");
    return lines.join("\n");
  }

  function downloadTXT() {
    const txt = buildPlainExport();
    const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = (meetingTitle ? meetingTitle : "sumupmeet") + ".txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadPDFClient() {
    const res = await fetch(`${API}/export/pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: meetingTitle || "",
        date: meetingDate || "",
        summary: summaryText || "",
      }),
    });
    if (!res.ok) {
      const msg = await res.text();
      throw new Error(`PDF failed: ${msg}`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sumup-meet.pdf";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <TopNav />

      <main className="simple-wrap" style={{ paddingTop: 16 }}>
        {/* INPUT CARD */}
        <section id="minutes" className="card" style={{ marginBottom: 16 }}>
          <div className="section-head">
            <h3>Write To summarize</h3>
          </div>

          {/* Title / Date / Small note */}
          <div
            className="grid-3"
            style={{
              marginBottom: 10,
              display: "grid",
              gap: 10,
              gridTemplateColumns: "2fr 1fr 1fr",
            }}
          >
            <input
              type="text"
              className="input"
              placeholder="Meeting title"
              value={meetingTitle}
              onChange={(e) => setMeetingTitle(e.target.value)}
            />
            <input
              type="datetime-local"
              className="input"
              value={meetingDate}
              onChange={(e) => setMeetingDate(e.target.value)}
            />
            <input
              type="text"
              className="input"
              placeholder="Quick note (optional)"
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value)}
            />
          </div>

          {/* Transcript only */}
          <div>
            <textarea
              className="textarea"
              rows={8}
              placeholder="Paste transcript or speak to fill this…"
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
            />

            {/* Recorder + upload */}
            <div className="record-row" style={{ marginBottom: 8 }}>
              <Recorder
                onTextChunk={(t) =>
                  setTranscript((prev) => (prev ? prev + "\n" : "") + t)
                }
                onSaved={(info) => console.log("Audio saved:", info)}
              />
              <input
                type="file"
                accept=".txt,.md,.markdown,.pdf"
                onChange={(e) => onUploadFile(e.target.files?.[0] ?? undefined)}
              />
            </div>
          </div>

          {/* Analyze */}
          <div className="actions-row" style={{ marginTop: 12 }}>
            <button
              className="btn primary"
              onClick={onAnalyze}
              disabled={busy || (!transcript.trim() && !quickNote.trim())}
            >
              {busy ? (
                <div className="loading-indicator">
                  <span></span>
                  <span></span>
                  <span></span>
                  <span className="loading-text">Generating...</span>
                </div>
              ) : (
                "Summarize"
              )}
            </button>
            {err && <span className="error-text">{err}</span>}
          </div>
        </section>

        {/* OUTPUT CARD */}
        {summaryText ? (
          <section id="output" className="card">
            {/* Summary */}
            <h3 style={{ margin: "6px 0" }}>Summary</h3>
            <textarea
              className="textarea"
              rows={6}
              value={summaryText}
              onChange={(e) => setSummaryText(e.target.value)}
              placeholder="AI summary will appear here…"
            />

            {/* Refine */}
            <div className="actions-row" style={{ marginTop: 8 }}>
              <input
                className="input"
                placeholder="Refine summary (e.g., 'shorter, with bullets')"
                value={refineInput}
                onChange={(e) => setRefineInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const inst = refineInput.trim();
                    if (inst) onRefine(inst);
                  }
                }}
              />
              <button
                className="btn primary"
                onClick={() => onRefine(refineInput || "Make concise bullets; keep 5 points.")}
                disabled={!refineInput.trim()}
              >
                Refine
              </button>
            </div>

            {/* Export */}
            <div className="action-buttons">
              <button className="btn ghost" onClick={downloadTXT}>
                Download .txt
              </button>
              <button className="btn ghost" onClick={downloadPDFClient}>
                Download PDF
              </button>
            </div>
          </section>
        ) : null}
      </main>
    </>
  );
}

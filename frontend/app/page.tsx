"use client";

import Image from "next/image";
import { useState, useEffect, useRef } from "react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type Phase =
  | { tag: "idle" }
  | { tag: "submitting" }
  | { tag: "polling"; jobId: string; status: string; message: string; title: string | null }
  | { tag: "done"; jobId: string; title: string | null }
  | { tag: "error"; message: string };

function getYouTubeThumbnail(url: string): string | null {
  const match = url.match(/(?:[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match ? `https://img.youtube.com/vi/${match[1]}/hqdefault.jpg` : null;
}

function Thumbnail({ src }: { src: string }) {
  return (
    <div className="relative w-32 aspect-video flex-shrink-0 rounded-lg overflow-hidden bg-zinc-800">
      <Image src={src} alt="Video thumbnail" fill className="object-cover" unoptimized />
    </div>
  );
}

type Model = "htdemucs_ft" | "htdemucs";

const MODELS: { id: Model; label: string; speed: string; caveat: string }[] = [
  {
    id: "htdemucs_ft",
    label: "Best quality",
    speed: "~5–8 min",
    caveat: "Recommended for final use",
  },
  {
    id: "htdemucs",
    label: "Fast",
    speed: "~3–4 min",
    caveat: "Some vocal bleed — music leaks into the vocal track",
  },
];

export default function Home() {
  const [url, setUrl] = useState("");
  const [model, setModel] = useState<Model>("htdemucs_ft");
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ tag: "idle" });
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  function stopPolling() {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }

  function startPolling(jobId: string) {
    intervalRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${API}/api/status/${jobId}`);
        if (!res.ok) {
          stopPolling();
          setPhase({ tag: "error", message: "Lost connection to server." });
          return;
        }
        const data = await res.json();
        if (data.status === "done") {
          stopPolling();
          setPhase({ tag: "done", jobId, title: data.title });
        } else if (data.status === "error") {
          stopPolling();
          setPhase({ tag: "error", message: data.error ?? "Processing failed." });
        } else {
          setPhase((prev) =>
            prev.tag === "polling"
              ? { ...prev, status: data.status, message: data.message, title: data.title }
              : prev
          );
        }
      } catch {
        // Network glitch — keep polling
      }
    }, 3000);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setThumbnail(getYouTubeThumbnail(url.trim()));
    setPhase({ tag: "submitting" });
    try {
      const res = await fetch(`${API}/api/process`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), model }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "Server error" }));
        throw new Error(err.detail ?? "Server error");
      }
      const { job_id } = await res.json();
      setPhase({ tag: "polling", jobId: job_id, status: "queued", message: "Job queued...", title: null });
      startPolling(job_id);
    } catch (err) {
      setPhase({ tag: "error", message: err instanceof Error ? err.message : "Failed to submit." });
    }
  }

  async function downloadTrack(jobId: string, type: "karaoke" | "vocals") {
    try {
      const res = await fetch(`${API}/api/download/${jobId}/${type}`);
      if (!res.ok) throw new Error("Download request failed");
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const rfc5987 = disposition.match(/filename\*=UTF-8''([^\s;]+)/i);
      const plain = disposition.match(/filename="([^"]+)"/);
      const filename = rfc5987 ? decodeURIComponent(rfc5987[1]) : (plain?.[1] ?? `${type}.mp3`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
    } catch (err) {
      alert(`Download failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function reset() {
    stopPolling();
    setThumbnail(null);
    setPhase({ tag: "idle" });
    setUrl("");
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-10 px-6 py-16">
      {/* Header */}
      <div className="text-center space-y-3 max-w-lg">
        <h1 className="text-5xl font-bold tracking-tight">YouTube to Karaoke</h1>
        <p className="text-zinc-400 text-lg">
          Paste a YouTube URL — get an instrumental track and isolated vocals.
        </p>
      </div>

      {/* Input form */}
      {(phase.tag === "idle" || phase.tag === "error") && (
        <form onSubmit={handleSubmit} className="w-full max-w-xl space-y-3">
          {phase.tag === "error" && (
            <div className="rounded-xl bg-red-950 border border-red-800 px-4 py-3 text-red-300 text-sm">
              {phase.message}
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://youtube.com/watch?v=..."
              required
              className="flex-1 rounded-xl bg-zinc-900 border border-zinc-700 px-4 py-3 text-sm
                         focus:outline-none focus:ring-2 focus:ring-indigo-500
                         placeholder:text-zinc-600"
            />
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-6 py-3 text-sm font-semibold transition-colors whitespace-nowrap"
            >
              Convert
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {MODELS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setModel(m.id)}
                className={`rounded-xl border p-3 text-left text-sm transition-colors ${
                  model === m.id
                    ? "bg-indigo-600/20 border-indigo-500 text-white"
                    : "bg-zinc-900 border-zinc-700 text-zinc-400 hover:border-zinc-600"
                }`}
              >
                <span className="block font-semibold">{m.label}</span>
                <span className="block text-xs mt-0.5 opacity-70">{m.speed}</span>
                <span className={`block text-xs mt-1 ${model === m.id ? "text-indigo-300" : "text-zinc-500"}`}>
                  {m.caveat}
                </span>
              </button>
            ))}
          </div>
        </form>
      )}

      {/* Submitting */}
      {phase.tag === "submitting" && (
        <p className="text-zinc-400 animate-pulse">Submitting...</p>
      )}

      {/* Processing */}
      {phase.tag === "polling" && (
        <div className="w-full max-w-xl space-y-4">
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-6 space-y-5">
            <div className="flex gap-4 items-start">
              {thumbnail && <Thumbnail src={thumbnail} />}
              <div className="flex-1 min-w-0 space-y-1">
                {phase.title
                  ? <p className="font-semibold truncate">{phase.title}</p>
                  : <div className="h-4 w-48 rounded bg-zinc-800 animate-pulse" />
                }
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-zinc-300">{phase.message}</span>
                <span className="text-indigo-400 capitalize">{phase.status}</span>
              </div>
              <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                <div className="h-full w-2/5 rounded-full shimmer" />
              </div>
            </div>
            <p className="text-xs text-zinc-500">
              Vocal separation takes 2–8 minutes depending on song length.
            </p>
          </div>
          <button onClick={reset} className="text-sm text-zinc-500 hover:text-zinc-300 underline">
            Cancel
          </button>
        </div>
      )}

      {/* Done */}
      {phase.tag === "done" && (
        <div className="w-full max-w-xl space-y-4">
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-6 space-y-5">
            <div className="flex gap-4 items-start">
              {thumbnail && <Thumbnail src={thumbnail} />}
              <div className="flex-1 min-w-0 space-y-1">
                {phase.title && <p className="font-semibold truncate">{phase.title}</p>}
                <p className="text-sm text-green-400">Ready — files expire in 1 hour.</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => downloadTrack(phase.jobId, "karaoke")}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-4 text-sm font-semibold transition-colors text-left"
              >
                <span className="block">Karaoke track</span>
                <span className="block text-xs font-normal text-indigo-300 mt-0.5">
                  Music, no vocals
                </span>
              </button>
              <button
                onClick={() => downloadTrack(phase.jobId, "vocals")}
                className="rounded-xl bg-zinc-700 hover:bg-zinc-600 px-4 py-4 text-sm font-semibold transition-colors text-left"
              >
                <span className="block">Vocals only</span>
                <span className="block text-xs font-normal text-zinc-400 mt-0.5">
                  Isolated voice track
                </span>
              </button>
            </div>
          </div>
          <button onClick={reset} className="text-sm text-zinc-500 hover:text-zinc-300 underline">
            Process another song
          </button>
        </div>
      )}

      {/* Footer */}
      <p className="text-xs text-zinc-600">
        Open source &amp; made with ♥ in Italy
      </p>
    </main>
  );
}

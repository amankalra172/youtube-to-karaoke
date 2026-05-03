import os
import re
import shutil
import threading
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal
from urllib.parse import quote

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

app = FastAPI(title="YouTube to Karaoke API")

ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

BASE_TMP = Path(os.getenv("JOBS_DIR", "/tmp/karaoke_jobs"))
BASE_TMP.mkdir(parents=True, exist_ok=True)

JOB_TTL = 3600  # seconds

jobs: dict[str, dict] = {}
jobs_lock = threading.Lock()


class ProcessRequest(BaseModel):
    url: str
    model: Literal["htdemucs_ft", "htdemucs"] = "htdemucs_ft"


def _update(job_id: str, **kwargs: object) -> None:
    with jobs_lock:
        jobs[job_id].update(kwargs)


def run_job(job_id: str, url: str, model: str, job_dir: Path) -> None:
    import subprocess

    try:
        # Step 1: download audio — title comes from the downloaded filename
        _update(job_id, status="downloading", message="Downloading audio...")
        dl = subprocess.run(
            ["yt-dlp", "-x", "--audio-format", "mp3", "--audio-quality", "0",
             "--no-playlist",
             "-o", str(job_dir / "%(title)s.%(ext)s"), url],
            capture_output=True, text=True, timeout=300,
        )
        if dl.returncode != 0:
            raise RuntimeError(f"Download failed: {dl.stderr.strip()}")

        mp3_files = list(job_dir.glob("*.mp3"))
        if not mp3_files:
            raise RuntimeError("Downloaded audio not found")
        mp3 = mp3_files[0]
        title = mp3.stem
        _update(job_id, title=title)

        # Step 2: separate vocals
        _update(job_id, status="separating", message="Separating vocals (this takes a few minutes)...")
        sep = subprocess.run(
            ["demucs", "-n", model, "--two-stems=vocals", "--overlap", "0.1",
             "--out", str(job_dir / "separated"), str(mp3)],
            capture_output=True, text=True, timeout=900,
        )
        if sep.returncode != 0:
            raise RuntimeError(f"Demucs failed: {sep.stderr.strip()}")

        stem_dir = job_dir / "separated" / model / mp3.stem
        if not (stem_dir / "no_vocals.wav").exists():
            raise RuntimeError("Demucs output not found — unexpected directory structure")

        # Step 3: convert to MP3
        _update(job_id, status="converting", message="Converting to MP3...")
        karaoke_mp3 = job_dir / f"{title} [no_vocals].mp3"
        vocals_mp3 = job_dir / f"{title} [vocals].mp3"

        for wav_name, out_path in [("no_vocals.wav", karaoke_mp3), ("vocals.wav", vocals_mp3)]:
            r = subprocess.run(
                ["ffmpeg", "-i", str(stem_dir / wav_name),
                 "-codec:a", "libmp3lame", "-b:a", "320k", str(out_path), "-y"],
                capture_output=True, text=True, timeout=120,
            )
            if r.returncode != 0:
                raise RuntimeError(f"ffmpeg failed: {r.stderr.strip()}")

        shutil.rmtree(job_dir / "separated", ignore_errors=True)
        mp3.unlink(missing_ok=True)

        _update(job_id,
                status="done",
                message="Done! Tracks are ready.",
                karaoke_path=str(karaoke_mp3),
                vocals_path=str(vocals_mp3))

    except Exception as exc:
        _update(job_id, status="error", message="Processing failed.", error=str(exc))


def _cleanup_daemon() -> None:
    while True:
        time.sleep(300)
        cutoff = datetime.utcnow() - timedelta(seconds=JOB_TTL)
        with jobs_lock:
            expired = [jid for jid, j in jobs.items() if j["created_at"] < cutoff]
            for jid in expired:
                del jobs[jid]
        for jid in expired:
            shutil.rmtree(BASE_TMP / jid, ignore_errors=True)


threading.Thread(target=_cleanup_daemon, daemon=True).start()


# ── Routes ──────────────────────────────────────────────────────────────────

@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/api/process")
def create_job(req: ProcessRequest) -> dict:
    if not re.match(r"https?://(www\.)?(youtube\.com|youtu\.be)/", req.url):
        raise HTTPException(400, "Only YouTube URLs are supported")

    job_id = str(uuid.uuid4())
    job_dir = BASE_TMP / job_id
    job_dir.mkdir(parents=True)

    with jobs_lock:
        jobs[job_id] = {
            "status": "queued",
            "message": "Job queued...",
            "title": None,
            "error": None,
            "karaoke_path": None,
            "vocals_path": None,
            "created_at": datetime.utcnow(),
        }

    threading.Thread(target=run_job, args=(job_id, req.url, req.model, job_dir), daemon=True).start()
    return {"job_id": job_id}


@app.get("/api/status/{job_id}")
def get_status(job_id: str) -> dict:
    with jobs_lock:
        job = jobs.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    return {
        "job_id": job_id,
        "status": job["status"],
        "message": job["message"],
        "title": job["title"],
        "error": job["error"],
    }


@app.get("/api/download/{job_id}/{track_type}")
def download_file(job_id: str, track_type: str) -> FileResponse:
    if track_type not in ("karaoke", "vocals"):
        raise HTTPException(400, "track_type must be 'karaoke' or 'vocals'")

    with jobs_lock:
        job = jobs.get(job_id)

    if not job:
        raise HTTPException(404, "Job not found")
    if job["status"] != "done":
        raise HTTPException(409, "Job not complete yet")

    path_key = "karaoke_path" if track_type == "karaoke" else "vocals_path"
    file_path = job.get(path_key)

    if not file_path or not Path(file_path).exists():
        raise HTTPException(410, "File has expired or was not found")

    filename = Path(file_path).name
    return FileResponse(
        path=file_path,
        media_type="audio/mpeg",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )

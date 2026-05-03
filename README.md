# YouTube to Karaoke

Strip vocals from any YouTube song and download two 320 kbps MP3s:

- **Karaoke track** — music without vocals
- **Vocal track** — isolated voice

Powered by [Demucs](https://github.com/facebookresearch/demucs) (Meta AI) and [yt-dlp](https://github.com/yt-dlp/yt-dlp).

## Architecture

```
Browser
  └─▶ Vercel (Next.js frontend)
          └─▶ Render (FastAPI backend)
                  └─▶ yt-dlp → demucs → ffmpeg
```

Frontend on Vercel (free tier). Backend on Render (Starter plan, $7/mo — demucs needs ~1 GB RAM).

---

## Local Development

**Requirements:** Python 3.11+, Node.js 20+, `ffmpeg` (`brew install ffmpeg`)

### Backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate

# Install CPU-only PyTorch (smaller than the default CUDA build)
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu

pip install -r requirements.txt
cp .env.example .env

uvicorn main:app --reload
# API running at http://localhost:8000
```

### Frontend

```bash
cd frontend
npm install
cp .env.example .env.local
# .env.local already sets NEXT_PUBLIC_API_URL=http://localhost:8000

npm run dev
# App running at http://localhost:3000
```

---

## Deployment

### 1. Backend → Render

1. Push this repo to GitHub
2. Go to [render.com](https://render.com) → New → Web Service
3. Connect your GitHub repo
4. Set **Root Directory** to `backend`
5. Choose **Docker** runtime, **Starter** plan ($7/mo)
6. Add environment variables:
   - `ALLOWED_ORIGINS` → your Vercel URL (set after step below, e.g. `https://your-app.vercel.app`)
   - `DEMUCS_MODEL` → `htdemucs_ft` (or `htdemucs` for faster processing)
7. Note your Render service URL (e.g. `https://youtube-to-karaoke-api.onrender.com`)

> The Render disk in `render.yaml` mounts `/tmp` as persistent storage so completed jobs survive service restarts.

### 2. Frontend → Vercel

1. Go to [vercel.com](https://vercel.com) → Add New Project → Import your GitHub repo
2. Set **Root Directory** to `frontend`
3. Add environment variable:
   - `NEXT_PUBLIC_API_URL` → your Render service URL from above
4. Deploy

> `NEXT_PUBLIC_API_URL` is inlined at build time by Next.js. If your Render URL ever changes, redeploy the frontend.

### 3. Connect them

After both are deployed, go back to the Render dashboard and set:
- `ALLOWED_ORIGINS` = your Vercel deployment URL (e.g. `https://your-app.vercel.app`)

Then trigger a new Render deploy for the CORS setting to take effect.

---

## Bash Script

The original standalone script still works without any web infrastructure:

```bash
./karaoke.sh "https://youtube.com/watch?v=..."
```

Optional: pass a model as a second argument (default is `htdemucs_ft`):

```bash
./karaoke.sh "https://youtube.com/watch?v=..." htdemucs
```

### Output

Files are saved in `<Song Title>/`:

- `Song Title [no_vocals].mp3` — karaoke track (music only)
- `Song Title [vocals].mp3` — isolated vocals

---

## Models

| Model | Quality | Speed |
|---|---|---|
| `htdemucs_ft` | Best (default) | ~5 min |
| `htdemucs` | Good | ~3 min |
| `htdemucs_6s` | Good, 6 stems | ~4 min |
| `mdx_extra` | Alternate | ~4 min |

Model weights (~385 MB) are downloaded on first use and cached automatically.

---

## License

MIT

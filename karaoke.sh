#!/bin/bash
# karaoke.sh — Download a YouTube video's audio and strip vocals
# Usage: ./karaoke.sh "https://youtube.com/watch?v=..."

set -e

# Always run from the script's own directory so paths are consistent
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

URL="$1"
MODEL="${2:-htdemucs_ft}"   # default: fine-tuned model (best quality)

if [ -z "$URL" ]; then
  echo "Usage: $0 \"<youtube_url>\" [demucs_model]"
  echo "  Models: htdemucs (fast) | htdemucs_ft (best, default)"
  exit 1
fi

# Check dependencies
for cmd in yt-dlp demucs; do
  if ! command -v "$cmd" &>/dev/null; then
    echo "Error: '$cmd' not found. Install with: pip install $cmd"
    exit 1
  fi
done

# ── Step 1: Download audio ──────────────────────────────────────────────────
echo ""
echo ">>> Downloading audio from YouTube..."
RAW_TITLE=$(yt-dlp --get-title "$URL" 2>/dev/null)
# Strip embedded URLs and trailing punctuation/spaces, then replace / with -
TITLE=$(echo "$RAW_TITLE" | sed 's|https\?://[^ ]*||g' | sed 's/[[:space:]]*[.,:;]*[[:space:]]*$//' | tr '/' '-' | xargs)
OUTFILE="${TITLE}.mp3"

yt-dlp -x --audio-format mp3 \
       --audio-quality 0 \
       -o "${TITLE}.%(ext)s" \
       "$URL"

echo "    Saved: $OUTFILE"

# ── Step 2: Separate vocals ─────────────────────────────────────────────────
echo ""
echo ">>> Separating vocals (model: $MODEL) — this may take a minute..."
demucs -n "$MODEL" --two-stems=vocals "$OUTFILE"

# ── Step 3: Convert to MP3 and rename with clean title ──────────────────────
STEM_DIR="${TITLE}"
mkdir -p "${STEM_DIR}"
# demucs writes to separated/${MODEL}/${TITLE} — move files up then clean up
mv "separated/${MODEL}/${TITLE}/no_vocals.wav" "${STEM_DIR}/no_vocals.wav"
mv "separated/${MODEL}/${TITLE}/vocals.wav"    "${STEM_DIR}/vocals.wav"
rm -rf "separated"
KARAOKE="${STEM_DIR}/${TITLE} [no_vocals].mp3"
VOCALS="${STEM_DIR}/${TITLE} [vocals].mp3"

ffmpeg -i "${STEM_DIR}/no_vocals.wav" -codec:a libmp3lame -b:a 320k "${KARAOKE}" -y 2>/dev/null
ffmpeg -i "${STEM_DIR}/vocals.wav"    -codec:a libmp3lame -b:a 320k "${VOCALS}"  -y 2>/dev/null
rm "${STEM_DIR}/no_vocals.wav" "${STEM_DIR}/vocals.wav"

echo ""
echo "Done!"
echo "  Karaoke track : ${KARAOKE}"
echo "  Vocals only   : ${VOCALS}"
echo ""
echo "Play the karaoke track with:"
echo "  open \"${KARAOKE}\"          # macOS"
echo "  vlc  \"${KARAOKE}\"          # cross-platform"

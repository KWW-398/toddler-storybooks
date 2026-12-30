#!/usr/bin/env bash
# Prepare the Miss Sunny "Messy and Clean" clips for the web and copy them into this episode.
# Usage:  ./prepare-clips.sh [source-folder]
#   source-folder defaults to /workspace/rachel-style/mini/videos
# Re-run whenever new or redone clips land in the source folder. Files named *_alt.mp4 are ignored.
# For each clip it:
#   1. trims trailing dead air to about 1.0 s after the last speech (found with ffmpeg silencedetect,
#      checked against faster-whisper word timestamps when faster-whisper is installed).
#      m2_cleanup is kept at full length, because its last frame is the clean table.
#   2. normalizes loudness to -16 LUFS (two-pass EBU R128 loudnorm, true peak -1.5 dBTP).
#   3. scales to 1280x720 (some sources are 1280x704), H.264 High, AAC, faststart.
# Clips missing from the source folder are reported and skipped; the player shows a short
# "clip not ready" card for them. available.json lists the clips that exist.
set -euo pipefail
SRC="${1:-/workspace/rachel-style/mini/videos}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/video"
CLIPS="m1_messy_q m1_praise m1_hint m1_model m2_cleanup m2_clean_q m2_praise m2_hint m2_model m3_bye"
KEEP_FULL="m2_cleanup"
TAIL=1.0          # seconds kept after the last speech
LUFS=-16
mkdir -p "$OUT"

# Print the time (s) where speech ends in a clip.
speech_end() {
  local in="$1" dur="$2"
  # silencedetect: if the file ends in silence, speech ends where that last silence starts.
  local sil
  sil=$(ffmpeg -nostdin -i "$in" -af silencedetect=noise=-35dB:d=0.4 -f null - 2>&1 \
        | awk -v dur="$dur" '/silence_start/ {s=$NF} /silence_end/ {e=$NF} END { if (s != "" && e >= dur - 0.15) print s; else print dur }')
  local wh=""
  if python3 -c "import faster_whisper" 2>/dev/null; then
    wh=$(python3 - "$in" <<'PY' 2>/dev/null || true
import sys, subprocess, numpy as np
from faster_whisper import WhisperModel
raw = subprocess.run(["ffmpeg","-nostdin","-v","error","-i",sys.argv[1],"-ac","1","-ar","16000","-f","s16le","-"],capture_output=True).stdout
a = np.frombuffer(raw, np.int16).astype(np.float32)/32768
m = WhisperModel("small.en", device="cpu", compute_type="int8")
segs, _ = m.transcribe(a, word_timestamps=True)
ends = [w.end for s in segs for w in s.words]
print(f"{max(ends):.2f}" if ends else "")
PY
)
  fi
  # Prefer whisper's last-word end. Otherwise use silencedetect, unless that says the clip ends in sound:
  # room tone in some clips is louder than -35 dB, so fall back to the level relative to the clip's own peak.
  if [ -n "$wh" ]; then echo "$wh"; return; fi
  if awk -v a="$sil" -v d="$dur" 'BEGIN { exit !(a < d - 0.15) }'; then echo "$sil"; return; fi
  python3 - "$in" "$dur" <<'PY'
import sys, subprocess, numpy as np
raw = subprocess.run(["ffmpeg","-nostdin","-v","error","-i",sys.argv[1],"-ac","1","-ar","16000","-f","s16le","-"],capture_output=True).stdout
a = np.frombuffer(raw, np.int16).astype(np.float32)/32768
n = 800
db = np.array([20*np.log10(np.sqrt(np.mean(a[i:i+n]**2))+1e-9) for i in range(0,len(a)-n+1,n)])
thr = np.percentile(db, 95) - 22          # speech is within ~22 dB of the loud parts
loud = np.where(db > thr)[0]
end = (loud[-1] + 1) * n/16000 if len(loud) else float(sys.argv[2])
print(f"{min(end, float(sys.argv[2])):.2f}")
PY
}

missing=0
for c in $CLIPS; do
  in="$SRC/$c.mp4"
  if [ ! -f "$in" ]; then echo "missing: $c.mp4"; missing=$((missing+1)); continue; fi
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$in")
  cut=""
  if [[ " $KEEP_FULL " != *" $c "* ]]; then
    end=$(speech_end "$in" "$dur")
    cut=$(awk -v e="$end" -v t="$TAIL" -v d="$dur" 'BEGIN { c = e + t; if (c < d - 0.05) printf "%.2f", c }')
  fi
  trim=()
  fade=""
  if [ -n "$cut" ]; then
    trim=(-t "$cut")
    fade=",afade=t=out:st=$(awk -v c="$cut" 'BEGIN { printf "%.2f", c - 0.08 }'):d=0.08"
  fi
  # Pass 1: measure loudness (on the trimmed part).
  meas=$(ffmpeg -nostdin -i "$in" "${trim[@]}" -map 0:a:0 -af "loudnorm=I=$LUFS:TP=-1.5:LRA=11:print_format=json" -f null - 2>&1 \
         | awk '/^\{/{f=1} f{print} /^\}/{f=0}')
  get() { echo "$meas" | awk -F'"' -v k="$1" '$2 == k { print $4 }'; }
  ln="loudnorm=I=$LUFS:TP=-1.5:LRA=11:measured_I=$(get input_i):measured_TP=$(get input_tp):measured_LRA=$(get input_lra):measured_thresh=$(get input_thresh):offset=$(get target_offset):linear=true"
  tmp="$OUT/.$c.tmp.mp4"
  ffmpeg -nostdin -v error -y -i "$in" "${trim[@]}" -map 0:v:0 -map 0:a:0 \
    -vf "scale=1280:720:flags=lanczos,setsar=1" \
    -af "${ln},aresample=48000${fade}" \
    -c:v libx264 -profile:v high -pix_fmt yuv420p -preset slow -crf 22 \
    -c:a aac -b:a 128k -ac 2 -movflags +faststart "$tmp"
  mv "$tmp" "$OUT/$c.mp4"
  od=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/$c.mp4")
  li=$(ffmpeg -nostdin -i "$OUT/$c.mp4" -af ebur128 -f null - 2>&1 | awk '/^ *I:/ {v=$2} END {print v}')
  printf 'ok: %-12s %5.2fs -> %5.2fs  %6s LUFS  %s\n' "$c" "$dur" "$od" "$li" "$(du -h "$OUT/$c.mp4" | cut -f1)"
done
{ printf '['; sep=''; for c in $CLIPS; do if [ -f "$OUT/$c.mp4" ]; then printf '%s"%s"' "$sep" "$c"; sep=', '; fi; done; printf ']\n'; } > "$HERE/available.json"
echo "available.json: $(cat "$HERE/available.json")"
echo "$missing clip(s) missing"

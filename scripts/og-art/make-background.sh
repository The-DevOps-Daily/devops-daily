#!/usr/bin/env bash
# One blueprint cover background from an object prompt.
# usage: scripts/og-art/make-background.sh <name> <object-prompt-file>
# Output: scripts/assets/og-backgrounds/custom/<name>.jpg (OG_ART_OUT to change).
# Environment (all optional):
#   CODEX_LOCK   lock file so only one Codex image job runs at a time ($TMPDIR/codex.lock)
#   CODEX_MODEL  model passed to codex exec -m (Codex default when unset)
#   CODEX_HOME   where Codex saves generated images ($HOME/.codex)
#   OG_ART_WORK  folder for the raw image and logs ($TMPDIR/og-art)
set -euo pipefail
kit=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$kit/../.." && pwd)
name=${1:?usage: make-background.sh <name> <object-prompt-file>}
object_file=${2:?usage: make-background.sh <name> <object-prompt-file>}
[[ $name =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "name must be lowercase words joined by -" >&2; exit 1; }
tmp=${TMPDIR:-/tmp}
lock=${CODEX_LOCK:-$tmp/codex.lock}
codex_home=${CODEX_HOME:-$HOME/.codex}
work=${OG_ART_WORK:-$tmp/og-art}
out_dir=${OG_ART_OUT:-$root/scripts/assets/og-backgrounds/custom}
mkdir -p "$work" "$out_dir"

prompt="$(cat "$kit/prompts/head.txt")
$(cat "$kit/prompts/accent-green.txt")
$(cat "$object_file")"
log=$work/$name.log
model_args=()
[[ -n ${CODEX_MODEL:-} ]] && model_args=(-m "$CODEX_MODEL")

# The default sandbox cannot write to our paths: Codex saves the image under
# $CODEX_HOME/generated_images/<session id>/, so copy it by this run's session id.
flock "$lock" timeout 900 codex exec "${model_args[@]}" --skip-git-repo-check \
  -i "$kit/reference.jpg" -- "$prompt" < /dev/null > "$log" 2>&1
session=$(grep -m1 -oiE 'session id: [0-9a-f-]+' "$log" | awk '{print $3}')
raw=$(ls -t "$codex_home/generated_images/$session"/*.png 2>/dev/null | head -1 || true)
if [[ -z $session || -z $raw ]]; then
  echo "No image from Codex, see $log" >&2
  exit 1
fi
cp "$raw" "$work/$name-raw.png"
python3 "$kit/compose-bg.py" "$work/$name-raw.png" "$work/$name.png"
node "$kit/encode-bg.cjs" "$work/$name.png" "$out_dir/$name.jpg"

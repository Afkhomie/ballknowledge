#!/usr/bin/env bash
# BallKnowledge installer - copies the skill into every detected agent skills dir.
# Usage: install.sh [--dir <path>] [--all] [--help]
#   --dir <path>  install into exactly this skills directory
#   --all         install into every detected skills dir (default: first detected)
set -euo pipefail

REPO_URL="https://github.com/Afkhomie/ballknowledge.git"
SKILL_NAME="BallKnowledge"

die() { echo "install: $*" >&2; exit 1; }

# Candidate skills dirs per agent harness, in priority order.
candidates() {
  local home="$HOME"
  for d in \
    "$home/.claude/skills" \
    "$home/.config/devin/skills" \
    "$home/.codex/skills" \
    "$home/.config/opencode/skills" \
    "$home/.gemini/skills" \
    "$home/.config/goose/skills" \
    "$home/.continue/skills" \
    "$home/.windsurf/skills" \
    "$home/.cursor/skills"; do
    [ -d "$d" ] && echo "$d"
  done
}

usage() {
  cat <<'EOF'
BallKnowledge installer

  install.sh [--dir <path>] [--all]

  --dir <path>  install into exactly this skills directory
  --all         install into every detected skills dir (default: first detected)
EOF
}

TARGET_DIR=""
MODE="first"
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) TARGET_DIR="${2:?--dir needs a path}"; shift 2 ;;
    --all) MODE="all"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown arg: $1" ;;
  esac
done

# Stage the skill content in a temp dir.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
if [ -f "$(dirname "$0")/SKILL.md" ]; then
  # Running from inside a checkout: use it directly.
  SRC="$(cd "$(dirname "$0")" && pwd)"
else
  git clone --depth 1 "$REPO_URL" "$TMP/repo" >/dev/null 2>&1 \
    || die "clone failed: $REPO_URL"
  SRC="$TMP/repo"
fi

[ -f "$SRC/SKILL.md" ] || die "SKILL.md not found in $SRC"

if [ -n "$TARGET_DIR" ]; then
  TARGETS=("$TARGET_DIR")
else
  mapfile -t FOUND < <(candidates)
  if [ "${#FOUND[@]}" -eq 0 ]; then
    die "no agent skills dir detected; pass --dir <path> or create one (e.g. ~/.claude/skills)"
  fi
  if [ "$MODE" = "all" ]; then
    TARGETS=("${FOUND[@]}")
  else
    TARGETS=("${FOUND[0]}")
  fi
fi

for target in "${TARGETS[@]}"; do
  mkdir -p "$target/$SKILL_NAME"
  cp "$SRC/SKILL.md" "$target/$SKILL_NAME/SKILL.md"
  mkdir -p "$target/$SKILL_NAME/tools"
  cp "$SRC/tools/trends.mjs" "$target/$SKILL_NAME/tools/trends.mjs"
  chmod +x "$target/$SKILL_NAME/tools/trends.mjs"
  echo "installed -> $target/$SKILL_NAME"
done

# Prereq check (warnings only, never fatal).
command -v node >/dev/null 2>&1 || echo "warn: node not on PATH; install Node.js >= 18"
command -v tinyfish >/dev/null 2>&1 || echo "warn: tinyfish CLI not found; get it at https://agent.tinyfish.ai"

echo "done. Ask your agent: 'what's trending' or 'refresh ball knowledge'."

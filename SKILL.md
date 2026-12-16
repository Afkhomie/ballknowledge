---
name: BallKnowledge
description: Keeps the assistant current on internet trends, memes and pop culture from Reddit, X, Instagram, TikTok and open web sources, stored as a refreshable digest it can cite in conversation. USE WHEN keeping up with trends, ball knowledge, what's trending, pop culture check, latest memes, X Reddit TikTok trends. NOT FOR news research or academic work.
license: MIT
---

# BallKnowledge

Maintains a local, refreshable digest of what is trending on the internet - memes, viral moments, search trends, and social-platform chatter - so the assistant can drop accurate, current references into casual conversation.

## Requirements

- **Node.js ≥ 18** (the tool is plain ESM JavaScript, zero npm dependencies)
- **[TinyFish CLI](https://agent.tinyfish.ai)** installed and authenticated (`tinyfish auth login` or an API key). It provides the `fetch` and `search` primitives that reach login-walled and JS-rendered sources.

## Usage

The tool lives at `tools/trends.mjs` inside this skill. Run it with node (or bun/tsx - any JS runtime works):

```bash
node tools/trends.mjs refresh [--source <id>] [--max-chars N] [--limit N] [--no-slow]
node tools/trends.mjs show
node tools/trends.mjs status
```

- `refresh` - pulls every configured source, writes `digest.md`, archives a dated copy under `history/`, and records per-source health in `state.json`.
- `show` - prints the stored digest.
- `status` - prints JSON with `lastRefresh`, `digestExists`, and per-source ok/fail.

A full refresh takes 1-3 minutes (remote fetches are slow; TikTok Discover alone is ~30s). Use `--no-slow` for a quick pass.

## Data & Config

Data dir precedence:

1. `BALLKNOWLEDGE_DATA_DIR` env var (override anywhere)
2. `~/.claude/LIFEOS/USER/CUSTOMIZATIONS/SKILLS/BallKnowledge/` (if a LifeOS install exists)
3. `~/.config/ballknowledge/` (default for everyone else)

Files the tool manages there:

- `sources.json` - editable source list, created with defaults on first refresh. `pages` entries take `id`/`label`/`url`/`slow`; `query` entries take `id`/`q`. Add your own subreddits' trend pages, topics, or authenticated TinyFish profile URLs.
- `digest.md` - latest digest.
- `history/digest-<date>.md` - last 14 daily snapshots.
- `state.json` - per-source health and last refresh timestamp.

## Source coverage

- **Pages** (via `tinyfish fetch content get`): Google Trends, KnowYourMeme, meme trend trackers, TikTok Discover.
- **Search** (via `tinyfish search query`): trend chatter across X, Reddit, Instagram, TikTok - this is how the walled gardens are covered, since their post listings don't survive extraction.
- **Reddit** post listings are JS-rendered and return sidebar-only content through extraction; Reddit signal comes via the search queries instead.
- For authenticated access to X/Instagram/TikTok, sign a site into a TinyFish browser profile (`tinyfish profile sign-in`) and add its URL to `sources.json`.

## Behavior in conversation

- Check `status` before citing; refresh when the digest is older than ~24h or when the user asks for latest.
- Every trend named in conversation should trace to a digest entry with its source and fetch date. Never invent trend names.
- A failed source appears as `*(unavailable: …)*` in the digest and `fail` in `state.json` - a partial snapshot is never presented as complete.

## Gotchas

- Trend pages change format without notice; the digest stores raw extracted text, so an odd-looking section usually means the source redesigned.
- `tinyfish` must be on `PATH`. Override the binary with `TINYFISH_BIN` if needed.

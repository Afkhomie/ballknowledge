# BallKnowledge

An agent skill that keeps your AI assistant current on internet trends - memes, viral moments, search trends, and pop culture from Reddit, X, Instagram, TikTok and the open web - stored as a refreshable local digest it can cite in conversation.

Works with any agent that supports skills (Claude Code, Devin, Codex, Cursor, Gemini CLI, etc.). Plain Node.js, zero npm dependencies.

## What it does

- `refresh` pulls live trend data into a markdown digest (`digest.md`), with dated snapshots in `history/` and per-source health in `state.json`.
- Default sources: Google Trends, KnowYourMeme, meme trend trackers, TikTok Discover, Google News + Hacker News RSS feeds, plus search queries covering X/Reddit/Instagram/TikTok chatter.
- **Two backends:** with the [TinyFish](https://agent.tinyfish.ai) CLI you get full coverage (JS-rendered pages + search). Without it, the tool auto-falls back to direct HTTPS fetches - static trend pages and RSS feeds still work, search queries and JS pages are marked unavailable. Force fallback with `BALLKNOWLEDGE_NO_TINYFISH=1`.
- Login-walled platforms are covered via TinyFish search and public trend pages; sign a site into a TinyFish browser profile for authenticated access.
- `sources.json` is fully editable - add your own topics, subreddits' trend pages, feeds, or profile URLs.

## Requirements

- **Node.js ≥ 18** (or bun/tsx - the tool is plain ESM JavaScript, zero npm dependencies)
- **Optional: TinyFish CLI** for full coverage: `npm i -g @tiny-fish/cli` then `tinyfish auth login`. Works without it in reduced mode.

## Install

### Let your agent install it

Point your agent at this repo and it can install the skill itself. Paste any of these:

```
Install the BallKnowledge skill from https://github.com/Afkhomie/ballknowledge
```

```
Fetch https://raw.githubusercontent.com/Afkhomie/ballknowledge/main/SKILL.md and tools/trends.mjs into your skills directory as BallKnowledge/, then verify `node tools/trends.mjs status` runs.
```

The repo ships `install.sh`, which detects agent skills dirs (`~/.claude/skills`, `~/.config/devin/skills`, `~/.codex/skills`, and more) and copies the skill in:

```bash
curl -fsSL https://raw.githubusercontent.com/Afkhomie/ballknowledge/main/install.sh | bash
# or into a specific dir / every detected dir:
bash install.sh --dir ~/.config/devin/skills
bash install.sh --all
```

### Manual install

Copy the skill folder (`SKILL.md` + `tools/`) into your agent's skills directory:

| Agent | Skills directory |
|-------|------------------|
| Claude Code | `~/.claude/skills/` |
| Devin | `~/.config/devin/skills/` |
| Codex | `~/.codex/skills/` (or project `.codex/skills/`) |
| Cursor / others | your agent's skills/rules directory |

```bash
git clone https://github.com/Afkhomie/ballknowledge.git ~/.claude/skills/BallKnowledge
# or just copy SKILL.md + tools/ into your skills dir
```

Then ask your agent something like *"what's trending"* or *"update my ball knowledge"* - it will run the refresh and cite the digest.

## Manual usage

```bash
node tools/trends.mjs refresh          # full pull, 1-3 min
node tools/trends.mjs refresh --no-slow  # skip slow pages (TikTok)
node tools/trends.mjs show             # print stored digest
node tools/trends.mjs status           # JSON: lastRefresh + per-source health
```

Flags: `--source <id>` (one source), `--max-chars N` (page extract length, default 1500), `--limit N` (search results per query, default 5).

## Configuration

Data lives in `BALLKNOWLEDGE_DATA_DIR` if set, else `~/.claude/LIFEOS/USER/CUSTOMIZATIONS/SKILLS/BallKnowledge/` on LifeOS installs, else `~/.config/ballknowledge/`. Edit `sources.json` there to customize.

Env vars: `BALLKNOWLEDGE_DATA_DIR` (data location), `TINYFISH_BIN` (tinyfish binary path if not on PATH), `BALLKNOWLEDGE_NO_TINYFISH=1` (force direct-fetch mode).

## License

MIT

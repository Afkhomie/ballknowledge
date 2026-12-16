#!/usr/bin/env node
// BallKnowledge trend digest tool - plain Node.js (>=18), no dependencies.
// Shells out to the `tinyfish` CLI for fetch/search; writes a markdown digest
// plus state under the data dir (see DATA_DIR below).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

// Data dir precedence: BALLKNOWLEDGE_DATA_DIR > LifeOS customizations path (if present) > ~/.config/ballknowledge
const LIFEOS_DIR = join(homedir(), ".claude/LIFEOS/USER/CUSTOMIZATIONS/SKILLS/BallKnowledge");
const DATA_DIR = process.env.BALLKNOWLEDGE_DATA_DIR
  || (existsSync(LIFEOS_DIR) ? LIFEOS_DIR : join(homedir(), ".config/ballknowledge"));
const SOURCES_FILE = join(DATA_DIR, "sources.json");
const DIGEST_FILE = join(DATA_DIR, "digest.md");
const STATE_FILE = join(DATA_DIR, "state.json");
const HISTORY_DIR = join(DATA_DIR, "history");
const TINYFISH = process.env.TINYFISH_BIN || "tinyfish";
const TF_TIMEOUT = 120_000;

const DEFAULT_SOURCES = {
  pages: [
    { id: "google-trends", label: "Google Trends (US)", url: "https://trends.google.com/trending?geo=US" },
    { id: "knowyourmeme", label: "KnowYourMeme", url: "https://knowyourmeme.com/" },
    { id: "meme-trends", label: "Meme trend tracker", url: "https://memeidea.com/trending" },
    { id: "tiktok-discover", label: "TikTok Discover", url: "https://www.tiktok.com/discover", slow: true },
  ],
  queries: [
    { id: "trending-week", q: "what's trending on the internet this week" },
    { id: "viral-memes", q: "viral memes trending this week" },
    { id: "x-trends", q: "what's trending on X twitter today" },
    { id: "tiktok-trends", q: "TikTok trends this week" },
  ],
};

function arg(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : undefined;
}

function loadSources() {
  if (!existsSync(SOURCES_FILE)) {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(SOURCES_FILE, JSON.stringify(DEFAULT_SOURCES, null, 2) + "\n");
    return DEFAULT_SOURCES;
  }
  return JSON.parse(readFileSync(SOURCES_FILE, "utf8"));
}

function tf(args) {
  return execFileSync(TINYFISH, args, { encoding: "utf8", timeout: TF_TIMEOUT, maxBuffer: 32 * 1024 * 1024 });
}

function clean(s) {
  return s.replace(/\s+/g, " ").trim();
}

function fetchPage(src, maxChars) {
  const out = tf(["fetch", "content", "get", src.url]);
  const d = JSON.parse(out);
  const r = d.results && d.results[0];
  if (!r || !r.text) throw new Error(d.errors?.[0]?.error || "empty result");
  const text = clean(r.text).slice(0, maxChars);
  return { label: src.label || src.url, text, title: r.title || "" };
}

function runQuery(q, limit) {
  const out = tf(["search", "query", q.q]);
  const d = JSON.parse(out);
  const results = (d.results || []).slice(0, limit).map((r) =>
    `- ${clean(r.title)} (${r.site_name || new URL(r.url).hostname})${r.date ? ` [${r.date}]` : ""}: ${clean(r.snippet || "").slice(0, 220)}`
  );
  return { label: q.id, text: results.join("\n") || "(no results)" };
}

function loadState() {
  return existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : { lastRefresh: null, sources: {} };
}

function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n");
}

function cmdRefresh() {
  const only = arg("--source");
  const maxChars = Number(arg("--max-chars") || 1500);
  const limit = Number(arg("--limit") || 5);
  const includeSlow = !process.argv.includes("--no-slow");
  const sources = loadSources();
  const state = loadState();
  const sections = [];
  const stamp = new Date().toISOString();

  const pages = (sources.pages || []).filter((p) => (!only || p.id === only) && (includeSlow || !p.slow));
  const queries = (sources.queries || []).filter((q) => !only || q.id === only);

  for (const p of pages) {
    try {
      const r = fetchPage(p, maxChars);
      sections.push(`## ${r.label}\n${r.title ? `*${r.title}*\n\n` : ""}${r.text}`);
      state.sources[p.id] = { status: "ok", at: stamp };
    } catch (e) {
      sections.push(`## ${p.label}\n*(unavailable: ${String(e.message || e).slice(0, 160)})*`);
      state.sources[p.id] = { status: "fail", at: stamp, error: String(e.message || e).slice(0, 200) };
    }
  }
  for (const q of queries) {
    try {
      const r = runQuery(q, limit);
      sections.push(`## Search: ${q.q}\n${r.text}`);
      state.sources[q.id] = { status: "ok", at: stamp };
    } catch (e) {
      sections.push(`## Search: ${q.q}\n*(unavailable: ${String(e.message || e).slice(0, 160)})*`);
      state.sources[q.id] = { status: "fail", at: stamp, error: String(e.message || e).slice(0, 200) };
    }
  }

  const digest = `# Ball Knowledge digest - ${stamp}\n\n${sections.join("\n\n")}\n`;
  mkdirSync(HISTORY_DIR, { recursive: true });
  writeFileSync(DIGEST_FILE, digest);
  const hist = join(HISTORY_DIR, `digest-${stamp.slice(0, 10)}.md`);
  copyFileSync(DIGEST_FILE, hist);
  // keep last 14 daily snapshots
  const files = readdirSync(HISTORY_DIR).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 14))) {
    try { unlinkSync(join(HISTORY_DIR, f)); } catch {}
  }
  state.lastRefresh = stamp;
  saveState(state);
  process.stdout.write(digest);
}

function cmdShow() {
  if (!existsSync(DIGEST_FILE)) {
    process.stdout.write("No digest yet. Run: node tools/trends.mjs refresh\n");
    return;
  }
  process.stdout.write(readFileSync(DIGEST_FILE, "utf8"));
}

function cmdStatus() {
  const state = loadState();
  const out = { lastRefresh: state.lastRefresh, digestExists: existsSync(DIGEST_FILE), sources: state.sources };
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
}

const cmd = process.argv[2];
if (cmd === "refresh") cmdRefresh();
else if (cmd === "show") cmdShow();
else if (cmd === "status") cmdStatus();
else {
  process.stderr.write("usage: trends.mjs refresh [--source <id>] [--max-chars N] [--limit N] [--no-slow] | show | status\n");
  process.exit(2);
}

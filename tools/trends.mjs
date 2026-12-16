#!/usr/bin/env node
// BallKnowledge trend digest tool - plain Node.js (>=18), no dependencies.
// Backend: TinyFish CLI when available (best coverage), else direct HTTPS
// fetch of static pages and RSS feeds (reduced coverage, no JS rendering).
import { execFileSync, spawnSync } from "node:child_process";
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
const HTTP_TIMEOUT = 30_000;
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 BallKnowledge/1.0";

const DEFAULT_SOURCES = {
  pages: [
    { id: "google-trends", label: "Google Trends (US)", url: "https://trends.google.com/trending?geo=US", js: true },
    { id: "knowyourmeme", label: "KnowYourMeme", url: "https://knowyourmeme.com/" },
    { id: "meme-trends", label: "Meme trend tracker", url: "https://memeidea.com/trending" },
    { id: "tiktok-discover", label: "TikTok Discover", url: "https://www.tiktok.com/discover", slow: true, js: true },
  ],
  feeds: [
    { id: "google-news", label: "Google News (US)", url: "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en" },
    { id: "hn-front", label: "Hacker News front page", url: "https://hnrss.org/frontpage" },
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
  const s = JSON.parse(readFileSync(SOURCES_FILE, "utf8"));
  // merge defaults for sections a hand-edited file may lack
  for (const k of ["pages", "feeds", "queries"]) {
    if (!Array.isArray(s[k])) s[k] = DEFAULT_SOURCES[k] || [];
  }
  return s;
}

function hasTinyfish() {
  if (process.env.BALLKNOWLEDGE_NO_TINYFISH) return false;
  return spawnSync(TINYFISH, ["--version"], { stdio: "ignore" }).status === 0;
}

function tf(args) {
  return execFileSync(TINYFISH, args, { encoding: "utf8", timeout: TF_TIMEOUT, maxBuffer: 32 * 1024 * 1024 });
}

function clean(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function decodeEntities(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

async function httpGet(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), HTTP_TIMEOUT);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": UA, Accept: "text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ct = res.headers.get("content-type") || "";
    const body = await res.text();
    return { body, contentType: ct };
  } finally {
    clearTimeout(t);
  }
}

function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  );
}

function parseFeed(xml, limit) {
  const items = [];
  const blocks = xml.match(/<(item|entry)[\s\S]*?<\/\1>/g) || [];
  for (const b of blocks.slice(0, limit)) {
    const pick = (tag) => {
      const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"))
        || b.match(new RegExp(`<${tag}[^>]*/>`, "i"));
      return m ? clean(decodeEntities(m[1] || "")) : "";
    };
    const title = pick("title");
    const link = pick("link") || (b.match(/<link[^>]+href="([^"]+)"/) || [])[1] || "";
    const date = pick("pubDate") || pick("published") || pick("updated") || pick("dc:date");
    const desc = clean(htmlToText(pick("description") || pick("summary") || pick("content"))).slice(0, 220);
    if (title) items.push(`- ${title}${link ? ` (${link})` : ""}${date ? ` [${clean(date).slice(0, 25)}]` : ""}${desc ? `: ${desc}` : ""}`);
  }
  return items;
}

// ---------- TinyFish backend ----------

function tfFetchPage(src, maxChars) {
  const out = tf(["fetch", "content", "get", src.url]);
  const d = JSON.parse(out);
  const r = d.results && d.results[0];
  if (!r || !r.text) throw new Error(d.errors?.[0]?.error || "empty result");
  return { label: src.label || src.url, text: clean(r.text).slice(0, maxChars), title: r.title || "" };
}

function tfRunQuery(q, limit) {
  const out = tf(["search", "query", q.q]);
  const d = JSON.parse(out);
  const results = (d.results || []).slice(0, limit).map((r) =>
    `- ${clean(r.title)} (${r.site_name || new URL(r.url).hostname})${r.date ? ` [${r.date}]` : ""}: ${clean(r.snippet || "").slice(0, 220)}`
  );
  return { label: q.q, text: results.join("\n") || "(no results)" };
}

// ---------- Direct-fetch backend (no TinyFish) ----------

async function directFetchPage(src, maxChars) {
  const { body, contentType } = await httpGet(src.url);
  if (/rss|atom|xml/.test(contentType) || /<rss|<feed[\s>]/.test(body.slice(0, 2000))) {
    const items = parseFeed(body, 15);
    return { label: src.label || src.url, text: items.join("\n") || "(feed parsed empty)", title: "" };
  }
  const title = (body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
  const text = clean(htmlToText(body)).slice(0, maxChars);
  if (text.length < 200) throw new Error("page looks JS-rendered or blocked (tinyfish recommended)");
  return { label: src.label || src.url, text, title: clean(decodeEntities(title)) };
}

// ---------- shared ----------

function loadState() {
  return existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : { lastRefresh: null, sources: {} };
}

function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n");
}

async function cmdRefresh() {
  const only = arg("--source");
  const maxChars = Number(arg("--max-chars") || 1500);
  const limit = Number(arg("--limit") || 5);
  const includeSlow = !process.argv.includes("--no-slow");
  const sources = loadSources();
  const state = loadState();
  const sections = [];
  const stamp = new Date().toISOString();
  const backend = hasTinyfish() ? "tinyfish" : "direct";

  const pages = (sources.pages || []).filter((p) => (!only || p.id === only) && (includeSlow || !p.slow));
  const feeds = (sources.feeds || []).filter((f) => !only || f.id === only);
  const queries = (sources.queries || []).filter((q) => !only || q.id === only);

  if (backend === "direct") {
    sections.push(`*Backend: direct fetch (tinyfish not found; JS-rendered pages and search queries unavailable)*`);
  }

  for (const p of pages) {
    if (backend === "direct" && p.js) {
      sections.push(`## ${p.label}\n*(unavailable: JS-rendered page, needs tinyfish)*`);
      state.sources[p.id] = { status: "skip", at: stamp, reason: "js-rendered, no tinyfish" };
      continue;
    }
    try {
      const r = backend === "tinyfish" ? tfFetchPage(p, maxChars) : await directFetchPage(p, maxChars);
      sections.push(`## ${r.label}\n${r.title ? `*${r.title}*\n\n` : ""}${r.text}`);
      state.sources[p.id] = { status: "ok", at: stamp, backend };
    } catch (e) {
      sections.push(`## ${p.label}\n*(unavailable: ${String(e.message || e).slice(0, 160)})*`);
      state.sources[p.id] = { status: "fail", at: stamp, backend, error: String(e.message || e).slice(0, 200) };
    }
  }
  for (const f of feeds) {
    try {
      const r = await directFetchFeed(f, limit);
      sections.push(`## ${r.label}\n${r.text}`);
      state.sources[f.id] = { status: "ok", at: stamp, backend: "direct" };
    } catch (e) {
      sections.push(`## ${f.label}\n*(unavailable: ${String(e.message || e).slice(0, 160)})*`);
      state.sources[f.id] = { status: "fail", at: stamp, backend: "direct", error: String(e.message || e).slice(0, 200) };
    }
  }
  for (const q of queries) {
    if (backend === "direct") {
      sections.push(`## Search: ${q.q}\n*(unavailable: search needs tinyfish)*`);
      state.sources[q.id] = { status: "skip", at: stamp, reason: "search needs tinyfish" };
      continue;
    }
    try {
      const r = tfRunQuery(q, limit);
      sections.push(`## Search: ${q.q}\n${r.text}`);
      state.sources[q.id] = { status: "ok", at: stamp, backend };
    } catch (e) {
      sections.push(`## Search: ${q.q}\n*(unavailable: ${String(e.message || e).slice(0, 160)})*`);
      state.sources[q.id] = { status: "fail", at: stamp, backend, error: String(e.message || e).slice(0, 200) };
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
  state.backend = backend;
  saveState(state);
  process.stdout.write(digest);
}

async function directFetchFeed(feed, limit) {
  const { body } = await httpGet(feed.url);
  const items = parseFeed(body, limit);
  return { label: feed.label || feed.url, text: items.join("\n") || "(feed parsed empty)" };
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
  const out = { lastRefresh: state.lastRefresh, backend: state.backend || null, digestExists: existsSync(DIGEST_FILE), sources: state.sources };
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
}

const cmd = process.argv[2];
const main = async () => {
  if (cmd === "refresh") await cmdRefresh();
  else if (cmd === "show") cmdShow();
  else if (cmd === "status") cmdStatus();
  else {
    process.stderr.write("usage: trends.mjs refresh [--source <id>] [--max-chars N] [--limit N] [--no-slow] | show | status\n");
    process.exit(2);
  }
};
main().catch((e) => { console.error("trends:", e.message || e); process.exit(1); });

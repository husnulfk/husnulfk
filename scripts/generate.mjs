#!/usr/bin/env node
/**
 * Dynamic GitHub Profile Mixtape Generator for @husnulfk
 * Fetches live profile, repositories, language stats, and contribution calendar,
 * styles all 5 SVG cards with the anodized dark palette from husnulfikri.my.id
 * (#101010 canvas, #181818 surface, #262626 border, #EDEDED ink, #FF4401 accent),
 * and outputs 5 crisp SVG cards + README.md.
 *
 * Zero external npm dependencies (uses Node.js 18+ built-in fetch).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT_DIR, "assets");

const USERNAME = process.env.GITHUB_USERNAME || "husnulfk";
const TOKEN = process.env.GITHUB_TOKEN || "";

// Official GitHub Linguist colors
const LANG_COLORS = {
  JavaScript: "#F1E05A",
  TypeScript: "#3178C6",
  Go: "#00ADD8",
  HTML: "#E34C26",
  CSS: "#563D7C",
  SCSS: "#C6538C",
  Python: "#3572A5",
  Java: "#B07219",
  Rust: "#DEA584",
  "C++": "#F34B7D",
  C: "#555555",
  "C#": "#178600",
  PHP: "#4F5D95",
  Ruby: "#701516",
  Swift: "#F05138",
  Kotlin: "#A97BFF",
  Dart: "#00B4AB",
  Vue: "#41B883",
  Svelte: "#FF3E00",
  Shell: "#89E051",
  Dockerfile: "#384D54",
  "Jupyter Notebook": "#DA5B0B",
  Lua: "#000080",
  Blade: "#F7523F",
  Astro: "#FF5A03",
  Elixir: "#6E4A7E",
  Zig: "#EC915C",
  Makefile: "#427819",
  SQL: "#E38C00",
  Markdown: "#083FA1",
};

const DEFAULT_LANG_COLOR = "#F1E05A";

// ---------------------------------------------------------------------------
// Color & Accessibility Utilities (WCAG AA contrast-aware dynamic theming)
// ---------------------------------------------------------------------------

function hexToRgb(hex) {
  const clean = hex.replace("#", "");
  const full = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean;
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHex({ r, g, b }) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function mixHex(hexA, hexB, weightB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex({
    r: a.r * (1 - w) + b.r * w,
    g: a.g * (1 - w) + b.g * w,
    b: a.b * (1 - w) + b.b * w,
  });
}

function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const srgb = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

const PORTFOLIO_URL = "https://husnulfikri.my.id";
const PORTFOLIO_HOST = "husnulfikri.my.id";

// Typography stacks matching husnulfikri.my.id (Newsreader -> Georgia fallback, Inter, IBM Plex Mono)
const FONT_SERIF = "Georgia, Cambria, 'Times New Roman', Times, serif";
const FONT_SANS = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_MONO = "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

function buildTheme(topLanguage) {
  // Exact dark mode tokens from E:\Panasea\FullStack\portofolio\src\styles\global.css
  const accent = "#FF4401";
  const canvas = "#101010";
  const surface = "#181818";
  const surfaceHover = "#1E1E1E";
  const surfaceInset = "#131313";
  const borderSubtle = "#262626";
  const borderStrong = "#333333";

  return {
    language: topLanguage || "Code",
    accent,
    accentSoft: "rgba(255, 68, 1, 0.10)",
    accentBorder: "rgba(255, 68, 1, 0.35)",
    // Monochromatic obsidian-to-signal-orange equalizer scale
    barZero: "#242424",
    barLow: mixHex(accent, surfaceInset, 0.68),
    barMid: mixHex(accent, surfaceInset, 0.34),
    barHigh: accent,
    // Surface & border tokens
    canvas,
    surface,
    surfaceHover,
    surfaceInset,
    borderSubtle,
    borderStrong,
    slotEmpty: "#232323",
    // Typography ink tokens
    inkPrimary: "#EDEDED",
    inkSecondary: "#9A9FA8",
    inkMuted: "#6E737C",
  };
}

function langBarColor(lang) {
  const hex = LANG_COLORS[lang] || "#9A9FA8";
  // Lift very dark Linguist colors (e.g. Lua, C, Ruby) so segmented bars stay legible on #181818
  return relativeLuminance(hex) < 0.08 ? mixHex(hex, "#EDEDED", 0.35) : hex;
}

// ---------------------------------------------------------------------------
// XML / Text Helpers
// ---------------------------------------------------------------------------

function esc(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncate(str = "", max = 46) {
  const s = String(str || "").trim();
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + "…";
}

function wrapText(text, maxChars = 64, maxLines = 2) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else if (lines.length < maxLines - 1) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = truncate(candidate, maxChars);
      break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Crisp SVG Language Badge Icons (Zero emojis!)
// ---------------------------------------------------------------------------

function renderLangIcon(lang, x, y, size = 16) {
  const color = LANG_COLORS[lang] || "#6E7681";
  const lum = relativeLuminance(color);
  const textColor = lum > 0.45 ? "#18181B" : "#FFFFFF";

  const shortMap = {
    JavaScript: "JS",
    TypeScript: "TS",
    Go: "GO",
    HTML: "5",
    CSS: "3",
    SCSS: "SC",
    Python: "PY",
    Java: "JV",
    Rust: "RS",
    "C++": "C+",
    C: "C",
    "C#": "C#",
    PHP: "PH",
    Ruby: "RB",
    Swift: "SW",
    Kotlin: "KT",
    Dart: "DT",
    Vue: "V",
    Svelte: "SV",
    Shell: "$_",
    Dockerfile: "DK",
    "Jupyter Notebook": "JN",
    Lua: "LU",
    Blade: "BL",
    Astro: "AS",
  };

  const label = shortMap[lang] || (lang ? lang.slice(0, 2).toUpperCase() : "</>");
  const rx = Math.max(2.5, size * 0.22);
  const fontSize = label.length >= 3 ? size * 0.42 : label.length === 2 ? size * 0.5 : size * 0.62;

  return `
    <g transform="translate(${x}, ${y})">
      <rect width="${size}" height="${size}" rx="${rx}" fill="${color}" />
      <rect width="${size}" height="${size}" rx="${rx}" fill="none" stroke="rgba(0,0,0,0.12)" stroke-width="0.75" />
      <text x="${size / 2}" y="${size * 0.72}" text-anchor="middle"
        font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
        font-size="${fontSize.toFixed(1)}" font-weight="800" fill="${textColor}">${esc(label)}</text>
    </g>
  `;
}

// ---------------------------------------------------------------------------
// GitHub Data Fetching
// ---------------------------------------------------------------------------

function ghHeaders(extra = {}) {
  const headers = {
    "User-Agent": `${USERNAME}-mixtape-readme`,
    Accept: "application/vnd.github+json",
    ...extra,
  };
  if (TOKEN) {
    headers.Authorization = `Bearer ${TOKEN}`;
  }
  return headers;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}: ${await res.text()}`);
  }
  return res.json();
}

async function fetchAvatarDataUri(avatarUrl) {
  if (!avatarUrl) return "";
  try {
    const url = avatarUrl.includes("?") ? `${avatarUrl}&s=200` : `${avatarUrl}?s=200`;
    const res = await fetch(url, { headers: { "User-Agent": `${USERNAME}-mixtape-readme` } });
    if (!res.ok) return "";
    const contentType = res.headers.get("content-type") || "image/png";
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${contentType};base64,${buf.toString("base64")}`;
  } catch {
    return "";
  }
}

async function fetchContributionsViaGraphQL(username) {
  if (!TOKEN) return null;
  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;
  const data = await fetchJson("https://api.github.com/graphql", {
    method: "POST",
    headers: ghHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ query, variables: { login: username } }),
  });

  const cal = data?.data?.user?.contributionsCollection?.contributionCalendar;
  if (!cal) return null;

  const days = [];
  const weeklyTotals = [];
  for (const week of cal.weeks || []) {
    let sum = 0;
    for (const day of week.contributionDays || []) {
      days.push({ date: day.date, count: day.contributionCount });
      sum += day.contributionCount;
    }
    weeklyTotals.push(sum);
  }
  return {
    totalContributions: cal.totalContributions || 0,
    weeklyTotals: weeklyTotals.slice(-52),
    days,
  };
}

async function fetchContributionsViaPublicCalendar(username) {
  const res = await fetch(`https://github.com/users/${encodeURIComponent(username)}/contributions`, {
    headers: { "User-Agent": `${USERNAME}-mixtape-readme` },
  });
  if (!res.ok) return null;
  const html = await res.text();

  // Extract total contributions heading, e.g. "189 contributions in the last year"
  const totalMatch = html.match(/([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year/i);
  const parsedHeadingTotal = totalMatch ? parseInt(totalMatch[1].replace(/,/g, ""), 10) : 0;

  // Map td id -> date
  const idToDate = new Map();
  const tdRegex = /<td[^>]*id="([^"]+)"[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-level="(\d)"[^>]*>/g;
  const dateToLevel = new Map();
  let m;
  while ((m = tdRegex.exec(html)) !== null) {
    idToDate.set(m[1], m[2]);
    dateToLevel.set(m[2], parseInt(m[3], 10));
  }
  // Also handle attribute order where data-date precedes id
  const tdRegexAlt = /<td[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*id="([^"]+)"[^>]*data-level="(\d)"[^>]*>/g;
  while ((m = tdRegexAlt.exec(html)) !== null) {
    idToDate.set(m[2], m[1]);
    dateToLevel.set(m[1], parseInt(m[3], 10));
  }

  // Extract exact counts from <tool-tip for="contribution-day-component-...">N contributions on ...
  const dateToCount = new Map();
  const tipRegex = /<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]+)<\/tool-tip>/g;
  while ((m = tipRegex.exec(html)) !== null) {
    const id = m[1];
    const text = m[2].trim();
    const date = idToDate.get(id);
    if (!date) continue;
    const numMatch = text.match(/^(\d+)\s+contribution/i);
    dateToCount.set(date, numMatch ? parseInt(numMatch[1], 10) : 0);
  }

  const sortedDates = Array.from(dateToLevel.keys()).sort();
  if (sortedDates.length === 0) return null;

  const days = sortedDates.map((date) => {
    const count = dateToCount.has(date)
      ? dateToCount.get(date)
      : (dateToLevel.get(date) || 0) * 2;
    return { date, count };
  });

  // Group into 52 weekly buckets (7 days each from the end)
  const weeklyTotals = [];
  for (let i = Math.max(0, days.length - 364); i < days.length; i += 7) {
    const slice = days.slice(i, i + 7);
    weeklyTotals.push(slice.reduce((acc, d) => acc + d.count, 0));
  }
  while (weeklyTotals.length < 52) weeklyTotals.unshift(0);

  const computedTotal = days.reduce((acc, d) => acc + d.count, 0);
  return {
    totalContributions: parsedHeadingTotal || computedTotal,
    weeklyTotals: weeklyTotals.slice(-52),
    days,
  };
}

function computeStreaks(days) {
  if (!days || days.length === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));

  let longest = 0;
  let run = 0;
  for (const d of sorted) {
    if (d.count > 0) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  // Current streak: count backwards from today (allowing today to be 0 if yesterday was active)
  let current = 0;
  let idx = sorted.length - 1;
  if (idx >= 0 && sorted[idx].count === 0) {
    idx -= 1;
  }
  while (idx >= 0 && sorted[idx].count > 0) {
    current += 1;
    idx -= 1;
  }

  return { currentStreak: current, longestStreak: longest };
}

async function fetchGitHubData() {
  console.log(`Fetching GitHub profile for @${USERNAME}...`);
  const user = await fetchJson(`https://api.github.com/users/${encodeURIComponent(USERNAME)}`, {
    headers: ghHeaders(),
  });

  const reposRaw = await fetchJson(
    `https://api.github.com/users/${encodeURIComponent(USERNAME)}/repos?per_page=100&type=owner&sort=pushed`,
    { headers: ghHeaders() }
  );

  // Exclude forks and the profile repo itself from tracklist if desired (keep all non-fork repos, exclude profile README repo from tracks)
  const ownRepos = reposRaw.filter((r) => !r.fork);
  const trackCandidates = ownRepos.filter(
    (r) => r.name.toLowerCase() !== USERNAME.toLowerCase()
  );

  // Sort tracks: stars desc, then recently pushed desc
  const tracks = [...trackCandidates].sort((a, b) => {
    if (b.stargazers_count !== a.stargazers_count) {
      return b.stargazers_count - a.stargazers_count;
    }
    return new Date(b.pushed_at) - new Date(a.pushed_at);
  });

  // Most recently worked-on repo
  const latestRepo = [...trackCandidates].sort(
    (a, b) => new Date(b.pushed_at) - new Date(a.pushed_at)
  )[0];

  const totalStars = ownRepos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);

  // Count primary language across all non-fork repositories (fast, consistent, zero rate-limit risk)
  const langCounts = new Map();
  for (const repo of ownRepos) {
    if (repo.language) {
      langCounts.set(repo.language, (langCounts.get(repo.language) || 0) + 1);
    }
  }

  const totalLangRepos = Array.from(langCounts.values()).reduce((a, b) => a + b, 0) || 1;
  const languages = Array.from(langCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({
      name,
      count,
      percent: Math.max(1, Math.round((count / totalLangRepos) * 100)),
      color: LANG_COLORS[name] || "#8B949E",
    }));

  const topLanguage = languages[0]?.name || "JavaScript";

  // Fetch avatar as base64 data URI so GitHub's image proxy renders it cleanly inside SVG
  const avatarDataUri = await fetchAvatarDataUri(user.avatar_url);

  // Fetch contributions (GraphQL first when TOKEN exists, then public calendar HTML fallback)
  let contributions = null;
  try {
    contributions = await fetchContributionsViaGraphQL(USERNAME);
  } catch (err) {
    console.warn("GraphQL contributions failed, trying public calendar:", err.message);
  }
  if (!contributions) {
    try {
      contributions = await fetchContributionsViaPublicCalendar(USERNAME);
    } catch (err) {
      console.warn("Public calendar fallback failed:", err.message);
    }
  }
  if (!contributions) {
    contributions = {
      totalContributions: 0,
      weeklyTotals: Array(52).fill(0),
      days: [],
    };
  }

  const streaks = computeStreaks(contributions.days);

  return {
    user: {
      login: user.login || USERNAME,
      name: user.name || user.login || USERNAME,
      bio: user.bio || "",
      location: user.location || "",
      followers: user.followers || 0,
      publicRepos: user.public_repos || ownRepos.length,
      totalStars,
      avatarDataUri,
      profileUrl: user.html_url || `https://github.com/${USERNAME}`,
    },
    latestRepoName: latestRepo?.name || tracks[0]?.name || "",
    tracks,
    languages,
    topLanguage,
    contributions: {
      total: contributions.totalContributions,
      weekly52: contributions.weeklyTotals.slice(-52),
      weekly26: contributions.weeklyTotals.slice(-26),
      currentStreak: streaks.currentStreak,
      longestStreak: streaks.longestStreak,
    },
  };
}

// ---------------------------------------------------------------------------
// SVG Generators
// ---------------------------------------------------------------------------

function generateHeroCassetteSvg(data, theme) {
  const W = 880;
  const H = 418;
  const year = new Date().getFullYear();
  const topTracks = data.tracks.slice(0, 8);
  const nowPlaying = topTracks[0] || { name: data.user.login, stargazers_count: 0, language: theme.language };
  const nowPlayingLang = nowPlaying.language || theme.language;

  // Cassette reels (6 spokes each, slowly rotating)
  const renderReel = (cx, cy) => {
    const spokes = [0, 60, 120, 180, 240, 300]
      .map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const x1 = (cx + Math.cos(rad) * 4.5).toFixed(2);
        const y1 = (cy + Math.sin(rad) * 4.5).toFixed(2);
        const x2 = (cx + Math.cos(rad) * 10.5).toFixed(2);
        const y2 = (cy + Math.sin(rad) * 10.5).toFixed(2);
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${theme.inkPrimary}" stroke-width="2" stroke-linecap="round" opacity="0.85" />`;
      })
      .join("");
    return `
      <circle cx="${cx}" cy="${cy}" r="14" fill="${theme.surfaceHover}" stroke="${theme.borderStrong}" stroke-width="1.2" />
      <circle cx="${cx}" cy="${cy}" r="10.5" fill="${theme.canvas}" />
      <g class="reel-spin" style="transform-origin: ${cx}px ${cy}px;">
        ${spokes}
      </g>
      <circle cx="${cx}" cy="${cy}" r="3.4" fill="${theme.accent}" />
    `;
  };

  // Tracklist rows (right side)
  const trackRows = topTracks
    .map((repo, idx) => {
      const y = 68 + idx * 28;
      const num = String(idx + 1).padStart(2, "0");
      const isPlaying = idx === 0;
      const activeHighlight = isPlaying
        ? `<rect x="474" y="${y - 17}" width="374" height="24" rx="6" fill="${theme.accentSoft}" />
           <rect x="474" y="${y - 17}" width="2.5" height="24" rx="1.25" fill="${theme.accent}" />`
        : "";
      const lang = repo.language || theme.language;
      return `
        ${activeHighlight}
        <text x="488" y="${y}" font-family="${FONT_MONO}"
          font-size="11.5" font-weight="${isPlaying ? "500" : "400"}" fill="${isPlaying ? theme.accent : theme.inkMuted}">${num}</text>
        ${renderLangIcon(lang, 514, y - 12.5, 16)}
        <text x="540" y="${y}" font-family="${FONT_SANS}"
          font-size="13" font-weight="${isPlaying ? "500" : "400"}" fill="${isPlaying ? theme.inkPrimary : theme.inkSecondary}">${esc(truncate(repo.name, 26))}</text>
        <text x="840" y="${y}" text-anchor="end" font-family="${FONT_MONO}"
          font-size="11.5" fill="${isPlaying ? theme.accent : theme.inkMuted}">★ ${repo.stargazers_count || 0}</text>
      `;
    })
    .join("");

  // 52-week equalizer bars
  const weeks = data.contributions.weekly52;
  const maxWeek = Math.max(1, ...weeks);
  const eqStartX = 36;
  const eqBaseY = 376;
  const eqMaxH = 66;
  const barW = 11.8;
  const barGap = 3.85;

  const eqBars = weeks
    .map((count, i) => {
      const xNum = eqStartX + i * (barW + barGap);
      const x = xNum.toFixed(2);
      const cx = (xNum + barW / 2).toFixed(2);
      const ratio = count / maxWeek;
      const h = count === 0 ? 3.5 : Math.max(6, Math.round(ratio * eqMaxH));
      const y = (eqBaseY - h).toFixed(2);
      const fill =
        count === 0
          ? theme.barZero
          : ratio > 0.65
          ? theme.barHigh
          : ratio > 0.25
          ? theme.barMid
          : theme.barLow;
      const animClass = count === 0 ? "eq-bar-idle" : "eq-bar-active";
      const dur = (1.1 + ((i * 7) % 9) * 0.12).toFixed(2);
      const delay = (((i * 13) % 17) * -0.11).toFixed(2);
      return `<rect class="${animClass}" x="${x}" y="${y}" width="${barW}" height="${h}" rx="2" fill="${fill}" style="transform-origin: ${cx}px ${eqBaseY}px; animation-duration: ${dur}s; animation-delay: ${delay}s;" />`;
    })
    .join("");

  const avatarMarkup = data.user.avatarDataUri
    ? `<image href="${data.user.avatarDataUri}" x="360" y="86" width="50" height="50" clip-path="url(#hero-avatar-clip)" preserveAspectRatio="xMidYMid slice" />`
    : `<circle cx="385" cy="111" r="25" fill="${theme.accent}" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(data.user.name)} GitHub Mixtape Hero">
  <style>
    @keyframes eqBounce {
      0%, 100% { transform: scaleY(1); }
      25% { transform: scaleY(0.45); }
      50% { transform: scaleY(1.18); }
      75% { transform: scaleY(0.65); }
    }
    @keyframes eqIdle {
      0%, 100% { transform: scaleY(1); opacity: 0.7; }
      50% { transform: scaleY(1.8); opacity: 1; }
    }
    @keyframes reelRotate {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes dotPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.35; }
    }
    .eq-bar-active {
      animation: eqBounce 1.4s ease-in-out infinite;
    }
    .eq-bar-idle {
      animation: eqIdle 2.2s ease-in-out infinite;
    }
    .reel-spin {
      animation: reelRotate 6s linear infinite;
    }
    .status-dot {
      animation: dotPulse 2.4s ease-in-out infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .eq-bar-active, .eq-bar-idle, .reel-spin, .status-dot { animation: none; }
    }
  </style>
  <defs>
    <clipPath id="hero-avatar-clip">
      <circle cx="385" cy="111" r="25" />
    </clipPath>
    <clipPath id="cassette-label-clip">
      <rect x="56" y="48" width="372" height="146" rx="10" />
    </clipPath>
  </defs>

  <!-- Obsidian Canvas -->
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.canvas}" stroke="${theme.borderSubtle}" stroke-width="1" />

  <!-- Cassette Outer Shell (Bento Card Surface) -->
  <rect x="34" y="28" width="416" height="258" rx="14" fill="${theme.surface}" stroke="${theme.borderSubtle}" stroke-width="1" />

  <!-- Cassette Anodized Dark Label -->
  <g clip-path="url(#cassette-label-clip)">
    <rect x="56" y="48" width="372" height="146" fill="${theme.surfaceInset}" />
    <!-- Top Hairline Accent + Mono Header Strip -->
    <rect x="56" y="48" width="372" height="2.5" fill="${theme.accent}" />
    <rect x="56" y="50.5" width="372" height="26.5" fill="${theme.surface}" />
    <line x1="56" y1="77" x2="428" y2="77" stroke="${theme.borderSubtle}" stroke-width="1" />
    <circle cx="71" cy="63.5" r="3" fill="${theme.accent}" />
    <text x="82" y="67.5" font-family="${FONT_MONO}"
      font-size="10" font-weight="500" letter-spacing="1.4" fill="${theme.inkSecondary}">SIDE A  ·  ${esc(theme.language.toUpperCase())}</text>
    ${renderLangIcon(theme.language, 400, 56, 15)}

    <!-- User Name (Portfolio Serif) & Subtitle -->
    <text x="72" y="109" font-family="${FONT_SERIF}"
      font-size="24" font-weight="400" letter-spacing="-0.4" fill="${theme.inkPrimary}">${esc(truncate(data.user.name, 20))}</text>
    <text x="72" y="128" font-family="${FONT_SANS}"
      font-size="12" fill="${theme.inkSecondary}">Greatest hits, ${year}</text>

    <!-- Avatar -->
    <circle cx="385" cy="111" r="26.5" fill="${theme.surface}" />
    ${avatarMarkup}
    <circle cx="385" cy="111" r="25.5" fill="none" stroke="${theme.borderStrong}" stroke-width="1.25" />

    <!-- Magnetic Tape Window -->
    <rect x="112" y="141" width="260" height="44" rx="22" fill="${theme.canvas}" stroke="${theme.borderSubtle}" stroke-width="1.2" />
    <rect x="162" y="151" width="160" height="24" rx="4" fill="#0A0A0A" stroke="${theme.borderSubtle}" stroke-width="0.75" />
    <rect x="170" y="159" width="144" height="8" rx="2" fill="${theme.surfaceHover}" />
    ${renderReel(144, 163)}
    ${renderReel(340, 163)}
  </g>
  <rect x="56" y="48" width="372" height="146" rx="10" fill="none" stroke="${theme.borderSubtle}" stroke-width="1" />

  <!-- Now Playing Bar -->
  <circle class="status-dot" cx="72" cy="216.5" r="3" fill="${theme.accent}" />
  <text x="82" y="220" font-family="${FONT_MONO}"
    font-size="9.5" font-weight="500" letter-spacing="1.4" fill="${theme.accent}">NOW PLAYING</text>

  <text x="68" y="241" font-family="${FONT_SANS}"
    font-size="13.5" font-weight="500" fill="${theme.inkPrimary}">${esc(truncate(nowPlaying.name, 24))}</text>
  <text x="416" y="241" text-anchor="end" font-family="${FONT_MONO}"
    font-size="11" fill="${theme.inkMuted}">★ ${nowPlaying.stargazers_count || 0}  ·  ${esc(nowPlayingLang)}</text>

  <!-- Progress Bar -->
  <rect x="68" y="250" width="348" height="3.5" rx="1.75" fill="${theme.borderSubtle}" />
  <rect x="68" y="250" width="156" height="3.5" rx="1.75" fill="${theme.accent}" />

  <!-- Cassette Capstan / Screw Holes -->
  <circle cx="114" cy="270" r="4.5" fill="${theme.canvas}" stroke="${theme.borderSubtle}" stroke-width="1" />
  <circle cx="198" cy="270" r="4.5" fill="${theme.canvas}" stroke="${theme.borderSubtle}" stroke-width="1" />
  <circle cx="286" cy="270" r="4.5" fill="${theme.canvas}" stroke="${theme.borderSubtle}" stroke-width="1" />
  <circle cx="370" cy="270" r="4.5" fill="${theme.canvas}" stroke="${theme.borderSubtle}" stroke-width="1" />

  <!-- Right Panel: Tracklist -->
  <text x="488" y="42" font-family="${FONT_MONO}"
    font-size="10.5" font-weight="500" letter-spacing="1.8" fill="${theme.inkMuted}">TRACKLIST</text>
  <line x1="474" y1="50" x2="848" y2="50" stroke="${theme.borderSubtle}" stroke-width="1" />
  ${trackRows}

  <!-- Bottom 52-Week Contribution Equalizer -->
  ${eqBars}
  <text x="36" y="398" font-family="${FONT_MONO}"
    font-size="10.5" fill="${theme.inkMuted}">equalizer: 52 weeks of contributions  ·  ${data.contributions.total} total</text>
  <text x="844" y="398" text-anchor="end" font-family="${FONT_MONO}"
    font-size="10.5" fill="${theme.inkMuted}">${PORTFOLIO_HOST}  ·  @${esc(data.user.login)}</text>
</svg>`;
}

function generateLinerNotesSvg(data, theme) {
  const W = 880;
  const H = 216;

  const bioLines = [];
  if (data.user.bio) {
    const cleanBio = data.user.bio.trim().replace(/\.$/, "") + ".";
    bioLines.push(...wrapText(cleanBio, 68, data.latestRepoName ? 2 : 3));
  }
  if (data.latestRepoName) {
    bioLines.push(truncate(`Working on ${data.latestRepoName} right now.`, 68));
  }
  if (bioLines.length === 0) {
    bioLines.push(`Building software on GitHub as @${data.user.login}.`);
  }

  const statsItems = [];
  if (data.user.location) statsItems.push(data.user.location);
  statsItems.push(`${data.user.followers} followers`);
  statsItems.push(`${data.user.publicRepos} repositories`);
  statsItems.push(`★ ${data.user.totalStars} stars`);

  const avatarMarkup = data.user.avatarDataUri
    ? `<image href="${data.user.avatarDataUri}" x="720" y="70" width="110" height="110" clip-path="url(#liner-avatar-clip)" preserveAspectRatio="xMidYMid slice" />`
    : `<circle cx="775" cy="125" r="55" fill="${theme.accent}" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Liner Notes - ${esc(data.user.name)}">
  <defs>
    <clipPath id="liner-card-clip">
      <rect width="${W}" height="${H}" rx="16" />
    </clipPath>
    <clipPath id="liner-avatar-clip">
      <circle cx="775" cy="125" r="55" />
    </clipPath>
  </defs>

  <g clip-path="url(#liner-card-clip)">
    <rect width="${W}" height="${H}" fill="${theme.surface}" />
    <!-- Inset Header Strip -->
    <rect width="${W}" height="38" fill="${theme.surfaceInset}" />
    <line x1="0" y1="38" x2="${W}" y2="38" stroke="${theme.borderSubtle}" stroke-width="1" />
    <circle cx="38" cy="19" r="3" fill="${theme.accent}" />
    <text x="50" y="23" font-family="${FONT_MONO}"
      font-size="11" font-weight="500" letter-spacing="1.8" fill="${theme.inkSecondary}">LINER NOTES</text>
    <text x="${W - 36}" y="23" text-anchor="end" font-family="${FONT_MONO}"
      font-size="11" fill="${theme.inkMuted}">${PORTFOLIO_HOST} ↗</text>

    <!-- Bio Content -->
    <text x="36" y="88" font-family="${FONT_SERIF}"
      font-size="30" font-weight="400" letter-spacing="-0.5" fill="${theme.inkPrimary}">${esc(data.user.name)}</text>

    ${bioLines
      .map(
        (line, i) => `
    <text x="36" y="${120 + i * 22}" font-family="${FONT_SANS}"
      font-size="14.5" fill="${theme.inkSecondary}">${esc(line)}</text>`
      )
      .join("")}

    <text x="36" y="186" font-family="${FONT_MONO}"
      font-size="12" fill="${theme.inkMuted}">${esc(statsItems.join("  ·  "))}</text>

    <!-- Circular Avatar -->
    <circle cx="775" cy="125" r="58" fill="${theme.surfaceInset}" stroke="${theme.borderSubtle}" stroke-width="1" />
    ${avatarMarkup}
    <circle cx="775" cy="125" r="55" fill="none" stroke="${theme.borderStrong}" stroke-width="1.5" />
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${theme.borderSubtle}" stroke-width="1" />
</svg>`;
}

function generateSideBTracksSvg(data, theme) {
  const tracks = data.tracks.slice(0, 6);
  const W = 880;
  const rowH = 48;
  const topPad = 56;
  const H = topPad + Math.max(1, tracks.length) * rowH + 18;

  const rows = tracks
    .map((repo, idx) => {
      const y = topPad + idx * rowH + 26;
      const num = String(idx + 1).padStart(2, "0");
      const lang = repo.language || theme.language;
      const desc = repo.description
        ? truncate(repo.description, 52)
        : "No description provided";
      const hasStars = (repo.stargazers_count || 0) > 0;
      const divider =
        idx < tracks.length - 1
          ? `<line x1="36" y1="${y + 18}" x2="${W - 36}" y2="${y + 18}" stroke="${theme.borderSubtle}" stroke-width="1" />`
          : "";
      return `
        <text x="36" y="${y}" font-family="${FONT_MONO}"
          font-size="12" fill="${idx === 0 ? theme.accent : theme.inkMuted}">${num}</text>
        ${renderLangIcon(lang, 70, y - 14, 18)}
        <text x="100" y="${y}" font-family="${FONT_SANS}"
          font-size="14" font-weight="500" fill="${theme.inkPrimary}">${esc(truncate(repo.name, 24))}</text>
        <text x="326" y="${y}" font-family="${FONT_SANS}"
          font-size="13" fill="${theme.inkSecondary}">${esc(desc)}</text>
        <text x="${W - 36}" y="${y}" text-anchor="end" font-family="${FONT_MONO}"
          font-size="12" font-weight="${hasStars ? "500" : "400"}" fill="${hasStars ? theme.accent : theme.inkMuted}">★ ${repo.stargazers_count || 0}</text>
        ${divider}
      `;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Side B - The Tracks">
  <defs>
    <clipPath id="sideb-clip">
      <rect width="${W}" height="${H}" rx="16" />
    </clipPath>
  </defs>
  <g clip-path="url(#sideb-clip)">
    <rect width="${W}" height="${H}" fill="${theme.surface}" />
    <rect width="${W}" height="38" fill="${theme.surfaceInset}" />
    <line x1="0" y1="38" x2="${W}" y2="38" stroke="${theme.borderSubtle}" stroke-width="1" />
    <circle cx="38" cy="19" r="3" fill="${theme.accent}" />
    <text x="50" y="23" font-family="${FONT_MONO}"
      font-size="11" font-weight="500" letter-spacing="1.8" fill="${theme.inkSecondary}">SIDE B  ·  THE TRACKS</text>
    <text x="${W - 36}" y="23" text-anchor="end" font-family="${FONT_MONO}"
      font-size="10.5" letter-spacing="1.2" fill="${theme.inkMuted}">REPOSITORIES</text>
    ${rows}
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${theme.borderSubtle}" stroke-width="1" />
</svg>`;
}

function generateGenresSvg(data, theme) {
  const langs = data.languages.slice(0, 5);
  const W = 880;
  const rowH = 36;
  const startY = 68;
  const H = startY + Math.max(1, langs.length) * rowH + 22;

  const totalSlots = 25;
  const slotW = 18;
  const slotH = 16;
  const slotGap = 4;
  const barStartX = 220;

  const maxPct = Math.max(1, ...langs.map((l) => l.percent));

  const rows = langs
    .map((lang, idx) => {
      const y = startY + idx * rowH + 16;
      // Scale filled blocks proportionally to max language so #1 fills ~24/25 blocks like a VU meter
      const filledCount = Math.max(1, Math.min(totalSlots, Math.round((lang.percent / maxPct) * 24)));
      const barColor = langBarColor(lang.name);

      const slots = Array.from({ length: totalSlots }, (_, s) => {
        const sx = barStartX + s * (slotW + slotGap);
        const fill = s < filledCount ? barColor : theme.slotEmpty;
        return `<rect x="${sx}" y="${y - 13}" width="${slotW}" height="${slotH}" rx="3" fill="${fill}" />`;
      }).join("");

      return `
        ${renderLangIcon(lang.name, 36, y - 15, 20)}
        <text x="68" y="${y}" font-family="${FONT_SANS}"
          font-size="14" font-weight="400" fill="${theme.inkPrimary}">${esc(lang.name)}</text>
        ${slots}
        <text x="${W - 36}" y="${y}" text-anchor="end" font-family="${FONT_MONO}"
          font-size="13" font-weight="${idx === 0 ? "500" : "400"}" fill="${idx === 0 ? theme.accent : theme.inkSecondary}">${lang.percent}%</text>
      `;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Genres - Top Languages">
  <defs>
    <clipPath id="genres-clip">
      <rect width="${W}" height="${H}" rx="16" />
    </clipPath>
  </defs>
  <g clip-path="url(#genres-clip)">
    <rect width="${W}" height="${H}" fill="${theme.surface}" />
    <rect width="${W}" height="38" fill="${theme.surfaceInset}" />
    <line x1="0" y1="38" x2="${W}" y2="38" stroke="${theme.borderSubtle}" stroke-width="1" />
    <circle cx="38" cy="19" r="3" fill="${theme.accent}" />
    <text x="50" y="23" font-family="${FONT_MONO}"
      font-size="11" font-weight="500" letter-spacing="1.8" fill="${theme.inkSecondary}">GENRES</text>
    <text x="${W - 36}" y="23" text-anchor="end" font-family="${FONT_MONO}"
      font-size="10.5" letter-spacing="1.2" fill="${theme.inkMuted}">TOP LANGUAGES</text>
    ${rows}
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${theme.borderSubtle}" stroke-width="1" />
</svg>`;
}

function generateEqualizer26wSvg(data, theme) {
  const W = 880;
  const H = 238;
  const weeks = data.contributions.weekly26;
  const maxWeek = Math.max(1, ...weeks);

  const startX = 48;
  const baseY = 194;
  const maxH = 104;
  const barW = 12.2;
  const gap = 4.6;

  const bars = weeks
    .map((count, i) => {
      const xNum = startX + i * (barW + gap);
      const x = xNum.toFixed(2);
      const cx = (xNum + barW / 2).toFixed(2);
      const ratio = count / maxWeek;
      const h = count === 0 ? 4 : Math.max(10, Math.round(ratio * maxH));
      const y = (baseY - h).toFixed(2);
      const fill =
        count === 0
          ? theme.barZero
          : ratio >= 0.85
          ? theme.barHigh
          : ratio >= 0.4
          ? theme.barMid
          : theme.barLow;
      const animClass = count === 0 ? "eq26-idle" : "eq26-active";
      const dur = (1.15 + ((i * 5) % 8) * 0.13).toFixed(2);
      const delay = (((i * 11) % 15) * -0.12).toFixed(2);
      return `<rect class="${animClass}" x="${x}" y="${y}" width="${barW}" height="${h}" rx="2.5" fill="${fill}" style="transform-origin: ${cx}px ${baseY}px; animation-duration: ${dur}s; animation-delay: ${delay}s;" />`;
    })
    .join("");

  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Equalizer 26 Weeks">
  <style>
    @keyframes eq26Bounce {
      0%, 100% { transform: scaleY(1); }
      30% { transform: scaleY(0.5); }
      60% { transform: scaleY(1.15); }
      80% { transform: scaleY(0.72); }
    }
    @keyframes eq26Idle {
      0%, 100% { transform: scaleY(1); }
      50% { transform: scaleY(1.8); }
    }
    .eq26-active {
      animation: eq26Bounce 1.45s ease-in-out infinite;
    }
    .eq26-idle {
      animation: eq26Idle 2.3s ease-in-out infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .eq26-active, .eq26-idle { animation: none; }
    }
  </style>
  <defs>
    <clipPath id="eq26-clip">
      <rect width="${W}" height="${H}" rx="16" />
    </clipPath>
  </defs>
  <g clip-path="url(#eq26-clip)">
    <rect width="${W}" height="${H}" fill="${theme.surface}" />
    <rect width="${W}" height="38" fill="${theme.surfaceInset}" />
    <line x1="0" y1="38" x2="${W}" y2="38" stroke="${theme.borderSubtle}" stroke-width="1" />
    <circle cx="38" cy="19" r="3" fill="${theme.accent}" />
    <text x="50" y="23" font-family="${FONT_MONO}"
      font-size="11" font-weight="500" letter-spacing="1.8" fill="${theme.inkSecondary}">EQUALIZER  ·  26 WEEKS</text>
    <text x="${W - 36}" y="23" text-anchor="end" font-family="${FONT_MONO}"
      font-size="10.5" letter-spacing="1.2" fill="${theme.inkMuted}">ACTIVITY</text>

    <!-- Inset Well for 26-Week Bars -->
    <rect x="34" y="60" width="462" height="152" rx="12" fill="${theme.surfaceInset}" stroke="${theme.borderSubtle}" stroke-width="1" />
    ${bars}

    <!-- Stats Stack -->
    <text x="536" y="80" font-family="${FONT_MONO}"
      font-size="10.5" font-weight="400" letter-spacing="1.4" fill="${theme.inkMuted}">ON REPEAT</text>
    <text x="536" y="104" font-family="${FONT_SANS}"
      font-size="21" font-weight="500" fill="${data.contributions.currentStreak > 0 ? theme.accent : theme.inkPrimary}">${esc(plural(data.contributions.currentStreak, "day"))}</text>

    <text x="536" y="132" font-family="${FONT_MONO}"
      font-size="10.5" font-weight="400" letter-spacing="1.4" fill="${theme.inkMuted}">LONGEST PLAY</text>
    <text x="536" y="156" font-family="${FONT_SANS}"
      font-size="21" font-weight="500" fill="${theme.inkPrimary}">${esc(plural(data.contributions.longestStreak, "day"))}</text>

    <text x="536" y="184" font-family="${FONT_MONO}"
      font-size="10.5" font-weight="400" letter-spacing="1.4" fill="${theme.inkMuted}">PLAYS THIS YEAR</text>
    <text x="536" y="208" font-family="${FONT_SANS}"
      font-size="21" font-weight="500" fill="${theme.accent}">${data.contributions.total}</text>
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${theme.borderSubtle}" stroke-width="1" />
</svg>`;
}

// ---------------------------------------------------------------------------
// README.md Generator
// ---------------------------------------------------------------------------

function generateReadme(data, theme) {
  return `<div align="center">

<a href="${data.user.profileUrl}">
  <img src="./assets/hero-cassette.svg" alt="${data.user.name} — Side A · ${theme.language} Mixtape" width="100%" />
</a>

<br />

<a href="${PORTFOLIO_URL}">
  <img src="./assets/liner-notes.svg" alt="Liner Notes — ${data.user.name} (${PORTFOLIO_HOST})" width="100%" />
</a>

<br />

<img src="./assets/side-b-tracks.svg" alt="Side B — The Tracks" width="100%" />

<br />

<img src="./assets/genres.svg" alt="Genres — Top Languages" width="100%" />

<br />

<img src="./assets/equalizer-26w.svg" alt="Equalizer — 26 Weeks of Contributions" width="100%" />

</div>
`;
}

// ---------------------------------------------------------------------------
// Main Execution
// ---------------------------------------------------------------------------

async function main() {
  const data = await fetchGitHubData();
  const theme = buildTheme(data.topLanguage);

  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  fs.writeFileSync(path.join(ASSETS_DIR, "hero-cassette.svg"), generateHeroCassetteSvg(data, theme), "utf8");
  fs.writeFileSync(path.join(ASSETS_DIR, "liner-notes.svg"), generateLinerNotesSvg(data, theme), "utf8");
  fs.writeFileSync(path.join(ASSETS_DIR, "side-b-tracks.svg"), generateSideBTracksSvg(data, theme), "utf8");
  fs.writeFileSync(path.join(ASSETS_DIR, "genres.svg"), generateGenresSvg(data, theme), "utf8");
  fs.writeFileSync(path.join(ASSETS_DIR, "equalizer-26w.svg"), generateEqualizer26wSvg(data, theme), "utf8");
  fs.writeFileSync(path.join(ROOT_DIR, "README.md"), generateReadme(data, theme), "utf8");

  console.log("Generated Mixtape Profile successfully!");
  console.log(
    JSON.stringify(
      {
        user: data.user.login,
        name: data.user.name,
        topLanguage: theme.language,
        themeColor: theme.accent,
        totalStars: data.user.totalStars,
        publicRepos: data.user.publicRepos,
        contributions: data.contributions.total,
        currentStreak: data.contributions.currentStreak,
        longestStreak: data.contributions.longestStreak,
        topLanguages: data.languages.map((l) => `${l.name} (${l.percent}%)`),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("Failed to generate Mixtape README:", err);
  process.exit(1);
});

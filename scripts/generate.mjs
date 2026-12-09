#!/usr/bin/env node
/**
 * Dynamic GitHub Profile Mixtape Generator for @husnulfk
 * Fetches live profile, repositories, language stats, and contribution calendar,
 * derives the entire UI palette from the user's #1 most-used programming language,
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

function buildTheme(topLanguage) {
  const rawPrimary = LANG_COLORS[topLanguage] || DEFAULT_LANG_COLOR;
  const lum = relativeLuminance(rawPrimary);
  const isLightPrimary = lum > 0.42;

  return {
    language: topLanguage || "Code",
    primary: rawPrimary,
    // Header text on top of primary bar (guarantees >= 4.5:1 WCAG contrast)
    onPrimary: isLightPrimary ? "#272318" : "#FFFFFF",
    // Deeper accent readable on cream paper (#F3EFE0)
    accentOnCream: isLightPrimary ? mixHex(rawPrimary, "#3A3108", 0.42) : rawPrimary,
    // Soft/mid/deep bar tones on cream card
    barCreamLow: mixHex(rawPrimary, "#F3EFE0", 0.52),
    barCreamMid: rawPrimary,
    barCreamHigh: isLightPrimary ? mixHex(rawPrimary, "#4A3F0B", 0.35) : mixHex(rawPrimary, "#0D1117", 0.25),
    // Equalizer bar tones on dark canvas (#0D1117)
    barDarkZero: "#252B35",
    barDarkLow: mixHex(rawPrimary, "#161B22", 0.58),
    barDarkMid: mixHex(rawPrimary, "#161B22", 0.28),
    barDarkHigh: rawPrimary,
    // Avatar ring
    ringColor: isLightPrimary ? mixHex(rawPrimary, "#4A3F0B", 0.28) : rawPrimary,
    // Surface tokens
    darkBg: "#0D1117",
    shellBg: "#1A1F29",
    shellBorder: "#2B3240",
    creamBg: "#F3EFE0",
    creamDivider: "#E2DCC9",
    creamSlotEmpty: "#DFD9C7",
    inkDark: "#14171A",
    inkBody: "#3B424A",
    inkMuted: "#68707A",
  };
}

function langBarColor(lang) {
  const hex = LANG_COLORS[lang] || "#8B949E";
  // Slightly deepen very bright colors (like JS yellow) so segmented bars look rich on cream
  return relativeLuminance(hex) > 0.55 ? mixHex(hex, "#4A3F0B", 0.32) : hex;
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
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#F3EFE0" stroke-width="2.2" stroke-linecap="round" />`;
      })
      .join("");
    return `
      <circle cx="${cx}" cy="${cy}" r="14" fill="#322721" stroke="#4D3E35" stroke-width="1.2" />
      <circle cx="${cx}" cy="${cy}" r="10.5" fill="#1C1612" />
      <g class="reel-spin" style="transform-origin: ${cx}px ${cy}px;">
        ${spokes}
      </g>
      <circle cx="${cx}" cy="${cy}" r="3.6" fill="#F3EFE0" />
    `;
  };

  // Tracklist rows (right side)
  const trackRows = topTracks
    .map((repo, idx) => {
      const y = 66 + idx * 28;
      const num = String(idx + 1).padStart(2, "0");
      const isPlaying = idx === 0;
      const playingIndicator = isPlaying
        ? `<rect x="478" y="${y - 9}" width="2.8" height="11" rx="1" fill="${theme.primary}" />
           <rect x="483" y="${y - 9}" width="2.8" height="11" rx="1" fill="${theme.primary}" />`
        : "";
      const lang = repo.language || theme.language;
      return `
        ${playingIndicator}
        <text x="494" y="${y}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
          font-size="11.5" fill="${isPlaying ? theme.primary : "#7D8590"}">${num}</text>
        ${renderLangIcon(lang, 520, y - 12.5, 16)}
        <text x="546" y="${y}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
          font-size="13" font-weight="${isPlaying ? "700" : "600"}" fill="${isPlaying ? "#FFFFFF" : "#E6EDF3"}">${esc(truncate(repo.name, 26))}</text>
        <text x="842" y="${y}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
          font-size="11.5" fill="#8B949E">★ ${repo.stargazers_count || 0}</text>
      `;
    })
    .join("");

  // 52-week equalizer bars
  const weeks = data.contributions.weekly52;
  const maxWeek = Math.max(1, ...weeks);
  const eqStartX = 36;
  const eqBaseY = 376;
  const eqMaxH = 68;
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
          ? theme.barDarkZero
          : ratio > 0.65
          ? theme.barDarkHigh
          : ratio > 0.25
          ? theme.barDarkMid
          : theme.barDarkLow;
      const animClass = count === 0 ? "eq-bar-idle" : "eq-bar-active";
      const dur = (1.1 + ((i * 7) % 9) * 0.12).toFixed(2);
      const delay = (((i * 13) % 17) * -0.11).toFixed(2);
      return `<rect class="${animClass}" x="${x}" y="${y}" width="${barW}" height="${h}" rx="2" fill="${fill}" style="transform-origin: ${cx}px ${eqBaseY}px; animation-duration: ${dur}s; animation-delay: ${delay}s;" />`;
    })
    .join("");

  const avatarMarkup = data.user.avatarDataUri
    ? `<image href="${data.user.avatarDataUri}" x="360" y="84" width="52" height="52" clip-path="url(#hero-avatar-clip)" preserveAspectRatio="xMidYMid slice" />`
    : `<circle cx="386" cy="110" r="26" fill="${theme.primary}" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(data.user.name)} GitHub Mixtape Hero">
  <style>
    @keyframes eqBounce {
      0%, 100% { transform: scaleY(1); }
      25% { transform: scaleY(0.45); }
      50% { transform: scaleY(1.18); }
      75% { transform: scaleY(0.65); }
    }
    @keyframes eqIdle {
      0%, 100% { transform: scaleY(1); opacity: 0.75; }
      50% { transform: scaleY(1.85); opacity: 1; }
    }
    @keyframes reelRotate {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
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
    @media (prefers-reduced-motion: reduce) {
      .eq-bar-active, .eq-bar-idle, .reel-spin { animation: none; }
    }
  </style>
  <defs>
    <clipPath id="hero-avatar-clip">
      <circle cx="386" cy="110" r="26" />
    </clipPath>
    <clipPath id="cassette-label-clip">
      <rect x="60" y="50" width="368" height="142" rx="8" />
    </clipPath>
  </defs>

  <!-- Canvas -->
  <rect width="${W}" height="${H}" rx="16" fill="${theme.darkBg}" />

  <!-- Cassette Outer Shell -->
  <rect x="36" y="28" width="416" height="258" rx="14" fill="${theme.shellBg}" stroke="${theme.shellBorder}" stroke-width="1.5" />

  <!-- Cassette Cream Label -->
  <g clip-path="url(#cassette-label-clip)">
    <rect x="60" y="50" width="368" height="142" fill="${theme.creamBg}" />
    <!-- Top Dynamic Language Color Strip -->
    <rect x="60" y="50" width="368" height="26" fill="${theme.primary}" />
    ${renderLangIcon(theme.language, 72, 55, 16)}
    <text x="96" y="67" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="10.5" font-weight="700" letter-spacing="1.4" fill="${theme.onPrimary}">SIDE A  ·  ${esc(theme.language.toUpperCase())}</text>

    <!-- User Name & Subtitle -->
    <text x="74" y="106" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
      font-size="22" font-weight="800" fill="${theme.inkDark}">${esc(truncate(data.user.name, 20))}</text>
    <text x="74" y="125" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
      font-size="12" fill="${theme.inkMuted}">Greatest hits, ${year}</text>

    <!-- Avatar -->
    <circle cx="386" cy="110" r="28" fill="#FFFFFF" />
    ${avatarMarkup}
    <circle cx="386" cy="110" r="26.5" fill="none" stroke="rgba(0,0,0,0.12)" stroke-width="1" />

    <!-- Magnetic Tape Window -->
    <rect x="114" y="138" width="260" height="44" rx="22" fill="#231C18" stroke="#3D322B" stroke-width="1.2" />
    <rect x="164" y="148" width="160" height="24" rx="4" fill="#17120F" />
    <rect x="172" y="156" width="144" height="8" rx="2" fill="#2B221D" />
    ${renderReel(146, 160)}
    ${renderReel(342, 160)}
  </g>

  <!-- Now Playing Bar -->
  <polygon points="72,213 79,217.5 72,222" fill="#4ADE80" />
  <text x="86" y="221" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    font-size="9.5" font-weight="700" letter-spacing="1.2" fill="#4ADE80">NOW PLAYING</text>

  <text x="72" y="241" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
    font-size="13.5" font-weight="700" fill="#F0F6FC">${esc(truncate(nowPlaying.name, 24))}</text>
  <text x="416" y="241" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    font-size="11" fill="#8B949E">★ ${nowPlaying.stargazers_count || 0}  ·  ${esc(nowPlayingLang)}</text>

  <!-- Progress Bar -->
  <rect x="72" y="250" width="344" height="3.5" rx="1.75" fill="#2B3240" />
  <rect x="72" y="250" width="154" height="3.5" rx="1.75" fill="${theme.primary}" />

  <!-- Cassette Capstan / Screw Holes -->
  <circle cx="116" cy="270" r="5" fill="#11151C" stroke="#252C38" stroke-width="1" />
  <circle cx="200" cy="270" r="5" fill="#11151C" stroke="#252C38" stroke-width="1" />
  <circle cx="288" cy="270" r="5" fill="#11151C" stroke="#252C38" stroke-width="1" />
  <circle cx="372" cy="270" r="5" fill="#11151C" stroke="#252C38" stroke-width="1" />

  <!-- Right Panel: Tracklist -->
  <text x="494" y="42" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    font-size="10.5" font-weight="700" letter-spacing="1.8" fill="#8B949E">TRACKLIST</text>
  ${trackRows}

  <!-- Bottom 52-Week Contribution Equalizer -->
  ${eqBars}
  <text x="36" y="398" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    font-size="10.5" fill="#7D8590">equalizer: 52 weeks of contributions  ·  ${data.contributions.total} total</text>
  <text x="844" y="398" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    font-size="10.5" fill="#6E7681">@${esc(data.user.login)}</text>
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
    ? `<image href="${data.user.avatarDataUri}" x="720" y="66" width="112" height="112" clip-path="url(#liner-avatar-clip)" preserveAspectRatio="xMidYMid slice" />`
    : `<circle cx="776" cy="122" r="56" fill="${theme.primary}" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Liner Notes - ${esc(data.user.name)}">
  <defs>
    <clipPath id="liner-card-clip">
      <rect width="${W}" height="${H}" rx="14" />
    </clipPath>
    <clipPath id="liner-avatar-clip">
      <circle cx="776" cy="122" r="56" />
    </clipPath>
  </defs>

  <g clip-path="url(#liner-card-clip)">
    <rect width="${W}" height="${H}" fill="${theme.creamBg}" />
    <!-- Top Accent Header -->
    <rect width="${W}" height="34" fill="${theme.primary}" />
    <text x="36" y="21.5" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="11" font-weight="700" letter-spacing="1.8" fill="${theme.onPrimary}">LINER NOTES</text>

    <!-- Bio Content -->
    <text x="36" y="84" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
      font-size="28" font-weight="800" fill="${theme.inkDark}">${esc(data.user.name)}</text>

    ${bioLines
      .map(
        (line, i) => `
    <text x="36" y="${116 + i * 22}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
      font-size="14.5" fill="${theme.inkBody}">${esc(line)}</text>`
      )
      .join("")}

    <text x="36" y="182" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="12" fill="${theme.inkMuted}">${esc(statsItems.join("  ·  "))}</text>

    <!-- Circular Avatar -->
    ${avatarMarkup}
    <circle cx="776" cy="122" r="56" fill="none" stroke="${theme.ringColor}" stroke-width="3" />
  </g>
</svg>`;
}

function generateSideBTracksSvg(data, theme) {
  const tracks = data.tracks.slice(0, 6);
  const W = 880;
  const rowH = 48;
  const topPad = 52;
  const H = topPad + Math.max(1, tracks.length) * rowH + 22;

  const rows = tracks
    .map((repo, idx) => {
      const y = topPad + idx * rowH + 28;
      const num = String(idx + 1).padStart(2, "0");
      const lang = repo.language || theme.language;
      const desc = repo.description
        ? truncate(repo.description, 52)
        : "No description provided";
      const divider =
        idx < tracks.length - 1
          ? `<line x1="36" y1="${y + 18}" x2="${W - 36}" y2="${y + 18}" stroke="${theme.creamDivider}" stroke-width="1" />`
          : "";
      return `
        <text x="36" y="${y}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
          font-size="12" fill="${theme.inkMuted}">${num}</text>
        ${renderLangIcon(lang, 70, y - 14, 18)}
        <text x="100" y="${y}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
          font-size="14" font-weight="700" fill="${theme.inkDark}">${esc(truncate(repo.name, 24))}</text>
        <text x="326" y="${y}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
          font-size="13" fill="${theme.inkMuted}">${esc(desc)}</text>
        <text x="${W - 36}" y="${y}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
          font-size="12.5" font-weight="700" fill="${theme.accentOnCream}">★ ${repo.stargazers_count || 0}</text>
        ${divider}
      `;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Side B - The Tracks">
  <defs>
    <clipPath id="sideb-clip">
      <rect width="${W}" height="${H}" rx="14" />
    </clipPath>
  </defs>
  <g clip-path="url(#sideb-clip)">
    <rect width="${W}" height="${H}" fill="${theme.creamBg}" />
    <rect width="${W}" height="34" fill="${theme.primary}" />
    <text x="36" y="21.5" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="11" font-weight="700" letter-spacing="1.8" fill="${theme.onPrimary}">SIDE B  ·  THE TRACKS</text>
    ${rows}
  </g>
</svg>`;
}

function generateGenresSvg(data, theme) {
  const langs = data.languages.slice(0, 5);
  const W = 880;
  const rowH = 36;
  const startY = 66;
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
        const fill = s < filledCount ? barColor : theme.creamSlotEmpty;
        return `<rect x="${sx}" y="${y - 13}" width="${slotW}" height="${slotH}" rx="3" fill="${fill}" />`;
      }).join("");

      return `
        ${renderLangIcon(lang.name, 36, y - 15, 20)}
        <text x="68" y="${y}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
          font-size="14" font-weight="600" fill="${theme.inkDark}">${esc(lang.name)}</text>
        ${slots}
        <text x="${W - 36}" y="${y}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
          font-size="13" font-weight="600" fill="${theme.inkMuted}">${lang.percent}%</text>
      `;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Genres - Top Languages">
  <defs>
    <clipPath id="genres-clip">
      <rect width="${W}" height="${H}" rx="14" />
    </clipPath>
  </defs>
  <g clip-path="url(#genres-clip)">
    <rect width="${W}" height="${H}" fill="${theme.creamBg}" />
    <rect width="${W}" height="34" fill="${theme.primary}" />
    <text x="36" y="21.5" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="11" font-weight="700" letter-spacing="1.8" fill="${theme.onPrimary}">GENRES</text>
    ${rows}
  </g>
</svg>`;
}

function generateEqualizer26wSvg(data, theme) {
  const W = 880;
  const H = 238;
  const weeks = data.contributions.weekly26;
  const maxWeek = Math.max(1, ...weeks);

  const startX = 36;
  const baseY = 194;
  const maxH = 112;
  const barW = 13;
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
          ? theme.creamSlotEmpty
          : ratio >= 0.85
          ? theme.barCreamHigh
          : ratio >= 0.4
          ? theme.barCreamMid
          : theme.barCreamLow;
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
      <rect width="${W}" height="${H}" rx="14" />
    </clipPath>
  </defs>
  <g clip-path="url(#eq26-clip)">
    <rect width="${W}" height="${H}" fill="${theme.creamBg}" />
    <rect width="${W}" height="34" fill="${theme.primary}" />
    <text x="36" y="21.5" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="11" font-weight="700" letter-spacing="1.8" fill="${theme.onPrimary}">EQUALIZER  ·  26 WEEKS</text>

    <!-- 26-Week Bars -->
    ${bars}

    <!-- Stats Stack -->
    <text x="536" y="76" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="10.5" font-weight="600" letter-spacing="1.4" fill="${theme.inkMuted}">ON REPEAT</text>
    <text x="536" y="100" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
      font-size="21" font-weight="800" fill="${theme.inkDark}">${esc(plural(data.contributions.currentStreak, "day"))}</text>

    <text x="536" y="128" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="10.5" font-weight="600" letter-spacing="1.4" fill="${theme.inkMuted}">LONGEST PLAY</text>
    <text x="536" y="152" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
      font-size="21" font-weight="800" fill="${theme.inkDark}">${esc(plural(data.contributions.longestStreak, "day"))}</text>

    <text x="536" y="180" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
      font-size="10.5" font-weight="600" letter-spacing="1.4" fill="${theme.inkMuted}">PLAYS THIS YEAR</text>
    <text x="536" y="204" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
      font-size="21" font-weight="800" fill="${theme.inkDark}">${data.contributions.total}</text>
  </g>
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

<img src="./assets/liner-notes.svg" alt="Liner Notes — ${data.user.name}" width="100%" />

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
        themeColor: theme.primary,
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

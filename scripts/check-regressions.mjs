#!/usr/bin/env node

// Fails on bug classes that reached pull requests before and that a lint rule on one file cannot see.
// Each check names the pull request that found it. Usage: node scripts/check-regressions.mjs

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKIPPED = /\.(test|browser\.test|gen)\.|\/locales\//;

/** Claims about scheduling that are false: cards return at about 90% recall, not just before forgetting (#1117). */
const RETIRED_CLAIMS = [/before you(?:[’']d| would)? forget/i];

/** Product copy that ships: interface text and the store listing. */
export function claimProblems(file, source) {
  const found = [];
  for (const [index, line] of source.split("\n").entries()) {
    for (const claim of RETIRED_CLAIMS) {
      if (claim.test(line))
        found.push(
          `${file}:${index + 1}: cards come back as they start to fade, at about 90% recall, not just before the learner forgets; say what the schedule does: remembered cards wait longer, forgotten ones come back sooner (#1117)`,
        );
    }
  }
  return found;
}

const EDGE = /^edge(?:-strong|-lift|-drop|-inset)?$/;
const SHADOW = /^shadow(?:-|$)/;

/** Splits a class into its variant prefix and utility, ignoring colons inside brackets. */
function variantOf(token) {
  let depth = 0;
  let cut = -1;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (c === ":" && depth === 0) cut = i;
  }
  return { variant: token.slice(0, cut + 1), utility: token.slice(cut + 1) };
}

/** `edge` and its siblings own box-shadow, so a shadow utility under the same variants never draws (#1121). */
export function shadowProblems(file, source) {
  const found = [];
  for (const match of source.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)) {
    const text = match[1] ?? match[2] ?? match[3];
    if (!/\bedge\b/.test(text) || !/shadow/.test(text)) continue;
    const byVariant = new Map();
    for (const token of text.split(/\s+/)) {
      if (!token || token.startsWith("!") || token.includes("${")) continue;
      const { variant, utility } = variantOf(token);
      const group = byVariant.get(variant) ?? { edge: null, shadows: [] };
      if (EDGE.test(utility)) group.edge = token;
      else if (SHADOW.test(utility)) group.shadows.push(token);
      byVariant.set(variant, group);
    }
    const line = source.slice(0, match.index).split("\n").length;
    for (const { edge, shadows } of byVariant.values()) {
      for (const shadow of edge ? shadows : []) {
        found.push(
          `${file}:${line}: ${shadow} never draws beside ${edge}, which owns box-shadow; use edge-drop for a hairline with a drop, or drop the shadow (#1121)`,
        );
      }
    }
  }
  return found;
}

/** Custom properties Base UI sets on its parts at run time. */
const RUNTIME_PROPERTIES =
  /^--(?:anchor-|available-|drawer-|nested-drawers|toast-|transform-origin|popup-|positioner-)/;

/** Every custom property a stylesheet, a style object or a Tailwind arbitrary property defines. */
export function definedProperties(source) {
  const defined = new Set();
  for (const m of source.matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1]);
  for (const m of source.matchAll(/["'](--[\w-]+)["']\s*[:\]]/g)) defined.add(m[1]);
  for (const m of source.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g)) defined.add(m[1]);
  return defined;
}

/** A property read with no fallback and no definition in its app resolves to nothing, so the style is dropped (#1121). */
export function propertyProblems(file, source, defined) {
  const found = [];
  for (const m of source.matchAll(/(?:var\(|\()\s*(--[\w-]+)\s*([,)])?/g)) {
    const [, name, next] = m;
    if (next === "," || defined.has(name) || RUNTIME_PROPERTIES.test(name)) continue;
    const line = source.slice(0, m.index).split("\n").length;
    found.push(
      `${file}:${line}: ${name} is not defined for this app, so this style draws nothing; define it in its stylesheet or packages/design/tokens.css (#1121)`,
    );
  }
  return found;
}

const STORAGE = /\b(?:localStorage|sessionStorage|createMMKV)\b/;
/** The module that names the keys touches no storage itself, so it is scanned by its name. */
const KEY_MODULE = /(?:^|\/)storage-keys\.ts$/;

/**
 * A storage key spelled out in two files drifts: renaming it in one leaves sign-out clearing the
 * old key, and the next account on that device resumes this one's state (#1124).
 */
export function storageKeyProblems(sources) {
  const files = new Map();
  for (const [file, source] of sources) {
    if (!STORAGE.test(source) && !KEY_MODULE.test(file)) continue;
    for (const m of source.matchAll(/["'`](lymi-[a-z0-9-]+)["'`]/g)) {
      const seen = files.get(m[1]) ?? new Set();
      seen.add(file);
      files.set(m[1], seen);
    }
  }
  return [...files]
    .filter(([, seen]) => seen.size > 1)
    .map(
      ([key, seen]) =>
        `storage key ${key} is written out in ${[...seen].join(" and ")}; export it from one module and import it (#1124)`,
    );
}

export function eventNames(source) {
  const start = source.indexOf("export const analyticsEvents = {");
  if (start < 0) return [];
  const end = source.slice(start).search(/\n\}/) + start;
  return [...source.slice(start, end).matchAll(/^ {2}"?(\$*[a-z][\w$]*)"?:/gm)].map((m) => m[1]);
}

export function undocumentedEvents(names, doc) {
  return names
    .filter((name) => !doc.includes(`\`${name}\``))
    .map(
      (name) =>
        `docs/analytics.md: event ${name} is in analyticsEvents but not documented; add a row saying what it answers, when it fires, its properties and its producer`,
    );
}

export function propsTypeProblems(file, source) {
  const found = [];
  for (const m of source.matchAll(/^(?:export )?type Props\s*=\s*\{/gm)) {
    let depth = 0;
    let at = m.index + m[0].length - 1;
    for (; at < source.length; at++) {
      if (source[at] === "{") depth++;
      if (source[at] === "}" && --depth === 0) break;
    }
    if (/^\s*;?\s*(\n|$)/.test(source.slice(at + 1)))
      found.push(
        `${file}:${source.slice(0, m.index).split("\n").length}: declare plain object props as interface Props, keeping type for unions and intersections`,
      );
  }
  return found;
}

export function schemeProblems(sources) {
  const found = Object.entries(sources).map(([file, source]) => [
    file,
    source.match(/(?:SCHEME = |schemes: \[)"([^"]+)"/)?.[1],
  ]);
  const spellings = new Set(found.map(([, scheme]) => scheme));
  if (spellings.size === 1 && !spellings.has(undefined)) return [];
  return [
    `desktop sign-in scheme differs: ${found.map(([f, s]) => `${f} has ${s ?? "none"}`).join(", ")}; the browser hands the session back only when all three match`,
  ];
}

export function barrelProblems(file, source) {
  const start = source.indexOf("export const api = {");
  if (start < 0) return [];
  const body = source.slice(start, source.indexOf("\n};", start));
  return body
    .split("\n")
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("..."))
    .map(
      (line) =>
        `${file}: "${line.slice(0, 40)}" is written in the api barrel; add it to its resource's module in packages/client/src/api/ and spread that in`,
    );
}

function tracked(...paths) {
  return execFileSync("git", ["ls-files", "--", ...paths], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((file) => file && !SKIPPED.test(file) && existsSync(resolve(root, file)));
}

const read = (file) => readFileSync(resolve(root, file), "utf8");

export function check() {
  const problems = [];

  for (const file of tracked("apps/*/src/*", "apps/mobile/store").filter((f) =>
    /\.(tsx?|astro|mdx?|json|txt)$/.test(f),
  ))
    problems.push(...claimProblems(file, read(file)));

  const apps = {
    "apps/web/src/client": "apps/web/node_modules/tailwindcss/theme.css",
    "apps/site/src": "apps/site/node_modules/tailwindcss/theme.css",
  };
  const design = tracked("packages/design").filter((f) => f.endsWith(".css"));
  for (const [dir, theme] of Object.entries(apps)) {
    const files = tracked(dir).filter((f) => /\.(tsx?|astro|css)$/.test(f));
    const defined = new Set();
    for (const file of [...design, ...files, theme]) {
      for (const name of definedProperties(read(file))) defined.add(name);
    }
    for (const file of files) {
      const source = read(file);
      problems.push(...shadowProblems(file, source), ...propertyProblems(file, source, defined));
    }
  }

  for (const dir of ["apps/web/src/client", "apps/mobile/src", "packages/client/src"]) {
    const sources = tracked(dir)
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => [f, read(f)]);
    problems.push(...storageKeyProblems(sources));
  }

  const analytics = read("packages/core/src/analytics.ts");
  if (existsSync(resolve(root, "docs/analytics.md")))
    problems.push(...undocumentedEvents(eventNames(analytics), read("docs/analytics.md")));

  for (const file of tracked("apps", "packages").filter((f) => f.endsWith(".tsx")))
    problems.push(...propsTypeProblems(file, read(file)));

  problems.push(
    ...schemeProblems(
      Object.fromEntries(
        [
          "apps/desktop/src/callback.ts",
          "apps/web/src/shared/origins.ts",
          "apps/desktop/forge.config.js",
        ].map((file) => [file, read(file)]),
      ),
    ),
  );

  const barrel = "packages/client/src/api/index.ts";
  problems.push(...barrelProblems(barrel, read(barrel)));

  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = check();
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(
      `\n${problems.length} known bug pattern(s); each line names the pull request that found it.`,
    );
    process.exit(1);
  }
}

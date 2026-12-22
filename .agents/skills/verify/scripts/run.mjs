#!/usr/bin/env node

// Drive features from the map on a running instance and keep the evidence. See ../SKILL.md.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { chromium, devices, expect } from "@playwright/test";
import { captureCrops } from "./crop.mjs";
import { doctor, git, report } from "./doctor.mjs";
import { geometryNotes } from "./geometry.mjs";
import { handOver, returnPath } from "./hand-over.mjs";
import { measure, settle, watchShifts } from "./measure.mjs";
import { observeErrors } from "./problems.mjs";
import { cleanHead, saveProof } from "./proof.mjs";
import { timedOut } from "./timeouts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const featuresDir = resolve(here, "../features");
const features = readdirSync(featuresDir)
  .filter((f) => f.endsWith(".mjs"))
  .map((f) => f.slice(0, -4));

const HELP = `Usage: node .agents/skills/verify/scripts/run.mjs <feature...> [options]

Features: ${features.join(", ")}

  --url <origin>     Instance to drive (default: http://localhost:5241)
  --entry <link>     A pull request's app preview link, opened first for its cookie
  --sha <commit>     Commit the instance should serve (default: HEAD of this worktree)
  --version <id>     Worker version an app preview should serve, from its app preview job
  --pr <n>           Pull request the evidence belongs to (default: the branch name)
  --out <dir>        Evidence root (default: /mnt/project-files/evidence, else the temp dir)
  --phone            Drive at 393 px with touch instead of 1280 px with a pointer
  --motion           Run with full motion and record a video instead of reducing motion
  --headed           Show the browser
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string", default: "http://localhost:5241" },
    entry: { type: "string" },
    sha: { type: "string" },
    version: { type: "string" },
    pr: { type: "string" },
    out: { type: "string" },
    phone: { type: "boolean", default: false },
    motion: { type: "boolean", default: false },
    headed: { type: "boolean", default: false },
    help: { type: "boolean", short: "h" },
  },
});

const unknown = positionals.filter((f) => !features.includes(f));
if (values.help || positionals.length === 0 || unknown.length > 0) {
  if (unknown.length > 0) process.stderr.write(`Not in the map: ${unknown.join(", ")}\n\n`);
  process.stdout.write(HELP);
  process.exit(values.help ? 0 : 1);
}

const base = values.url.replace(/\/+$/, "");
const sha = values.sha ?? git(["rev-parse", "HEAD"]);
const { hostname } = new URL(base);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
const where = local ? "local" : hostname.split(".")[0];
const owner = values.pr
  ? `pr-${values.pr}`
  : (git(["branch", "--show-current"]) ?? "detached").replaceAll("/", "-");
const root =
  values.out ??
  (existsSync("/mnt/project-files")
    ? "/mnt/project-files/evidence"
    : join(tmpdir(), "lymi-evidence"));
const viewport = values.phone
  ? { ...devices["iPhone 15"], viewport: { width: 393, height: 852 } }
  : { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 };

/** The Chromium this Playwright expects, or the preinstalled one a cloud container carries. */
function executablePath() {
  if (existsSync(chromium.executablePath())) return undefined;
  const fallback = join(process.env.PLAYWRIGHT_BROWSERS_PATH ?? "/opt/pw-browsers", "chromium");
  return existsSync(fallback) ? fallback : undefined;
}

/** A preview link carries its key in the query, so no URL written to the evidence keeps one. */
function redact(text) {
  return String(text).replace(/(https?:\/\/[^\s?#"'`]+)\?[^\s#"'`)]*/g, "$1");
}

const patient = expect.configure({ timeout: 15_000 });

function failure(error) {
  return redact(stripVTControlCharacters(error.message)).split("\n").slice(0, 6).join("\n");
}

function slug(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

async function driveFeature(browser, name) {
  const initialHead = cleanHead();
  const feature = await import(join(featuresDir, `${name}.mjs`));
  const persona = feature.persona ?? "learner";
  const width = `${values.phone ? "-phone" : ""}${values.motion ? "-motion" : ""}`;
  mkdirSync(join(root, owner), { recursive: true });
  const dir = mkdtempSync(join(root, owner, `${name}-${where}${width}-${sha.slice(0, 8)}-`));

  const context = await browser.newContext({
    ...viewport,
    baseURL: base,
    reducedMotion: values.motion ? "no-preference" : "reduce",
    ...(values.motion && { recordVideo: { dir, size: viewport.viewport } }),
  });
  await context.addInitScript(watchShifts);
  // A dev server compiles each route on first visit, so waits allow for a cold start.
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  const problems = [];
  const development =
    local || (values.version && /^preview-lymi-app-pr-\d+\.[^.]+\.workers\.dev$/.test(hostname));
  const { failRequest, expectClientError, observed, finishStep, pending } = observeErrors(
    page,
    { base, feature: name, development },
    (problem) => problems.push(redact(problem)),
  );

  const api = async (path) => {
    const response = await page.request.get(`${base}${path}`);
    if (!response.ok()) throw new Error(`GET ${path} answered HTTP ${response.status()}`);
    return response.json();
  };

  const notes = new Map();
  const look = async (prefix) => {
    await page.evaluate(settle);
    const measured = await page.evaluate(measure);
    const found = geometryNotes(measured).filter((note) => {
      if (notes.has(note.key)) return false;
      notes.set(note.key, note);
      return true;
    });
    for (const note of found) note.step = prefix.slice(0, 2);
    const boxed = found.filter((note) => note.box);
    if (boxed.length === 0) return;
    await captureCrops(page, boxed, measured.viewport, (note, i, png) => {
      note.file = `${prefix}.${note.rule}-${i + 1}.png`;
      writeFileSync(join(dir, note.file), png);
    });
  };

  const steps = [];
  const step = async (action, run) => {
    const n = String(steps.length + 1).padStart(2, "0");
    const prefix = `${n}-${slug(action)}`;
    const record = { action, ok: true, files: [] };
    steps.push(record);
    try {
      record.stored = (await run()) ?? null;
    } catch (error) {
      record.ok = false;
      record.timedOut = timedOut(error);
      record.error = failure(error);
    }
    record.path = returnPath(page.url(), values.entry);
    await look(prefix).catch((error) => problems.push(`geometry: ${failure(error)}`));
    const capture = async (extension, read) => {
      const file = `${prefix}.${extension}`;
      try {
        const data = await read();
        if (!data?.length) throw new Error("empty capture");
        writeFileSync(join(dir, file), data);
        record.files.push(file);
      } catch (error) {
        record.ok = false;
        record.error = [record.error, `${extension}: ${failure(error)}`].filter(Boolean).join("\n");
      }
    };
    await capture("png", () => page.screenshot({ scale: values.phone ? "device" : "css" }));
    await capture("aria.yml", async () => {
      const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog")).last();
      const surface = (await dialog.isVisible()) ? dialog : page.locator("main").first();
      return (await surface.ariaSnapshot({ timeout: 5_000 })).trim();
    });
    await capture("state.json", async () => {
      const state = feature.signedOut
        ? { session: await api("/api/auth/get-session") }
        : { devState: await api("/api/dev/state") };
      if (feature.signedOut) {
        if (state.session !== null) throw new Error("expected a signed-out session");
      } else if (
        !["decks", "cards", "due", "reviews"].every((key) =>
          Number.isInteger(state.devState?.counts?.[key]),
        )
      ) {
        throw new Error("missing learner counts");
      }
      return `${JSON.stringify({ ...state, stored: record.stored }, null, 2)}\n`;
    });
    finishStep();
    if (!record.ok) throw Object.assign(new Error(record.error), { recorded: true });
  };

  let checks = [];
  try {
    // Take the preview cookie without following the link into Today, whose requests the reset below would strand.
    if (values.entry) await page.request.get(values.entry, { maxRedirects: 0 });
    const signIn = `/api/dev/sign-in?as=${persona}&reset=1&returnTo=${encodeURIComponent(feature.start ?? "/today")}`;
    // The reset reseeds the persona, which takes `heavy` about 40 seconds, and the first load after a
    // cold start waits for Vite to bundle the dependencies.
    const landed = await page.goto(`${base}${signIn}`, { timeout: 90_000 });
    // The local Worker can fail the first request after a long reseed, so the start page is asked once more.
    if (landed && landed.status() >= 500) await page.reload({ timeout: 90_000 });
    await page.getByRole("main").first().waitFor({ timeout: 90_000 });
    const cookie = (await context.cookies(base)).map((c) => `${c.name}=${c.value}`).join("; ");
    checks = await doctor({ url: base, sha, version: values.version, persona, cookie });
    if (!report(checks)) throw new Error("the doctor found this instance not worth driving");
    await feature.default({
      page,
      base,
      step,
      api,
      expect: patient,
      failRequest,
      expectClientError,
    });
  } catch (error) {
    if (!error.recorded)
      steps.push({
        action: "set up",
        ok: false,
        timedOut: timedOut(error),
        error: failure(error),
        files: [],
      });
  } finally {
    await Promise.all(pending.splice(0));
    await context.close();
  }
  if (values.motion) {
    try {
      const video = await page.video().path();
      if (!statSync(video).size) throw new Error("empty recording");
      renameSync(video, join(dir, "motion.webm"));
    } catch (error) {
      problems.push(`motion: ${failure(error)}`);
    }
  }

  await Promise.all(pending);
  const ok = problems.length === 0 && steps.length > 0 && steps.every((s) => s.ok);
  const timeout = steps.some((s) => s.timedOut);
  const timeoutNote = steps.some((s) => s.timedOut && s.action === "set up")
    ? "TIMEOUT in set up means the start page never loaded, so no step ran. Check that the server is up and read its log, then rerun this feature alone."
    : "TIMEOUT means Playwright waited out its limit for something that never came, which other sessions loading the machine can cause. Rerun this feature alone; a second TIMEOUT means it is likely missing.";
  const result = ok ? (notes.size > 0 ? "PASS+NOTES" : "PASS") : timeout ? "TIMEOUT" : "FAIL";
  if (ok && initialHead === sha && cleanHead() === sha) {
    saveProof(
      dir,
      sha,
      name,
      result,
      steps.map((step) => step.files[0]),
    );
  } else if (ok) {
    process.stderr.write(
      "No PR proof for a dirty or mismatched checkout. Commit the change and run again.\n",
    );
  }
  const start = feature.start ?? "/today";
  const handed = handOver({
    origin: base,
    persona,
    feature: feature.title ?? name,
    start,
    end: steps.findLast((s) => s.path)?.path ?? start,
    entry: values.entry,
    steps: steps.filter((s) => s.path).map((s) => s.action),
  });
  const lines = [
    `# ${feature.title ?? name}: ${result}`,
    "",
    `${base} as ${persona}, ${values.phone ? "393 px touch" : "1280 px pointer"}, ${new Date().toISOString()}`,
    "",
    ...checks.map((c) => `- Doctor ${c.name}: ${c.ok ? "ok" : "FAIL"}, ${c.detail}`),
    "",
    ...steps.flatMap((s, i) => [
      `${i + 1}. ${s.ok ? "ok" : s.timedOut ? "TIMEOUT" : "FAIL"} ${s.action}${s.files.length ? ` (${s.files.filter(Boolean).join(", ")})` : ""}`,
      ...(s.error
        ? ["", "   ```text", ...s.error.split("\n").map((l) => `   ${l}`), "   ```"]
        : []),
    ]),
    "",
    ...(timeout ? [timeoutNote, ""] : []),
    problems.length ? "Unexpected errors:" : "No unexpected errors.",
    ...problems.map((p) => `- ${p}`),
    ...(observed.length
      ? ["", "Expected request failures:", ...observed.map((p) => `- ${redact(p)}`)]
      : []),
    "",
    notes.size ? "Geometry, to look at and judge:" : "Geometry: nothing to look at.",
    ...[...notes.values()].map(
      (n) =>
        `- ${n.rule}, step ${n.step}: ${n.detail}${n.box ? ` (\`${n.selector}\`, ${n.file})` : ""}`,
    ),
    "",
    ...(existsSync(join(dir, "motion.webm")) ? ["Motion: motion.webm", ""] : []),
    ...handed,
    "",
  ];
  writeFileSync(join(dir, "verdict.md"), lines.join("\n"));
  process.stdout.write(`${result} ${name}  ${dir}\n${handed.join("\n")}\n`);
  return ok;
}

const browser = await chromium.launch({
  headless: !values.headed,
  executablePath: executablePath(),
});
let passed = true;
try {
  for (const name of positionals) passed = (await driveFeature(browser, name)) && passed;
} finally {
  await browser.close();
}
process.exitCode = passed ? 0 : 1;

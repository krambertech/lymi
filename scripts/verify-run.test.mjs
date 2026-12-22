import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { observeErrors } from "../.agents/skills/verify/scripts/problems.mjs";

test("a missing reminder key in production is an outage", async () => {
  const page = new EventEmitter();
  const problems = [];
  const base = "https://my.lymi.app";
  const { pending } = observeErrors(
    page,
    { base, feature: "review", development: false },
    (error) => problems.push(error),
  );
  page.emit("response", {
    url: () => base + "/api/push/config",
    request: () => ({ method: () => "GET" }),
    status: () => 503,
    statusText: () => "Service Unavailable",
    json: async () => ({ error: "Reminders are not configured yet" }),
  });
  await Promise.all(pending);
  assert.deepEqual(problems, ["HTTP 503 https://my.lymi.app/api/push/config"]);
});

test("an unused offline expectation expires at the end of its step", async () => {
  const page = new EventEmitter();
  const problems = [];
  const base = "http://localhost";
  const url = base + "/api/review/grade";
  const { failRequest, finishStep } = observeErrors(
    page,
    { base, feature: "offline-grades", development: true },
    (error) => problems.push(error),
  );
  await failRequest(
    { request: () => ({ url: () => url }), abort: async () => {} },
    "internetdisconnected",
  );
  finishStep();
  page.emit("console", {
    type: () => "error",
    location: () => ({ url }),
    text: () => "Failed to load resource: net::ERR_INTERNET_DISCONNECTED",
  });
  assert.equal(problems.length, 1);
});

test("the verification CLI only passes a complete, clean run", async (t) => {
  const root = resolve(mkdtempSync("node_modules/verify-"));
  const cwd = join(root, "checkout");
  mkdirSync(cwd);
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-b", "main");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.org",
    "commit",
    "--no-gpg-sign",
    "--allow-empty",
    "-m",
    "base",
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(".agents/skills/verify/scripts", join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "features"));
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/health") {
      return res.end(
        JSON.stringify({ ok: true, name: "lymi-product", version: { id: "fixture" } }),
      );
    }
    if (req.url === "/api/dev/state") {
      if (req.headers.cookie?.includes("broken=1")) res.writeHead(503);
      return res.end(
        JSON.stringify({
          persona: { id: "learner" },
          counts: { decks: 1, cards: 9, due: 9, reviews: 0 },
        }),
      );
    }
    if (req.url.startsWith("/api/dev/sign-in")) {
      res.setHeader("Set-Cookie", "signed=1; Path=/");
      res.setHeader("Content-Type", "text/html");
      return res.end("<main>Review</main>");
    }
    if (req.url === "/api/push/config") {
      res.writeHead(503);
      const outage = req.headers.cookie?.includes("outage=1");
      return res.end(
        JSON.stringify({ error: outage ? "Down" : "Reminders are not configured yet" }),
      );
    }
    if (req.url === "/api/audio/x/example?v=1") {
      res.writeHead(503);
      return res.end(JSON.stringify({ error: "Example audio is not configured" }));
    }
    if (req.url === "/api/me") res.writeHead(401);
    if (req.url.startsWith("/broken")) res.writeHead(503);
    res.end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const run = async (recipes, code) => {
    for (const [name, action] of Object.entries(recipes)) {
      writeFileSync(
        join(root, "features", `${name}.mjs`),
        `export default async ({ page, step, failRequest, expectClientError }) => step("Check", async () => { ${action} });`,
      );
    }
    const result = await promisify(execFile)(
      process.execPath,
      [
        join(root, "scripts/run.mjs"),
        ...Object.keys(recipes),
        "--url",
        url,
        "--version",
        "fixture",
        "--pr",
        "1",
        "--out",
        root,
      ],
      { cwd },
    ).catch((error) => error);
    assert.equal(result.code ?? 0, code, result.stderr + result.stdout);
    return result.stdout;
  };
  const injected = `
    await page.route("**/broken", route => failRequest(route, { status: 503, body: "offline" }), { times: 1 });
    await page.evaluate(() => fetch("/broken"));
  `;
  const modal = `await page.setContent('<main inert>Background</main><dialog open>Choose a deck</dialog>')`;
  const offline = `
    await page.route("**/offline", route => failRequest(route, "internetdisconnected"));
    await page.evaluate(() => fetch("/offline").catch(() => null));
  `;
  const signedOut = `
    expectClientError("GET", "/api/me", 401);
    await page.evaluate(() => fetch("/api/me"));
  `;
  const unconfigured = 'await page.evaluate(() => fetch("/api/push/config").then(r => r.json()))';
  const audio = 'await page.evaluate(() => fetch("/api/audio/x/example?v=1").then(r => r.json()))';
  const clean = await run(
    {
      sample: "",
      simulated: injected,
      modal,
      offline,
      signedOut,
      unconfigured,
      "example-audio": audio,
    },
    0,
  );
  const dialogDir = clean.match(/^PASS modal  (.+)$/m)[1];
  assert.match(readFileSync(join(dialogDir, "01-check.aria.yml"), "utf8"), /Choose a deck/);
  assert.match(clean, /^PASS simulated /m);
  assert.match(clean, /^PASS sample /m);
  const sample = clean.match(/^PASS sample  (.+)$/m)[1];
  assert.deepEqual(JSON.parse(readFileSync(join(sample, "manifest.json"), "utf8")), {
    head: git("rev-parse", "HEAD"),
    feature: "sample",
    verdict: "PASS",
    screenshots: { "01-check.png": git("hash-object", join(sample, "01-check.png")) },
  });
  const output = await run(
    {
      unrelated: audio,
      unsupported: offline.replace("internetdisconnected", "timedout"),
      outage: 'await page.evaluate(() => document.cookie = "outage=1; path=/");' + unconfigured,
      mixed: injected + 'await page.evaluate(() => fetch("/broken"))',
      sample: 'page.screenshot = async () => { throw Error("capture lost") }',
      aria: 'await page.evaluate(() => document.querySelector("main").hidden = true)',
      state: 'await page.evaluate(() => document.cookie = "broken=1; path=/")',
      exception:
        'await Promise.all([page.waitForEvent("pageerror"), page.evaluate(() => setTimeout(() => { throw Error("crash") }, 0))])',
      console: 'await page.evaluate(() => console.error("unexpected"))',
      server: 'await page.evaluate(() => fetch("/broken?key=private"))',
    },
    1,
  );
  for (const name of [
    "sample",
    "aria",
    "state",
    "exception",
    "console",
    "server",
    "mixed",
    "outage",
    "unrelated",
    "unsupported",
  ]) {
    assert.match(output, new RegExp(`^FAIL ${name} `, "m"));
    const dir = output.match(new RegExp(`^FAIL ${name}  (.+)$`, "m"))[1];
    const verdict = readFileSync(join(dir, "verdict.md"), "utf8");
    assert.match(verdict, /^# .+: FAIL/);
    assert.ok(!readdirSync(dir).includes("manifest.json"));
    assert.doesNotMatch(verdict, /private/);
    if (name === "unsupported") assert.match(verdict, /Unsupported simulated failure: timedout/);
    if (name === "unrelated") assert.match(verdict, /HTTP 503 .*audio\/x\/example/);
    if (name === "outage") assert.match(verdict, /HTTP 503 .*push\/config/);
    if (name === "mixed") assert.match(verdict, /Unexpected errors:[^]*HTTP 503/);
    if (name === "exception") assert.match(verdict, /page error: crash/);
    if (name === "aria") assert.match(verdict, /aria.yml: empty capture/);
    if (name === "state") assert.match(verdict, /state.json: GET .* HTTP 503/);
    if (name === "sample") {
      assert.match(verdict, /capture lost/);
      assert.doesNotMatch(verdict, /01-check.png/);
      assert.ok(!readdirSync(dir).includes("01-check.png"));
      assert.ok(readdirSync(dir).includes("01-check.state.json"));
    }
  }
  writeFileSync(join(cwd, "uncommitted"), "pending change");
  const dirty = await run({ dirty: "" }, 0);
  assert.ok(!readdirSync(dirty.match(/^PASS dirty  (.+)$/m)[1]).includes("manifest.json"));
});

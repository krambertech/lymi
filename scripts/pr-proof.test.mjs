import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const screen = "apps/web/src/client/review.tsx";
const title = "fix(web): keep the next card in view";
const body = (image) => `## Summary
Keep the next card in view.
## Screenshots
![After](${image})
Try it: open Review and grade Good.
## Verification
Review: one round, approved.`;

test("the PR gate checks the screenshot and the patch, including after a merge from main", (t) => {
  const root = mkdtempSync(join(tmpdir(), "pr-proof-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "work");
  const remote = join(root, "github.com/krambertech/lymi.git");
  mkdirSync(cwd);
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-b", "main");
  git("config", "user.email", "fixture@example.org");
  git("config", "user.name", "Fixture");
  git("config", "commit.gpgSign", "false");
  git("init", "--bare", remote);
  git("remote", "add", "origin", remote);
  git("commit", "--allow-empty", "-m", "base");
  git("push", "origin", "main");
  git("switch", "-c", "topic");
  const commit = (file, contents) => {
    writeFileSync(join(cwd, file), contents);
    git("add", file);
    git("commit", "-m", "edit " + file);
  };
  mkdirSync(join(cwd, "apps/web/src/client"), { recursive: true });
  commit(screen, "first");
  const cli = (script, args, options = {}) =>
    spawnSync(process.execPath, [join(import.meta.dirname, script), ...args], {
      cwd,
      encoding: "utf8",
      ...options,
    });
  const pr = join(root, "pr.md");
  const check = (status) => {
    const local = cli("check-pr-body.mjs", [pr, title]);
    const ci = cli("check-pr-body.mjs", [], {
      input: screen + "\0",
      env: {
        ...process.env,
        PR_BODY: readFileSync(pr, "utf8"),
        PR_TITLE: title,
        BASE_SHA: git("rev-parse", "origin/main"),
        HEAD_SHA: git("rev-parse", "HEAD"),
      },
    });
    for (const result of [local, ci]) {
      assert.equal(result.status, status, result.stderr + result.stdout);
      if (status) assert.match(result.stderr, /proof/i);
    }
  };
  writeFileSync(pr, body("https://example.invalid/old-commit.png"));
  check(1);
  const name = "01-review.png";
  const png = join(root, name);
  const capture = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  );
  writeFileSync(png, capture);
  writeFileSync(join(root, "verdict.md"), "# Review: PASS");
  const proof = {
    head: git("rev-parse", "HEAD"),
    feature: "review",
    verdict: "PASS",
    screenshots: { [name]: git("hash-object", png) },
  };
  writeFileSync(join(root, "manifest.json"), JSON.stringify(proof));
  const upload = () => {
    writeFileSync(pr, body("./" + name));
    return cli("pr-media.mjs", ["--body", pr, png]);
  };
  const crop = "01-review.height-1.png";
  writeFileSync(join(root, crop), capture);
  writeFileSync(pr, body("./" + crop));
  const extra = cli("pr-media.mjs", ["--body", pr, join(root, crop)]);
  assert.equal(extra.status, 0, extra.stderr);
  check(1);
  writeFileSync(png, "replaced");
  assert.match(upload().stderr, /does not match/);
  writeFileSync(png, capture);
  const result = upload();
  assert.equal(result.status, 0, result.stderr);
  check(0);
  const long = cli("check-pr-body.mjs", [
    pr,
    `${title} after the learner grades it with the keyboard`,
  ]);
  assert.equal(long.status, 1);
  assert.match(long.stderr, /the title is 82 characters; the maximum is 72/);
  const published = readFileSync(pr, "utf8");
  writeFileSync(pr, published.replace("01-review.png", "nonexistent.png"));
  check(1);
  rmSync(join(root, "manifest.json"));
  writeFileSync(png, "different bytes at the same path");
  assert.equal(upload().status, 0);
  check(1);
  writeFileSync(png, capture);
  writeFileSync(join(root, "manifest.json"), JSON.stringify(proof));
  writeFileSync(pr, published);
  git("switch", "main");
  commit("other", "unrelated");
  git("push", "origin", "main");
  git("switch", "topic");
  git("merge", "--no-edit", "main");
  check(0);
  commit(screen, "second");
  check(1);
  assert.equal(upload().status, 0);
  check(1);
});

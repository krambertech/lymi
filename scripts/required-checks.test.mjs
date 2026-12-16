import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ruleset from "../.github/main-required-checks.json" with { type: "json" };

const { parse } = createRequire(new URL("../apps/site/package.json", import.meta.url))("yaml");
const directory = new URL("../.github/workflows/", import.meta.url);
const workflows = readdirSync(directory)
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => parse(readFileSync(new URL(file, directory), "utf8")));

const checks = ruleset.rules[0].parameters.required_status_checks;

test("main requires both checks from GitHub Actions without exemptions", () => {
  assert.equal(ruleset.enforcement, "active");
  assert.deepEqual(ruleset.bypass_actors, []);
  assert.deepEqual(ruleset.conditions.ref_name, { include: ["refs/heads/main"], exclude: [] });
  assert.deepEqual(
    checks.toSorted((a, b) => a.context.localeCompare(b.context)),
    [
      { context: "CI aggregate", integration_id: 15368 },
      { context: "description", integration_id: 15368 },
    ],
  );
});

for (const { context } of checks) {
  test(`GitHub receives one ${context} result on every pull request`, () => {
    const producers = workflows.flatMap((workflow) =>
      Object.entries(workflow.jobs)
        .filter(([id, job]) => (job.name ?? id) === context)
        .map(([, job]) => ({ job, trigger: workflow.on.pull_request })),
    );
    assert.equal(producers.length, 1, `Expected a unique GitHub Actions job named ${context}`);
    const [{ job, trigger }] = producers;
    assert.notEqual(trigger, undefined);
    assert.equal(job["continue-on-error"] ?? false, false);
    const { types = ["opened", "synchronize", "reopened"], ...filters } = trigger ?? {};
    assert.deepEqual(filters, {}, "A filter can leave the required check pending");
    for (const event of ["opened", "synchronize", "reopened"]) assert.ok(types.includes(event));
    if (context === "description") assert.ok(types.includes("edited"));
    if (job.if !== undefined || job.needs) {
      assert.match(
        job.if ?? "",
        /^(?:\$\{\{\s*)?always\(\)(?:\s*\}\})?$/,
        "Skipped jobs count as passing",
      );
    }
  });
}

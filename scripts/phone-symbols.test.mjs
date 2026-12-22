import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const repo = join(import.meta.dirname, "..");
const FAKE_SWIFTDRAW = `#!${process.execPath}
const { writeFileSync } = require("node:fs");
const at = process.argv.indexOf("--output");
if (at > 0) writeFileSync(process.argv[at + 1], "redrawn");
`;

function phone(t, icons) {
  const root = mkdtempSync(join(tmpdir(), "phone-symbols-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of ["apps/mobile/scripts/symbols.mjs", "packages/design/src/lantern.ts"]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    copyFileSync(join(repo, file), join(root, file));
  }
  const mobile = join(root, "apps/mobile");
  mkdirSync(join(mobile, "node_modules"));
  symlinkSync(
    join(repo, "apps/mobile/node_modules/lucide-react-native"),
    join(mobile, "node_modules/lucide-react-native"),
  );
  mkdirSync(join(mobile, "src/ui"), { recursive: true });
  const useIcons = (entries) =>
    writeFileSync(
      join(mobile, "src/ui/icons.tsx"),
      `import {\n  ${Object.values(entries).join(",\n  ")},\n} from "lucide-react-native";\nconst ICONS = {\n${Object.entries(
        entries,
      )
        .map(([name, component]) => `  ${name}: ${component},\n`)
        .join("")}}\n`,
    );
  useIcons(icons);
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "swiftdraw"), FAKE_SWIFTDRAW);
  chmodSync(join(bin, "swiftdraw"), 0o755);
  const symbol = (name) => join(mobile, `assets/symbols/lymi.${name}.symbolset/lymi.${name}.svg`);
  return {
    useIcons,
    exists: (name) => existsSync(symbol(name)),
    read: (name) => readFileSync(symbol(name), "utf8"),
    commit: (name) => writeFileSync(symbol(name), "committed"),
    run: (args = [], path = bin) =>
      spawnSync(process.execPath, [join(mobile, "scripts/symbols.mjs"), ...args], {
        encoding: "utf8",
        env: { PATH: path },
      }),
  };
}

test("a new icon draws only its own symbol, and --all redraws the rest", (t) => {
  const app = phone(t, { plus: "Plus", close: "X" });
  assert.equal(app.run().status, 0);
  app.commit("plus");
  app.commit("controlAdd");

  app.useIcons({ plus: "Plus", minus: "Minus" });
  assert.equal(app.run(["--check"]).status, 1);
  const added = app.run();
  assert.equal(added.status, 0, added.stderr);
  assert.equal(app.read("plus"), "committed");
  assert.equal(app.read("controlAdd"), "committed");
  assert.equal(app.read("minus"), "redrawn");
  assert.equal(app.exists("close"), false);
  assert.equal(app.run(["--check"]).status, 0);

  assert.equal(app.run(["--all"]).status, 0);
  assert.equal(app.read("plus"), "redrawn");
});

test("a missing SwiftDraw leaves every symbol in place and says what to install", (t) => {
  const app = phone(t, { plus: "Plus" });
  assert.equal(app.run().status, 0);
  app.useIcons({ plus: "Plus", minus: "Minus" });
  const missing = app.run([], "/nonexistent");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /brew install swiftdraw/);
  assert.equal(app.read("plus"), "redrawn");
});

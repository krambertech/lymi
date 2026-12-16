import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function git(...args) {
  return execFileSync("git", args, { stdio: ["ignore", "pipe", "pipe"] });
}

export function cleanHead() {
  if (git("status", "--porcelain").length) return null;
  return git("rev-parse", "HEAD").toString().trim();
}

export function saveProof(dir, head, feature, verdict, files) {
  const screenshots = Object.fromEntries(
    files.map((file) => [
      file,
      git("hash-object", "--no-filters", join(dir, file)).toString().trim(),
    ]),
  );
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({ head, feature, verdict, screenshots }, null, 2) + "\n",
  );
}

const SHA = /^[a-f0-9]{40}$/;
function valid({ head, feature, verdict, blob }) {
  return (
    typeof head === "string" &&
    SHA.test(head) &&
    typeof blob === "string" &&
    SHA.test(blob) &&
    typeof feature === "string" &&
    /^[a-z0-9-]+$/.test(feature) &&
    ["PASS", "PASS+NOTES"].includes(verdict)
  );
}

export function screenshotProof(manifest, name, file) {
  const { head, feature, verdict, screenshots } = JSON.parse(readFileSync(manifest, "utf8"));
  if (!Object.hasOwn(screenshots, name)) return null;
  const proof = { head, feature, verdict, blob: screenshots[name] };
  if (!valid(proof) || git("hash-object", "--no-filters", file).toString().trim() !== proof.blob)
    throw new Error(`${name} does not match the successful verification run. Capture it again.`);
  return proof;
}

function samePatch(recorded, base, head) {
  if (recorded === head) return true;
  git("merge-base", "--is-ancestor", recorded, head);
  const changes = (commit) =>
    git("diff", "--raw", "--no-abbrev", "--no-renames", "-z", `${base}...${commit}`);
  return changes(recorded).equals(changes(head));
}

export function verifiedImage(url, base, head) {
  const match =
    /^https:\/\/github\.com\/krambertech\/lymi\/blob\/([a-f0-9]{40})\/(.+\.png)\?raw=true$/.exec(
      url,
    );
  if (!match || !base || !SHA.test(head)) return false;
  try {
    const [, commit, encoded] = match;
    const path = decodeURIComponent(encoded);
    const ref = `${commit}:${path}`;
    git("merge-base", "--is-ancestor", commit, "refs/remotes/origin/pr-media");
    const proof = JSON.parse(git("cat-file", "blob", ref + ".proof.json").toString());
    return (
      valid(proof) &&
      git("rev-parse", "--verify", ref).toString().trim() === proof.blob &&
      samePatch(proof.head, base, head)
    );
  } catch {
    return false;
  }
}

// Shared by Vite, MSBuild, packaging and GitHub Actions.
const { execFileSync } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");

function githubChannel() {
  const { GITHUB_REF_TYPE: type, GITHUB_REF_NAME: ref } = process.env;
  if (type !== "tag") return ref;
  if (/^v\d+\.\d+\.\d+-beta\.[1-9]\d*$/.test(ref)) return "Dev";
  if (/^v\d+\.\d+\.\d+$/.test(ref)) return "master";
  throw new Error("Expected a NextTodo release tag.");
}

function releaseVersion(root, branch, commit) {
  const git = (...args) => execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const revision = commit || "HEAD";
  const content = commit
    ? git("show", commit + ":version.json")
    : readFileSync(join(root, "version.json"), "utf8");
  const readVersion = text => JSON.parse(text.replace(/^\uFEFF/, "")).version;
  const version = readVersion(content);
  if (typeof version !== "string" || !/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(version)
      || version.split(".").some(part => Number(part) > 65534)) {
    throw new Error("version.json must contain a major.minor.patch version (0-65534 per part).");
  }

  // Actions checks out the exact push SHA, so HEAD can be detached.
  if (!branch && process.env.GITHUB_ACTIONS === "true") {
    branch = githubChannel();
  }
  if (!branch && existsSync(join(root, ".git"))) branch = git("branch", "--show-current");
  if (branch !== "Dev") return version;
  if (git("rev-parse", "--is-shallow-repository") === "true") {
    throw new Error("Dev builds need the full Git history to determine the Beta number.");
  }
  // Count first-parent commits starting with the version bump. An unpublished
  // version change previews the first Beta until the file is committed.
  const changes = git("log", "--first-parent", "--format=%H", revision, "--", "version.json").split("\n");
  let start = changes[0];
  // Formatting-only edits must not reuse an earlier Beta tag.
  for (const previous of changes.slice(1)) {
    if (readVersion(git("show", previous + ":version.json")) !== version) break;
    start = previous;
  }
  let number = 1;
  if (start && (commit || readVersion(git("show", "HEAD:version.json")) === version)) {
    number += Number(git("rev-list", "--first-parent", "--count", start + ".." + revision));
  }
  return version + "-beta." + number;
}

if (require.main === module) {
  const [, , repo, branch, commit] = process.argv;
  console.log(releaseVersion(repo || resolve(__dirname, ".."), branch, commit));
}

module.exports = { githubChannel, releaseVersion };

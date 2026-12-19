// Emit a version only for a release-producing push.
const { execFileSync } = require("node:child_process");
const { appendFileSync } = require("node:fs");
const { releaseVersion } = require("./version.cjs");

const { GITHUB_REF_NAME: channel, GITHUB_SHA: commit, BEFORE: before, GITHUB_OUTPUT } = process.env;
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
if (!["master", "Dev"].includes(channel) || !/^[0-9a-f]{40}$/.test(before)
    || git("rev-parse", "HEAD") !== commit) {
  throw new Error("Expected a checkout of the pushed master or Dev commit.");
}

const version = releaseVersion(process.cwd(), channel, commit);
if (channel === "master" && before !== "0".repeat(40)
    && git("ls-tree", "--name-only", before, "--", "version.json")
    && releaseVersion(process.cwd(), channel, before) === version) {
  console.log("The master version is unchanged. Skipping release.");
} else {
  console.log("Building NextTodo v" + version);
  appendFileSync(GITHUB_OUTPUT, "version=" + version + "\n");
}

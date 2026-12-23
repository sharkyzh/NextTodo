// Validate the mirrored lightweight tag against the checked-out commit and channel.
const { execFileSync } = require("node:child_process");
const { appendFileSync } = require("node:fs");
const { githubChannel, releaseVersion } = require("./version.cjs");

const { GITHUB_REF_TYPE, GITHUB_REF_NAME: tag, GITHUB_SHA: commit, GITHUB_OUTPUT } = process.env;
const channel = githubChannel();
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
if (GITHUB_REF_TYPE !== "tag" || git("rev-parse", "HEAD") !== commit
    || git("rev-parse", "refs/tags/" + tag) !== commit) {
  throw new Error("Expected a checkout of the pushed release tag.");
}
git("merge-base", "--is-ancestor", commit, "refs/remotes/origin/" + channel);
const version = releaseVersion(process.cwd(), channel, commit);
if (tag !== "v" + version) {
  throw new Error("Release tag does not match the version of the tagged commit.");
}
console.log("Building NextTodo " + tag + " (" + channel + ")");
appendFileSync(GITHUB_OUTPUT, "version=" + version + "\nchannel=" + channel + "\n");

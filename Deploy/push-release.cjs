// Publish only the current branch tip and its release tag, in one Gitea transaction.
const { execFileSync } = require("node:child_process");
const { resolve } = require("node:path");
const { releaseVersion } = require("./version.cjs");

const root = resolve(__dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

function pushRelease() {
  const channel = git("branch", "--show-current");
  if (!["Dev", "master"].includes(channel)) {
    throw new Error("请在 Dev 或 master 分支执行发布推送。");
  }
  const head = git("rev-parse", "HEAD");
  const branch = "refs/heads/" + channel;
  const version = releaseVersion(root, channel, head);
  const tag = "v" + version;
  const ref = "refs/tags/" + tag;
  const remote = new Map(git("ls-remote", "--refs", "origin", branch, ref)
    .split("\n").filter(Boolean).map(line => line.split("\t").reverse()));
  const before = remote.get(branch);
  if (before === head) {
    console.log("远程分支已是当前提交，无需推送。");
    return;
  }
  if (before) git("merge-base", "--is-ancestor", before, head);
  const release = channel === "Dev" || !before
    || !git("ls-tree", "--name-only", before, "--", "version.json")
    || releaseVersion(root, channel, before) !== version;
  const refs = [head + ":" + branch];
  let localTag;
  if (release) {
    localTag = git("for-each-ref", "--format=%(objectname)", ref);
    if ((localTag && localTag !== head) || (remote.has(ref) && remote.get(ref) !== head)) {
      throw new Error(tag + " 已指向其他对象，取消本次推送。");
    }
    refs.push(head + ":" + ref);
  }

  git("push", "--atomic", "--no-follow-tags", "origin", ...refs);
  // Leave no local release tag behind if the server rejects the push.
  if (release && !localTag) git("tag", "--no-sign", tag, head);
  console.log(release ? "已推送 " + channel + " 和 " + tag : "基础版本未变，仅推送 master。");
}

try {
  pushRelease();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

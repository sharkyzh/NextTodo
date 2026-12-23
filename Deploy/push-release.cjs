// Publish only the current branch tip and its release tag, in one Gitea transaction.
const { execFileSync } = require("node:child_process");
const { resolve } = require("node:path");
const { releaseVersion } = require("./version.cjs");

const root = resolve(__dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

function needsTag(channel, version, before) {
  return channel === "Dev" || !before
    || !git("ls-tree", "--name-only", before, "--", "version.json")
    || releaseVersion(root, channel, before) !== version;
}

function checkLocalTag(tag, head) {
  const local = git("for-each-ref", "--format=%(objectname)", "refs/tags/" + tag);
  if (local && local !== head) throw new Error(tag + " 已指向其他对象，取消本次推送。");
  return local;
}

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
  const synced = before === head;
  if (before && !synced) git("merge-base", "--is-ancestor", before, head);
  // A synced stable tip is eligible for repair only if it changed the version itself.
  const base = synced && channel === "master"
    ? git("rev-list", "--parents", "-1", head).split(" ")[1] : before;
  const release = needsTag(channel, version, base);
  const refs = synced ? [] : [head + ":" + branch];
  let localTag;
  if (release) {
    localTag = checkLocalTag(tag, head);
    if (remote.has(ref) && remote.get(ref) !== head) {
      throw new Error(tag + " 已指向其他对象，取消本次推送。");
    }
    if (!remote.has(ref)) refs.push(head + ":" + ref);
  }

  if (refs.length) git("push", "--atomic", "--no-follow-tags", "origin", ...refs);
  // Leave no local release tag behind if the server rejects the push.
  if (release && !localTag) git("tag", "--no-sign", tag, head);
  console.log(!refs.length ? "远程分支和发布状态已同步。"
    : release ? "已同步 " + channel + " 和 " + tag : "基础版本未变，仅推送 master。");
}

if (require.main === module) {
  try {
    pushRelease();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { needsTag, checkLocalTag };

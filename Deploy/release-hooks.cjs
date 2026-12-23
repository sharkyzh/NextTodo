// Hooks never push. A branch-specific refspec lets Git send the tip and just its tag.
const { execFileSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { releaseVersion } = require("./version.cjs");
const { needsTag, checkLocalTag } = require("./push-release.cjs");

const root = resolve(__dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const channels = ["Dev", "master"];

function prepare() {
  const channel = git("branch", "--show-current");
  if (!channels.includes(channel)) return;
  const head = git("rev-parse", "HEAD");
  const version = releaseVersion(root, channel, head);
  const before = git("for-each-ref", "--format=%(objectname)", "refs/remotes/origin/" + channel);
  const config = resolve(git("rev-parse", "--path-format=absolute", "--git-common-dir"),
    "nexttodo-" + channel + ".inc");
  let push = '[remote "origin"]\n  push = refs/heads/' + channel + "\n";
  if (needsTag(channel, version, before)) {
    const tag = "v" + version;
    const local = checkLocalTag(tag, head);
    if (channel === "Dev") {
      if (!local) git("tag", "--no-sign", tag, head);
      push += "  push = refs/tags/" + tag + "\n";
    } else {
      // Multiple unpublished commits can share one stable version. Tag only the pushed tip.
      push += "  push = refs/heads/master:refs/tags/" + tag + "\n";
    }
    console.log("NextTodo: " + tag);
  }
  writeFileSync(config, push);
}

function verifyPush() {
  if (process.argv[3] !== "origin") return;
  const updates = new Map();
  for (const line of readFileSync(0, "utf8").trim().split("\n")) {
    const [, head, ref, before] = line.split(" ");
    if (ref && !/^0+$/.test(head)) updates.set(ref, { head, before });
  }
  for (const channel of channels) {
    const branch = "refs/heads/" + channel;
    const update = updates.get(branch);
    const tags = [...updates].filter(([ref]) => /^refs\/tags\/v\d+\.\d+\.\d+(-beta\.\d+)?$/.test(ref)
      && ref.includes("-beta.") === (channel === "Dev"));
    if (!update && !tags.length) continue;
    // Git omits up-to-date refs. A rejected tag can still appear with its old target.
    const head = update?.head || git("ls-remote", "--refs", "origin", branch).split("\t")[0];
    if (!head) throw new Error("远程分支不存在，无法单独发布标签。");
    const version = releaseVersion(root, channel, head);
    const ref = "refs/tags/v" + version;
    const required = !update || needsTag(channel, version, /^0+$/.test(update.before) ? "" : update.before);
    if (tags.some(([name, tag]) => !required || name !== ref || tag.head !== head
          || (!/^0+$/.test(tag.before) && tag.before !== head))
        || (required && !tags.length && git("ls-remote", "--refs", "origin", ref).split("\t")[0] !== head)) {
      throw new Error("推送与发布标签不匹配。请在 " + channel + " 分支执行 node Deploy/push-release.cjs");
    }
  }
}

try {
  if (process.argv[2] === "prepare") prepare();
  if (process.argv[2] === "verify") verifyPush();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

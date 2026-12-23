const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { buildChangelog, releaseNotes } = require("./changelog.cjs");
const { releaseVersion } = require("./version.cjs");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "nexttodo-log-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(root, "no-global"), GIT_CONFIG_NOSYSTEM: "1",
    GITHUB_ACTIONS: "false", NEXTTODO_RELEASE_TAGS: "" };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[key];
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: root, env, encoding: "utf8", stdio: "pipe" }).trim();
  const git = (...args) => run("git", ...args);
  git("init", "-b", "Dev", "--template=");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  const commit = (message, version) => {
    if (version) {
      writeFileSync(join(root, "version.json"), JSON.stringify({ version }, null, 2) + "\n");
      git("add", "version.json");
    }
    git("commit", "--allow-empty", "-m", message);
  };
  return { root, run, git, commit, env };
}

function releaseFixture(t) {
  const repo = fixture(t);
  const { root, env, git, run } = repo;
  env.GIT_ALLOW_PROTOCOL = "file";
  mkdirSync(join(root, "Deploy"));
  for (const name of ["version.cjs", "changelog.cjs", "push-release.cjs", "release-plan.cjs",
    "release-hooks.cjs", "install-changelog-hook.cjs"]) {
    copyFileSync(join(__dirname, name), join(root, "Deploy", name));
  }
  git("init", "--bare", "--template=", "gitea.git");
  git("remote", "add", "origin", join(root, "gitea.git"));
  const remote = (...args) => git("--git-dir=gitea.git", ...args);
  const push = () => run(process.execPath, "Deploy/push-release.cjs");
  const install = () => run(process.execPath, "Deploy/install-changelog-hook.cjs");
  return { ...repo, remote, push, install };
}

test("a branch already pushed without its Beta can be repaired without moving conflicting tags", t => {
  const { git, commit, remote, push, install } = releaseFixture(t);
  commit("feat: First", "1.2.3");
  git("push", "origin", "Dev");
  install();
  push();
  push();
  assert.equal(remote("tag"), "v1.2.3-beta.1");
  assert.equal(git("rev-parse", "v1.2.3-beta.1"), git("rev-parse", "HEAD"));
  commit("fix: Second");
  remote("tag", "v1.2.3-beta.2", "Dev");
  assert.throws(push, /v1\.2\.3-beta\.2/);
  assert.throws(() => git("push"), /push-release/);
  assert.equal(remote("rev-parse", "Dev"), git("rev-parse", "HEAD~1"));
  assert.equal(remote("rev-parse", "v1.2.3-beta.2"), git("rev-parse", "HEAD~1"));
});

test("repair of a synced stable branch requires a version change at its tip", t => {
  const { git, commit, remote, push, install } = releaseFixture(t);
  git("switch", "-c", "master");
  commit("feat: Initial", "1.0.0");
  commit("feat: Bump", "1.1.0");
  git("push", "origin", "master");
  install();
  push();
  assert.equal(remote("rev-parse", "v1.1.0"), git("rev-parse", "HEAD"));
  commit("docs: Same version");
  git("push");
  push();
  assert.equal(remote("rev-parse", "v1.1.0"), git("rev-parse", "HEAD~1"));
});

test("installed hooks upgrade the original hook and plain push sends only the latest Beta", t => {
  const { root, git, commit, remote, install, push } = releaseFixture(t);
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  writeFileSync(join(root, ".git", "hooks", "post-commit"),
    "#!/bin/sh\nif test -f Deploy/changelog.cjs; then\n  node Deploy/changelog.cjs\nfi\n", { mode: 0o755 });
  install();
  commit("feat: First", "1.2.3");
  assert.equal(git("rev-parse", "v1.2.3-beta.1"), git("rev-parse", "HEAD"));
  git("tag", "private");
  commit("fix: Second");
  install();
  assert.equal(remote("tag"), "");
  assert.throws(() => git("push", "origin", "Dev"), /push-release/);
  git("push", "--dry-run");
  assert.equal(remote("for-each-ref"), "");
  git("push");
  assert.equal(remote("tag"), "v1.2.3-beta.2");
  assert.equal(remote("rev-parse", "v1.2.3-beta.2"), git("rev-parse", "HEAD"));
  assert.equal(remote("rev-parse", "Dev"), git("rev-parse", "HEAD"));
  git("switch", "-c", "feature");
  commit("feat: Private");
  git("push", "origin", "feature");
  assert.equal(git("tag", "--points-at", "HEAD"), "");
  git("switch", "Dev");
  git("merge", "--ff-only", "feature");
  git("push");
  assert.equal(remote("rev-parse", "v1.2.3-beta.3"), git("rev-parse", "HEAD"));
  commit("fix: Fourth");
  push();
  assert.equal(remote("rev-parse", "v1.2.3-beta.4"), git("rev-parse", "HEAD"));
});

test("plain master push releases a changed version only and never carries a pending Dev tag", t => {
  const { git, commit, remote, install, push } = releaseFixture(t);
  git("switch", "-c", "master");
  commit("feat: Stable", "1.0.0");
  git("push", "-u", "origin", "master");
  install();
  git("switch", "-c", "Dev");
  commit("feat: Beta");
  git("switch", "master");
  commit("docs: Stable docs");
  git("push");
  push();
  assert.equal(remote("tag"), "");
  commit("feat: New stable", "1.1.0");
  commit("fix: Last change before release");
  git("push");
  assert.equal(remote("tag"), "v1.1.0");
  assert.equal(remote("rev-parse", "v1.1.0"), git("rev-parse", "HEAD"));
  commit("docs: Stable docs again");
  git("push");
  assert.equal(remote("tag"), "v1.1.0");
  assert.equal(remote("rev-parse", "master"), git("rev-parse", "HEAD"));
});

test("pre-push blocks an older pending tag after the branch moves without a commit hook", t => {
  const { git, install, commit, remote } = releaseFixture(t);
  install();
  commit("feat: First", "1.2.3");
  git("switch", "-c", "feature");
  commit("feat: Second");
  git("branch", "-f", "Dev", "HEAD");
  git("switch", "Dev");
  assert.throws(() => git("push"), /push-release/);
  assert.equal(remote("for-each-ref"), "");
});

test("hook installation does not override custom push settings or a custom pre-push", t => {
  const { git, root, install } = releaseFixture(t);
  git("config", "remote.origin.push", "refs/heads/feature");
  assert.throws(install, /Existing push configuration/);
  assert.equal(git("config", "remote.origin.push"), "refs/heads/feature");
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  const hook = join(root, ".git", "hooks", "pre-push");
  writeFileSync(hook, "# custom");
  assert.throws(install, /Existing custom hook/);
  assert.equal(readFileSync(hook, "utf8"), "# custom");
});

test("Dev publishes only the committed tip and its Beta tag, which survives mirror sync", t => {
  const { root, git, commit, remote, push, run, env } = releaseFixture(t);
  commit("feat: First", "1.2.3");
  git("tag", "-a", "unrelated", "-m", "unrelated");
  git("config", "push.followTags", "true");
  commit("fix: Second");
  const head = git("rev-parse", "HEAD");
  const tag = "v1.2.3-beta.2";
  writeFileSync(join(root, "version.json"), '{"version":"9.9.9"}');
  push();
  push();
  assert.equal(remote("tag"), tag);
  assert.equal(remote("rev-parse", "refs/heads/Dev"), head);
  assert.equal(git("rev-parse", "refs/tags/" + tag), head);
  git("init", "--bare", "--template=", "github.git");
  for (let i = 0; i < 2; i++) remote("push", "--mirror", join(root, "github.git"));
  assert.equal(git("--git-dir=github.git", "rev-parse", "refs/tags/" + tag), head);

  git("restore", "version.json");
  git("switch", "--detach", tag);
  const output = join(root, "plan.txt");
  Object.assign(env, { GITHUB_ACTIONS: "true", GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: tag,
    GITHUB_SHA: head, GITHUB_OUTPUT: output });
  run(process.execPath, "Deploy/release-plan.cjs");
  assert.equal(readFileSync(output, "utf8"), "version=1.2.3-beta.2\nchannel=Dev\n");
  assert.equal(run(process.execPath, "Deploy/version.cjs"), "1.2.3-beta.2");
  assert.equal(run(process.execPath, "Deploy/changelog.cjs"), "1.2.3-beta.2");
  env.GITHUB_REF_NAME = "v1.2.3-beta.3";
  git("tag", env.GITHUB_REF_NAME);
  assert.throws(() => run(process.execPath, "Deploy/release-plan.cjs"), /does not match/);
  assert.throws(push, /Dev .* master/);
});

test("master pushes without releasing until the committed base version changes", t => {
  const { root, git, commit, remote, push, env, run } = releaseFixture(t);
  git("switch", "-c", "master");
  commit("feat: Stable", "1.0.0");
  git("push", "origin", "master");
  commit("docs: No version change");
  push();
  assert.equal(remote("tag"), "");
  assert.equal(remote("rev-parse", "master"), git("rev-parse", "HEAD"));
  commit("feat: New stable", "1.1.0");
  push();
  assert.equal(remote("tag"), "v1.1.0");
  git("switch", "--detach", "v1.1.0");
  const output = join(root, "plan.txt");
  Object.assign(env, { GITHUB_ACTIONS: "true", GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v1.1.0",
    GITHUB_SHA: git("rev-parse", "HEAD"), GITHUB_OUTPUT: output });
  run(process.execPath, "Deploy/release-plan.cjs");
  assert.equal(readFileSync(output, "utf8"), "version=1.1.0\nchannel=master\n");
  assert.equal(run(process.execPath, "Deploy/changelog.cjs"), "1.1.0");
});

test("a conflicting release tag or rejected atomic push leaves the remote branch unchanged", t => {
  const { git, commit, remote, push } = releaseFixture(t);
  commit("feat: First", "1.0.0");
  const first = git("rev-parse", "HEAD");
  git("push", "origin", "Dev");
  commit("fix: Second");
  remote("config", "receive.advertiseAtomic", "false");
  assert.throws(push, /atomic/);
  assert.equal(remote("rev-parse", "Dev"), first);
  assert.equal(remote("tag"), "");
  assert.equal(git("tag"), "");
  remote("config", "receive.advertiseAtomic", "true");
  remote("tag", "v1.0.0-beta.2", first);
  assert.throws(push, /v1\.0\.0-beta\.2/);
  assert.equal(remote("rev-parse", "Dev"), first);
  assert.equal(remote("rev-parse", "v1.0.0-beta.2"), first);
});

test("each first-parent commit gets its Beta, including merged changes and skipped notes", t => {
  const { root, git, commit } = fixture(t);
  commit("feat: Old history");
  commit("feat: Start", "1.0.0");
  git("switch", "-c", "feature");
  commit("feat: Internal title\n\nChangelog:\n- First item\n- Second item\n\nPrivate body");
  commit("fix: Do not expose\n\nChangelog: skip");
  git("switch", "Dev");
  git("merge", "--no-ff", "feature", "-m", "Merge feature");
  commit("docs: Nothing public\n\nChangelog: skip");
  const result = buildChangelog(root, "Dev");
  assert.equal(result.version, releaseVersion(root, "Dev"));
  assert.deepEqual(result.entries.map(e => e.version), ["1.0.0-beta.3", "1.0.0-beta.2", "1.0.0-beta.1"]);
  assert.deepEqual(result.entries[1].groups, [{ category: "feat", items: ["First item", "Second item"] }]);
  assert.deepEqual(result.entries[2].groups[0].items, ["Start"]);
  assert.deepEqual(result.entries[0].groups, []);
  assert.doesNotMatch(JSON.stringify(result), /Old history|Internal title|Do not expose|Private body/);
});

test("only the latest 100 Betas are kept across cycles without truncating stable history", t => {
  const { root, git, commit } = fixture(t);
  commit("feat: First release", "1.0.0");
  git("tag", "v1.0.0");
  commit("feat: Before the cutoff");
  commit("fix: At the cutoff");
  for (let i = 1; i <= 99; i++) commit(`feat: Change ${i}`, i === 1 ? "1.1.0" : undefined);

  const history = buildChangelog(root, "Dev");
  const betas = history.entries.filter(entry => entry.version.includes("-beta."));
  assert.equal(betas.length, 100);
  assert.equal(betas[0].version, "1.1.0-beta.99");
  assert.equal(betas.at(-1).version, "1.0.0-beta.3");
  assert.deepEqual(betas.at(-1).groups, [{ category: "fix", items: ["At the cutoff"] }]);
  assert.equal(history.entries.at(-1).version, "1.0.0");
  assert.match(releaseNotes(buildChangelog(root, "master")), /Before the cutoff/);
});

test("stable includes the previous Beta cycle, ignores failed and Beta tags and filters internal notes", t => {
  const { root, git, commit } = fixture(t);
  commit("feat: Prior release", "1.0.0");
  git("tag", "-a", "v1.0.0", "-m", "First");
  git("branch", "master");
  commit("feat: Before bump");
  git("tag", "v1.0.0-beta.2");
  commit("feat: Before bump", "1.0.1");
  git("tag", "v1.0.1");
  commit("docs: Internal only");
  commit("refactor: Hidden\n\nChangelog: Public improvement");
  commit("fix: Bug", "1.1.0");
  git("switch", "master");
  git("merge", "--no-ff", "Dev", "-m", "Merge Dev");
  const result = buildChangelog(root, "master", new Set(["v1.0.0"]));
  assert.deepEqual(result.entries.filter(e => !e.version.includes("-")).map(e => e.version), ["1.1.0", "1.0.0"]);
  const notes = releaseNotes(result);
  assert.equal(notes.match(/Before bump/g).length, 1);
  assert.match(notes, /Public improvement/);
  assert.match(notes, /问题修复\n\n- Bug/);
  assert.doesNotMatch(notes, /Prior release|Merge Dev/);
  assert.doesNotMatch(JSON.stringify(result), /Internal only|Hidden|commit/);
});

test("first release, breaking change, plain text and bounded Markdown", t => {
  const { root, commit } = fixture(t);
  commit("feat!: <test> @user [link](url)", "1.0.0");
  const notes = releaseNotes(buildChangelog(root, "master"));
  assert.match(notes, /重要变更/);
  assert.doesNotMatch(notes, /<test>|@user|\[link\]/);
  commit("feat: " + "x".repeat(7950));
  const long = releaseNotes(buildChangelog(root, "master"));
  assert.ok(long.length <= 8000);
  assert.match(long, /软件内/);
});

test("hook is local, idempotent, preserves existing hooks and regenerates on commit", t => {
  const { root, run, git, commit } = fixture(t);
  mkdirSync(join(root, "Deploy"));
  for (const name of ["version.cjs", "changelog.cjs", "install-changelog-hook.cjs"]) {
    copyFileSync(join(__dirname, name), join(root, "Deploy", name));
  }
  const install = () => run(process.execPath, "Deploy/install-changelog-hook.cjs");
  install();
  install();
  commit("feat: Offline test", "2.0.0");
  const read = file => readFileSync(join(root, "Deploy", "dist", file), "utf8");
  assert.match(read("release-notes.md"), /Offline test/);
  assert.equal(JSON.parse(read("changelog.json")).version, "2.0.0-beta.1");
  const hook = join(root, ".git", "hooks", "post-commit");
  writeFileSync(hook, "# custom");
  assert.throws(install);
  assert.equal(readFileSync(hook, "utf8"), "# custom");
  git("config", "core.hooksPath", "custom-hooks");
  assert.throws(install);
});

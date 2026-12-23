// Only upgrade the exact original NextTodo hook. Preserve custom hooks and push rules.
const { execFileSync } = require("node:child_process");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { resolve } = require("node:path");

const root = resolve(__dirname, "..");
const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
if (git("config", "--default", "", "--get", "core.hooksPath")) {
  throw new Error("A custom hooks path is configured. Use node Deploy/push-release.cjs for releases.");
}
const hooks = resolve(root, git("rev-parse", "--git-path", "hooks"));
const original = "#!/bin/sh\nif test -f Deploy/changelog.cjs; then\n  node Deploy/changelog.cjs\nfi\n";
const prepare = "if test -f Deploy/release-hooks.cjs; then\n  node Deploy/release-hooks.cjs prepare\nfi\n";
const scripts = {
  "post-commit": original + prepare,
  "post-merge": "#!/bin/sh\n" + prepare,
  "pre-push": '#!/bin/sh\nif test -f Deploy/release-hooks.cjs; then\n  node Deploy/release-hooks.cjs verify "$1"\nfi\n',
};
const pending = [];
for (const [name, script] of Object.entries(scripts)) {
  const path = resolve(hooks, name);
  const current = existsSync(path) ? readFileSync(path, "utf8") : null;
  if (current === script) continue;
  if (current !== null && !(name === "post-commit" && current === original)) {
    throw new Error("Existing custom hook: " + path);
  }
  pending.push({ path, script, flag: current === null ? "wx" : "w" });
}
const common = git("rev-parse", "--path-format=absolute", "--git-common-dir");
const includes = [];
for (const channel of ["Dev", "master"]) {
  const key = "includeIf.onbranch:" + channel + ".path";
  const file = "nexttodo-" + channel + ".inc";
  if (git("config", "--local", "--default", "", "--get", key) === "./" + file) continue;
  if (existsSync(resolve(common, file)) || git("config", "--default", "", "--get", "remote.origin.push")) {
    throw new Error("Existing push configuration. Use node Deploy/push-release.cjs for releases.");
  }
  includes.push([key, "./" + file]);
}
mkdirSync(hooks, { recursive: true });
for (const { path, script, flag } of pending) {
  writeFileSync(path, script, { flag, mode: 0o755 });
}
for (const [key, file] of includes) git("config", "--local", "--add", key, file);
console.log("NextTodo hooks: " + hooks);

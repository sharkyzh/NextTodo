// Install only into this checkout. Never replace or bypass an existing hook.
const { execFileSync } = require("node:child_process");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { resolve, dirname } = require("node:path");

const root = resolve(__dirname, "..");
const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
if (git("config", "--default", "", "--get", "core.hooksPath")) {
  throw new Error("A custom hooks path is configured. Add node Deploy/changelog.cjs to post-commit manually.");
}
const path = resolve(root, git("rev-parse", "--git-path", "hooks/post-commit"));
const script = "#!/bin/sh\nif test -f Deploy/changelog.cjs; then\n  node Deploy/changelog.cjs\nfi\n";
if (!existsSync(path) || readFileSync(path, "utf8") !== script) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, script, { flag: "wx", mode: 0o755 });
}
console.log("NextTodo changelog hook: " + path);

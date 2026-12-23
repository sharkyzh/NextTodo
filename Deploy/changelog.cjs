// Build the offline history and the release body from the same commit graph.
const { execFileSync } = require("node:child_process");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { githubChannel, releaseVersion } = require("./version.cjs");

const betaHistoryLimit = 100;
const headings = {
  breaking: "重要变更", security: "安全更新", feat: "新增功能", fix: "问题修复",
  perf: "性能优化", ui: "体验优化", docs: "文档", internal: "工程维护",
};

function parseChange(message, beta) {
  const [title, ...body] = message.trim().split(/\r?\n/);
  const match = /^(\w+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/.exec(title);
  const [, type, scope, breaking, subject] = match || [];
  const marker = body.findIndex(line => /^Changelog:/i.test(line));
  const items = [];
  if (marker >= 0) {
    const value = body[marker].slice("Changelog:".length).trim();
    if (/^skip$/i.test(value)) return null;
    if (value) items.push(value);
    for (const line of body.slice(marker + 1)) {
      const bullet = /^\s*[-*]\s+(.+)$/.exec(line);
      if (!bullet) break;
      items.push(bullet[1].trim());
    }
  }
  const important = breaking || body.some(line => /^BREAKING[ -]CHANGE:/.test(line));
  let category = important ? "breaking" : type;
  if (!important && ["refactor", "style"].includes(type) &&
      (items.length || ["frontend", "ui"].includes(scope))) category = "ui";
  if (!Object.hasOwn(headings, category)) category = "internal";
  if (!beta && !important && !items.length &&
      (["docs", "internal"].includes(category) || ["ci", "build", "test"].includes(scope))) return null;
  return { category, items: items.length ? items : [subject || title] };
}

function groupChanges(commits, beta) {
  const groups = new Map();
  const seen = new Set();
  for (const commit of commits) {
    if (commit.parents.length > 1 && !/^Changelog:/im.test(commit.message)) continue;
    const change = parseChange(commit.message, beta);
    if (!change) continue;
    for (const item of change.items) {
      const key = item.replace(/\s+/g, " ").replace(/[。.]$/, "").trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!groups.has(change.category)) groups.set(change.category, []);
      groups.get(change.category).push(item);
    }
  }
  return Object.keys(headings).filter(key => groups.has(key))
    .map(category => ({ category, items: groups.get(category) }));
}

// Visit each newly reachable commit once, including changes brought in by merges.
function collect(graph, tip, visited) {
  const pending = [tip];
  const result = [];
  while (pending.length) {
    const sha = pending.pop();
    if (visited.has(sha)) continue;
    visited.add(sha);
    const commit = graph.get(sha);
    if (!commit) throw new Error("Incomplete Git history for " + sha);
    result.push(commit);
    pending.push(...commit.parents);
  }
  return result;
}

function buildChangelog(root, channel, publishedTags) {
  const git = (...args) => execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  }).trimEnd();
  const version = releaseVersion(root, channel);
  const entries = [];
  if (!existsSync(join(root, ".git"))) return { version, entries };
  const head = git("rev-parse", "HEAD");
  const dev = channel === "Dev";
  const graph = new Map();
  const fields = git("log", "--topo-order", "--reverse", "-z", "--format=%H%x00%P%x00%B", head).split("\0");
  for (let i = 0; i + 2 < fields.length; i += 3) {
    graph.set(fields[i], {
      parents: fields[i + 1].split(" ").filter(Boolean), message: fields[i + 2],
    });
  }

  // During CI, only successful non-draft releases count as stable boundaries.
  const releases = new Map();
  const tags = git("tag", "--merged", head, "--format=%(refname:short) %(objectname) %(*objectname)");
  for (const line of tags.split("\n")) {
    const [tag, object, peeled] = line.split(" ");
    if (!/^v\d+\.\d+\.\d+$/.test(tag) || (publishedTags && !publishedTags.has(tag))) continue;
    releases.set(peeled || object, tag.slice(1));
  }
  if (!dev && ![...releases.values()].includes(version)) releases.set(head, version);

  // Reconstruct unpushed intermediate Betas as well as the tip of each push.
  const devRef = dev ? head : git("for-each-ref", "--format=%(objectname)", "refs/remotes/origin/Dev", "refs/heads/Dev")
    .split("\n").filter(Boolean).at(-1);
  const betas = new Map();
  if (devRef) {
    const starts = new Set(git("log", "--first-parent", "--format=%H", devRef, "--", "version.json").split("\n"));
    let base;
    let number = 0;
    for (const sha of git("rev-list", "--reverse", "--first-parent", devRef).split("\n")) {
      if (starts.has(sha)) {
        const next = JSON.parse(git("show", sha + ":version.json").replace(/^\uFEFF/, "")).version;
        if (next !== base) number = 0;
        base = next;
      }
      if (!base) continue;
      number++;
      // Only Betas reachable from this build count toward its history limit.
      if (!graph.has(sha)) continue;
      betas.set(sha, base + "-beta." + number);
      if (betas.size > betaHistoryLimit) betas.delete(betas.keys().next().value);
    }
  }

  const stableSeen = new Set();
  const betaSeen = new Set();
  for (const [sha, commit] of graph) {
    if (betas.has(sha)) {
      // Exclude earlier history from the first retained Beta's changes.
      if (!betaSeen.size && commit.parents[0]) collect(graph, commit.parents[0], betaSeen);
      const changes = groupChanges(collect(graph, sha, betaSeen), dev);
      entries.push({ version: betas.get(sha), groups: changes, ...(dev && { commit: sha.slice(0, 8) }) });
    }
    if (releases.has(sha)) {
      entries.push({ version: releases.get(sha), groups: groupChanges(collect(graph, sha, stableSeen), false) });
    }
  }
  return { version, entries: entries.reverse() };
}

function releaseNotes({ version, entries }) {
  const current = entries.find(entry => entry.version === version);
  if (!current?.groups.length) return "本版本暂无可展示的更新内容。\n";
  const lines = [];
  for (const { category, items } of current.groups) {
    lines.push("## " + headings[category], "");
    for (const item of items) {
      // Commit text is plain text, never executable Markdown or HTML.
      const text = item.replace(/[\\\x60*_[\]<>~|!#]/g, "\\$&").replace(/@/g, "@\u200b");
      if (lines.join("\n").length + text.length > 7900) {
        return lines.join("\n") + "\n\n更多内容请查看软件内的更新日志。\n";
      }
      lines.push("- " + text);
    }
    lines.push("");
  }
  return lines.join("\n");
}

if (require.main === module) {
  const root = resolve(__dirname, "..");
  const channel = process.env.GITHUB_ACTIONS === "true" ? githubChannel()
    : existsSync(join(root, ".git")) ? execFileSync("git", ["-C", root, "branch", "--show-current"], { encoding: "utf8" }).trim() : "";
  const file = process.env.NEXTTODO_RELEASE_TAGS;
  const tags = file && new Set(readFileSync(file, "utf8").split(/\r?\n/));
  const result = buildChangelog(root, channel, tags);
  const dir = join(root, "Deploy", "dist");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "changelog.json"), JSON.stringify(result, null, 2) + "\n");
  writeFileSync(join(dir, "release-notes.md"), releaseNotes(result));
  console.log(result.version);
}

module.exports = { buildChangelog, releaseNotes };

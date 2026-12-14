// @ts-check
/**
 * Structural guard for .github/workflows/*.yml (audit finding M-5).
 *
 * node_modules has no YAML parser, so this test parses only the small,
 * regular subset used by this repository's workflows. It is intentionally
 * strict: an unexpected shape fails instead of being ignored.
 *
 * SHA pinning is never guessed. Every third-party action must be pinned to
 * a full 40-hex commit SHA. If a new action is introduced before its SHA is
 * resolved, add its owner/repo@tag to PINNING_PENDING temporarily. The test
 * prints that worklist and fails on a stale entry, forcing the list back to
 * empty once the action is pinned.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOWS_DIR = path.join(ROOT, ".github", "workflows");
const SHA40 = /^[0-9a-f]{40}$/;

/**
 * Temporary SHA-pinning exceptions. Empty by design: every action in
 * .github/workflows is pinned to a verified 40-hex commit SHA.
 *
 * If a new action must be introduced before its SHA is resolved, add
 * `owner/repo@tag` here. The test prints that worklist and fails on a stale
 * entry, forcing this list back to empty after pinning.
 */
const PINNING_PENDING = [
  // Empty by design. See the comment above.
];

const indentOf = (line) => line.match(/^ */)[0].length;
const isSkippable = (line) => /^\s*(?:#|$)/.test(line);

function readWorkflows() {
  expect(fs.existsSync(WORKFLOWS_DIR), "missing directory: " + WORKFLOWS_DIR).toBe(true);
  return fs.readdirSync(WORKFLOWS_DIR)
    .filter((name) => /\.(?:yml|yaml)$/.test(name))
    .sort()
    .map((name) => {
      const file = path.join(WORKFLOWS_DIR, name);
      const text = fs.readFileSync(file, "utf8");
      return { name, text, lines: text.split(/\r?\n/) };
    });
}

function indexOfTopLevel(lines, key) {
  const re = new RegExp("^" + key + ":\\s*(?:#.*)?$");
  const found = [];
  lines.forEach((line, index) => {
    if (re.test(line)) found.push(index);
  });
  return found;
}

function blockAfter(lines, parentIndex, parentIndent) {
  const block = [];
  for (let i = parentIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (isSkippable(line)) {
      block.push({ line, i });
      continue;
    }
    if (indentOf(line) <= parentIndent) break;
    block.push({ line, i });
  }
  return block;
}

function jobsOf(wf) {
  const jobsIndex = indexOfTopLevel(wf.lines, "jobs");
  expect(jobsIndex.length, wf.name + ": expected one top-level jobs: block").toBe(1);

  const jobs = [];
  for (let i = jobsIndex[0] + 1; i < wf.lines.length; i++) {
    const line = wf.lines[i];
    if (isSkippable(line)) continue;
    if (indentOf(line) <= 0) break;
    if (indentOf(line) !== 2) continue;

    const match = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/);
    if (!match) continue;

    let end = wf.lines.length;
    for (let j = i + 1; j < wf.lines.length; j++) {
      if (isSkippable(wf.lines[j])) continue;
      if (indentOf(wf.lines[j]) <= 2) {
        end = j;
        break;
      }
    }
    jobs.push({ name: match[1], start: i, end });
    i = end - 1;
  }

  expect(jobs.length, wf.name + ": no jobs found").toBeGreaterThan(0);
  return jobs;
}

function stepBlocks(wf) {
  const blocks = [];
  for (let i = 0; i < wf.lines.length; i++) {
    const match = wf.lines[i].match(/^( *)- /);
    if (!match) continue;
    const indent = match[1].length;

    let end = wf.lines.length;
    for (let j = i + 1; j < wf.lines.length; j++) {
      const line = wf.lines[j];
      if (isSkippable(line)) continue;
      if (indentOf(line) < indent) {
        end = j;
        break;
      }
      if (indentOf(line) === indent && /^\s*-\s/.test(line)) {
        end = j;
        break;
      }
    }
    blocks.push({ start: i, end, indent });
    i = end - 1;
  }
  return blocks;
}

function usesEntries(wf) {
  const entries = [];
  wf.lines.forEach((line, index) => {
    const match = line.match(/^(\s*)uses:\s*([^\s#]+)\s*(?:#\s*(.*))?$/);
    if (!match) return;
    entries.push({
      i: index,
      indent: match[1].length,
      spec: match[2],
      comment: (match[3] || "").trim()
    });
  });
  return entries;
}

function splitAction(spec) {
  const at = spec.lastIndexOf("@");
  if (at <= 0 || at === spec.length - 1) return null;
  return { target: spec.slice(0, at), ref: spec.slice(at + 1) };
}

function repoOf(target) {
  return target.split("/").slice(0, 2).join("/");
}

function parseList(block, key, indent) {
  const entry = block.find((x) => new RegExp("^ {" + indent + "}" + key + ":").test(x.line));
  if (!entry) return null;

  const inline = entry.line
    .replace(new RegExp("^ {" + indent + "}" + key + ":\\s*"), "")
    .trim();

  if (inline.startsWith("[")) {
    return inline
      .replace(/^\[|\]$/g, "")
      .split(",")
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ""))
      .filter(Boolean);
  }

  const items = [];
  for (const x of block) {
    if (x.i <= entry.i) continue;
    if (indentOf(x.line) === indent + 2 && /^\s*-\s+/.test(x.line)) {
      items.push(x.line.replace(/^\s*-\s+/, "").trim().replace(/^['"]|['"]$/g, ""));
    }
  }
  return items;
}

/**
 * Line-based check for the single most common way a workflow becomes invalid
 * YAML: an UNQUOTED plain value that contains ": " (for example
 * `- name: 0a. Supply-chain: verify ...`). GitHub rejects the whole file
 * ("mapping values are not allowed here") and no job starts, which shows up as
 * the ABSENCE of checks rather than a red check. Block scalars (| and >) are
 * skipped; quoted, flow, anchor and tag values are not inspected.
 */
function plainScalarProblems(wf) {
  const problems = [];
  let skipIndent = -1;
  wf.lines.forEach((line, index) => {
    if (isSkippable(line)) return;
    const indent = indentOf(line);
    if (skipIndent >= 0) {
      if (indent > skipIndent) return;
      skipIndent = -1;
    }
    const m = line.match(/^(\s*)(-\s+)?([A-Za-z0-9_.-]+):(?:\s+(.*))?$/);
    if (!m) return;
    const keyIndent = m[1].length + (m[2] ? m[2].length : 0);
    const raw = (m[4] || "").trim();
    if (/^[|>][-+0-9]*\s*(?:#.*)?$/.test(raw)) {
      skipIndent = keyIndent;
      return;
    }
    if (!raw || /^["'\[{&*!%@`]/.test(raw)) return;
    const value = raw.replace(/\s+#.*$/, "");
    if (/:(?:\s|$)/.test(value)) {
      problems.push(wf.name + ":" + (index + 1) + " unquoted ': ' in a plain value -> " + line.trim());
    }
  });
  return problems;
}

const workflows = readWorkflows();

describe(".github/workflows supply-chain guard (M-5)", () => {
  it("declares top-level permissions: contents: read and no write scopes", () => {
    for (const wf of workflows) {
      const indexes = indexOfTopLevel(wf.lines, "permissions");
      expect(indexes.length, wf.name + ": expected exactly one top-level permissions: block").toBe(1);

      const entries = blockAfter(wf.lines, indexes[0], 0)
        .filter((x) => !isSkippable(x.line))
        .map((x) => x.line.trim());

      expect(entries, wf.name + ": top-level permissions must include contents: read").toContain("contents: read");
      expect(
        entries.some((line) => /:\s*write(?:-all)?\b/.test(line)),
        wf.name + ": write permissions are not allowed here"
      ).toBe(false);
      expect(wf.text, wf.name + ": top-level permissions must not be write-all").not.toMatch(
        /^permissions:\s*(?:write-all|read-all)\s*$/m
      );
    }
  });

  it("never uses pull_request_target", () => {
    for (const wf of workflows) {
      expect(wf.text, wf.name + ": pull_request_target is forbidden").not.toContain("pull_request_target");
    }
  });

  it("triggers only on main/master pushes and pull requests, never fix/** or feature/**", () => {
    for (const wf of workflows) {
      const onIndexes = indexOfTopLevel(wf.lines, "on");
      expect(onIndexes.length, wf.name + ": expected one top-level on: block").toBe(1);
      const onBlock = blockAfter(wf.lines, onIndexes[0], 0);

      const pushEntry = onBlock.find((x) => /^ {2}push:\s*(?:#.*)?$/.test(x.line));
      const prEntry = onBlock.find((x) => /^ {2}pull_request:\s*(?:#.*)?$/.test(x.line));
      expect(pushEntry, wf.name + ": missing push: trigger").toBeTruthy();
      expect(prEntry, wf.name + ": missing pull_request: trigger").toBeTruthy();

      const pushBlock = blockAfter(wf.lines, pushEntry.i, 2);
      const prBlock = blockAfter(wf.lines, prEntry.i, 2);

      const pushBranches = parseList(pushBlock, "branches", 4);
      const prBranches = parseList(prBlock, "branches", 4);
      expect(pushBranches, wf.name + ": push.branches must be an explicit list").not.toBeNull();
      expect(prBranches, wf.name + ": pull_request.branches must be an explicit list").not.toBeNull();
      expect([...pushBranches].sort(), wf.name + ": push branches").toEqual(["main", "master"]);
      expect([...prBranches].sort(), wf.name + ": pull_request branches").toEqual(["main", "master"]);

      for (const branch of pushBranches) {
        expect(branch, wf.name + ": glob branches are not allowed").not.toMatch(/[*?]/);
        expect(branch, wf.name + ": temporary fix/feature branches must not trigger push").not.toMatch(
          /^(?:fix|feature)\//
        );
      }
      expect(
        pushBlock.some((x) => /^ {4}tags:\s*/.test(x.line)),
        wf.name + ": branch-filtered push must not also opt into tag pushes"
      ).toBe(false);
    }
  });

  it("has a timeout on every job and no broader per-job permissions", () => {
    for (const wf of workflows) {
      for (const job of jobsOf(wf)) {
        const lines = wf.lines.slice(job.start + 1, job.end);

        const timeoutLine = lines.find((line) => /^ {4}timeout-minutes:\s*\d+\s*(?:#.*)?$/.test(line));
        expect(timeoutLine, wf.name + ": job " + job.name + " is missing timeout-minutes").toBeTruthy();
        const minutes = Number(timeoutLine.match(/timeout-minutes:\s*(\d+)/)[1]);
        expect(minutes, wf.name + ": job " + job.name + " timeout must be positive").toBeGreaterThan(0);
        expect(minutes, wf.name + ": job " + job.name + " timeout is unexpectedly large").toBeLessThanOrEqual(30);

        const jobPermissions = lines.find((line) => /^ {4}permissions:\s*/.test(line));
        expect(
          jobPermissions,
          wf.name + ": job " + job.name + " has redundant permissions; the top-level contents: read covers it"
        ).toBeUndefined();
      }
    }
  });

  it("disables persisted credentials on every checkout", () => {
    for (const wf of workflows) {
      const blocks = stepBlocks(wf);
      const checkouts = usesEntries(wf).filter((entry) => entry.spec.startsWith("actions/checkout@"));

      for (const checkout of checkouts) {
        const block = blocks.find((b) => b.start <= checkout.i && checkout.i < b.end);
        expect(block, wf.name + ":" + (checkout.i + 1) + " checkout step block not found").toBeTruthy();
        const blockText = wf.lines.slice(block.start, block.end).join("\n");
        expect(
          blockText,
          wf.name + ":" + (checkout.i + 1) + " checkout must set persist-credentials: false"
        ).toMatch(/^\s*persist-credentials:\s*false\s*(?:#.*)?$/m);
      }
    }
  });

  it("pins every uses: to a 40-hex SHA with a version comment, or lists it as pending", () => {
    const violations = [];
    const unpinnedKeys = new Set();

    for (const wf of workflows) {
      for (const entry of usesEntries(wf)) {
        if (entry.spec.startsWith("./") || entry.spec.startsWith("docker://")) continue;

        const parts = splitAction(entry.spec);
        if (!parts) {
          violations.push(wf.name + ":" + (entry.i + 1) + " uses: without @ref: " + entry.spec);
          continue;
        }

        if (SHA40.test(parts.ref)) {
          expect(
            entry.comment,
            wf.name + ":" + (entry.i + 1) + " pinned action needs a version comment, e.g. '# v7'"
          ).toMatch(/^v?\d+(?:\.\d+)*\b/);
        } else {
          const key = repoOf(parts.target) + "@" + parts.ref;
          unpinnedKeys.add(key);
          if (!PINNING_PENDING.includes(key)) {
            violations.push(wf.name + ":" + (entry.i + 1) + " " + entry.spec + " (not pinned, not allow-listed)");
          }
        }
      }
    }

    expect(violations, "unpinned actions must be pinned or listed in PINNING_PENDING").toEqual([]);

    for (const key of PINNING_PENDING) {
      expect(
        unpinnedKeys.has(key),
        "stale PINNING_PENDING entry (already pinned or removed): " + key
      ).toBe(true);
    }
  });

  it("prints the remaining SHA-pinning worklist", () => {
    const pending = new Set();
    for (const wf of workflows) {
      for (const entry of usesEntries(wf)) {
        if (entry.spec.startsWith("./") || entry.spec.startsWith("docker://")) continue;
        const parts = splitAction(entry.spec);
        if (parts && !SHA40.test(parts.ref)) pending.add(repoOf(parts.target) + "@" + parts.ref);
      }
    }

    if (pending.size === 0) return;
    const report = [
      "",
      "[CI guard] SHA pinning still pending for " + pending.size + " action reference(s):",
      ...[...pending].sort().map((key) => "  - " + key),
      "[CI guard] Resolve with: node tools/resolve_action_shas.js",
      "[CI guard] Then remove those entries from PINNING_PENDING.",
      ""
    ];
    // Write to the real stderr fd so the worklist is visible even when
    // Vitest's default reporter suppresses console output from passing tests.
    fs.writeSync(2, report.join("\n") + "\n");
  });

  it("does not reference or print secrets, dump the environment, or enable shell tracing", () => {
    for (const wf of workflows) {
      expect(wf.text, wf.name + ": do not reference repository secrets").not.toMatch(/\bsecrets\.[A-Za-z0-9_]+/);
      expect(wf.text, wf.name + ": do not enable shell tracing").not.toMatch(/\bset\s+-[a-zA-Z]*x/);
      expect(wf.text, wf.name + ": do not dump the environment").not.toMatch(/\b(?:printenv|env\s*\|)/);
    }
  });

  it("cancels superseded PR runs but not main/master pushes", () => {
    for (const wf of workflows) {
      const indexes = indexOfTopLevel(wf.lines, "concurrency");
      expect(indexes.length, wf.name + ": expected one top-level concurrency: block").toBe(1);
      const entries = blockAfter(wf.lines, indexes[0], 0)
        .filter((x) => !isSkippable(x.line))
        .map((x) => x.line.trim());

      expect(entries, wf.name + ": concurrency group must use workflow + ref").toContain(
        "group: ${{ github.workflow }}-${{ github.ref }}"
      );
      expect(
        entries.some((line) =>
          /^cancel-in-progress:\s*\$\{\{\s*github\.event_name\s*==\s*['"]pull_request['"]\s*\}\}$/.test(line)
        ),
        wf.name + ": cancel-in-progress must be true only for pull_request events"
      ).toBe(true);
    }
  });
  it("keeps the bundle-hash and non-blocking audit gates in CI", () => {
    for (const wf of workflows) {
      expect(wf.text, wf.name + ": bundle hash gate missing").toContain(
        "npx vitest run tests/sync_bundle.test.js"
      );
      expect(wf.text, wf.name + ": npm audit gate missing").toContain(
        "npm audit --audit-level=high"
      );
      expect(wf.text, wf.name + ": audit must be non-blocking").toMatch(
        /continue-on-error:\s*true/
      );
    }
  });

  it("configures Dependabot for actions and npm without auto-merge", () => {
    const dependabotPath = path.join(ROOT, ".github", "dependabot.yml");
    expect(fs.existsSync(dependabotPath), "missing .github/dependabot.yml").toBe(true);
    const text = fs.readFileSync(dependabotPath, "utf8");

    expect(text).toContain('package-ecosystem: "github-actions"');
    expect(text).toContain('package-ecosystem: "npm"');
    expect(text.match(/interval: "weekly"/g)).toHaveLength(2);
    expect(text.match(/open-pull-requests-limit: 3/g)).toHaveLength(2);
    expect(text.match(/update-types:/g)).toHaveLength(2);
    expect(text).toContain('- "minor"');
    expect(text).toContain('- "patch"');
    expect(text, "Dependabot must not auto-merge").not.toMatch(/^\s*(?:auto-merge|automerge):/m);
  });

  it("keeps every workflow line valid YAML: no unquoted ': ' inside plain values", () => {
    const problems = [];
    for (const wf of workflows) problems.push(...plainScalarProblems(wf));
    expect(problems, "quote these values with double quotes:\n" + problems.join("\n")).toEqual([]);
  });

  it("the plain-value check really catches the December 2026 workflow failure (self-test)", () => {
    const bad = {
      name: "bad.yml",
      lines: [
        "jobs:",
        "  a:",
        "    steps:",
        "      - name: 0a. Supply-chain: verify vendored bundle",
        "        run: echo ok"
      ]
    };
    expect(plainScalarProblems(bad)).toHaveLength(1);

    const good = {
      name: "good.yml",
      lines: [
        "jobs:",
        "  a:",
        "    steps:",
        '      - name: "0a. Supply-chain: verify vendored bundle"',
        "        run: |",
        "          echo 'a: b'",
        "          echo ok",
        "      - name: plain name without a colon-space # trailing: comment is fine",
        "        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7"
      ]
    };
    expect(plainScalarProblems(good)).toEqual([]);
  });

});

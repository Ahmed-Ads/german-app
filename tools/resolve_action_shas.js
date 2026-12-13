#!/usr/bin/env node
/**
 * tools/resolve_action_shas.js
 *
 * Prints the full 40-hex commit SHA for every third-party action used in
 * .github/workflows/*.yml. Node built-ins only; uses git ls-remote, so it
 * needs network access the first time the owner runs it.
 *
 * Why: a mutable tag such as actions/checkout@v7 can be re-pointed. Pinning
 * to the commit SHA gives GitHub Actions an immutable target.
 *
 * Usage:
 *   node tools/resolve_action_shas.js
 *   node tools/resolve_action_shas.js --json
 *   node tools/resolve_action_shas.js --help
 *
 * The script only prints. It never edits workflows, never prints secrets and
 * never guesses a SHA: an unresolved tag is reported and exits non-zero.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const WORKFLOWS_DIR = path.join(ROOT, ".github", "workflows");
const SHA40 = /^[0-9a-f]{40}$/;

function usage() {
  console.log([
    "Usage: node tools/resolve_action_shas.js [--json] [--help]",
    "",
    "Reads every non-local uses: entry from .github/workflows/*.yml and",
    "prints the immutable commit SHA for its tag.",
    "",
    "  --json   machine-readable output (file, line, action, tag, sha)",
    "  --help   show this help",
    "",
    "Exit codes: 0 = every tag resolved, 1 = at least one tag failed."
  ].join("\n"));
}

function parseArgs(argv) {
  const args = { json: false, help: false };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else throw new Error("Unknown argument: " + arg);
  }
  return args;
}

function workflowFiles() {
  if (!fs.existsSync(WORKFLOWS_DIR)) {
    throw new Error("Directory not found: " + WORKFLOWS_DIR);
  }
  return fs.readdirSync(WORKFLOWS_DIR)
    .filter((name) => /\.(?:yml|yaml)$/.test(name))
    .sort()
    .map((name) => path.join(WORKFLOWS_DIR, name));
}

function collectActions() {
  const found = new Map();
  for (const file of workflowFiles()) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, index) => {
      const match = line.match(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(.*))?$/);
      if (!match) return;
      const spec = match[1];
      if (spec.startsWith("./") || spec.startsWith("docker://")) return;

      const at = spec.lastIndexOf("@");
      if (at <= 0 || at === spec.length - 1) {
        throw new Error(
          path.basename(file) + ":" + (index + 1) + " uses: without owner/repo@tag: " + spec
        );
      }
      const target = spec.slice(0, at);
      const tag = spec.slice(at + 1);
      const segments = target.split("/");
      if (segments.length < 2 || !segments[0] || !segments[1]) {
        throw new Error(
          path.basename(file) + ":" + (index + 1) + " cannot derive owner/repo from: " + target
        );
      }
      const repo = segments.slice(0, 2).join("/");
      if (!found.has(spec)) {
        found.set(spec, {
          spec,
          target,
          repo,
          tag,
          comment: (match[2] || "").trim(),
          file: path.basename(file),
          line: index + 1
        });
      }
    });
  }
  return Array.from(found.values());
}

function resolveOne(item) {
  if (SHA40.test(item.tag)) {
    return { ...item, sha: item.tag, ref: "already pinned" };
  }

  const directRef = "refs/tags/" + item.tag;
  const peeledRef = directRef + "^{}";
  let output;
  try {
    output = execFileSync(
      "git",
      ["ls-remote", "https://github.com/" + item.repo, directRef, peeledRef],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000 }
    );
  } catch (error) {
    const detail = error && error.stderr ? String(error.stderr).trim() : error.message;
    throw new Error("git ls-remote failed for " + item.repo + ": " + detail);
  }

  const refs = new Map();
  for (const line of output.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length === 2 && parts[0] && parts[1]) refs.set(parts[1], parts[0]);
  }

  const peeled = refs.get(peeledRef);
  const direct = refs.get(directRef);
  const sha = peeled || direct;
  if (!sha || !SHA40.test(sha)) {
    throw new Error("tag not found (or not a 40-hex commit): " + item.repo + "@" + item.tag);
  }
  return {
    ...item,
    sha,
    ref: peeled ? "annotated tag, peeled commit" : "lightweight tag"
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    return;
  }

  const actions = collectActions();
  if (actions.length === 0) {
    console.log("No third-party uses: entries found in .github/workflows.");
    return;
  }

  const results = [];
  let failed = false;
  for (const item of actions) {
    process.stderr.write("Resolving " + item.spec + " ... ");
    try {
      const result = resolveOne(item);
      results.push(result);
      process.stderr.write("OK " + result.sha + " (" + result.ref + ")\n");
    } catch (error) {
      failed = true;
      results.push({ ...item, error: error.message });
      process.stderr.write("FAILED\n");
    }
  }

  const allPinned = results.every((result) => result.ref === "already pinned");

  if (args.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    console.log(allPinned ? "\nPinned actions:" : "\nPinning worklist (replace each uses: line):");
    for (const result of results) {
      if (result.error) {
        console.log("- " + result.spec + "  ERROR: " + result.error);
      } else {
        const version = result.comment || result.tag;
        console.log(
          "- uses: " + result.target + "@" + result.sha + " # " + version +
          "  (" + result.file + ":" + result.line + ")"
        );
      }
    }
    if (!allPinned) {
      console.log("\nThen remove the pinned entries from PINNING_PENDING in tests/ci_workflow_guard.test.js.");
    }
  }

  process.exitCode = failed ? 1 : 0;
}

try {
  main();
} catch (error) {
  console.error("resolve_action_shas:", error.message);
  process.exitCode = 1;
}

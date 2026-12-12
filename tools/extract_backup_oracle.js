#!/usr/bin/env node
/**
 * tools/extract_backup_oracle.js
 * Manual-only regenerator for tests/fixtures/backup_import_oracle_v1.51.js.
 *
 * Usage:
 *   node tools/extract_backup_oracle.js [tag]
 *   (default tag: v1.51-stage3-storage-port)
 *
 * This tool is never run by tests or CI. It reads index.html at the requested
 * tag, extracts the backup validate/import functions verbatim, and writes a
 * fixture whose header records the source tag, commit, and SHA-256 of the body.
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const DEFAULT_TAG = 'v1.51-stage3-storage-port';
const FUNCTIONS = ['validateBackupData', 'importBackup'];
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tests', 'fixtures', 'backup_import_oracle_v1.51.js');

async function main() {
  const tag = process.argv[2] || DEFAULT_TAG;
  const { extractFunction } = await import('../tests/helpers/app-source.js');

  const source = execFileSync('git', ['show', `${tag}:index.html`], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
  const commit = execFileSync('git', ['rev-parse', `${tag}^{commit}`], {
    cwd: ROOT,
    encoding: 'utf8'
  }).trim();

  const body = FUNCTIONS.map((name) => extractFunction(source, name)).join('\n\n') + '\n';

  // Fail loudly if the scanner truncated a function.
  new vm.Script(body, { filename: 'backup-oracle-body.js' });

  const sha256 = crypto.createHash('sha256').update(body, 'utf8').digest('hex');

  const header = [
    '/*!',
    ' * Backup-import oracle for differential tests.',
    ` * Source tag: ${tag}`,
    ` * Source commit: ${commit}`,
    ` * Extracted functions: ${FUNCTIONS.join(', ')}`,
    ` * Body SHA-256: ${sha256}`,
    ' *',
    ` * Regenerate: node tools/extract_backup_oracle.js ${tag}`,
    ' * Manual use only: tests load this fixture and never run git or this tool.',
    ' * The body below is verbatim index.html source; do not edit it by hand.',
    ' */',
    ''
  ].join('\n');

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, header + body, 'utf8');
  console.log(
    `wrote ${path.relative(ROOT, OUT).split(path.sep).join('/')} ` +
    `(${body.length} body chars, sha256 ${sha256})`
  );
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});

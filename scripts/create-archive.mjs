import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_ZIP = path.join(ROOT, 'CalendarSystem-src.zip');
const STAGING = path.join(ROOT, '.archive-staging');

const INCLUDE_PATHS = [
  'package.json',
  'README.md',
  '.gitignore',
  'scripts/create-archive.mjs',
  'backend/package.json',
  'backend/src',
  'backend/plugins',
  'backend/plugins-examples',
  'backend/tests',
  'frontend/package.json',
  'frontend/index.html',
  'frontend/vite.config.js',
  'frontend/src',
];

fs.rmSync(STAGING, { recursive: true, force: true });
fs.rmSync(OUT_ZIP, { force: true });
fs.mkdirSync(STAGING, { recursive: true });

for (const rel of INCLUDE_PATHS) {
  const src = path.join(ROOT, rel);
  if (!fs.existsSync(src)) continue;
  const dest = path.join(STAGING, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

// Use Python zipfile via command line for deterministic cross-platform UTF-8 zip creation
execFileSync(
  'python',
  [
    '-c',
    `import os, zipfile, sys
root, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for dirpath, _, filenames in os.walk(root):
        for fn in sorted(filenames):
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, root)
            z.write(full, rel)
print('Created', out)`,
    STAGING,
    OUT_ZIP,
  ],
  { stdio: 'inherit' }
);

fs.rmSync(STAGING, { recursive: true, force: true });

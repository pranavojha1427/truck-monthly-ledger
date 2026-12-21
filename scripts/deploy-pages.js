import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    ...options,
  });
  if (res.status !== 0) {
    throw new Error(`Command failed: ${cmd} ${args.join(' ')}`);
  }
}

const remoteUrl = execFileSync('git', ['remote', 'get-url', 'origin'], {
  encoding: 'utf8',
}).trim();

const repoNameMatch = remoteUrl.match(/\/([^/]+?)(?:\.git)?$/);
const basePath =
  process.env.VITE_BASE_PATH ||
  (repoNameMatch ? `/${repoNameMatch[1]}/` : '/truck-monthly-ledger/');

// Build static GitHub Pages bundle
run(process.execPath, [path.resolve('scripts', 'build-pages.js')], {
  env: {
    ...process.env,
    VITE_BASE_PATH: basePath,
  },
});

const distDir = path.resolve('dist');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-pages-'));

try {
  fs.cpSync(distDir, tmpDir, { recursive: true });
  fs.writeFileSync(path.join(tmpDir, '.nojekyll'), '');

  const userName = execFileSync('git', ['config', 'user.name'], { encoding: 'utf8' }).trim() || 'deploy';
  const userEmail = execFileSync('git', ['config', 'user.email'], { encoding: 'utf8' }).trim() || 'deploy@users.noreply.github.com';

  run('git', ['init', '-b', 'gh-pages'], { cwd: tmpDir });
  run('git', ['config', 'user.name', userName], { cwd: tmpDir });
  run('git', ['config', 'user.email', userEmail], { cwd: tmpDir });
  run('git', ['add', '-A'], { cwd: tmpDir });
  run('git', ['commit', '-m', 'Deploy FleetLedger to GitHub Pages'], { cwd: tmpDir });
  run('git', ['push', '-f', remoteUrl, 'HEAD:gh-pages'], { cwd: tmpDir });
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

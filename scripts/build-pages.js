import path from 'node:path';
import { spawnSync } from 'node:child_process';

const basePath = process.env.VITE_BASE_PATH || '/truck-monthly-ledger/';
const viteBin = path.resolve('node_modules', 'vite', 'bin', 'vite.js');

const res = spawnSync(process.execPath, [viteBin, 'build'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_STATIC_MODE: 'true',
    VITE_BASE_PATH: basePath,
  },
});

if (res.status !== 0) {
  process.exit(res.status || 1);
}

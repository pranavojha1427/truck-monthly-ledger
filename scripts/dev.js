import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const children = [];

function launch(name, command, args) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    shell: isWindows,
  });
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });
  children.push(child);
  return child;
}

launch('api', 'node', ['--no-warnings', '--watch', 'server/index.js']);
launch('vite', 'npx', ['vite']);

function shutdown() {
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

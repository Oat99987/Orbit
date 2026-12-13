import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

/**
 * Run the dashboard and the bot side by side from one process.
 *
 * This is meant for hosts such as Wispbyte that start a single command and
 * cannot run a process manager. It expects the dashboard to be built already
 * (`npm run build`), because production `next start` needs `.next/BUILD_ID`.
 * Slow free tiers should build locally or on a bigger plan rather than use
 * `next dev`, which compiles routes on demand and makes OAuth callbacks time
 * out.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dashboardDir = path.join(root, 'dashboard');
const port = Number(process.env.PORT) || 3000;
const restartDelayMs = 5000;

if (!fs.existsSync(path.join(dashboardDir, '.next', 'BUILD_ID'))) {
  console.error('[host] dashboard build is missing. Run `npm run build` first.');
  process.exit(1);
}

const requireFromDashboard = createRequire(path.join(dashboardDir, 'package.json'));
const nextBin = requireFromDashboard.resolve('next/dist/bin/next');

const children = new Map();
let stopping = false;

function launch(name, command, args, cwd) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV || 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  children.set(name, child);

  const pipe = (stream, target) => {
    let buffered = '';
    stream.on('data', (chunk) => {
      buffered += chunk.toString();
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop() || '';
      for (const line of lines) target.write(`[${name}] ${line}\n`);
    });
    stream.on('end', () => {
      if (buffered) target.write(`[${name}] ${buffered}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);

  child.on('exit', (code, signal) => {
    children.delete(name);
    if (stopping) return;
    console.error(`[host] ${name} exited (${signal || code}); restarting in ${restartDelayMs / 1000}s`);
    setTimeout(() => {
      if (!stopping) {
        if (name === 'dashboard') launchDashboard();
        if (name === 'bot') launchBot();
      }
    }, restartDelayMs).unref();
  });

  return child;
}

function launchDashboard() {
  return launch(
    'dashboard',
    process.execPath,
    [nextBin, 'start', '-H', '0.0.0.0', '-p', String(port)],
    dashboardDir,
  );
}

function launchBot() {
  return launch('bot', process.execPath, [path.join(root, 'bot', 'src', 'index.js')], root);
}

function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[host] ${signal} received; stopping children`);
  for (const child of children.values()) {
    child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

console.log(`[host] starting dashboard on port ${port} and the bot`);
launchDashboard();
launchBot();

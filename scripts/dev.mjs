#!/usr/bin/env node
/**
 * Start the local development stack with one command.
 *
 *   node scripts/dev.mjs
 *
 * Why this exists: `make dev-ai` is the documented way to start the AI platform,
 * but `make` is not installed on Windows by default, and the most common failure
 * in this repository is a web page that says "Could not reach the AI service"
 * because the service behind it was never started. Node is a project
 * requirement already, so this needs no additional tooling.
 *
 * Starts:
 *   AI platform  http://localhost:8000   (standalone: seeded catalog, `mock` provider)
 *   Web          http://localhost:3000
 *
 * The AI platform runs without Postgres, Redis or Java. Its catalog comes from
 * `services/ai-platform/app/core/seed_catalog.py`, which mirrors the Flyway
 * V1/V2 seed rows. When the Java backend IS running, the AI platform fetches the
 * live catalog instead and ignores the seed.
 *
 * Flags:
 *   --web-only   skip the AI platform
 *   --ai-only    skip the web app
 *
 * Ctrl+C stops both.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AI_DIR = join(ROOT, 'services', 'ai-platform');
const WEB_DIR = join(ROOT, 'apps', 'web');

const AI_URL = 'http://localhost:8000';
const WEB_URL = 'http://localhost:3000';

const IS_WINDOWS = process.platform === 'win32';

const args = process.argv.slice(2);
const aiOnly = args.includes('--ai-only');
const webOnly = args.includes('--web-only');

const children = [];
let shuttingDown = false;

/**
 * Kills a child and everything it started.
 *
 * This matters more than it looks. `uvicorn --reload` is a supervisor with a
 * worker underneath, and `npm run dev` is npm with a Next.js server underneath.
 * Killing only the direct child leaves the grandchild holding port 8000 or 3000,
 * and the next run then fails with "address already in use" — a confusing error
 * for a process the previous run was supposed to have stopped.
 */
function killTree(child) {
  if (child.exitCode !== null || child.pid === undefined) return;

  if (IS_WINDOWS) {
    // Windows has no process groups to signal; taskkill /T walks the tree.
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }

  try {
    // Negative pid signals the whole group. Requires `detached: true` below.
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      /* already gone */
    }
  }
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of children) killTree(child);

  setTimeout(() => process.exit(code), 400).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

/**
 * @param {string} name
 * @param {string} cwd
 * @param {string} command full command line
 * @param {Record<string, string>} env
 */
function run(name, cwd, command, env) {
  const child = spawn(command, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
    // `shell: true` because Node refuses to spawn `npm.cmd` directly on Windows
    // since the 2024 command-injection fix; it fails with EINVAL, which reads as
    // "npm is not installed" when npm is present.
    shell: true,
    // Own process group on POSIX, so killTree can signal the whole tree.
    detached: !IS_WINDOWS,
  });

  child.on('exit', (code) => {
    if (shuttingDown) return;
    console.error(`\n[dev] ${name} exited with code ${code}. Shutting down.`);
    shutdown(code ?? 1);
  });
  child.on('error', (error) => {
    console.error(`[dev] ${name} could not start: ${error.message}`);
    shutdown(1);
  });

  children.push(child);
}

function requireDir(name, path, hint) {
  if (!existsSync(path)) {
    console.error(`[dev] ${name} not found: ${path}`);
    console.error(`      ${hint}`);
    process.exit(1);
  }
}

/** Resolves true when nothing is listening on the port. */
function portIsFree(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

const PORT_OWNERS = {
  8000: 'the AI platform, or another service',
  3000: 'the web app, or another dev server',
};

/**
 * Fails before starting anything if a required port is taken.
 *
 * Next.js does not fail on a busy port — it silently moves to 3001 and prints
 * the new URL in its own log, while this script has already told the user 3000.
 * A stale dev server from an earlier run is the usual cause, and the resulting
 * "my changes are not showing up" is a genuinely expensive hour to lose. Better
 * to stop and say which port is busy.
 */
async function requirePortsFree(ports) {
  const busy = [];
  for (const port of ports) {
    if (!(await portIsFree(port))) busy.push(port);
  }
  if (busy.length === 0) return;

  for (const port of busy) {
    console.error(`[dev] port ${port} is already in use (possibly ${PORT_OWNERS[port]}).`);
  }
  console.error('');
  console.error('      Find and stop it, then run this again:');
  console.error(`        Windows:  netstat -ano | findstr :${busy[0]}`);
  console.error(`                  taskkill /PID <pid> /T /F`);
  console.error(`        macOS/Linux:  lsof -ti :${busy[0]} | xargs kill`);
  console.error('');
  process.exit(1);
}

console.log('');
console.log('  popelry development stack');
console.log('  -------------------------');

if (webOnly && aiOnly) {
  console.error('  --web-only and --ai-only cannot both be set.');
  process.exit(1);
}

if (!webOnly) {
  requireDir(
    'AI platform',
    join(AI_DIR, 'app', 'main.py'),
    'Run this from the repository root.',
  );
}

await requirePortsFree([
  ...(webOnly ? [] : [8000]),
  ...(aiOnly ? [] : [3000]),
]);

if (!webOnly) {

  if (!existsSync(join(AI_DIR, '.venv'))) {
    console.log('  AI platform  creating .venv — first run only, takes about a minute');
  }

  run('ai', AI_DIR, 'uv run uvicorn app.main:app --reload --port 8000', {
    CATALOG_SEED_ENABLED: 'true',
    LLM_PROVIDER: process.env.LLM_PROVIDER ?? 'mock',
    BACKEND_URL: process.env.BACKEND_URL ?? 'http://localhost:8080',
    ENVIRONMENT: 'local',
  });
  console.log(
    `  AI platform  ${AI_URL}  (no Postgres, no Redis, no Java; provider "${process.env.LLM_PROVIDER ?? 'mock'}")`,
  );
}

if (!aiOnly) {
  requireDir('Web app', WEB_DIR, 'Run this from the repository root.');

  if (!existsSync(join(WEB_DIR, 'node_modules'))) {
    console.error('[dev] Web dependencies are not installed.');
    console.error('      Run:  cd apps/web && npm install');
    process.exit(1);
  }

  // Port passed explicitly. Next.js silently moves to the next free port when
  // one is busy, which would make the URL printed above a lie.
  run('web', WEB_DIR, 'npm run dev -- --port 3000', { AI_PLATFORM_URL: AI_URL });
  console.log(`  Web          ${WEB_URL}/en`);
}

console.log('');
console.log('  Open the web URL, then try: "my bicycle chain is rusty"');
console.log('');
console.log('  Ctrl+C stops both.');
console.log('');

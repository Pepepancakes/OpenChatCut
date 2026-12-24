import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Starts ACE-Step when music is requested and stops it shortly afterwards, so
// its models only occupy memory while they are needed.
//
// The command comes from a file the user keeps in their home folder and is
// deliberately NOT a settings key: settings can be changed over HTTP, and an
// address field must never turn into a way to run a program.

export interface AceStepLauncher {
  command: string[];
  cwd?: string;
  env?: Record<string, string>;
}

export const aceStepLauncherPath = (home = homedir()): string => join(home, '.openchatcut', 'acestep.json');

const STARTUP_DEADLINE_MS = 10 * 60_000;
const HEALTH_TIMEOUT_MS = 2_000;
const IDLE_STOP_MS = 2 * 60_000;
const LOG_TAIL_CHARS = 600;
const wait = (milliseconds: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

export function readAceStepLauncher(file = aceStepLauncherPath()): AceStepLauncher | null {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const invalid = new Error(`ACE-Step start file is invalid: ${file}`);
  let value: Partial<AceStepLauncher> | null;
  try {
    value = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<AceStepLauncher> | null;
  } catch {
    throw invalid;
  }
  const isText = (entry: unknown): entry is string => typeof entry === 'string' && entry.length > 0;
  if (!value || !Array.isArray(value.command) || !value.command.length || !value.command.every(isText)) throw invalid;
  if (value.cwd !== undefined && !isText(value.cwd)) throw invalid;
  if (value.env !== undefined
    && (!value.env || typeof value.env !== 'object' || !Object.values(value.env).every((entry) => typeof entry === 'string'))) throw invalid;
  return { command: value.command, cwd: value.cwd, env: value.env };
}

async function isHealthy(baseUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl}/health`, { redirect: 'error', signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

/** Stop the whole tree: a Windows venv's python.exe starts the real interpreter as a child. */
function killTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

export class AceStepProcess {
  private child: ChildProcess | null = null;
  private starting: Promise<void> | null = null;
  private users = 0;
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly launcher: () => AceStepLauncher | null;
  private readonly idleStopMs: number;
  private readonly startupDeadlineMs: number;

  constructor(options: {
    launcher?: () => AceStepLauncher | null;
    idleStopMs?: number;
    startupDeadlineMs?: number;
  } = {}) {
    this.launcher = options.launcher ?? readAceStepLauncher;
    this.idleStopMs = options.idleStopMs ?? IDLE_STOP_MS;
    this.startupDeadlineMs = options.startupDeadlineMs ?? STARTUP_DEADLINE_MS;
  }

  /**
   * Run `work` with the server up. A server the user started themselves is used
   * as is and never stopped; without a start file, `work` reports the failure.
   */
  async use<T>(baseUrl: string, work: () => Promise<T>): Promise<T> {
    this.users += 1;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    try {
      await this.ensureRunning(baseUrl);
      return await work();
    } finally {
      this.users -= 1;
      if (this.users === 0 && this.child) {
        this.idleTimer = setTimeout(() => this.stop(), this.idleStopMs);
        this.idleTimer.unref();
      }
    }
  }

  stop(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    const child = this.child;
    this.child = null;
    if (child) killTree(child);
  }

  private async ensureRunning(baseUrl: string): Promise<void> {
    if (this.starting) return this.starting;
    // Shared before the first await, so two requests can never start two servers.
    this.starting = this.startIfNeeded(baseUrl).finally(() => { this.starting = null; });
    return this.starting;
  }

  private async startIfNeeded(baseUrl: string): Promise<void> {
    if (await isHealthy(baseUrl)) return;
    const launcher = this.launcher();
    if (!launcher) return;
    this.stop();
    const [file, ...args] = launcher.command;
    let log = '';
    let failure = '';
    // Not hidden: sharing the app's console means closing that window ends ACE-Step too.
    const child = spawn(file!, args, {
      cwd: launcher.cwd,
      env: { ...process.env, ...launcher.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    this.child = child;
    const keepTail = (chunk: Buffer) => { log = (log + chunk.toString('utf8')).slice(-LOG_TAIL_CHARS); };
    child.stdout.on('data', keepTail);
    child.stderr.on('data', keepTail);
    child.once('error', (error) => { failure = error.message; });
    child.once('exit', (code, signal) => {
      failure ||= `it exited with ${signal ?? `code ${code}`}`;
      if (this.child === child) this.child = null;
    });
    const deadline = Date.now() + this.startupDeadlineMs;
    while (Date.now() < deadline) {
      if (failure) break;
      if (await isHealthy(baseUrl)) return;
      await wait(500);
    }
    if (this.child === child) this.stop();
    throw new Error(`ACE-Step could not start: ${failure || 'it took too long to become ready'}. ${log.trim()}`.trim());
  }
}

export const aceStepProcess = new AceStepProcess();
process.once('exit', () => aceStepProcess.stop());

import { isLoopbackAddress } from '../loopback-address.ts';
import { aceStepProcess, type AceStepProcess } from './acestep-process.ts';
import { fetchGeneratedResult } from './result-download.ts';
import type { MusicOptions, ValidMusicRequest } from './music-types.ts';

// ACE-Step 1.5 (https://github.com/ace-step/ACE-Step-1.5, MIT) running on this
// computer through its own REST API server. Nothing is sent off the machine, so
// requests deliberately skip the outbound proxy and only loopback is accepted.

export const DEFAULT_ACESTEP_BASE_URL = 'http://127.0.0.1:8001';

const SUBMIT_TIMEOUT_MS = 30_000;
const POLL_TIMEOUT_MS = 30_000;
// The first request also downloads and loads the models, which can take a long time.
const GENERATION_DEADLINE_MS = 60 * 60_000;
const MAX_CONSECUTIVE_POLL_FAILURES = 5;
const MAX_CONSECUTIVE_UNKNOWN_POLLS = 3;
const wait = (milliseconds: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

interface AceStepEnvelope {
  data?: unknown;
  code?: number;
  error?: string | null;
  detail?: unknown;
}

interface AceStepTask {
  task_id?: string;
  status?: number;
  result?: string;
}

interface AceStepResultItem {
  file?: string;
  error?: string | null;
}

export type AceStepOutcome =
  | { state: 'running' }
  | { state: 'unknown' }
  | { state: 'failed'; error: string }
  | { state: 'succeeded'; url: string };

function isLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || isLoopbackAddress(hostname.replace(/^\[|\]$/g, ''));
}

export function aceStepBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('ACE-Step address must be a URL such as http://127.0.0.1:8001');
  }
  if (url.protocol !== 'http:' || !isLoopbackHostname(url.hostname)) {
    throw new Error('ACE-Step must run on this computer (http://127.0.0.1 or http://localhost)');
  }
  return url.origin;
}

export function aceStepRequestBody(input: ValidMusicRequest): Record<string, unknown> {
  return {
    prompt: input.prompt,
    lyrics: input.isInstrumental ? '[Instrumental]' : input.lyrics,
    audio_format: input.audioFormat,
    batch_size: 1,
    ...(input.bpm === undefined ? {} : { bpm: input.bpm }),
    ...(input.durationSeconds === undefined ? {} : { audio_duration: input.durationSeconds }),
  };
}

/** Resolve a server-relative result path without letting it leave the local server. */
function resultUrl(baseUrl: string, file: string): string {
  const url = new URL(file, `${baseUrl}/`);
  if (url.origin !== baseUrl || url.pathname !== '/v1/audio') {
    throw new Error('ACE-Step returned an unexpected audio location');
  }
  return url.toString();
}

export function parseAceStepOutcome(baseUrl: string, payload: unknown, taskId: string): AceStepOutcome {
  const data = (payload as AceStepEnvelope | null)?.data;
  const tasks = Array.isArray(data) ? data as AceStepTask[] : [];
  const task = tasks.find((candidate) => candidate?.task_id === taskId);
  if (!task) throw new Error('ACE-Step returned an invalid task status');
  let items: AceStepResultItem[] = [];
  try {
    const parsed: unknown = JSON.parse(task.result ?? '[]');
    if (Array.isArray(parsed)) items = parsed as AceStepResultItem[];
  } catch {
    // Failed tasks can carry plain text instead of JSON; the status still decides.
  }
  // A restarted server answers an id it no longer knows with status 0 and no items.
  if (task.status !== 1 && task.status !== 2) return { state: items.length ? 'running' : 'unknown' };
  if (task.status === 2) {
    return { state: 'failed', error: items.find((item) => item?.error)?.error || 'ACE-Step music generation failed' };
  }
  const file = items.find((item) => item?.file)?.file;
  if (!file) return { state: 'failed', error: 'ACE-Step finished without an audio file' };
  return { state: 'succeeded', url: resultUrl(baseUrl, file) };
}

async function aceStepPost(baseUrl: string, path: string, body: unknown, timeoutMs: number): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`ACE-Step is set up but not running at ${baseUrl}. Start it, wait about a minute for its models to load, then try again. (${reason})`);
  }
  const payload = await response.json().catch(() => null) as AceStepEnvelope | null;
  if (!response.ok || !payload || payload.error) {
    const detail = payload?.error || (typeof payload?.detail === 'string' ? payload.detail : '');
    throw new Error(detail || `ACE-Step request failed (${response.status})`);
  }
  return payload;
}

async function awaitAceStepTask(baseUrl: string, taskId: string): Promise<string> {
  const deadline = Date.now() + GENERATION_DEADLINE_MS;
  let delayMs = 1_000;
  let failures = 0;
  let unknown = 0;
  while (Date.now() < deadline) {
    let payload: unknown;
    try {
      payload = await aceStepPost(baseUrl, '/query_result', { task_id_list: [taskId] }, POLL_TIMEOUT_MS);
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures >= MAX_CONSECUTIVE_POLL_FAILURES) throw error;
    }
    if (payload) {
      const outcome = parseAceStepOutcome(baseUrl, payload, taskId);
      if (outcome.state === 'succeeded') return outcome.url;
      unknown = outcome.state === 'unknown' ? unknown + 1 : 0;
      if (unknown >= MAX_CONSECUTIVE_UNKNOWN_POLLS) {
        throw new Error('ACE-Step was restarted before this track was finished. Ask for it again.');
      }
      if (outcome.state === 'failed') throw new Error(outcome.error);
    }
    await wait(delayMs);
    delayMs = Math.min(Math.round(delayMs * 1.5), 5_000);
  }
  throw new Error('ACE-Step music generation timed out');
}

export async function generateAceStepMusic(
  options: MusicOptions,
  input: ValidMusicRequest,
  onTaskAccepted: (taskId: string) => Promise<void>,
  existingTaskId?: string,
  server: AceStepProcess = aceStepProcess,
): Promise<string[]> {
  const baseUrl = aceStepBaseUrl(options.acestepBaseUrl);
  return server.use(baseUrl, () => submitAndAwait(baseUrl, input, onTaskAccepted, existingTaskId));
}

async function submitAndAwait(
  baseUrl: string,
  input: ValidMusicRequest,
  onTaskAccepted: (taskId: string) => Promise<void>,
  existingTaskId?: string,
): Promise<string[]> {
  let taskId = existingTaskId;
  if (!taskId) {
    const payload = await aceStepPost(baseUrl, '/release_task', aceStepRequestBody(input), SUBMIT_TIMEOUT_MS);
    const data = (payload as AceStepEnvelope).data as { task_id?: unknown } | undefined;
    taskId = typeof data?.task_id === 'string' ? data.task_id.trim() : '';
    if (!taskId) throw new Error('ACE-Step did not return a task id');
    await onTaskAccepted(taskId);
  }
  return [await awaitAceStepTask(baseUrl, taskId)];
}

/** The shared downloader blocks private addresses; this one allows only the local ACE-Step server. */
export function fetchAceStepResult(
  options: MusicOptions,
  url: string,
  server: AceStepProcess = aceStepProcess,
): Promise<Response> {
  const baseUrl = aceStepBaseUrl(options.acestepBaseUrl);
  const target = resultUrl(baseUrl, url);
  return server.use(baseUrl, () => fetchGeneratedResult(target, 'audio', {
    fetchImpl: (address, init) => fetch(address, { ...init, redirect: 'error' }),
  }));
}

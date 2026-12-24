import { opendir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import {
  AGENT_LOCAL_MEDIA_MAX_ENTRIES,
  isAgentLocalMediaRequest,
  type AgentLocalMediaDatedEntry,
  type AgentLocalMediaEntry,
  type AgentLocalMediaResult,
} from '../shared/agent-local-media.ts';
import { resolveAgentMediaPath } from './local-path-import.ts';
import { directoryMediaKind } from './directory-watch-import.ts';
import { mediaDate } from './media-date.ts';
import { mediaYearOverview, sampleMonth } from './media-year.ts';

/** Photos and videos only, oldest first. */
async function withDates(entries: readonly AgentLocalMediaEntry[]): Promise<AgentLocalMediaDatedEntry[]> {
  const dated = await Promise.all(entries.flatMap((entry) => (
    entry.kind === 'image' || entry.kind === 'video'
      ? [mediaDate({ path: entry.path, size: entry.size ?? 0, modifiedAt: entry.modifiedAt ?? 0 }, entry.kind)
        .then((date) => ({ ...entry, ...date }))]
      : [])));
  return dated.sort((left, right) => (left.takenAt < right.takenAt ? -1 : left.takenAt > right.takenAt ? 1 : 0));
}

export async function browseLocalMedia(request: unknown): Promise<AgentLocalMediaResult> {
  if (!isAgentLocalMediaRequest(request)) throw new Error('invalid local media browse request');
  const root = await resolveAgentMediaPath(request.path ?? homedir());
  const query = (request.query ?? '').toLocaleLowerCase();
  let entries: AgentLocalMediaEntry[] = [];
  const errors: Array<{ path: string; error: string }> = [];
  const queue = [{ path: root, depth: 0 }];
  let scanned = 0;
  let truncated = false;
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]!;
    try {
      // Re-check explicit roots before opening each directory.
      const directory = await resolveAgentMediaPath(current.path);
      const handle = await opendir(directory);
      for await (const entry of handle) {
        if (++scanned > AGENT_LOCAL_MEDIA_MAX_ENTRIES) { truncated = true; break; }
        if (entry.isSymbolicLink()) continue;
        const path = join(directory, entry.name);
        if (entry.isDirectory() && request.recursive) {
          if (current.depth < 12) queue.push({ path, depth: current.depth + 1 });
          else truncated = true;
        }
        const kind = entry.isDirectory() ? 'directory' : entry.isFile() ? directoryMediaKind(entry.name) : undefined;
        if (!kind || (request.kind && kind !== request.kind)
          || !relative(root, path).toLocaleLowerCase().includes(query)) continue;
        try {
          const info = await stat(await resolveAgentMediaPath(path));
          entries.push({ path, name: entry.name, kind,
            ...(kind === 'directory' ? {} : { size: info.size, modifiedAt: info.mtimeMs }),
          });
        } catch (error) {
          errors.push({ path, error: error instanceof Error ? error.message : String(error) });
        }
      }
    } catch (error) {
      if (index === 0) throw error;
      errors.push({ path: current.path, error: error instanceof Error ? error.message : String(error) });
    }
    if (scanned > AGENT_LOCAL_MEDIA_MAX_ENTRIES) break;
  }
  entries.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  if (request.year !== undefined) {
    const dated = await withDates(entries);
    if (request.month === undefined) {
      return { path: root, overview: mediaYearOverview(dated, request.year, request.shots), entries: [],
        nextOffset: null, truncated, errors: errors.slice(0, 50),
      };
    }
    const month = `${request.year}-${String(request.month).padStart(2, '0')}`;
    const taken = dated.filter((entry) => entry.takenAt.startsWith(month));
    // Long pages are archived before the agent sees them; it has takenAt instead of these.
    entries = (request.shots === undefined ? taken : sampleMonth(taken, request.shots))
      .map(({ size: _size, modifiedAt: _modifiedAt, ...entry }) => entry);
  }
  const offset = request.offset ?? 0;
  const end = offset + (request.limit ?? 100);
  return { path: root, entries: entries.slice(offset, end),
    nextOffset: end < entries.length ? end : null, truncated, errors: errors.slice(0, 50),
  };
}

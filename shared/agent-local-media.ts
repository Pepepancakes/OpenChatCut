import type { DirectoryImportMediaKind } from './directory-import';

export const AGENT_LOCAL_MEDIA_CHANNEL = 'openchatcut:browse-local-media';
export const AGENT_LOCAL_MEDIA_MAX_ENTRIES = 10_000;

export interface AgentLocalMediaRequest {
  readonly path?: string;
  readonly query?: string;
  readonly kind?: DirectoryImportMediaKind;
  readonly recursive?: boolean;
  /** Work out when each photo and video was taken, and keep only this year. */
  readonly year?: number;
  /** With `year`: list that month's files in date order instead of the overview. */
  readonly month?: number;
  /** With `year`: how many shots the overview shares out. With `month` too: how many files to list, spread over its days. */
  readonly shots?: number;
  readonly offset?: number;
  readonly limit?: number;
}

/** Local wall-clock time a file was taken, and what said so. `modified` is a guess. */
export interface MediaDate {
  /** `YYYY-MM-DDTHH:MM:SS` */
  readonly takenAt: string;
  readonly dateSource: 'camera' | 'filename' | 'modified';
}

/** A run of consecutive days with media, such as a trip or a birthday. */
export interface MediaOccasion {
  readonly from: string;
  readonly to: string;
  readonly files: number;
  readonly suggestedShots: number;
}

export interface MediaMonth {
  readonly month: number;
  readonly videos: number;
  readonly photos: number;
  /** Days with at least one file. */
  readonly days: number;
  /** Files placed here only by modified time; not counted in any other field. */
  readonly unsureFiles: number;
  readonly suggestedShots: number;
  readonly occasionCount: number;
  /** Only those with a suggested shot, to keep the overview short. */
  readonly occasions: readonly MediaOccasion[];
}

export interface MediaYearOverview {
  readonly year: number;
  readonly requestedShots: number;
  /** Lower than requested when the year has too few different days. */
  readonly suggestedShots: number;
  /** Files per year taken, plus `unsure` for those dated only by modified time. */
  readonly filesPerYear: Readonly<Record<string, number>>;
  readonly months: readonly MediaMonth[];
}

export interface AgentLocalMediaEntry extends Partial<MediaDate> {
  readonly path: string;
  readonly name: string;
  readonly kind: DirectoryImportMediaKind | 'directory';
  readonly size?: number;
  readonly modifiedAt?: number;
}

export type AgentLocalMediaDatedEntry = AgentLocalMediaEntry & MediaDate;

export interface AgentLocalMediaResult {
  readonly path: string;
  readonly overview?: MediaYearOverview;
  readonly entries: readonly AgentLocalMediaEntry[];
  readonly nextOffset: number | null;
  readonly truncated: boolean;
  readonly errors: readonly { path: string; error: string }[];
}

function optionalInteger(value: unknown, min: number, max: number): boolean {
  return value === undefined || (Number.isInteger(value) && Number(value) >= min && Number(value) <= max);
}

export function isAgentLocalMediaRequest(value: unknown): value is AgentLocalMediaRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (v.path === undefined || (typeof v.path === 'string' && v.path.length > 0 && v.path.length < 4096))
    && (v.query === undefined || (typeof v.query === 'string' && v.query.length <= 256))
    && (v.kind === undefined || (typeof v.kind === 'string' && ['video', 'audio', 'image', 'gif', 'svg'].includes(v.kind)))
    && (v.recursive === undefined || typeof v.recursive === 'boolean')
    && optionalInteger(v.year, 1990, 2100)
    && optionalInteger(v.month, 1, 12)
    && optionalInteger(v.shots, 1, 500)
    && (v.year !== undefined || (v.month === undefined && v.shots === undefined))
    && (v.offset === undefined || (Number.isInteger(v.offset) && Number(v.offset) >= 0 && Number(v.offset) <= AGENT_LOCAL_MEDIA_MAX_ENTRIES))
    && (v.limit === undefined || (Number.isInteger(v.limit) && Number(v.limit) >= 1 && Number(v.limit) <= 200));
}

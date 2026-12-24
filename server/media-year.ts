// Shares the shots of a year-in-review video across the months, and inside each
// month across its occasions, so that one well-photographed trip cannot fill it.
import type {
  AgentLocalMediaDatedEntry, MediaMonth, MediaOccasion, MediaYearOverview,
} from '../shared/agent-local-media.ts';

export const DEFAULT_YEAR_SHOTS = 40;
/** More than this from one day and shots start to repeat each other. */
const SHOTS_PER_DAY = 3;
const DAY_MS = 86_400_000;

interface Share {
  readonly days: number;
  readonly files: number;
  readonly capacity: number;
  shots: number;
}

function capacityOf(files: number, days: number): number {
  return Math.min(files, days * SHOTS_PER_DAY);
}

/** Even split: one shot each per round, busiest first when a round runs short. */
function shareAcrossMonths(months: readonly Share[], shots: number): void {
  const active = months.filter((month) => month.capacity > 0).sort((a, b) => b.days - a.days);
  // Quiet months free up shots; a busy one may take some, but not all of them.
  const ceiling = Math.ceil(2 * shots / Math.max(1, active.length));
  let left = shots;
  for (let round = 0; round < ceiling && left > 0; round += 1) {
    for (const month of active) {
      if (left > 0 && month.shots < month.capacity) { month.shots += 1; left -= 1; }
    }
  }
}

/** Longer occasions get more, then fuller ones, but at most half the month while others have material. */
function shareAcrossOccasions(occasions: readonly Share[], shots: number): void {
  const half = Math.ceil(shots / 2);
  for (let given = 0; given < shots; given += 1) {
    const open = occasions.filter((occasion) => occasion.shots < occasion.capacity);
    const underHalf = open.filter((occasion) => occasion.shots < half);
    const next = (underHalf.length ? underHalf : open)
      .reduce<Share | null>((best, occasion) => {
        if (!best) return occasion;
        const claim = Math.sqrt(occasion.days) / (occasion.shots + 1) - Math.sqrt(best.days) / (best.shots + 1);
        return claim > 0 || (claim === 0 && occasion.files > best.files) ? occasion : best;
      }, null);
    if (!next) return;
    next.shots += 1;
  }
}

/** Runs of consecutive days with media. A trip is one run; so is a birthday. */
function occasionsOf(entries: readonly AgentLocalMediaDatedEntry[]): Array<Share & { from: string; to: string }> {
  const perDay = new Map<string, number>();
  for (const entry of entries) {
    const day = entry.takenAt.slice(0, 10);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  const runs: Array<{ from: string; to: string; files: number; days: number }> = [];
  for (const [day, files] of [...perDay].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const last = runs.at(-1);
    if (last && Date.parse(day) - Date.parse(last.to) <= DAY_MS) {
      last.to = day;
      last.files += files;
      last.days += 1;
    } else {
      runs.push({ from: day, to: day, files, days: 1 });
    }
  }
  return runs.map((run) => ({ ...run, capacity: capacityOf(run.files, run.days), shots: 0 }));
}

/** `count` indexes spread evenly over `length` places. */
function spread(length: number, count: number): number[] {
  return Array.from({ length: Math.min(length, count) }, (_, index) => (
    Math.floor((index + 0.5) * length / Math.min(length, count))));
}

/**
 * At most `count` of a month's files, shared over its occasions and then over
 * the days of each, so a month of hundreds can be looked at in one go.
 */
export function sampleMonth(
  dated: readonly AgentLocalMediaDatedEntry[], count: number,
): AgentLocalMediaDatedEntry[] {
  const sure = dated.filter((entry) => entry.dateSource !== 'modified');
  const occasions = occasionsOf(sure).map((occasion) => ({ ...occasion, capacity: occasion.files }));
  shareAcrossOccasions(occasions, count);
  return occasions.flatMap((occasion) => {
    const perDay = new Map<string, AgentLocalMediaDatedEntry[]>();
    for (const entry of sure) {
      const day = entry.takenAt.slice(0, 10);
      if (day >= occasion.from && day <= occasion.to) perDay.set(day, [...(perDay.get(day) ?? []), entry]);
    }
    const days = [...perDay.values()];
    const chosen = spread(days.length, occasion.shots).map((index) => ({ files: days[index]!, shots: 0 }));
    for (let left = occasion.shots; left > 0;) {
      for (const day of chosen) {
        if (left > 0 && day.shots < day.files.length) { day.shots += 1; left -= 1; }
      }
    }
    return chosen.flatMap((day) => spread(day.files.length, day.shots).map((index) => day.files[index]!));
  });
}

export function mediaYearOverview(
  dated: readonly AgentLocalMediaDatedEntry[],
  year: number,
  shots: number = DEFAULT_YEAR_SHOTS,
): MediaYearOverview {
  const filesPerYear: Record<string, number> = {};
  for (const entry of dated) {
    const key = entry.dateSource === 'modified' ? 'unsure' : entry.takenAt.slice(0, 4);
    filesPerYear[key] = (filesPerYear[key] ?? 0) + 1;
  }
  const months = Array.from({ length: 12 }, (_, index) => {
    const prefix = `${year}-${String(index + 1).padStart(2, '0')}`;
    const all = dated.filter((entry) => entry.takenAt.startsWith(prefix));
    // A batch of downloads shares one modified day and would pass for a big event.
    const sure = all.filter((entry) => entry.dateSource !== 'modified');
    const occasions = occasionsOf(sure);
    const days = occasions.reduce((sum, occasion) => sum + occasion.days, 0);
    return {
      month: index + 1, all, files: sure.length, sure, occasions, days,
      capacity: occasions.reduce((sum, occasion) => sum + occasion.capacity, 0),
      shots: 0,
    };
  });
  shareAcrossMonths(months, shots);
  for (const month of months) shareAcrossOccasions(month.occasions, month.shots);
  return {
    year,
    requestedShots: shots,
    suggestedShots: months.reduce((sum, month) => sum + month.shots, 0),
    filesPerYear,
    months: months.map((month): MediaMonth => ({
      month: month.month,
      videos: month.sure.filter((entry) => entry.kind === 'video').length,
      photos: month.sure.filter((entry) => entry.kind === 'image').length,
      days: month.days,
      unsureFiles: month.all.length - month.sure.length,
      suggestedShots: month.shots,
      occasionCount: month.occasions.length,
      occasions: month.occasions.filter((occasion) => occasion.shots > 0).map((occasion): MediaOccasion => ({
        from: occasion.from, to: occasion.to, files: occasion.files, suggestedShots: occasion.shots,
      })),
    })),
  };
}

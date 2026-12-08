import { Controller, Get, Inject, Param } from '@nestjs/common';
import type { VisionPlayerResult } from '@faa/contracts';
import { RequirePermissions } from '../auth/permissions.decorator';
import { AnalysisStore } from './analysis.store';

interface PlayerSessionEntry {
  jobId: string;
  createdAt: string;
  videoPath: string;
  player: VisionPlayerResult;
}

@Controller('players')
export class PlayerAnalysisController {
  constructor(@Inject(AnalysisStore) private readonly store: AnalysisStore) {}

  @Get(':id/analysis')
  @RequirePermissions('player:read')
  async playerAnalysis(@Param('id') playerId: string) {
    const byJob = new Map<string, PlayerSessionEntry[]>();
    for (const entry of await this.sessionsFor(playerId)) {
      const group = byJob.get(entry.jobId) ?? [];
      group.push(entry);
      byJob.set(entry.jobId, group);
    }

    const sessions = await Promise.all(
      [...byJob.values()].map(async (group) => {
        const first = group[0];
        const job = await this.store.get(first.jobId);
        const trackIds = new Set(group.map((entry) => entry.player.trackId));
        return {
          jobId: first.jobId,
          createdAt: first.createdAt,
          videoPath: first.videoPath,
          players: group.map((entry) => entry.player),
          clips:
            job?.result?.clips.filter(
              (clip) =>
                clip.playerId === playerId ||
                (clip.trackId !== null &&
                  clip.trackId !== undefined &&
                  trackIds.has(clip.trackId)),
            ) ?? [],
        };
      }),
    );

    return { playerId, sessions };
  }

  /**
   * ملخّص طولي للاعب عبر كل الجلسات.
   *
   * القاعدة المعمارية: Python يملك مقاييس الفيديو الخام، وTypeScript يملك
   * التجميع الطولي. لا نعيد حساب أي مقياس هنا، بل نجمع مخرجات Python فقط.
   */
  @Get(':id/summary')
  @RequirePermissions('player:read')
  async playerSummary(@Param('id') playerId: string) {
    // جلسة واحدة لكل مهمة، حتى لو رُبط أكثر من مسار باللاعب في نفس المهمة.
    const perJob = new Map<string, PlayerSessionEntry>();
    for (const entry of await this.sessionsFor(playerId)) {
      if (!perJob.has(entry.jobId)) perJob.set(entry.jobId, entry);
    }
    const entries = [...perJob.values()];

    if (entries.length === 0) {
      return {
        playerId,
        sessionCount: 0,
        totals: null,
        averages: null,
        peaks: null,
        lastSessionAt: null,
        trend: null,
      };
    }

    const totals = {
      distanceM: 0,
      sprints: 0,
      passes: 0,
      passesReceived: 0,
      shots: 0,
      dribbles: 0,
      recoveries: 0,
      challengesWon: 0,
      headers: 0,
      jumps: 0,
      kicks: 0,
    };
    let speedSum = 0;
    let possessionSum = 0;
    let maxSpeed = 0;
    let maxShotSpeed = 0;

    for (const entry of entries) {
      const m = entry.player.metrics;
      totals.distanceM += m.totalDistanceM;
      totals.sprints += m.sprintCount;
      totals.passes += m.passes;
      totals.passesReceived += m.passesReceived;
      totals.shots += m.shots;
      totals.dribbles += m.dribbles;
      totals.recoveries += m.recoveries;
      totals.challengesWon += m.challengesWon;
      totals.headers += m.headers;
      totals.jumps += m.jumps;
      totals.kicks += m.kickEvents;
      speedSum += m.avgSpeedMps;
      possessionSum += m.possessionPct;
      maxSpeed = Math.max(maxSpeed, m.maxSpeedMps);
      maxShotSpeed = Math.max(maxShotSpeed, m.maxShotSpeedMps);
    }

    const count = entries.length;
    const latest = entries[0];
    const previous = entries[1];

    return {
      playerId,
      sessionCount: count,
      totals: {
        distanceM: round(totals.distanceM, 1),
        sprints: totals.sprints,
        passes: totals.passes,
        passesReceived: totals.passesReceived,
        shots: totals.shots,
        dribbles: totals.dribbles,
        recoveries: totals.recoveries,
        challengesWon: totals.challengesWon,
        headers: totals.headers,
        jumps: totals.jumps,
        kicks: totals.kicks,
      },
      averages: {
        avgSpeedMps: round(speedSum / count, 2),
        possessionPct: round(possessionSum / count, 1),
      },
      peaks: {
        maxSpeedMps: round(maxSpeed, 2),
        maxShotSpeedMps: round(maxShotSpeed, 2),
      },
      lastSessionAt: latest.createdAt,
      trend: previous
        ? {
            maxSpeedDelta: round(
              latest.player.metrics.maxSpeedMps - previous.player.metrics.maxSpeedMps,
              2,
            ),
            distanceDelta: round(
              latest.player.metrics.totalDistanceM - previous.player.metrics.totalDistanceM,
              1,
            ),
            sessionsCompared: 2,
          }
        : null,
    };
  }

  /** كل المسارات المربوطة باللاعب في الجلسات المكتملة، الأحدث أولًا. */
  private async sessionsFor(playerId: string): Promise<PlayerSessionEntry[]> {
    const jobs = await this.store.list();
    return jobs
      .filter((job) => job.status === 'done' && job.result)
      .flatMap((job) =>
        (job.result?.players ?? [])
          .filter((player) => player.playerId === playerId)
          .map((player) => ({
            jobId: job.id,
            createdAt: job.createdAt,
            videoPath: job.videoPath,
            player,
          })),
      );
  }
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

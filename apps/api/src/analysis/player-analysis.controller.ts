import { Controller, Get, Param } from '@nestjs/common';
import { AnalysisStore } from './analysis.store';

@Controller('players')
export class PlayerAnalysisController {
  constructor(private readonly store: AnalysisStore) {}

  @Get(':id/analysis')
  playerAnalysis(@Param('id') playerId: string) {
    const sessions = this.store
      .list()
      .filter((job) => job.result?.players.some((p) => p.playerId === playerId))
      .map((job) => {
        const players = job.result?.players.filter((p) => p.playerId === playerId) ?? [];
        const trackIds = new Set(players.map((p) => p.trackId));
        return {
          jobId: job.id,
          createdAt: job.createdAt,
          videoPath: job.videoPath,
          players,
          clips:
            job.result?.clips.filter(
              (clip) => clip.playerId === playerId || (clip.trackId !== null && clip.trackId !== undefined && trackIds.has(clip.trackId)),
            ) ?? [],
        };
      });

    return { playerId, sessions };
  }
}

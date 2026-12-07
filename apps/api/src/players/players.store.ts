import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export interface PlayerRecord {
  id: string;
  academyId: string;
  firstName: string;
  lastName: string;
  jerseyNumber: number;
  team?: string;
  position?: string;
  createdAt: string;
}

export interface CreatePlayerInput {
  academyId: string;
  firstName: string;
  lastName: string;
  jerseyNumber: number;
  team?: string;
  position?: string;
}

@Injectable()
export class PlayersStore {
  private readonly players = new Map<string, PlayerRecord>();

  list(academyId?: string): PlayerRecord[] {
    const all = [...this.players.values()];
    return academyId ? all.filter((p) => p.academyId === academyId) : all;
  }

  get(id: string): PlayerRecord {
    const player = this.players.get(id);
    if (!player) {
      throw new NotFoundException(`اللاعب غير موجود: ${id}`);
    }
    return player;
  }

  findByJersey(academyId: string, jerseyNumber: number): PlayerRecord | undefined {
    return this.list(academyId).find((p) => p.jerseyNumber === jerseyNumber);
  }

  create(input: CreatePlayerInput): PlayerRecord {
    const player: PlayerRecord = {
      id: randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.players.set(player.id, player);
    return player;
  }
}

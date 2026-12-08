import { describe, expect, it } from 'vitest';
import type { InjuryRecord } from './api';
import {
  daysOut,
  isActiveInjury,
  RTP_STAGE_LABELS,
  SEVERITY_LABELS,
  summarizeInjuries,
} from './injuries';

const TODAY = new Date('2026-12-08T00:00:00Z');

function injury(overrides: Partial<InjuryRecord> = {}): InjuryRecord {
  return {
    id: 'i1',
    academyId: 'acad-1',
    playerId: 'player-1',
    diagnosis: 'شد عضلي',
    onsetDate: '2026-11-28',
    rtpStage: 0,
    createdAt: '2026-11-28T10:00:00Z',
    updatedAt: '2026-11-28T10:00:00Z',
    ...overrides,
  };
}

describe('injuries helpers', () => {
  it('has a full RTP ladder and Arabic severity labels', () => {
    expect(RTP_STAGE_LABELS).toHaveLength(6);
    expect(RTP_STAGE_LABELS[5]).toBe('جاهز للمباراة');
    expect(SEVERITY_LABELS.moderate).toBe('متوسطة');
  });

  it('treats injuries without a return date as active', () => {
    expect(isActiveInjury(injury())).toBe(true);
    expect(isActiveInjury(injury({ returnDate: '2026-12-05' }))).toBe(false);
  });

  it('computes days out for active and returned injuries', () => {
    expect(daysOut(injury(), TODAY)).toBe(10);
    expect(
      daysOut(injury({ returnDate: '2026-12-04', daysLost: 6 }), TODAY),
    ).toBe(6);
    expect(daysOut(injury({ onsetDate: 'bad' }), TODAY)).toBeNull();
  });

  it('summarizes active count and total days lost', () => {
    const overview = summarizeInjuries(
      [
        injury(),
        injury({ id: 'i2', returnDate: '2026-12-01', daysLost: 3 }),
      ],
      TODAY,
    );
    expect(overview).toEqual({ active: 1, total: 2, totalDaysLost: 13 });
  });
});

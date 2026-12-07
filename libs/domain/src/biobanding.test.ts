import { describe, expect, it } from 'vitest';
import {
  assignBioBand,
  bandAdvice,
  bandLoadMultiplier,
  bioBandFromOffset,
  groupByBioBand,
} from './biobanding';

describe('bio-banding', () => {
  it('classifies maturity offsets into bands', () => {
    expect(bioBandFromOffset(-2)).toBe('pre_phv');
    expect(bioBandFromOffset(-0.5)).toBe('around_phv');
    expect(bioBandFromOffset(0.3)).toBe('around_phv');
    expect(bioBandFromOffset(1.2)).toBe('post_phv');
    expect(bioBandFromOffset(2.5)).toBe('mature');
  });

  it('assigns a full band record', () => {
    const a = assignBioBand('p1', 14.5, -1.3);
    expect(a.band).toBe('pre_phv');
    expect(a.bandLabel).toContain('قبل');
  });

  it('groups a roster into non-empty bands', () => {
    const roster = [
      assignBioBand('p1', 14, -2),
      assignBioBand('p2', 14.2, -1.2),
      assignBioBand('p3', 14.5, 0.2),
      assignBioBand('p4', 15, 2.2),
    ];
    const groups = groupByBioBand(roster);
    const bands = groups.map((g) => g.band);
    expect(bands).toContain('pre_phv');
    expect(bands).toContain('around_phv');
    expect(bands).toContain('mature');
    expect(groups[0].players[0].playerId).toBe('p1');
  });

  it('load multipliers reflect growth stage', () => {
    expect(bandLoadMultiplier('pre_phv')).toBe(0.6);
    expect(bandLoadMultiplier('mature')).toBe(1.0);
    expect(bandLoadMultiplier('around_phv')).toBeLessThan(1);
  });

  it('provides Arabic coach advice per band', () => {
    for (const band of ['pre_phv', 'around_phv', 'post_phv', 'mature'] as const) {
      expect(bandAdvice(band).length).toBeGreaterThan(10);
    }
  });
});

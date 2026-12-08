import { describe, expect, it } from 'vitest';
import {
  ageInYears,
  buildMaturityProfile,
  isInPHVWindow,
  maturationLoadFactor,
  maturityOffset,
  predictedAdultHeight,
} from './maturation';

describe('maturation math', () => {
  it('computes chronological age', () => {
    const dob = new Date('2010-01-01T00:00:00Z');
    const ref = new Date('2026-01-01T00:00:00Z');
    expect(ageInYears(dob, ref)).toBeCloseTo(16, 1);
  });

  it('predicts adult height with Tanner mid-parental (male)', () => {
    const predicted = predictedAdultHeight('male', 178, 162);
    // (178 + 162 + 13) / 2 = 176.5
    expect(predicted).toBeCloseTo(176.5, 1);
  });

  it('predicts adult height with Tanner mid-parental (female)', () => {
    const predicted = predictedAdultHeight('female', 176, 160);
    // (176 + 160 - 13) / 2 = 161.5
    expect(predicted).toBeCloseTo(161.5, 1);
  });

  it('maturity offset is negative for young pre-PHV athletes', () => {
    const offset = maturityOffset('male', 13, 152, 79, 73, 42);
    expect(offset).toBeLessThan(0);
  });

  it('PHV window detection', () => {
    expect(isInPHVWindow(0)).toBe(true);
    expect(isInPHVWindow(0.4)).toBe(true);
    expect(isInPHVWindow(1.2)).toBe(false);
    expect(isInPHVWindow(-1)).toBe(false);
  });

  it('builds a full maturity profile', () => {
    const profile = buildMaturityProfile({
      sex: 'male',
      dob: new Date('2010-06-01T00:00:00Z'),
      refDate: new Date('2026-06-01T00:00:00Z'),
      heightCm: 172,
      sittingHeightCm: 90,
      weightKg: 58,
      fatherHeightCm: 180,
      motherHeightCm: 164,
    });
    expect(profile.ageYears).toBeCloseTo(16, 1);
    // (180 + 164 + 13) / 2 = 178.5
    expect(profile.predictedAdultHeightCm).toBeCloseTo(178.5, 1);
    // 172 / 178.5 = 96.4%
    expect(profile.percentageAdultHeight).toBeCloseTo(96.4, 1);
    expect(profile.inPhvWindow).toEqual(expect.any(Boolean));
  });

  it('adjusts training load by maturity zone', () => {
    expect(maturationLoadFactor(-1.2)).toEqual({ zone: 'pre_phv', factor: 0.85 });
    expect(maturationLoadFactor(0)).toEqual({ zone: 'phv_window', factor: 0.8 });
    expect(maturationLoadFactor(0.5)).toEqual({ zone: 'phv_window', factor: 0.8 });
    expect(maturationLoadFactor(1.1)).toEqual({ zone: 'post_phv', factor: 1.0 });
  });
});

import { describe, expect, it } from 'vitest';
import { buildCalibration, toVideoPoint } from './calibration';

describe('toVideoPoint', () => {
  const rect = { left: 100, top: 50, width: 640, height: 360 };

  it('scales element clicks to the natural video size', () => {
    // المنتصف → منتصف 1920×1080
    expect(toVideoPoint(100 + 320, 50 + 180, rect, 1920, 1080)).toEqual({
      x: 960,
      y: 540,
    });
    // أعلى اليسار
    expect(toVideoPoint(100, 50, rect, 1920, 1080)).toEqual({ x: 0, y: 0 });
  });

  it('clamps clicks outside the video bounds', () => {
    expect(toVideoPoint(0, 0, rect, 1000, 500)).toEqual({ x: 0, y: 0 });
    expect(toVideoPoint(10_000, 10_000, rect, 1000, 500)).toEqual({
      x: 1000,
      y: 500,
    });
  });

  it('returns zero for degenerate sizes', () => {
    expect(toVideoPoint(10, 10, { ...rect, width: 0 }, 100, 100)).toEqual({
      x: 0,
      y: 0,
    });
    expect(toVideoPoint(10, 10, rect, 0, 100)).toEqual({ x: 0, y: 0 });
  });
});

describe('buildCalibration', () => {
  const points = [
    { x: 10, y: 20 },
    { x: 30, y: 20 },
    { x: 30, y: 40 },
    { x: 10, y: 40 },
  ];

  it('builds the payload when 4 points and positive dimensions exist', () => {
    expect(buildCalibration(points, 105, 68)).toEqual({
      pointsPx: [
        [10, 20],
        [30, 20],
        [30, 40],
        [10, 40],
      ],
      pitchLengthM: 105,
      pitchWidthM: 68,
    });
  });

  it('returns undefined for incomplete points or invalid dimensions', () => {
    expect(buildCalibration(points.slice(0, 3), 105, 68)).toBeUndefined();
    expect(buildCalibration(points, 0, 68)).toBeUndefined();
    expect(buildCalibration(points, 105, Number.NaN)).toBeUndefined();
  });
});

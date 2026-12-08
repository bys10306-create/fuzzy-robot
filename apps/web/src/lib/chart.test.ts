import { describe, expect, it } from 'vitest';
import { scaleSeries, toPolyline } from './chart';

describe('scaleSeries', () => {
  it('returns [] for empty values', () => {
    expect(scaleSeries([], 100, 50)).toEqual([]);
  });

  it('scales into the drawing box with padding and flips y', () => {
    const points = scaleSeries([0, 10], 100, 50, 5);
    expect(points[0]).toEqual({ x: 5, y: 45 });
    expect(points[1]).toEqual({ x: 95, y: 5 });
  });

  it('centers flat series and single points', () => {
    expect(scaleSeries([3, 3, 3], 100, 50)).toEqual([
      { x: 2, y: 25 },
      { x: 50, y: 25 },
      { x: 98, y: 25 },
    ]);
    expect(scaleSeries([3], 100, 50)).toEqual([{ x: 50, y: 25 }]);
  });
});

describe('toPolyline', () => {
  it('formats points for an SVG polyline', () => {
    expect(
      toPolyline([
        { x: 1, y: 2 },
        { x: 3.25, y: 4.5 },
      ]),
    ).toBe('1.0,2.0 3.3,4.5');
  });
});

// Bio-banding: grouping players by biological maturity (not chronological age).
// Uses maturity offset (Mirwald) to place players in growth bands.

export type BioBand = 'pre_phv' | 'around_phv' | 'post_phv' | 'mature';

export interface BioBandAssignment {
  playerId: string;
  chronologicalAge: number;
  maturityOffsetYears: number; // years from PHV (negative = pre)
  band: BioBand;
  bandLabel: string;
}

/**
 * Classify a player into a biological maturity band.
 * Mirwald maturity offset interpretation:
 *   < -1.0       : clearly pre-PHV
 *   -1.0 .. +0.5 : around PHV (growth spurt window)
 *   +0.5 .. +2.0 : post-PHV (rapid gains but not mature)
 *   >= +2.0      : biologically mature
 */
export function bioBandFromOffset(offsetYears: number): BioBand {
  if (offsetYears < -1.0) return 'pre_phv';
  if (offsetYears <= 0.5) return 'around_phv';
  if (offsetYears < 2.0) return 'post_phv';
  return 'mature';
}

export const BIO_BAND_LABELS: Record<BioBand, string> = {
  pre_phv: 'قبل طفرة النمو (Pre-PHV)',
  around_phv: 'في نافذة طفرة النمو',
  post_phv: 'بعد طفرة النمو (Post-PHV)',
  mature: 'مكتمل النمو بيولوجياً',
};

export function assignBioBand(
  playerId: string,
  chronologicalAge: number,
  maturityOffsetYears: number,
): BioBandAssignment {
  const band = bioBandFromOffset(maturityOffsetYears);
  return {
    playerId,
    chronologicalAge: Number(chronologicalAge.toFixed(2)),
    maturityOffsetYears: Number(maturityOffsetYears.toFixed(2)),
    band,
    bandLabel: BIO_BAND_LABELS[band],
  };
}

export interface BioBandingGroup {
  band: BioBand;
  players: BioBandAssignment[];
}

/**
 * Groups a roster into bio-bands so training/competition can be organized by
 * biological maturity rather than age category (fairer + injury-preventive).
 */
export function groupByBioBand(assignments: BioBandAssignment[]): BioBandingGroup[] {
  const order: BioBand[] = ['pre_phv', 'around_phv', 'post_phv', 'mature'];
  return order
    .map((band) => ({
      band,
      players: assignments.filter((a) => a.band === band),
    }))
    .filter((g) => g.players.length > 0);
}

/**
 * Recommended training-load multiplier per band (relative to mature baseline).
 * Pre-PHV players should carry ~60% load; around-PHV 80%; post-PHV 90%.
 */
export function bandLoadMultiplier(band: BioBand): number {
  switch (band) {
    case 'pre_phv': return 0.6;
    case 'around_phv': return 0.8;
    case 'post_phv': return 0.9;
    case 'mature': return 1.0;
  }
}

/** Human-readable advice for the band (coach-facing, Arabic). */
export function bandAdvice(band: BioBand): string {
  switch (band) {
    case 'pre_phv':
      return 'ركّز على التكنيك والسرعة المهارية؛ الحمل 60% من المعتاد؛ تجنّب أحمال القوة القصوى';
    case 'around_phv':
      return 'مراقبة النمو أسبوعياً؛ الحمل 80%؛ توفير وقت تعافٍ إضافي؛ تنبّه لارتفاع خطر إصابات النمو';
    case 'post_phv':
      return 'بدء القوة بشكل تدريجي؛ الحمل 90%؛ تتبّع الاستجابة للحمل (ACWR) بانتظام';
    case 'mature':
      return 'حمل كامل مع مراقبة ACWR ومنع الإصابات؛ مناسبة للعب التنافسي العالي';
  }
}

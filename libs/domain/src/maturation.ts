// Growth & maturation modelling (PHV - Peak Height Velocity)
// Based on the Khamis-Roche and Mirwald equations for predicted adult height
// and maturity offset in male/female adolescent athletes.

/**
 * Mirwald et al. (2002) maturity offset prediction.
 * Returns years from PHV (negative = pre-PHV, positive = post-PHV).
 */
export function maturityOffset(
  sex: 'male' | 'female',
  ageYears: number,
  heightCm: number,
  sittingHeightCm: number,
  legLengthCm: number,
  weightKg: number,
): number {
  const y = ageYears;
  const h = heightCm;
  const sh = sittingHeightCm;
  const ll = legLengthCm;
  const w = weightKg;

  if (sex === 'male') {
    return (
      -9.236 +
      0.0002708 * (ll * sh) +
      -0.001663 * (y * ll) +
      0.007216 * (y * sh) +
      0.02292 * (w / h * 100)
    );
  }
  return (
    -9.376 +
    0.0001882 * (ll * sh) +
    0.0022 * (y * ll) +
    0.005841 * (y * sh) -
    0.002658 * (y * w) +
    0.07693 * (w / h * 100)
  );
}

/** Chronological age in years from DOB to a reference date. */
export function ageInYears(dob: Date, ref: Date = new Date()): number {
  const ms = ref.getTime() - dob.getTime();
  return ms / (365.25 * 24 * 60 * 60 * 1000);
}

/**
 * Predicted adult height using the Tanner mid-parental (target height) method.
 * Tanner JM et al. (1970): adjust the mid-parental average by ±13 cm (the
 * typical male-female adult height difference).
 *   Boys:  (father + mother + 13) / 2
 *   Girls: (father + mother - 13) / 2
 * Confidence band ~ ±8.5 cm (95%).
 */
export function predictedAdultHeight(
  sex: 'male' | 'female',
  fatherHeightCm: number,
  motherHeightCm: number,
): number {
  return sex === 'male'
    ? (fatherHeightCm + motherHeightCm + 13) / 2
    : (fatherHeightCm + motherHeightCm - 13) / 2;
}

/** Whether the player's predicted maturity status is "peak velocity window". */
export function isInPHVWindow(maturityOffsetYears: number): boolean {
  return maturityOffsetYears >= -0.5 && maturityOffsetYears <= 0.5;
}

export type MaturityZone = 'pre_phv' | 'phv_window' | 'post_phv';

export interface LoadAdjustment {
  zone: MaturityZone;
  /** معامل ضرب الحمل التدريبي الموصى به (0..1+). */
  factor: number;
}

/**
 * Recommended training-load multiplier by maturity status.
 *
 * Rationale: pre-PHV players are often grouped with more mature peers, so we
 * cap load; during the PHV window injury risk rises (rapid growth spurts), so
 * the cap is tightest; post-PHV returns to normal. This is a conservative
 * baseline, not a medical prescription.
 */
export function maturationLoadFactor(maturityOffsetYears: number): LoadAdjustment {
  if (maturityOffsetYears < -0.5) return { zone: 'pre_phv', factor: 0.85 };
  if (maturityOffsetYears <= 0.5) return { zone: 'phv_window', factor: 0.8 };
  return { zone: 'post_phv', factor: 1.0 };
}

export interface MaturityProfile {
  ageYears: number;
  maturityOffsetYears: number;
  predictedAdultHeightCm: number;
  percentageAdultHeight: number;
  inPhvWindow: boolean;
}

/**
 * Full maturation snapshot for a player based on latest measurements.
 */
export function buildMaturityProfile(params: {
  sex: 'male' | 'female';
  dob: Date;
  refDate: Date;
  heightCm: number;
  sittingHeightCm: number;
  weightKg: number;
  fatherHeightCm: number;
  motherHeightCm: number;
}): MaturityProfile {
  const {
    sex, dob, refDate, heightCm, sittingHeightCm, weightKg,
    fatherHeightCm, motherHeightCm,
  } = params;

  const ageYears = ageInYears(dob, refDate);
  const legLengthCm = heightCm - sittingHeightCm;
  const offset = maturityOffset(
    sex, ageYears, heightCm, sittingHeightCm, legLengthCm, weightKg,
  );
  const predicted = predictedAdultHeight(sex, fatherHeightCm, motherHeightCm);

  return {
    ageYears: Number(ageYears.toFixed(2)),
    maturityOffsetYears: Number(offset.toFixed(2)),
    predictedAdultHeightCm: Number(predicted.toFixed(1)),
    percentageAdultHeight:
      predicted > 0 ? Number(((heightCm / predicted) * 100).toFixed(1)) : 0,
    inPhvWindow: isInPHVWindow(offset),
  };
}

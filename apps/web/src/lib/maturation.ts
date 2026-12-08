/**
 * عرض النضج البيولوجي وتوصية تعديل الحمل من أحدث قياس نمو، بمنطق المجال
 * (`@faa/domain`: معادلة Mirwald وisInPHVWindow وmaturationLoadFactor).
 */
import {
  ageInYears,
  maturationLoadFactor,
  maturityOffset,
  type MaturityZone,
} from '@faa/domain';
import type { MeasurementRecord, Player } from './api';

export interface MaturationView {
  ageYears: number;
  /** بالسنوات من ذروة النمو: سالب قبله، موجب بعده. */
  offsetYears: number;
  zone: MaturityZone;
  zoneLabel: string;
  loadFactor: number;
  loadPercent: number;
  inPhvWindow: boolean;
  measurement: MeasurementRecord;
}

export const ZONE_LABELS: Record<MaturityZone, string> = {
  pre_phv: 'قبل ذروة النمو (Pre-PHV)',
  phv_window: 'نافذة ذروة النمو (PHV)',
  post_phv: 'بعد ذروة النمو (Post-PHV)',
};

/**
 * يعيد null إن لم تتوفر قياسات كافية (طول + طول جلوس + وزن).
 *
 * ملاحظة: معادلة Mirwald المطبّقة حاليًا للذكور، لأن سجل اللاعب لا يحمل حقل
 * الجنس بعد؛ تُضاف النسخة الأنثوية عند إضافته.
 */
export function buildMaturationView(
  player: Pick<Player, 'dob'>,
  measurements: MeasurementRecord[],
  refDate = new Date(),
): MaturationView | null {
  const latest = measurements[0];
  if (
    !latest?.heightCm ||
    !latest.sittingHeightCm ||
    !latest.weightKg
  ) {
    return null;
  }
  const dob = new Date(`${player.dob}T00:00:00Z`);
  if (Number.isNaN(dob.getTime())) return null;

  const ageYears = ageInYears(dob, refDate);
  const legLengthCm = latest.heightCm - latest.sittingHeightCm;
  const offsetYears = maturityOffset(
    'male',
    ageYears,
    latest.heightCm,
    latest.sittingHeightCm,
    legLengthCm,
    latest.weightKg,
  );
  const adjustment = maturationLoadFactor(offsetYears);

  return {
    ageYears: Number(ageYears.toFixed(1)),
    offsetYears: Number(offsetYears.toFixed(2)),
    zone: adjustment.zone,
    zoneLabel: ZONE_LABELS[adjustment.zone],
    loadFactor: adjustment.factor,
    loadPercent: Math.round(adjustment.factor * 100),
    inPhvWindow: adjustment.zone === 'phv_window',
    measurement: latest,
  };
}

/** مساعدات عرض سجل الإصابات ومراحل العودة للتدريب في الويب. */
import type { InjuryRecord } from './api';

export const RTP_STAGE_LABELS = [
  'إصابة نشطة',
  'علاج وتأهيل',
  'جري خفيف',
  'تدريب فردي',
  'تدريب جماعي',
  'جاهز للمباراة',
] as const;

export const SEVERITY_LABELS: Record<string, string> = {
  minimal: 'طفيفة',
  minor: 'بسيطة',
  moderate: 'متوسطة',
  major: 'كبيرة',
  severe: 'شديدة',
};

export function isActiveInjury(injury: InjuryRecord): boolean {
  return !injury.returnDate;
}

/**
 * أيام الغياب: المسجّلة عند العودة، أو ما انقضى من تاريخ الإصابة حتى اليوم
 * إن كانت الإصابة نشطة.
 */
export function daysOut(injury: InjuryRecord, today = new Date()): number | null {
  if (injury.returnDate && injury.daysLost !== undefined) {
    return injury.daysLost;
  }
  const onset = Date.parse(`${injury.onsetDate}T00:00:00Z`);
  if (Number.isNaN(onset)) return null;
  return Math.max(0, Math.round((today.getTime() - onset) / 86_400_000));
}

export interface InjuryOverview {
  active: number;
  total: number;
  totalDaysLost: number;
}

export function summarizeInjuries(
  injuries: InjuryRecord[],
  today = new Date(),
): InjuryOverview {
  let active = 0;
  let totalDaysLost = 0;
  for (const injury of injuries) {
    if (isActiveInjury(injury)) active += 1;
    totalDaysLost += daysOut(injury, today) ?? 0;
  }
  return { active, total: injuries.length, totalDaysLost };
}

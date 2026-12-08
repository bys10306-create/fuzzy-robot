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

export const SIDE_LABELS: Record<string, string> = {
  left: 'يسار',
  right: 'يمين',
  bilateral: 'ثنائي',
};

export const MECHANISM_LABELS: Record<string, string> = {
  non_contact: 'غير تلامسي',
  contact: 'تلامسي',
  overuse: 'إفراط استخدام',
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
  avgDaysLost: number;
  topLocation?: string;
}

export function summarizeInjuries(
  injuries: InjuryRecord[],
  today = new Date(),
): InjuryOverview {
  let active = 0;
  let totalDaysLost = 0;
  const byLocation = new Map<string, number>();
  for (const injury of injuries) {
    if (isActiveInjury(injury)) active += 1;
    totalDaysLost += daysOut(injury, today) ?? 0;
    if (injury.bodyLocation) {
      byLocation.set(injury.bodyLocation, (byLocation.get(injury.bodyLocation) ?? 0) + 1);
    }
  }
  const topLocation = [...byLocation.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    active,
    total: injuries.length,
    totalDaysLost,
    avgDaysLost:
      injuries.length > 0 ? Math.round(totalDaysLost / injuries.length) : 0,
    topLocation,
  };
}

/** إصابة نشطة تجاوزت تاريخ العودة المتوقّع. */
export function isOverdue(injury: InjuryRecord, today = new Date()): boolean {
  if (!isActiveInjury(injury) || !injury.expectedReturnDate) return false;
  const todayIso = today.toISOString().slice(0, 10);
  return injury.expectedReturnDate < todayIso;
}

/**
 * تحويل أحمال التدريب الخام من API إلى عرض خطر إصابة باستخدام منطق المجال
 * (`@faa/domain`): ACWR، المنطقة، الرتابة، الإجهاد، ودرجة الخطر.
 */
import {
  acwrRiskZone,
  computeACWR,
  injuryRiskScore,
  weeklyLoadSummary,
  type LoadEntry,
} from '@faa/domain';
import type { LoadRecord } from './api';

export type LoadZone = 'low' | 'moderate' | 'high' | 'critical';

export interface LoadRiskView {
  acwr: number | null;
  zone: LoadZone | null;
  zoneLabel: string;
  weeklyLoad: number;
  monotony: number;
  strain: number;
  riskScore: number;
  riskLevel: LoadZone;
  riskLabel: string;
  factors: string[];
}

const ZONE_LABELS: Record<LoadZone, string> = {
  low: 'منخفض (نقص حمل أو تعافٍ)',
  moderate: 'المنطقة الآمنة (0.8–1.3)',
  high: 'مرتفع (1.3–1.5)',
  critical: 'خطر مرتفع (>1.5)',
};

const RISK_LABELS: Record<LoadZone, string> = {
  low: 'منخفض',
  moderate: 'متوسط',
  high: 'مرتفع',
  critical: 'حرج',
};

/** العوامل التقنية القادمة من المجال بالإنجليزية — ترجمة عرض فقط. */
const FACTOR_LABELS: Record<string, string> = {
  'ACWR below 0.8 (undertraining)': 'ACWR أقل من 0.8 (حمل منخفض)',
  'ACWR above 1.5 (spike risk)': 'ACWR أعلى من 1.5 (خطر قفزة حمل)',
  'ACWR in high zone (1.3-1.5)': 'ACWR في منطقة مرتفعة (1.3–1.5)',
  'High monotony (overtraining pattern)': 'رتابة عالية (نمط إفراط تدريب)',
  'Very high weekly strain': 'إجهاد أسبوعي مرتفع جدًا',
  'No sessions logged this week': 'لا جلسات مسجلة هذا الأسبوع',
};

export function toLoadEntries(loads: LoadRecord[]): LoadEntry[] {
  return loads.map((entry) => ({
    playerId: entry.playerId,
    date: entry.date,
    load: entry.load,
  }));
}

/** عرض الخطر الحالي، أو null إن لم توجد أي أحمال. */
export function buildLoadRisk(
  loads: LoadRecord[],
  playerId: string,
  endDate = new Date(),
): LoadRiskView | null {
  if (loads.length === 0) return null;

  const entries = toLoadEntries(loads);
  const acwr = computeACWR(entries, endDate);
  const zone = acwr === null ? null : acwrRiskZone(acwr);
  const summary = weeklyLoadSummary(entries, playerId, endDate);
  const risk = injuryRiskScore(summary);

  return {
    acwr,
    zone,
    zoneLabel: zone ? ZONE_LABELS[zone] : 'بيانات غير كافية',
    weeklyLoad: Math.round(summary.totalLoad),
    monotony: summary.monotony,
    strain: summary.strain,
    riskScore: risk.riskScore,
    riskLevel: risk.riskLevel,
    riskLabel: RISK_LABELS[risk.riskLevel],
    factors: risk.keyFactors.map((factor) => FACTOR_LABELS[factor] ?? factor),
  };
}

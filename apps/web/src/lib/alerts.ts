/**
 * تجميع تنبيهات الأكاديمية لكل لاعب من بياناته المحفوظة:
 *   - خطر حمل مرتفع (ACWR) من أحمال التدريب
 *   - إصابة نشطة (بدون تاريخ عودة)
 *   - نافذة ذروة النمو (PHV) من قياسات النمو
 *
 * تُحسب هنا في الويب عبر منطق المجال (`@faa/domain`)؛ نقطة نهاية تجميع على
 * الخادم تُضاف لاحقًا عند كبر عدد اللاعبين.
 */
import type {
  InjuryRecord,
  LoadRecord,
  MeasurementRecord,
  Player,
} from './api';
import { daysOut, isActiveInjury } from './injuries';
import { buildLoadRisk } from './loads';
import { buildMaturationView } from './maturation';

export type AlertSeverity = 'critical' | 'high' | 'warning' | 'info';

export type AlertKind = 'load_risk' | 'injury' | 'phv';

export interface AcademyAlert {
  id: string;
  playerId: string;
  playerName: string;
  kind: AlertKind;
  severity: AlertSeverity;
  title: string;
  detail: string;
}

export interface PlayerAlertData {
  loads: LoadRecord[];
  injuries: InjuryRecord[];
  measurements: MeasurementRecord[];
}

const SEVERITY_ORDER: Record<AlertSeverity, number> = {
  critical: 0,
  high: 1,
  warning: 2,
  info: 3,
};

export function buildAcademyAlerts(
  players: Player[],
  dataByPlayer: Record<string, PlayerAlertData>,
  today = new Date(),
): AcademyAlert[] {
  const alerts: AcademyAlert[] = [];

  for (const player of players) {
    const data = dataByPlayer[player.id];
    if (!data) continue;
    const playerName = `${player.firstName} ${player.lastName}`;

    const risk = buildLoadRisk(data.loads, player.id, today);
    if (risk && (risk.zone === 'high' || risk.zone === 'critical')) {
      alerts.push({
        id: `${player.id}-load`,
        playerId: player.id,
        playerName,
        kind: 'load_risk',
        severity: risk.zone === 'critical' ? 'critical' : 'high',
        title: 'خطر حمل مرتفع',
        detail: `ACWR ${risk.acwr?.toFixed(2) ?? '—'} — ${risk.zoneLabel}`,
      });
    }

    for (const injury of data.injuries.filter(isActiveInjury)) {
      alerts.push({
        id: `${player.id}-injury-${injury.id}`,
        playerId: player.id,
        playerName,
        kind: 'injury',
        severity: 'high',
        title: 'إصابة نشطة',
        detail: `${injury.diagnosis}${
          injury.bodyLocation ? ` (${injury.bodyLocation})` : ''
        } — ${daysOut(injury, today) ?? 0} يوم غياب`,
      });
    }

    const maturation = buildMaturationView(player, data.measurements, today);
    if (maturation?.inPhvWindow) {
      alerts.push({
        id: `${player.id}-phv`,
        playerId: player.id,
        playerName,
        kind: 'phv',
        severity: 'warning',
        title: 'نافذة ذروة النمو (PHV)',
        detail: `الحمل الموصى به ${maturation.loadPercent}% — راقب الحمل والإصابات`,
      });
    }
  }

  return alerts.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.playerName.localeCompare(b.playerName),
  );
}

export const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  critical: 'حرج',
  high: 'مرتفع',
  warning: 'تحذير',
  info: 'معلومة',
};

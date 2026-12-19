import type {
  CellConflict,
  CrtecMapEntry,
  DayScheduleRow,
  GlobalSettings,
  MemberMonthQuota,
  MemberMonthStats,
  MonthlySchedule,
  RosterFull,
  RosterMember,
  UnavailabilityRecord,
} from '../types/escala';

export const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const MONTH_ABBR_PT = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
];

// Matches Google Sheets WEEKDAY() default: 1 = Sunday .. 7 = Saturday
export function getWeekdayNumber(year: number, month: number, day: number): number {
  const jsDay = new Date(year, month - 1, day).getDay(); // 0=Sun..6=Sat
  return jsDay + 1;
}

const WEEKDAY_SHORT_PT: Record<number, string> = {
  1: 'DOM',
  2: 'SEG',
  3: 'TER',
  4: 'QUA',
  5: 'QUI',
  6: 'SEX',
  7: 'SÁB',
};

const WEEKDAY_LOWER_PT: Record<number, string> = {
  1: 'dom',
  2: 'seg',
  3: 'ter',
  4: 'qua',
  5: 'qui',
  6: 'sex',
  7: 'sáb',
};

export function getWeekdayShortPt(
  year: number,
  month: number,
  day: number
): string {
  return WEEKDAY_SHORT_PT[getWeekdayNumber(year, month, day)] || '';
}

export function getWeekdayLowerPt(
  year: number,
  month: number,
  day: number
): string {
  return WEEKDAY_LOWER_PT[getWeekdayNumber(year, month, day)] || '';
}

export function isWeekendDay(year: number, month: number, day: number): boolean {
  const wd = getWeekdayNumber(year, month, day);
  return wd === 1 || wd === 7;
}

function getEasterDateUtc(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const FIXED_BRAZIL_HOLIDAYS: Record<string, string> = {
  '01-01': 'Confraternização Universal',
  '04-21': 'Tiradentes',
  '05-01': 'Dia do Trabalho',
  '09-07': 'Independência do Brasil',
  '10-12': 'Nossa Senhora Aparecida',
  '11-02': 'Finados',
  '11-15': 'Proclamação da República',
  '11-20': 'Dia da Consciência Negra',
  '11-30': 'Dia do Evangélico (DF)',
  '12-25': 'Natal',
};

export function getBrazilHolidayName(
  year: number,
  month: number,
  day: number
): string | null {
  const mmdd = `${String(month).padStart(2, '0')}-${String(day).padStart(
    2,
    '0'
  )}`;
  if (FIXED_BRAZIL_HOLIDAYS[mmdd]) {
    return FIXED_BRAZIL_HOLIDAYS[mmdd];
  }

  const targetUtc = Date.UTC(year, month - 1, day);
  const easterUtc = getEasterDateUtc(year).getTime();
  const diffDays = Math.round((targetUtc - easterUtc) / 86400000);

  if (diffDays === -47) return 'Carnaval';
  if (diffDays === -2) return 'Sexta-feira Santa';
  if (diffDays === 60) return 'Corpus Christi';

  return null;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function formatMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getAdjacentMonthKey(
  monthKey: string,
  deltaMonths: number
): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + deltaMonths, 1);
  return formatMonthKey(d.getFullYear(), d.getMonth() + 1);
}

export function buildEmptyMonthDays(daysInMonth: number): DayScheduleRow[] {
  const rows: DayScheduleRow[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    rows.push({
      day: d,
      turno1: '',
      turno2: '',
      exp: '',
      inst: '',
      mis: '',
      ind: '',
    });
  }
  return rows;
}

export function parseLegendaTokens(raw: string): string[] {
  if (!raw.trim()) return [];
  // Handle both spaced/comma tokens ("C G L") and compact letters ("CG")
  const trimmed = raw.trim().toUpperCase();
  if (/[\s,;+/]/.test(trimmed)) {
    return trimmed
      .split(/[\s,;+/]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return trimmed.split('').filter((ch) => /[A-Z0-9]/.test(ch));
}

export function containsLegenda(rawField: string, legenda: string): boolean {
  if (!rawField || !legenda) return false;
  const target = legenda.trim().toUpperCase();
  const tokens = parseLegendaTokens(rawField);
  return tokens.includes(target) || rawField.toUpperCase().includes(target);
}

export function formatIsoDate(
  year: number,
  month: number,
  day: number
): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(
    2,
    '0'
  )}`;
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function isUnavailabilityActive(u: UnavailabilityRecord): boolean {
  return u.status !== 'rejected' && u.status !== 'cancelled';
}

const EVE_BLOCKING_REASONS = new Set(['Férias', 'Curso', 'Missão']);

export function isBlockedForDutyOnDate(
  iso: string,
  legenda: string,
  unavailabilities: UnavailabilityRecord[] = []
): {
  blocked: boolean;
  isEveBlock: boolean;
  isVacationEve: boolean;
  record?: UnavailabilityRecord;
} {
  const leg = legenda.trim().toUpperCase();
  if (!leg) return { blocked: false, isEveBlock: false, isVacationEve: false };

  const direct = unavailabilities.find(
    (u) =>
      isUnavailabilityActive(u) &&
      u.legenda.trim().toUpperCase() === leg &&
      u.startDate <= iso &&
      iso <= u.endDate
  );
  if (direct) {
    return {
      blocked: true,
      isEveBlock: false,
      isVacationEve: false,
      record: direct,
    };
  }

  const nextIso = addDaysIso(iso, 1);
  const eveNextDay = unavailabilities.find(
    (u) =>
      isUnavailabilityActive(u) &&
      EVE_BLOCKING_REASONS.has(u.reason) &&
      u.legenda.trim().toUpperCase() === leg &&
      u.startDate === nextIso
  );
  if (eveNextDay) {
    return {
      blocked: true,
      isEveBlock: true,
      isVacationEve: eveNextDay.reason === 'Férias',
      record: eveNextDay,
    };
  }

  return { blocked: false, isEveBlock: false, isVacationEve: false };
}

export function getDayUnavailabilities(
  year: number,
  month: number,
  day: number,
  unavailabilities: UnavailabilityRecord[] = []
): { legendas: string[]; text: string; tooltip: string } {
  const iso = formatIsoDate(year, month, day);
  const seen = new Set<string>();
  const legendas: string[] = [];
  const tooltipParts: string[] = [];

  for (const item of unavailabilities) {
    if (!isUnavailabilityActive(item)) continue;
    if (item.startDate <= iso && iso <= item.endDate) {
      const leg = item.legenda.trim().toUpperCase();
      if (!leg) continue;
      if (!seen.has(leg)) {
        seen.add(leg);
        legendas.push(leg);
      }
      const detailText = item.details ? ` — ${item.details}` : '';
      tooltipParts.push(`${leg}: ${item.reason}${detailText}`);
    }
  }

  return {
    legendas,
    text: legendas.join(' '),
    tooltip: tooltipParts.join(' | '),
  };
}

export function getSlotConflicts(
  days: DayScheduleRow[],
  dayIndex: number,
  slot: 'turno1' | 'turno2' = 'turno1',
  prevMonthDays: DayScheduleRow[] = [],
  unavailabilities: UnavailabilityRecord[] = [],
  year?: number,
  month?: number,
  minRestShifts: number = 2
): CellConflict[] {
  const currentDay = days[dayIndex];
  if (!currentDay) return [];
  const legenda = (currentDay[slot] || '').trim().toUpperCase();
  if (!legenda) return [];

  const conflicts: CellConflict[] = [];

  // Consecutive / minimum rest shifts window check (including previous month)
  const restWindow = Math.max(1, Math.round(minRestShifts || 2));
  const prevLen = prevMonthDays.length;
  const checkNeighbor = (offset: number) => {
    const idx = dayIndex + offset;
    let neighbor: DayScheduleRow | undefined;
    let labelDay = '';
    if (idx >= 0 && idx < days.length) {
      neighbor = days[idx];
      labelDay = `dia ${neighbor.day}`;
    } else if (idx < 0 && prevLen + idx >= 0) {
      neighbor = prevMonthDays[prevLen + idx];
      labelDay = `dia ${neighbor.day} (mês anterior)`;
    }
    if (!neighbor) return;
    const t1 = (neighbor.turno1 || '').trim().toUpperCase();
    if (t1 === legenda) {
      conflicts.push({
        severity: 'dobra',
        label: 'Dobra / Folga curta',
        detail: `${legenda} também está escalado no ${labelDay}.`,
      });
    }
  };

  for (let offset = restWindow; offset >= 1; offset--) {
    checkNeighbor(-offset);
  }
  for (let offset = 1; offset <= restWindow; offset++) {
    checkNeighbor(offset);
  }

  // Indisponibilidade (lançamentos ativos + véspera de Férias, Curso ou Missão)
  if (year && month) {
    const iso = formatIsoDate(year, month, currentDay.day);
    const dutyCheck = isBlockedForDutyOnDate(iso, legenda, unavailabilities);
    if (dutyCheck.blocked && dutyCheck.record) {
      if (dutyCheck.isEveBlock) {
        const [, mm, dd] = dutyCheck.record.startDate.split('-');
        const reason = dutyCheck.record.reason;
        conflicts.push({
          severity: 'ind',
          label: `Véspera de ${reason}`,
          detail: `${legenda} inicia ${reason.toLowerCase()} no dia seguinte (${dd}/${mm}) e não pode tirar serviço no dia ${currentDay.day}.`,
        });
      } else {
        const reasonText = ` (${dutyCheck.record.reason}${
          dutyCheck.record.details ? `: ${dutyCheck.record.details}` : ''
        })`;
        conflicts.push({
          severity: 'ind',
          label: 'Conflito Indisponível',
          detail: `${legenda} está indisponível no dia ${currentDay.day}${reasonText}.`,
        });
      }
    }
  }

  return conflicts;
}

export function computeMemberStats(
  schedule: MonthlySchedule,
  roster: RosterMember[],
  settings: GlobalSettings
): MemberMonthStats[] {
  const activeRoster = roster.filter(
    (m) => m.active && m.sup !== false && m.legenda.trim() !== ''
  );
  const quotasByLeg = new Map<string, MemberMonthQuota>();
  for (const q of schedule.quotas) {
    quotasByLeg.set(q.legenda.toUpperCase(), q);
  }

  return activeRoster.map((member) => {
    const leg = member.legenda.toUpperCase();
    let scheduledShifts = 0;
    let saturdays = 0;
    let sundays = 0;
    let expDays = 0;
    let instDays = 0;
    const serviceDays: number[] = [];

    for (const d of schedule.days) {
      const wd = getWeekdayNumber(schedule.year, schedule.month, d.day);
      const t1Match =
        leg !== '' && (d.turno1 || '').trim().toUpperCase() === leg;

      if (t1Match) {
        scheduledShifts += 1;
        serviceDays.push(d.day);
        if (wd === 7) saturdays += 1;
        if (wd === 1) sundays += 1;
      }
    }

    let minRestDays: number | null = null;
    for (let i = 0; i < serviceDays.length - 1; i++) {
      const diff = serviceDays[i + 1] - serviceDays[i] - 1;
      if (diff >= 0 && (minRestDays === null || diff < minRestDays)) {
        minRestDays = diff;
      }
    }

    const q = quotasByLeg.get(leg);
    const targetShifts = q?.targetShifts ?? 0;
    const balance = scheduledShifts - targetShifts;
    const totalHours = Math.round(scheduledShifts * settings.chTurno);

    return {
      legenda: member.legenda,
      nomeGuerra: member.nomeGuerra,
      grad: member.grad,
      esp: member.esp,
      ant: member.ant,
      scheduledShifts,
      targetShifts,
      balance,
      saturdays,
      sundays,
      weekends: saturdays + sundays,
      expDays,
      instDays,
      totalHours,
      serviceDays,
      minRestDays,
      restrictionNote: q?.restrictionNote || '',
      unavailableDays: q?.unavailableDays || [],
    };
  });
}

export function applyCrtecMapping(
  text: string,
  crtecMap: CrtecMapEntry[],
  _roster: RosterMember[] = []
): string {
  if (!text.trim()) return '';
  const mapLookup = new Map<string, string>();
  for (const entry of crtecMap) {
    if (entry.tiop && entry.crtec) {
      mapLookup.set(entry.tiop.toUpperCase(), entry.crtec.toUpperCase());
    }
  }

  const tokens = parseLegendaTokens(text);
  return tokens
    .map((tok) => mapLookup.get(tok.toUpperCase()) || tok)
    .join(' ');
}

export interface CrtecRow {
  day: number;
  weekdayPt: string;
  turnoCrtec: string;
  indCrtec: string;
}

export function buildCrtecRows(
  schedule: MonthlySchedule,
  settings: GlobalSettings,
  roster: RosterMember[],
  unavailabilities: UnavailabilityRecord[] = []
): CrtecRow[] {
  return schedule.days.map((d) => {
    const computedInd = getDayUnavailabilities(
      schedule.year,
      schedule.month,
      d.day,
      unavailabilities
    ).text;
    return {
      day: d.day,
      weekdayPt: getWeekdayLowerPt(schedule.year, schedule.month, d.day),
      turnoCrtec: applyCrtecMapping(d.turno1, settings.crtecMap, roster),
      indCrtec: applyCrtecMapping(computedInd, settings.crtecMap, roster),
    };
  });
}

export function buildCrtecTsv(
  rows: CrtecRow[],
  stats: MemberMonthStats[],
  settings: GlobalSettings
): string {
  // Mirrors CRTEC!E5:O35 copy-ready block for single-shift schedule
  const lines: string[] = [];
  rows.forEach((r, idx) => {
    const stat = stats[idx];
    const restrTranslated = stat?.restrictionNote
      ? stat.restrictionNote.replace(/S/g, 'N').replace(/G/g, 'U')
      : '';
    const legTranslated = stat
      ? applyCrtecMapping(stat.legenda, settings.crtecMap, [])
      : '';
    lines.push(
      [
        r.day,
        r.weekdayPt,
        r.turnoCrtec,
        '',
        '',
        '',
        '',
        r.indCrtec,
        '',
        legTranslated,
        restrTranslated,
      ].join('\t')
    );
  });
  return lines.join('\n');
}

export interface AgendaEventDraft {
  id: string;
  day: number;
  slot: 'Dia inteiro';
  legenda: string;
  summary: string;
  attendeeEmail: string;
  startDate: string;
  endDate: string;
  displayDateTime: string;
}

export function buildAgendaEvents(
  schedule: MonthlySchedule,
  roster: RosterFull[],
  _settings: GlobalSettings
): AgendaEventDraft[] {
  const memberByLeg = new Map<string, RosterFull>();
  for (const m of roster) {
    memberByLeg.set(m.legenda.toUpperCase(), m);
  }

  const events: AgendaEventDraft[] = [];

  for (const d of schedule.days) {
    const leg = (d.turno1 || '').trim().toUpperCase();
    if (!leg) continue;

    const member = memberByLeg.get(leg);
    const summary = member
      ? `${member.grad} ${member.nomeGuerra}`.trim()
      : leg;

    const startDate = formatIsoDate(schedule.year, schedule.month, d.day);
    const endDate = addDaysIso(startDate, 1);

    events.push({
      id: `${schedule.monthKey}-d${d.day}-turno1`,
      day: d.day,
      slot: 'Dia inteiro',
      legenda: leg,
      summary,
      attendeeEmail: member?.email || '',
      startDate,
      endDate,
      displayDateTime: `${String(d.day).padStart(2, '0')}/${String(
        schedule.month
      ).padStart(2, '0')}/${schedule.year}`,
    });
  }

  return events;
}

export function buildIcsFileContent(
  events: AgendaEventDraft[],
  settings: GlobalSettings
): string {
  const formatIcsDate = (isoDate: string) => isoDate.replace(/-/g, '');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Escala TIOP//CINDACTA I//PT-BR',
    'CALSCALE:GREGORIAN',
  ];

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.id}@escala-tiop`);
    lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(ev.startDate)}`);
    lines.push(`DTEND;VALUE=DATE:${formatIcsDate(ev.endDate)}`);
    lines.push(`SUMMARY:${ev.summary}`);
    lines.push(`DESCRIPTION:${settings.calDescricao}`);
    lines.push(`LOCATION:${settings.calLocal}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

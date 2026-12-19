import type {
  CellConflict,
  CrtecMapEntry,
  DayScheduleRow,
  GlobalSettings,
  MemberMonthQuota,
  MemberMonthStats,
  MonthlySchedule,
  RosterChangePatch,
  RosterChangeRecord,
  RosterFull,
  RosterMember,
  UnavailabilityReason,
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

export function matchesUnavailabilityMember(
  u: UnavailabilityRecord,
  legenda: string,
  memberId?: string
): boolean {
  if (memberId && u.memberId) {
    return u.memberId === memberId;
  }
  const leg = legenda.trim().toUpperCase();
  if (!leg) return false;
  return u.legenda.trim().toUpperCase() === leg;
}

const EVE_BLOCKING_REASONS = new Set(['Férias', 'Curso', 'Missão']);

export function isBlockedForDutyOnDate(
  iso: string,
  legenda: string,
  unavailabilities: UnavailabilityRecord[] = [],
  memberId?: string
): {
  blocked: boolean;
  isEveBlock: boolean;
  isVacationEve: boolean;
  record?: UnavailabilityRecord;
} {
  const leg = legenda.trim().toUpperCase();
  if (!leg && !memberId) {
    return { blocked: false, isEveBlock: false, isVacationEve: false };
  }

  const direct = unavailabilities.find(
    (u) =>
      isUnavailabilityActive(u) &&
      matchesUnavailabilityMember(u, leg, memberId) &&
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
      matchesUnavailabilityMember(u, leg, memberId) &&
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
    const leg = m.legenda.trim().toUpperCase();
    if (!leg) continue;
    const prev = memberByLeg.get(leg);
    if (!prev || (!prev.active && m.active) || (prev.excluso && !m.excluso)) {
      memberByLeg.set(leg, m);
    }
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

export function isRosterMemberActive(m: RosterMember): boolean {
  return Boolean(m.active) && !Boolean(m.excluso);
}

export function sanitizeRosterSnapshot(roster: RosterMember[]): RosterMember[] {
  return [...roster]
    .map((m) => ({
      id: String(m.id || ''),
      legenda: String(m.legenda || '').trim().toUpperCase().slice(0, 1),
      nomeGuerra: String(m.nomeGuerra || '').trim().slice(0, 80),
      grad: String(m.grad || '').trim().slice(0, 20),
      esp: String(m.esp || '').trim().slice(0, 20),
      ant: Number(m.ant ?? 99),
      crtecCode: String(m.crtecCode || m.legenda || '').trim().slice(0, 10),
      active: Boolean(m.active) && !Boolean(m.excluso),
      sup: m.sup !== false,
      fixo: m.fixo !== false,
      excluso: Boolean(m.excluso),
    }))
    .sort((a, b) => a.ant - b.ant);
}

export function applyPatchToRosterMember<T extends RosterMember>(
  member: T,
  patch: RosterChangePatch
): T {
  const next: T = { ...member };
  if (patch.excluso !== undefined) {
    next.excluso = patch.excluso;
    if (patch.excluso) {
      next.active = false;
    }
  }
  if (patch.active !== undefined && !next.excluso) {
    next.active = patch.active;
  }
  if (patch.sup !== undefined) next.sup = patch.sup;
  if (patch.fixo !== undefined) next.fixo = patch.fixo;
  if (patch.legenda !== undefined) {
    next.legenda = patch.legenda.trim().toUpperCase().slice(0, 1);
  }
  if (patch.grad !== undefined) next.grad = patch.grad.trim().slice(0, 20);
  if (patch.ant !== undefined && Number.isFinite(patch.ant)) {
    next.ant = Math.min(999, Math.max(0, Math.round(patch.ant)));
  }
  if (patch.crtecCode !== undefined) {
    next.crtecCode = patch.crtecCode.trim().slice(0, 10);
  }
  return next;
}

export function projectRosterForMonth<T extends RosterMember>(
  monthKey: string,
  baseRoster: T[],
  rosterChanges: RosterChangeRecord[] = []
): { roster: T[]; appliedChanges: RosterChangeRecord[] } {
  const pending = rosterChanges
    .filter((c) => !c.applied && c.effectiveMonth <= monthKey)
    .sort((a, b) => {
      const mCmp = a.effectiveMonth.localeCompare(b.effectiveMonth);
      if (mCmp !== 0) return mCmp;
      return a.id.localeCompare(b.id);
    });

  if (pending.length === 0) {
    return {
      roster: [...baseRoster].sort((a, b) => a.ant - b.ant),
      appliedChanges: [],
    };
  }

  const byId = new Map<string, T>();
  const cloned = baseRoster.map((m) => {
    const copy = { ...m };
    byId.set(copy.id, copy);
    return copy;
  });

  const appliedChanges: RosterChangeRecord[] = [];
  for (const ch of pending) {
    const existing = byId.get(ch.memberId);
    if (!existing) continue;
    const updated = applyPatchToRosterMember(existing, ch.changes);
    byId.set(ch.memberId, updated);
    const idx = cloned.findIndex((m) => m.id === ch.memberId);
    if (idx >= 0) cloned[idx] = updated;
    appliedChanges.push(ch);
  }

  cloned.sort((a, b) => a.ant - b.ant);
  return { roster: cloned, appliedChanges };
}

export function resolveRosterForMonth(
  monthKey: string,
  baseRoster: RosterMember[],
  rosterChanges: RosterChangeRecord[] = [],
  schedule?: MonthlySchedule | null
): {
  roster: RosterMember[];
  appliedChanges: RosterChangeRecord[];
  source: 'snapshot' | 'projected';
} {
  if (schedule?.rosterSnapshot && schedule.rosterSnapshot.length > 0) {
    return {
      roster: [...schedule.rosterSnapshot].sort((a, b) => a.ant - b.ant),
      appliedChanges: [],
      source: 'snapshot',
    };
  }
  const projected = projectRosterForMonth(monthKey, baseRoster, rosterChanges);
  return {
    ...projected,
    source: 'projected',
  };
}

export function findDuplicateActiveLegendas(
  roster: RosterMember[]
): Array<{ legenda: string; members: RosterMember[] }> {
  const groups = new Map<string, RosterMember[]>();
  for (const m of roster) {
    if (!isRosterMemberActive(m) || m.sup === false) continue;
    const leg = m.legenda.trim().toUpperCase();
    if (!leg) continue;
    const list = groups.get(leg) || [];
    list.push(m);
    groups.set(leg, list);
  }
  const duplicates: Array<{ legenda: string; members: RosterMember[] }> = [];
  for (const [legenda, members] of groups.entries()) {
    if (members.length > 1) {
      duplicates.push({ legenda, members });
    }
  }
  return duplicates;
}

export function formatRosterChangeSummary(changes: RosterChangePatch): string {
  const parts: string[] = [];
  if (changes.excluso === true) {
    parts.push('Excluir (arquivar)');
  } else if (changes.excluso === false) {
    parts.push('Reativar cadastro');
  }
  if (changes.active === true) parts.push('Ativar');
  if (changes.active === false && changes.excluso !== true) {
    parts.push('Desativar');
  }
  if (changes.sup === true && changes.fixo === true) {
    parts.push('Supervisor Fixo');
  } else if (changes.sup === true && changes.fixo === false) {
    parts.push('Supervisor Expediente');
  } else {
    if (changes.sup === false) parts.push('Não concorre (Sup: Não)');
    if (changes.sup === true) parts.push('Supervisor (Sim)');
    if (changes.fixo === true) parts.push('Passar para Fixo');
    if (changes.fixo === false) parts.push('Passar para Expediente');
  }
  if (changes.legenda !== undefined) {
    parts.push(
      changes.legenda ? `Legenda → ${changes.legenda}` : 'Remover legenda'
    );
  }
  if (changes.grad !== undefined) {
    parts.push(`Grad. → ${changes.grad || '—'}`);
  }
  if (changes.ant !== undefined) {
    parts.push(`Ant. → ${changes.ant}`);
  }
  if (changes.crtecCode !== undefined) {
    parts.push(`CRTEC → ${changes.crtecCode || '—'}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Sem alterações';
}

export function areRostersStructurallyEqual(
  a: RosterMember[],
  b: RosterMember[]
): boolean {
  const sa = sanitizeRosterSnapshot(a);
  const sb = sanitizeRosterSnapshot(b);
  if (sa.length !== sb.length) return false;
  for (let i = 0; i < sa.length; i++) {
    const ma = sa[i];
    const mb = sb[i];
    if (
      ma.id !== mb.id ||
      ma.legenda !== mb.legenda ||
      ma.nomeGuerra !== mb.nomeGuerra ||
      ma.grad !== mb.grad ||
      ma.ant !== mb.ant ||
      ma.active !== mb.active ||
      ma.sup !== mb.sup ||
      ma.fixo !== mb.fixo ||
      Boolean(ma.excluso) !== Boolean(mb.excluso) ||
      ma.crtecCode !== mb.crtecCode
    ) {
      return false;
    }
  }
  return true;
}

const NON_DISCOUNTING_REASONS = new Set<UnavailabilityReason>([
  'TACF',
  'Insp Sau',
  'Pessoal',
  'Outro',
]);

/**
 * Retorna true se o motivo da indisponibilidade conta como afastamento para
 * desconto na quantidade de serviços (C, F, M, A).
 * Motivos T (TACF), I (Insp Sau), P (Pessoal) e O (Outro) bloqueiam a data
 * na escala, mas não reduzem a meta de serviços.
 */
export function countsForShiftDiscount(
  reason: UnavailabilityReason | string
): boolean {
  return !NON_DISCOUNTING_REASONS.has(reason as UnavailabilityReason);
}

/**
 * Calcula a distribuição inicial das cotas mensais:
 * - Apenas supervisores Fixos recebem serviços (até baseShifts, descontando 1 a cada
 *   unavailPerShift dias de afastamento — excluindo T, I, P e O — e respeitando a folga mínima).
 * - Supervisores de Expediente iniciam sempre com 0 (definidos manualmente pelo escalante).
 */
export function computeFixedDistributionQuotas(params: {
  year: number;
  month: number;
  daysInMonth: number;
  roster: RosterMember[];
  unavailabilities: UnavailabilityRecord[];
  baseShifts: number;
  unavailPerShift: number;
  minRestShifts: number;
}): MemberMonthQuota[] {
  const {
    year,
    month,
    daysInMonth,
    roster,
    unavailabilities,
    baseShifts,
    unavailPerShift,
    minRestShifts,
  } = params;

  const effectiveBase = Math.max(0, Math.round(baseShifts || 0));
  const effectiveDivisor = Math.max(1, Math.round(unavailPerShift || 4));
  const minDayStep = Math.max(2, Math.round(minRestShifts || 2) + 1);

  const activeSupervisors = roster
    .filter(
      (m) =>
        isRosterMemberActive(m) && m.sup !== false && m.legenda.trim() !== ''
    )
    .sort((a, b) => a.ant - b.ant);

  const fixoIndices: number[] = [];
  const allocated: number[] = activeSupervisors.map((member, idx) => {
    const isFixo = member.fixo !== false;
    if (!isFixo) return 0;

    fixoIndices.push(idx);
    const upperLeg = member.legenda.trim().toUpperCase();
    let unavailDays = 0;
    let maxPossible = 0;
    let lastDutyDay = -minDayStep;

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = formatIsoDate(year, month, d);
      const hasUnavail = unavailabilities.some(
        (u) =>
          isUnavailabilityActive(u) &&
          countsForShiftDiscount(u.reason) &&
          matchesUnavailabilityMember(u, upperLeg, member.id) &&
          u.startDate <= iso &&
          iso <= u.endDate
      );
      if (hasUnavail) unavailDays++;

      const { blocked } = isBlockedForDutyOnDate(
        iso,
        upperLeg,
        unavailabilities,
        member.id
      );
      if (!blocked && d - lastDutyDay >= minDayStep) {
        maxPossible++;
        lastDutyDay = d;
      }
    }

    const discount = Math.floor(unavailDays / effectiveDivisor);
    return Math.min(maxPossible, Math.max(0, effectiveBase - discount));
  });

  let fixoSum = fixoIndices.reduce((sum, idx) => sum + allocated[idx], 0);
  while (fixoSum > daysInMonth) {
    let maxVal = 0;
    for (const idx of fixoIndices) {
      if (allocated[idx] > maxVal) maxVal = allocated[idx];
    }
    if (maxVal <= 0) break;

    for (let i = fixoIndices.length - 1; i >= 0 && fixoSum > daysInMonth; i--) {
      const idx = fixoIndices[i];
      if (allocated[idx] === maxVal && allocated[idx] > 0) {
        allocated[idx] -= 1;
        fixoSum -= 1;
      }
    }
  }

  return activeSupervisors.map((m, idx) => ({
    legenda: m.legenda,
    targetShifts: allocated[idx],
    restrictionNote: '',
    unavailableDays: [],
  }));
}


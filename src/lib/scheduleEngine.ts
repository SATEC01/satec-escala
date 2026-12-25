import type {
  CellConflict,
  DayScheduleRow,
  GlobalSettings,
  MemberMonthQuota,
  MemberMonthStats,
  MonthlySchedule,
  RosterChangePatch,
  RosterChangeRecord,
  RosterFull,
  RosterHistoryEntry,
  RosterMember,
  Service24hConfig,
  UnavailabilityReason,
  UnavailabilityRecord,
} from '../types/escala';
import {
  DEFAULT_EFETIVO_TURNO1_ID,
  normalizeEfetivo,
} from '../types/escala';

export type ScheduleDisplayStatus = 'open' | 'draft' | 'published' | 'archived';

export interface ScheduleDisplayStatusInfo {
  status: ScheduleDisplayStatus;
  label: string;
  shortLabel: string;
}

/**
 * Deriva o status exibido para uma escala mensal sem alterar o schema no Firestore:
 * - 'published' -> Publicada
 * - 'archived'  -> Arquivada
 * - 'draft' sem nenhum dia salvo com supervisor -> Aberta
 * - 'draft' com ao menos um dia salvo -> Rascunho
 */
export function getScheduleDisplayStatus(
  schedule: Pick<MonthlySchedule, 'status' | 'days'>
): ScheduleDisplayStatusInfo {
  if (schedule.status === 'published') {
    return { status: 'published', label: 'Publicada', shortLabel: 'Pub.' };
  }
  if (schedule.status === 'archived') {
    return { status: 'archived', label: 'Arquivada', shortLabel: 'Arq.' };
  }
  const hasSavedAssignment = (schedule.days || []).some(
    (d) => (d.turno1 || '').trim() !== '' || (d.turno2 || '').trim() !== ''
  );
  if (!hasSavedAssignment) {
    return { status: 'open', label: 'Aberta', shortLabel: 'Aber.' };
  }
  return { status: 'draft', label: 'Rascunho', shortLabel: 'Rasc.' };
}

const MONTH_SHORT_LOWER_PT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

export function formatAccessTimestamp(
  date: Date,
  now: Date = new Date()
): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const timeStr = `${hh}:${mm}:${ss}`;

  const dateUtc = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
  const nowUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((nowUtc - dateUtc) / 86400000);

  if (diffDays === 0) return timeStr;
  if (diffDays === 1) return `ontem ${timeStr}`;
  if (diffDays === 2) return `anteontem ${timeStr}`;

  const dd = String(date.getDate()).padStart(2, '0');
  const mmm =
    MONTH_SHORT_LOWER_PT[date.getMonth()] ||
    String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mmm}/${yyyy} ${timeStr}`;
}

/**
 * Retorna a carga horária diária do expediente conforme o dia da semana
 * (1=Dom, 2=Seg, 3=Ter, 4=Qua, 5=Qui, 6=Sex, 7=Sáb).
 * Finais de semana retornam 0. Se o dia específico não estiver preenchido,
 * usa o valor de seg-qui (ou 6,5h por padrão).
 */
export function getExpedienteHoursForWeekday(
  weekdayNumber: number,
  cfg?: Partial<Service24hConfig> | null
): number {
  const fallback = Number.isFinite(Number(cfg?.chSegQui))
    ? Number(cfg?.chSegQui)
    : 6.5;
  const pick = (v: number | undefined, fb: number) =>
    v !== undefined && Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : fb;

  switch (weekdayNumber) {
    case 2:
      return pick(cfg?.chSeg, fallback);
    case 3:
      return pick(cfg?.chTer, fallback);
    case 4:
      return pick(cfg?.chQua, fallback);
    case 5:
      return pick(cfg?.chQui, fallback);
    case 6:
      return pick(cfg?.chSex, 6.5);
    default:
      return 0;
  }
}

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
  minRestShifts: number = 2,
  memberIdOverride?: string
): CellConflict[] {
  const currentDay = days[dayIndex];
  if (!currentDay) return [];
  const legenda = (currentDay[slot] || '').trim().toUpperCase();
  if (!legenda) return [];
  const slotMemberId =
    memberIdOverride ||
    (slot === 'turno1' ? currentDay.turno1MemberId : currentDay.turno2MemberId) ||
    undefined;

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
    const neighborLeg = (neighbor[slot] || '').trim().toUpperCase();
    if (neighborLeg === legenda) {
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
    const dutyCheck = isBlockedForDutyOnDate(
      iso,
      legenda,
      unavailabilities,
      slotMemberId
    );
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
  settings: GlobalSettings,
  options?: {
    dualTeamMode?: boolean;
    turno2EfetivoId?: string;
  }
): MemberMonthStats[] {
  const activeRoster = roster.filter(
    (m) => m.active && m.sup !== false && m.legenda.trim() !== ''
  );
  const quotasByMemberId = new Map<string, MemberMonthQuota>();
  const legacyQuotasByLeg = new Map<string, MemberMonthQuota>();
  for (const q of schedule.quotas) {
    if (q.memberId) {
      quotasByMemberId.set(q.memberId, q);
    } else {
      legacyQuotasByLeg.set(q.legenda.toUpperCase(), q);
    }
  }

  const dualTeamMode = Boolean(options?.dualTeamMode);
  const turno2EfetivoId = options?.turno2EfetivoId || 'efetivo_2';

  return activeRoster.map((member) => {
    const leg = member.legenda.toUpperCase();
    const memberEfetivo = normalizeEfetivo(member.efetivo);
    const useTurno2 = dualTeamMode && memberEfetivo === turno2EfetivoId;
    let scheduledShifts = 0;
    let saturdays = 0;
    let sundays = 0;
    let expDays = 0;
    let instDays = 0;
    const serviceDays: number[] = [];

    for (const d of schedule.days) {
      const wd = getWeekdayNumber(schedule.year, schedule.month, d.day);
      const slotLeg = (useTurno2 ? d.turno2 : d.turno1 || '')
        .trim()
        .toUpperCase();
      const slotMemberId = useTurno2 ? d.turno2MemberId : d.turno1MemberId;
      const isMatch = slotMemberId
        ? slotMemberId === member.id
        : leg !== '' && slotLeg === leg;

      if (isMatch) {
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

    const q =
      quotasByMemberId.get(member.id) ||
      (!useTurno2 ? legacyQuotasByLeg.get(leg) : undefined);
    const targetShifts = q?.targetShifts ?? 0;
    const balance = scheduledShifts - targetShifts;
    const totalHours = Math.round(scheduledShifts * settings.chTurno);

    return {
      memberId: member.id,
      efetivo: memberEfetivo,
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

export interface AgendaEventDraft {
  id: string;
  day: number;
  slot: 'Dia inteiro';
  turnoSlot?: 1 | 2;
  teamLabel?: string;
  legenda: string;
  summary: string;
  attendeeEmail: string;
  startDate: string;
  endDate: string;
  displayDateTime: string;
}

export interface BuildAgendaEventsOptions {
  sourceMode?: 'turno1' | 'turno2' | 'projected_turno2' | 'dual';
  turno1Label?: string;
  turno2Label?: string;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
}

export function buildAgendaEvents(
  schedule: MonthlySchedule,
  roster: RosterFull[],
  _settings: GlobalSettings,
  options?: BuildAgendaEventsOptions
): AgendaEventDraft[] {
  const sourceMode = options?.sourceMode || 'turno1';
  const turno1Label = options?.turno1Label || 'IOP';
  const turno2Label = options?.turno2Label || 'COM';
  const turno1EfetivoNorm = options?.turno1EfetivoId
    ? normalizeEfetivo(options.turno1EfetivoId)
    : '';
  const turno2EfetivoNorm = options?.turno2EfetivoId
    ? normalizeEfetivo(options.turno2EfetivoId)
    : '';

  const memberById = new Map<string, RosterFull>();
  for (const m of roster) {
    if (m.id) memberById.set(m.id, m);
  }

  const pickBetter = (prev: RosterFull | undefined, next: RosterFull) =>
    !prev || (!prev.active && next.active) || (prev.excluso && !next.excluso);

  const memberByLegGlobal = new Map<string, RosterFull>();
  const memberByLegEfetivo = new Map<string, RosterFull>();
  for (const m of roster) {
    const leg = m.legenda.trim().toUpperCase();
    if (!leg) continue;
    if (pickBetter(memberByLegGlobal.get(leg), m)) {
      memberByLegGlobal.set(leg, m);
    }
    const ef = normalizeEfetivo(m.efetivo);
    if (ef) {
      const key = `${ef}::${leg}`;
      if (pickBetter(memberByLegEfetivo.get(key), m)) {
        memberByLegEfetivo.set(key, m);
      }
    }
  }

  const resolveMember = (
    leg: string,
    memberId: string | undefined,
    efetivoNorm: string
  ): RosterFull | undefined => {
    if (memberId) {
      const byId = memberById.get(memberId);
      if (byId) return byId;
    }
    if (efetivoNorm) {
      const byEf = memberByLegEfetivo.get(`${efetivoNorm}::${leg}`);
      if (byEf) return byEf;
    }
    return memberByLegGlobal.get(leg);
  };

  const events: AgendaEventDraft[] = [];

  const pushDayEvent = (
    dayNum: number,
    rawLeg: string | undefined,
    memberId: string | undefined,
    emittedSlot: 1 | 2,
    teamLabel: string,
    efetivoNorm: string
  ) => {
    const leg = (rawLeg || '').trim().toUpperCase();
    if (!leg) return;

    const member = resolveMember(leg, memberId, efetivoNorm);
    const summary = member
      ? `${member.grad} ${member.nomeGuerra}`.trim()
      : leg;

    const startDate = formatIsoDate(schedule.year, schedule.month, dayNum);
    const endDate = addDaysIso(startDate, 1);

    events.push({
      id: `${schedule.monthKey}-d${dayNum}-turno${emittedSlot}`,
      day: dayNum,
      slot: 'Dia inteiro',
      turnoSlot: emittedSlot,
      teamLabel,
      legenda: leg,
      summary,
      attendeeEmail: member?.email || '',
      startDate,
      endDate,
      displayDateTime: `${String(dayNum).padStart(2, '0')}/${String(
        schedule.month
      ).padStart(2, '0')}/${schedule.year}`,
    });
  };

  for (const d of schedule.days) {
    if (sourceMode === 'dual') {
      pushDayEvent(
        d.day,
        d.turno1,
        d.turno1MemberId,
        1,
        turno1Label,
        turno1EfetivoNorm
      );
      pushDayEvent(
        d.day,
        d.turno2,
        d.turno2MemberId,
        2,
        turno2Label,
        turno2EfetivoNorm
      );
    } else if (sourceMode === 'turno2') {
      pushDayEvent(
        d.day,
        d.turno2,
        d.turno2MemberId,
        2,
        turno2Label,
        turno2EfetivoNorm
      );
    } else if (sourceMode === 'projected_turno2') {
      pushDayEvent(
        d.day,
        d.turno1,
        d.turno1MemberId,
        2,
        turno2Label,
        turno2EfetivoNorm
      );
    } else {
      pushDayEvent(
        d.day,
        d.turno1,
        d.turno1MemberId,
        1,
        turno1Label,
        turno1EfetivoNorm
      );
    }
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
    'PRODID:-//Escala SATEC//PT-BR',
    'CALSCALE:GREGORIAN',
  ];

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.id}@escala-satec`);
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
      efetivo: normalizeEfetivo(m.efetivo, DEFAULT_EFETIVO_TURNO1_ID),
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
  if (patch.efetivo !== undefined) {
    next.efetivo = normalizeEfetivo(patch.efetivo);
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

export const LEGENDA_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMonthStartIsoDate(monthKey: string): string {
  return `${monthKey}-01`;
}

export function getMonthEndIsoDate(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month) return `${monthKey}-28`;
  const lastDay = getDaysInMonth(year, month);
  return formatIsoDate(year, month, lastDay);
}

function compareHistoryEntries(
  a: RosterHistoryEntry,
  b: RosterHistoryEntry
): number {
  const dCmp = a.effectiveDate.localeCompare(b.effectiveDate);
  if (dCmp !== 0) return dCmp;
  const aBase = a.isBaseline ? 0 : 1;
  const bBase = b.isBaseline ? 0 : 1;
  if (aBase !== bBase) return aBase - bBase;
  return a.id.localeCompare(b.id);
}

/**
 * Resolve os atributos de um militar em uma data exata (YYYY-MM-DD)
 * aplicando cronologicamente os registros de `roster_history`.
 */
export function resolveMemberAtDate<T extends RosterMember>(
  member: T,
  isoDate: string,
  history: RosterHistoryEntry[]
): T {
  const memberEntries = history
    .filter((e) => e.memberId === member.id)
    .sort(compareHistoryEntries);

  if (memberEntries.length === 0) {
    return { ...member };
  }

  const applicable = memberEntries.filter((e) => e.effectiveDate <= isoDate);
  const toApply =
    applicable.length > 0 ? applicable : [memberEntries[0]];

  let current: T = { ...member };
  for (const entry of toApply) {
    const { ant: _ignoredAnt, ...temporalChanges } = entry.changes;
    current = applyPatchToRosterMember(current, temporalChanges);
  }
  return current;
}

/**
 * Resolve todo o efetivo em uma data exata (YYYY-MM-DD).
 */
export function resolveRosterAtDate<T extends RosterMember>(
  isoDate: string,
  baseRoster: T[],
  history: RosterHistoryEntry[]
): T[] {
  if (history.length === 0) {
    return [...baseRoster].sort((a, b) => a.ant - b.ant);
  }
  return baseRoster
    .map((m) => resolveMemberAtDate(m, isoDate, history))
    .sort((a, b) => a.ant - b.ant);
}

/**
 * Resolve o efetivo para uma competência mensal (YYYY-MM).
 * Prioriza `roster_history` (por data exata). Se ainda não houver histórico
 * populado, faz fallback transparente para `rosterSnapshot` / `roster_changes`.
 */
export function resolveRosterForMonthWithHistory<T extends RosterMember>(
  monthKey: string,
  baseRoster: T[],
  history: RosterHistoryEntry[],
  legacyChanges: RosterChangeRecord[] = [],
  schedule?: MonthlySchedule | null
): {
  roster: T[];
  appliedChanges: RosterChangeRecord[];
  source: 'history' | 'snapshot' | 'projected';
} {
  if (history.length > 0) {
    const startIso = getMonthStartIsoDate(monthKey);
    const endIso = getMonthEndIsoDate(monthKey);
    const resolvedAtEnd = resolveRosterAtDate(endIso, baseRoster, history);
    const resolvedAtStartMap = new Map(
      resolveRosterAtDate(startIso, baseRoster, history).map((m) => [m.id, m])
    );

    const scheduledMemberIds = new Set<string>();
    if (schedule) {
      for (const row of schedule.days || []) {
        if (row.turno1MemberId) scheduledMemberIds.add(row.turno1MemberId);
        if (row.turno2MemberId) scheduledMemberIds.add(row.turno2MemberId);
      }
      for (const q of schedule.quotas || []) {
        if (q.memberId) scheduledMemberIds.add(q.memberId);
      }
    }

    // Se o militar estava ativo no início do mês (ou tem serviço/cota no mês)
    // e saiu no meio do mês, mantém os dados do início do mês na legenda/resumo.
    const merged = resolvedAtEnd.map((endMember) => {
      if (isRosterMemberActive(endMember)) return endMember;
      const startMember = resolvedAtStartMap.get(endMember.id);
      if (
        startMember &&
        (isRosterMemberActive(startMember) ||
          scheduledMemberIds.has(endMember.id))
      ) {
        return startMember;
      }
      return endMember;
    });

    merged.sort((a, b) => a.ant - b.ant);
    return {
      roster: merged,
      appliedChanges: [],
      source: 'history',
    };
  }

  if (schedule?.rosterSnapshot && schedule.rosterSnapshot.length > 0) {
    const baseMap = new Map(baseRoster.map((m) => [m.id, m]));
    const snapRoster = schedule.rosterSnapshot.map((s) => {
      const base = baseMap.get(s.id);
      return (base ? { ...base, ...s, ant: base.ant } : { ...s }) as T;
    });
    snapRoster.sort((a, b) => a.ant - b.ant);
    return {
      roster: snapRoster,
      appliedChanges: [],
      source: 'snapshot',
    };
  }

  const projected = projectRosterForMonth(monthKey, baseRoster, legacyChanges);
  return {
    ...projected,
    source: 'projected',
  };
}

/**
 * Localiza o `memberId` que detém determinada `legenda` em uma data específica.
 */
export function findMemberIdByLegendaAtDate(
  legenda: string,
  isoDate: string,
  baseRoster: RosterMember[],
  history: RosterHistoryEntry[],
  fallbackRoster?: RosterMember[],
  preferredEfetivoId?: string
): string {
  const leg = legenda.trim().toUpperCase();
  if (!leg) return '';
  const allCandidates =
    history.length > 0
      ? resolveRosterAtDate(isoDate, baseRoster, history)
      : fallbackRoster && fallbackRoster.length > 0
      ? fallbackRoster
      : baseRoster;

  const findInList = (list: RosterMember[]): string => {
    const activeSup = list.find(
      (m) =>
        isRosterMemberActive(m) &&
        m.sup !== false &&
        m.legenda.trim().toUpperCase() === leg
    );
    if (activeSup) return activeSup.id;

    const activeAny = list.find(
      (m) => isRosterMemberActive(m) && m.legenda.trim().toUpperCase() === leg
    );
    if (activeAny) return activeAny.id;

    const anyMatch = list.find((m) => m.legenda.trim().toUpperCase() === leg);
    return anyMatch?.id || '';
  };

  if (preferredEfetivoId) {
    const normalizedPref = normalizeEfetivo(preferredEfetivoId);
    const scopedCandidates = allCandidates.filter(
      (m) => normalizeEfetivo(m.efetivo) === normalizedPref
    );
    const scopedMatch = findInList(scopedCandidates);
    if (scopedMatch) return scopedMatch;
  }

  return findInList(allCandidates);
}

/**
 * Resolve a legenda de um militar (`memberId`) em uma data específica.
 */
export function resolveLegendaByMemberIdAtDate(
  memberId: string,
  isoDate: string,
  baseRoster: RosterMember[],
  history: RosterHistoryEntry[]
): string {
  if (!memberId) return '';
  const base = baseRoster.find((m) => m.id === memberId);
  if (!base) return '';
  return resolveMemberAtDate(base, isoDate, history).legenda
    .trim()
    .toUpperCase();
}

/**
 * Hidrata uma escala mensal resolvendo a legenda de cada turno/cota a partir
 * do `memberId` salvo + `roster_history` na data exata daquele dia.
 */
export function hydrateScheduleWithHistory(
  schedule: MonthlySchedule,
  baseRoster: RosterMember[],
  history: RosterHistoryEntry[]
): MonthlySchedule {
  if (history.length === 0) return schedule;

  const hydrateRows = (rows: DayScheduleRow[]): DayScheduleRow[] =>
    rows.map((row) => {
      const isoDate = formatIsoDate(schedule.year, schedule.month, row.day);
      const t1 = row.turno1MemberId
        ? resolveLegendaByMemberIdAtDate(
            row.turno1MemberId,
            isoDate,
            baseRoster,
            history
          ) || row.turno1
        : row.turno1;
      const t2 = row.turno2MemberId
        ? resolveLegendaByMemberIdAtDate(
            row.turno2MemberId,
            isoDate,
            baseRoster,
            history
          ) || row.turno2
        : row.turno2;
      if (t1 === row.turno1 && t2 === row.turno2) return row;
      return { ...row, turno1: t1, turno2: t2 };
    });

  const endIso = getMonthEndIsoDate(schedule.monthKey);
  const hydratedQuotas = (schedule.quotas || []).map((q) => {
    if (!q.memberId) return q;
    const leg =
      resolveLegendaByMemberIdAtDate(q.memberId, endIso, baseRoster, history) ||
      q.legenda;
    return leg === q.legenda ? q : { ...q, legenda: leg };
  });

  return {
    ...schedule,
    days: hydrateRows(schedule.days || []),
    originalDays: hydrateRows(schedule.originalDays || []),
    quotas: hydratedQuotas,
  };
}

/**
 * Antes de persistir uma escala mensal, anexa `turno1MemberId`, `turno2MemberId`
 * e `quotas[].memberId` com base na data exata de cada dia. Quando o histórico
 * temporal já está ativo, remove o `rosterSnapshot` legado.
 */
export function attachMemberIdsToSchedule(
  schedule: MonthlySchedule,
  baseRoster: RosterMember[],
  history: RosterHistoryEntry[],
  fallbackMonthRoster?: RosterMember[],
  slotEfetivos?: { turno1EfetivoId?: string; turno2EfetivoId?: string }
): MonthlySchedule {
  const t1Efetivo = slotEfetivos?.turno1EfetivoId || DEFAULT_EFETIVO_TURNO1_ID;
  const t2Efetivo = slotEfetivos?.turno2EfetivoId || 'efetivo_2';

  const enrichRows = (rows: DayScheduleRow[]): DayScheduleRow[] =>
    rows.map((row) => {
      const isoDate = formatIsoDate(schedule.year, schedule.month, row.day);
      const t1 = row.turno1.trim().toUpperCase();
      const t2 = row.turno2.trim().toUpperCase();
      const t1Id = t1
        ? findMemberIdByLegendaAtDate(
            t1,
            isoDate,
            baseRoster,
            history,
            fallbackMonthRoster,
            t1Efetivo
          )
        : '';
      const t2Id = t2
        ? findMemberIdByLegendaAtDate(
            t2,
            isoDate,
            baseRoster,
            history,
            fallbackMonthRoster,
            t2Efetivo
          )
        : '';
      return {
        ...row,
        turno1: t1,
        turno2: t2,
        ...(t1Id ? { turno1MemberId: t1Id } : { turno1MemberId: '' }),
        ...(t2Id ? { turno2MemberId: t2Id } : { turno2MemberId: '' }),
      };
    });

  const endIso = getMonthEndIsoDate(schedule.monthKey);
  const rosterById = new Map(baseRoster.map((m) => [m.id, m]));
  const enrichedQuotas = (schedule.quotas || []).map((q) => {
    const leg = q.legenda.trim().toUpperCase();
    // Preserve explicit memberId if it exists in roster (prevents IOP/COM legenda collision)
    if (q.memberId && rosterById.has(q.memberId)) {
      return {
        ...q,
        legenda: leg,
        memberId: q.memberId,
      };
    }
    const resolvedId = leg
      ? findMemberIdByLegendaAtDate(
          leg,
          endIso,
          baseRoster,
          history,
          fallbackMonthRoster,
          t1Efetivo
        ) || q.memberId || ''
      : q.memberId || '';
    return {
      ...q,
      legenda: leg,
      ...(resolvedId ? { memberId: resolvedId } : {}),
    };
  });

  const next: MonthlySchedule = {
    ...schedule,
    days: enrichRows(schedule.days || []),
    originalDays: enrichRows(schedule.originalDays || []),
    quotas: enrichedQuotas,
  };

  if (history.length > 0) {
    delete next.rosterSnapshot;
  }

  return next;
}

/**
 * Calcula quais letras de A a Z estão disponíveis em `isoDate` para `targetMemberId`,
 * excluindo letras ocupadas por outros usuários ativos naquela data.
 */
export function getAvailableLegendasAtDate(
  isoDate: string,
  targetMemberId: string,
  baseRoster: RosterMember[],
  history: RosterHistoryEntry[]
): { available: string[]; takenBy: Map<string, RosterMember> } {
  const rosterAtDate = resolveRosterAtDate(isoDate, baseRoster, history);
  const takenBy = new Map<string, RosterMember>();
  for (const m of rosterAtDate) {
    if (m.id === targetMemberId) continue;
    if (!isRosterMemberActive(m)) continue;
    const leg = m.legenda.trim().toUpperCase();
    if (leg) takenBy.set(leg, m);
  }
  const available = LEGENDA_ALPHABET.filter((letter) => !takenBy.has(letter));
  return { available, takenBy };
}

/**
 * Calcula a diferença entre dois estados de um militar nos campos rastreados
 * pelo histórico temporal (`roster_history`).
 */
export function diffRosterTrackedFields(
  prev: RosterMember,
  next: RosterMember
): RosterChangePatch {
  const patch: RosterChangePatch = {};
  const prevLeg = prev.legenda.trim().toUpperCase();
  const nextLeg = next.legenda.trim().toUpperCase();
  if (prevLeg !== nextLeg) patch.legenda = nextLeg;

  const prevGrad = prev.grad.trim();
  const nextGrad = next.grad.trim();
  if (prevGrad !== nextGrad) patch.grad = nextGrad;

  const prevActive = Boolean(prev.active);
  const nextActive = Boolean(next.active);
  if (prevActive !== nextActive) patch.active = nextActive;

  const prevExcluso = Boolean(prev.excluso);
  const nextExcluso = Boolean(next.excluso);
  if (prevExcluso !== nextExcluso) patch.excluso = nextExcluso;

  const prevSup = prev.sup !== false;
  const nextSup = next.sup !== false;
  if (prevSup !== nextSup) patch.sup = nextSup;

  const prevFixo = prev.fixo !== false;
  const nextFixo = next.fixo !== false;
  if (prevFixo !== nextFixo) patch.fixo = nextFixo;

  const prevCrtec = (prev.crtecCode || '').trim().toUpperCase();
  const nextCrtec = (next.crtecCode || '').trim().toUpperCase();
  if (prevCrtec !== nextCrtec) patch.crtecCode = nextCrtec;

  return patch;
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
    memberId: m.id,
    legenda: m.legenda,
    targetShifts: allocated[idx],
    restrictionNote: '',
    unavailableDays: [],
  }));
}

export interface AutoDistributeScheduleResult {
  days: DayScheduleRow[];
  filledCount: number;
  unavailabilityConflicts: number;
  restConflicts: number;
  totalConflictAlerts: number;
}

/**
 * Distribui automaticamente os supervisores nos dias em aberto da escala mensal:
 * 1. Mantém intactos os dias já preenchidos manualmente e respeita as cotas (Meta) do mês.
 * 2. Evita indisponibilidades (e vésperas de Férias, Curso e Missão).
 * 3. Respeita a folga mínima entre turnos (inclusive nos primeiros dias considerando o fim do mês anterior).
 * 4. Equilibra a quantidade de fins de semana (sábados e domingos apenas, ignorando feriados).
 * Quando alguma restrição não puder ser satisfeita integralmente, minimiza os conflitos e
 * preenche os dias em aberto para ajuste manual posterior do escalante.
 */
export function autoDistributeOpenDays(params: {
  days: DayScheduleRow[];
  quotas: MemberMonthQuota[];
  roster: RosterMember[];
  prevMonthDays: DayScheduleRow[];
  unavailabilities: UnavailabilityRecord[];
  year: number;
  month: number;
  minRestShifts: number;
}): AutoDistributeScheduleResult {
  const {
    days,
    quotas,
    roster,
    prevMonthDays,
    unavailabilities,
    year,
    month,
    minRestShifts,
  } = params;

  const N = days.length;
  const resultDays: DayScheduleRow[] = days.map((d) => ({ ...d }));

  const openIndices: number[] = [];
  for (let i = 0; i < N; i++) {
    if (!(days[i].turno1 || '').trim()) {
      openIndices.push(i);
    }
  }

  const K = openIndices.length;
  if (K === 0) {
    return {
      days: resultDays,
      filledCount: 0,
      unavailabilityConflicts: 0,
      restConflicts: 0,
      totalConflictAlerts: 0,
    };
  }

  const activeMembers = roster
    .filter(
      (m) =>
        isRosterMemberActive(m) && m.sup !== false && m.legenda.trim() !== ''
    )
    .sort((a, b) => a.ant - b.ant);

  const M = activeMembers.length;
  if (M === 0) {
    return {
      days: resultDays,
      filledCount: 0,
      unavailabilityConflicts: 0,
      restConflicts: 0,
      totalConflictAlerts: 0,
    };
  }

  const memberIndexByLeg = new Map<string, number>();
  activeMembers.forEach((m, idx) => {
    memberIndexByLeg.set(m.legenda.trim().toUpperCase(), idx);
  });

  const restWindow = Math.max(1, Math.round(minRestShifts || 2));

  // Previous month tail: prevTail[offset - 1] is the supervisor at virtual index -offset
  const prevTail = new Int32Array(restWindow).fill(-1);
  for (let offset = 1; offset <= restWindow; offset++) {
    const prevIdx = prevMonthDays.length - offset;
    if (prevIdx >= 0) {
      const leg = (prevMonthDays[prevIdx]?.turno1 || '').trim().toUpperCase();
      const mIdx = memberIndexByLeg.get(leg);
      if (mIdx !== undefined) {
        prevTail[offset - 1] = mIdx;
      }
    }
  }

  // Locked (already filled) assignments
  const lockedAssign = new Int32Array(N).fill(-1);
  const lockedCount = new Int32Array(M);
  for (let i = 0; i < N; i++) {
    const leg = (days[i].turno1 || '').trim().toUpperCase();
    if (!leg) continue;
    const mIdx = memberIndexByLeg.get(leg);
    if (mIdx !== undefined) {
      lockedAssign[i] = mIdx;
      lockedCount[mIdx] += 1;
    } else {
      lockedAssign[i] = -2;
    }
  }

  // Build exact remaining-quota pool of size K
  const quotaByLeg = new Map<string, number>();
  for (const q of quotas) {
    quotaByLeg.set(
      q.legenda.trim().toUpperCase(),
      Math.max(0, Math.round(Number(q.targetShifts) || 0))
    );
  }

  const rem = new Int32Array(M);
  let remSum = 0;
  for (let m = 0; m < M; m++) {
    const leg = activeMembers[m].legenda.trim().toUpperCase();
    const target = quotaByLeg.get(leg) ?? 0;
    const need = Math.max(0, target - lockedCount[m]);
    rem[m] = need;
    remSum += need;
  }

  // Adjust pool if manual pre-fills or unclosed quotas differ from K
  while (remSum > K) {
    let bestM = -1;
    let maxRem = 0;
    for (let m = M - 1; m >= 0; m--) {
      if (rem[m] > maxRem) {
        maxRem = rem[m];
        bestM = m;
      }
    }
    if (bestM < 0) break;
    rem[bestM] -= 1;
    remSum -= 1;
  }

  while (remSum < K) {
    let bestM = -1;
    let bestScore = Infinity;
    for (let m = 0; m < M; m++) {
      const totalM = lockedCount[m] + rem[m];
      // Prefer Fixos first, then fewest total shifts
      const score = (activeMembers[m].fixo === false ? 100 : 0) + totalM;
      if (score < bestScore) {
        bestScore = score;
        bestM = m;
      }
    }
    if (bestM < 0) break;
    rem[bestM] += 1;
    remSum += 1;
  }

  const finalCount = new Int32Array(M);
  for (let m = 0; m < M; m++) {
    finalCount[m] = lockedCount[m] + rem[m];
  }

  // Precompute day properties (weekends only — holidays intentionally ignored)
  const isSat = new Uint8Array(N);
  const isSun = new Uint8Array(N);
  const isWkd = new Uint8Array(N);
  let totalSats = 0;
  let totalSuns = 0;
  for (let i = 0; i < N; i++) {
    const wd = getWeekdayNumber(year, month, days[i].day);
    if (wd === 7) {
      isSat[i] = 1;
      isWkd[i] = 1;
      totalSats += 1;
    } else if (wd === 1) {
      isSun[i] = 1;
      isWkd[i] = 1;
      totalSuns += 1;
    }
  }
  const totalWkds = totalSats + totalSuns;

  // Precompute unavailability penalty matrix [dayIdx * M + memberIdx]
  const unavailPen = new Float64Array(N * M);
  for (let i = 0; i < N; i++) {
    const iso = formatIsoDate(year, month, days[i].day);
    for (let m = 0; m < M; m++) {
      const check = isBlockedForDutyOnDate(
        iso,
        activeMembers[m].legenda,
        unavailabilities,
        activeMembers[m].id
      );
      if (check.blocked) {
        unavailPen[i * M + m] = check.isEveBlock ? 1_000_000 : 1_200_000;
      }
    }
  }

  // Ideal proportional weekend & spacing targets per supervisor
  const idealWkd = new Float64Array(M);
  const idealSat = new Float64Array(M);
  const idealSun = new Float64Array(M);
  const idealGap = new Float64Array(M);
  for (let m = 0; m < M; m++) {
    const share = N > 0 ? finalCount[m] / N : 0;
    idealWkd[m] = totalWkds * share;
    idealSat[m] = totalSats * share;
    idealSun[m] = totalSuns * share;
    idealGap[m] = finalCount[m] > 1 ? N / finalCount[m] : N;
  }

  // Reusable scratch buffers for fast evaluation
  const wkdCount = new Int32Array(M);
  const satCount = new Int32Array(M);
  const sunCount = new Int32Array(M);
  const lastDay = new Int32Array(M);

  const evaluate = (assign: Int32Array): number => {
    wkdCount.fill(0);
    satCount.fill(0);
    sunCount.fill(0);
    lastDay.fill(-999);

    for (let offset = restWindow; offset >= 1; offset--) {
      const pm = prevTail[offset - 1];
      if (pm >= 0) {
        lastDay[pm] = -offset;
      }
    }

    let cost = 0;

    for (let i = 0; i < N; i++) {
      const m = assign[i];
      if (m < 0) continue;

      const uPen = unavailPen[i * M + m];
      if (uPen > 0) {
        cost += uPen;
      }

      // Check every shift within the minimum rest window (including previous month)
      for (let dist = 1; dist <= restWindow; dist++) {
        const prevIdx = i - dist;
        const other =
          prevIdx >= 0 ? assign[prevIdx] : prevTail[-prevIdx - 1];
        if (other === m) {
          if (dist === 1) {
            cost += 50_000;
          } else {
            cost += 20_000 + (restWindow - dist) * 2_000;
          }
        }
      }

      const prevWorked = lastDay[m];
      if (prevWorked >= 0) {
        const gap = i - prevWorked;
        const gDiff = gap - idealGap[m];
        cost += 0.35 * gDiff * gDiff;
        if (isWkd[i] && isWkd[prevWorked] && gap <= 8) {
          cost += 8;
        }
      }
      lastDay[m] = i;

      if (isWkd[i]) {
        wkdCount[m] += 1;
        if (isSat[i]) {
          satCount[m] += 1;
        } else {
          sunCount[m] += 1;
        }
      }
    }

    // Proportional weekend balance (ignoring holidays)
    for (let m = 0; m < M; m++) {
      if (finalCount[m] <= 0) continue;
      const diff = wkdCount[m] - idealWkd[m];
      cost += 400 * diff * diff;
      const absDiff = Math.abs(diff);
      if (absDiff > 1.001) {
        const excess = absDiff - 1;
        cost += 1_800 * excess * excess;
      }
      const satDiff = satCount[m] - idealSat[m];
      const sunDiff = sunCount[m] - idealSun[m];
      cost += 35 * (satDiff * satDiff + sunDiff * sunDiff);
    }

    return cost;
  };

  // Constructive MRV initializer for each restart
  const buildConstructive = (randomize: boolean): Int32Array => {
    const assign = new Int32Array(lockedAssign);
    const remCopy = new Int32Array(rem);
    const curWkd = new Int32Array(M);
    for (let i = 0; i < N; i++) {
      const m = assign[i];
      if (m >= 0 && isWkd[i]) curWkd[m] += 1;
    }

    // Order open days by scarcity (fewest unblocked eligible supervisors first)
    const orderedOpen = [...openIndices].map((dayIdx) => {
      let availCount = 0;
      for (let m = 0; m < M; m++) {
        if (remCopy[m] > 0 && unavailPen[dayIdx * M + m] === 0) {
          availCount += 1;
        }
      }
      const jitter = randomize ? Math.random() * 2.5 : 0;
      return { dayIdx, score: availCount + jitter };
    });
    orderedOpen.sort((a, b) => a.score - b.score || a.dayIdx - b.dayIdx);

    for (const { dayIdx } of orderedOpen) {
      let bestM = -1;
      let bestLocal = Infinity;

      for (let m = 0; m < M; m++) {
        if (remCopy[m] <= 0) continue;
        let local = unavailPen[dayIdx * M + m];

        // Check rest window in both directions (including prev month)
        for (let dist = 1; dist <= restWindow; dist++) {
          const prevIdx = dayIdx - dist;
          const prevM =
            prevIdx >= 0 ? assign[prevIdx] : prevTail[-prevIdx - 1];
          if (prevM === m) {
            local += dist === 1 ? 50_000 : 20_000;
          }
          const nextIdx = dayIdx + dist;
          if (nextIdx < N && assign[nextIdx] === m) {
            local += dist === 1 ? 50_000 : 20_000;
          }
        }

        if (isWkd[dayIdx]) {
          const nextWkdDiff = curWkd[m] + 1 - idealWkd[m];
          local += 400 * nextWkdDiff * nextWkdDiff;
        }

        // Prefer supervisors with more remaining shifts left to place
        local -= remCopy[m] * 3;
        if (randomize) {
          local += Math.random() * 25;
        }

        if (local < bestLocal) {
          bestLocal = local;
          bestM = m;
        }
      }

      if (bestM >= 0) {
        assign[dayIdx] = bestM;
        remCopy[bestM] -= 1;
        if (isWkd[dayIdx]) curWkd[bestM] += 1;
      }
    }

    return assign;
  };

  let globalBestAssign = buildConstructive(false);
  let globalBestCost = evaluate(globalBestAssign);

  if (K >= 2) {
    const NUM_RESTARTS = 14;
    const SA_STEPS = 2200;

    for (let restart = 0; restart < NUM_RESTARTS; restart++) {
      const cur =
        restart === 0 ? new Int32Array(globalBestAssign) : buildConstructive(true);
      let curCost = evaluate(cur);

      let restartBest = new Int32Array(cur);
      let restartBestCost = curCost;

      // Simulated Annealing with 2-swaps and occasional 3-cycles
      const startTemp = curCost >= 15_000 ? 35_000 : 900;
      const endTemp = 2;
      const decay = Math.pow(endTemp / startTemp, 1 / SA_STEPS);
      let temp = startTemp;

      for (let step = 0; step < SA_STEPS; step++) {
        const use3Cycle = K >= 3 && Math.random() < 0.15;

        if (use3Cycle) {
          const pa = Math.floor(Math.random() * K);
          let pb = Math.floor(Math.random() * (K - 1));
          if (pb >= pa) pb += 1;
          let pc = Math.floor(Math.random() * (K - 2));
          const minAB = pa < pb ? pa : pb;
          const maxAB = pa < pb ? pb : pa;
          if (pc >= minAB) pc += 1;
          if (pc >= maxAB) pc += 1;

          const da = openIndices[pa];
          const db = openIndices[pb];
          const dc = openIndices[pc];
          const va = cur[da];
          const vb = cur[db];
          const vc = cur[dc];
          if (va === vb && vb === vc) {
            temp *= decay;
            continue;
          }

          cur[da] = vb;
          cur[db] = vc;
          cur[dc] = va;
          const nextCost = evaluate(cur);
          const delta = nextCost - curCost;

          if (delta <= 0 || Math.random() < Math.exp(-delta / temp)) {
            curCost = nextCost;
            if (curCost < restartBestCost) {
              restartBestCost = curCost;
              restartBest = new Int32Array(cur);
            }
          } else {
            cur[da] = va;
            cur[db] = vb;
            cur[dc] = vc;
          }
        } else {
          const pa = Math.floor(Math.random() * K);
          let pb = Math.floor(Math.random() * (K - 1));
          if (pb >= pa) pb += 1;

          const da = openIndices[pa];
          const db = openIndices[pb];
          const va = cur[da];
          const vb = cur[db];
          if (va === vb) {
            temp *= decay;
            continue;
          }

          cur[da] = vb;
          cur[db] = va;
          const nextCost = evaluate(cur);
          const delta = nextCost - curCost;

          if (delta <= 0 || Math.random() < Math.exp(-delta / temp)) {
            curCost = nextCost;
            if (curCost < restartBestCost) {
              restartBestCost = curCost;
              restartBest = new Int32Array(cur);
            }
          } else {
            cur[da] = va;
            cur[db] = vb;
          }
        }

        temp *= decay;
      }

      // Exhaustive 2-opt steepest-descent polish on restart best
      for (let pass = 0; pass < 40; pass++) {
        let bestSwapA = -1;
        let bestSwapB = -1;
        let bestSwapCost = restartBestCost - 1e-6;

        for (let pa = 0; pa < K - 1; pa++) {
          const da = openIndices[pa];
          const va = restartBest[da];
          for (let pb = pa + 1; pb < K; pb++) {
            const db = openIndices[pb];
            const vb = restartBest[db];
            if (va === vb) continue;

            restartBest[da] = vb;
            restartBest[db] = va;
            const c = evaluate(restartBest);
            if (c < bestSwapCost) {
              bestSwapCost = c;
              bestSwapA = da;
              bestSwapB = db;
            }
            restartBest[da] = va;
            restartBest[db] = vb;
          }
        }

        if (bestSwapA >= 0) {
          const tmp = restartBest[bestSwapA];
          restartBest[bestSwapA] = restartBest[bestSwapB];
          restartBest[bestSwapB] = tmp;
          restartBestCost = bestSwapCost;
        } else {
          break;
        }
      }

      if (restartBestCost < globalBestCost) {
        globalBestCost = restartBestCost;
        globalBestAssign = restartBest;
      }
    }

    // Final targeted 3-cycle polish if any hard conflict remains
    if (K >= 3 && globalBestCost >= 15_000) {
      for (let round = 0; round < 6; round++) {
        let improved = false;
        const conflictedPositions: number[] = [];

        for (let p = 0; p < K; p++) {
          const d = openIndices[p];
          const m = globalBestAssign[d];
          let hasHard = unavailPen[d * M + m] > 0;
          if (!hasHard) {
            for (let dist = 1; dist <= restWindow; dist++) {
              const prevIdx = d - dist;
              const prevM =
                prevIdx >= 0
                  ? globalBestAssign[prevIdx]
                  : prevTail[-prevIdx - 1];
              if (prevM === m) {
                hasHard = true;
                break;
              }
              const nextIdx = d + dist;
              if (nextIdx < N && globalBestAssign[nextIdx] === m) {
                hasHard = true;
                break;
              }
            }
          }
          if (hasHard) conflictedPositions.push(p);
        }

        for (const pa of conflictedPositions) {
          const da = openIndices[pa];
          for (let pb = 0; pb < K; pb++) {
            if (pb === pa) continue;
            const db = openIndices[pb];
            for (let pc = 0; pc < K; pc++) {
              if (pc === pa || pc === pb) continue;
              const dc = openIndices[pc];
              const va = globalBestAssign[da];
              const vb = globalBestAssign[db];
              const vc = globalBestAssign[dc];
              if (va === vb && vb === vc) continue;

              globalBestAssign[da] = vb;
              globalBestAssign[db] = vc;
              globalBestAssign[dc] = va;
              const c = evaluate(globalBestAssign);
              if (c < globalBestCost - 1e-6) {
                globalBestCost = c;
                improved = true;
              } else {
                globalBestAssign[da] = va;
                globalBestAssign[db] = vb;
                globalBestAssign[dc] = vc;
              }
            }
          }
        }

        if (!improved) break;
      }
    }
  }

  // Write chosen assignments back into open days
  for (const dayIdx of openIndices) {
    const mIdx = globalBestAssign[dayIdx];
    if (mIdx >= 0 && mIdx < M) {
      resultDays[dayIdx] = {
        ...resultDays[dayIdx],
        turno1: activeMembers[mIdx].legenda.trim().toUpperCase(),
        turno2: '',
        exp: '',
        inst: '',
        mis: '',
      };
    }
  }

  // Count conflicts using the exact same validator shown in the editor
  let unavailabilityConflicts = 0;
  let restConflicts = 0;
  let totalConflictAlerts = 0;
  for (let i = 0; i < N; i++) {
    const conflicts = getSlotConflicts(
      resultDays,
      i,
      'turno1',
      prevMonthDays,
      unavailabilities,
      year,
      month,
      minRestShifts
    );
    totalConflictAlerts += conflicts.length;
    if (conflicts.some((c) => c.severity === 'ind')) {
      unavailabilityConflicts += 1;
    }
    if (conflicts.some((c) => c.severity === 'dobra')) {
      restConflicts += 1;
    }
  }

  return {
    days: resultDays,
    filledCount: K,
    unavailabilityConflicts,
    restConflicts,
    totalConflictAlerts,
  };
}



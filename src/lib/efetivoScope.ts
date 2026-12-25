import type {
  DayScheduleRow,
  EfetivoRecord,
  MemberMonthQuota,
  MonthlySchedule,
  PermutaRecord,
  RosterChangeRecord,
  RosterHistoryEntry,
  RosterMember,
  UnavailabilityRecord,
} from '../types/escala';
import {
  DEFAULT_EFETIVOS,
  DEFAULT_EFETIVO_TURNO1_ID,
  DEFAULT_EFETIVO_TURNO2_ID,
  normalizeEfetivo,
} from '../types/escala';

export type EfetivoScopeValue = 'all' | string;

export interface ResolvedEfetivoSlots {
  turno1EfetivoId: string;
  turno2EfetivoId: string;
  turno1Sigla: string;
  turno2Sigla: string;
  turno1Nome: string;
  turno2Nome: string;
  slotByEfetivoId: Map<string, 0 | 1 | 2>;
  recordById: Map<string, EfetivoRecord>;
  switchableEfetivos: EfetivoRecord[];
}

export function resolveEfetivoSlots(
  efetivos: ReadonlyArray<EfetivoRecord> = DEFAULT_EFETIVOS
): ResolvedEfetivoSlots {
  const list = efetivos.length > 0 ? efetivos : DEFAULT_EFETIVOS;
  const recordById = new Map<string, EfetivoRecord>();
  const slotByEfetivoId = new Map<string, 0 | 1 | 2>();

  for (const e of list) {
    recordById.set(e.id, e);
    slotByEfetivoId.set(e.id, e.turnoSlot);
  }

  const t1 =
    list.find((e) => e.turnoSlot === 1 && e.active) ||
    list.find((e) => e.turnoSlot === 1) ||
    DEFAULT_EFETIVOS[0];
  const t2 =
    list.find((e) => e.turnoSlot === 2 && e.active) ||
    list.find((e) => e.turnoSlot === 2) ||
    DEFAULT_EFETIVOS[1];

  const switchableEfetivos = list
    .filter((e) => e.active && (e.turnoSlot === 1 || e.turnoSlot === 2))
    .sort((a, b) => a.order - b.order || a.turnoSlot - b.turnoSlot);

  return {
    turno1EfetivoId: t1?.id || DEFAULT_EFETIVO_TURNO1_ID,
    turno2EfetivoId: t2?.id || DEFAULT_EFETIVO_TURNO2_ID,
    turno1Sigla: t1?.sigla || 'IOP',
    turno2Sigla: t2?.sigla || 'COM',
    turno1Nome: t1?.nome || 'Informática Operacional',
    turno2Nome: t2?.nome || 'Comunicações',
    slotByEfetivoId,
    recordById,
    switchableEfetivos,
  };
}

export function filterRosterByEfetivo<T extends RosterMember>(
  roster: T[],
  scope: EfetivoScopeValue
): T[] {
  if (scope === 'all' || !scope) return roster;
  const normalizedScope = normalizeEfetivo(scope);
  return roster.filter((m) => normalizeEfetivo(m.efetivo) === normalizedScope);
}

export function buildScopeMemberSets(
  roster: RosterMember[],
  scope: EfetivoScopeValue
): { memberIds: Set<string>; legendas: Set<string> } {
  const memberIds = new Set<string>();
  const legendas = new Set<string>();
  if (scope === 'all' || !scope) {
    return { memberIds, legendas };
  }
  const normalizedScope = normalizeEfetivo(scope);
  for (const m of roster) {
    if (normalizeEfetivo(m.efetivo) !== normalizedScope) continue;
    if (m.id) memberIds.add(m.id);
    const leg = m.legenda.trim().toUpperCase();
    if (leg) legendas.add(leg);
  }
  return { memberIds, legendas };
}

function projectDayRowsForSlot(
  rows: DayScheduleRow[],
  turnoSlot: 1 | 2
): DayScheduleRow[] {
  if (turnoSlot === 1) {
    return rows.map((d) => ({
      ...d,
      turno1: d.turno1 || '',
      turno1MemberId: d.turno1MemberId || '',
      turno2: '',
      turno2MemberId: '',
    }));
  }
  return rows.map((d) => ({
    ...d,
    turno1: d.turno2 || '',
    turno1MemberId: d.turno2MemberId || '',
    turno2: '',
    turno2MemberId: '',
  }));
}

export function quotaBelongsToScope(
  q: MemberMonthQuota,
  turnoSlot: 1 | 2,
  memberIds: Set<string>,
  legendas: Set<string>
): boolean {
  if (q.memberId) {
    return memberIds.has(q.memberId);
  }
  // Legacy quotas created before multi-efetivo lacked memberId and belonged exclusively to turno1 (IOP)
  return turnoSlot === 1 && legendas.has(q.legenda.trim().toUpperCase());
}

/**
 * Projects a raw MonthlySchedule into the perspective of a single efetivo (IOP -> turno1, COM -> turno2 mapped to turno1).
 * In 'all' mode (turnoSlot === 0), returns the raw schedule untouched with both turno1 and turno2 intact.
 */
export function projectScheduleForEfetivo(
  schedule: MonthlySchedule,
  scope: EfetivoScopeValue,
  turnoSlot: 0 | 1 | 2,
  memberIds: Set<string>,
  legendas: Set<string>
): MonthlySchedule {
  if (scope === 'all' || turnoSlot === 0) {
    return schedule;
  }

  const projectedDays = projectDayRowsForSlot(schedule.days || [], turnoSlot);
  const projectedOriginalDays = projectDayRowsForSlot(
    schedule.originalDays || [],
    turnoSlot
  );
  const projectedQuotas = (schedule.quotas || []).filter((q) =>
    quotaBelongsToScope(q, turnoSlot, memberIds, legendas)
  );
  const projectedSnapshot = schedule.rosterSnapshot
    ? schedule.rosterSnapshot.filter(
        (m) => normalizeEfetivo(m.efetivo) === normalizeEfetivo(scope)
      )
    : undefined;

  if (turnoSlot === 1) {
    return {
      ...schedule,
      days: projectedDays,
      originalDays: projectedOriginalDays,
      quotas: projectedQuotas,
      ...(projectedSnapshot ? { rosterSnapshot: projectedSnapshot } : {}),
    };
  }

  return {
    ...schedule,
    days: projectedDays,
    originalDays: projectedOriginalDays,
    quotas: projectedQuotas,
    baseShifts: schedule.baseShiftsTurno2 ?? schedule.baseShifts,
    unavailPerShift: schedule.unavailPerShiftTurno2 ?? schedule.unavailPerShift,
    ...(projectedSnapshot ? { rosterSnapshot: projectedSnapshot } : {}),
  };
}

/**
 * Safely merges a scoped schedule edit back into the raw MonthlySchedule so saving
 * in IOP mode NEVER wipes COM (turno2) and saving in COM mode NEVER wipes IOP (turno1).
 */
export function mergeScopedScheduleIntoRaw(params: {
  rawSchedule: MonthlySchedule | null;
  editedScoped: MonthlySchedule;
  turnoSlot: 0 | 1 | 2;
  scopedMemberIds: Set<string>;
  scopedLegendas: Set<string>;
  scopedRoster: RosterMember[];
}): MonthlySchedule {
  const {
    rawSchedule,
    editedScoped,
    turnoSlot,
    scopedMemberIds,
    scopedLegendas,
    scopedRoster,
  } = params;

  if (turnoSlot === 0) {
    return editedScoped;
  }

  const memberIdByLeg = new Map<string, string>();
  for (const m of scopedRoster) {
    const leg = m.legenda.trim().toUpperCase();
    if (!leg) continue;
    if (!memberIdByLeg.has(leg) || m.active) {
      memberIdByLeg.set(leg, m.id);
    }
  }

  const enrichScopedQuotas = (quotas: MemberMonthQuota[]): MemberMonthQuota[] =>
    quotas.map((q) => {
      const leg = q.legenda.trim().toUpperCase();
      const resolvedId = q.memberId || memberIdByLeg.get(leg) || '';
      return {
        ...q,
        legenda: leg,
        ...(resolvedId ? { memberId: resolvedId } : {}),
      };
    });

  const otherQuotas = (rawSchedule?.quotas || []).filter(
    (q) => !quotaBelongsToScope(q, turnoSlot, scopedMemberIds, scopedLegendas)
  );
  const mergedQuotas = [...otherQuotas, ...enrichScopedQuotas(editedScoped.quotas || [])];

  const mergeRows = (
    rawRows: DayScheduleRow[],
    editedRows: DayScheduleRow[]
  ): DayScheduleRow[] => {
    const rawByDay = new Map<number, DayScheduleRow>();
    for (const r of rawRows) rawByDay.set(r.day, r);

    return editedRows.map((ed) => {
      const prev = rawByDay.get(ed.day);
      if (turnoSlot === 1) {
        return {
          ...ed,
          turno1: (ed.turno1 || '').trim().toUpperCase(),
          turno1MemberId: ed.turno1MemberId || '',
          turno2: prev?.turno2 || '',
          turno2MemberId: prev?.turno2MemberId || '',
        };
      }
      // turnoSlot === 2: edited.turno1 maps back to raw.turno2; raw.turno1 stays untouched
      return {
        ...(prev || ed),
        day: ed.day,
        turno1: prev?.turno1 || '',
        turno1MemberId: prev?.turno1MemberId || '',
        turno2: (ed.turno1 || '').trim().toUpperCase(),
        turno2MemberId: ed.turno1MemberId || '',
      };
    });
  };

  const mergedDays = mergeRows(rawSchedule?.days || [], editedScoped.days || []);

  const hasMergedOriginal = Boolean(
    editedScoped.hasOriginalSnapshot || rawSchedule?.hasOriginalSnapshot
  );
  let mergedOriginalDays: DayScheduleRow[] = rawSchedule?.originalDays || [];
  if (editedScoped.originalDays && editedScoped.originalDays.length > 0) {
    mergedOriginalDays = mergeRows(
      rawSchedule?.originalDays || [],
      editedScoped.originalDays
    );
  }

  if (turnoSlot === 1) {
    return {
      ...(rawSchedule || editedScoped),
      ...editedScoped,
      days: mergedDays,
      hasOriginalSnapshot: hasMergedOriginal,
      originalDays: mergedOriginalDays,
      quotas: mergedQuotas,
      baseShifts: editedScoped.baseShifts,
      unavailPerShift: editedScoped.unavailPerShift,
      ...(rawSchedule?.baseShiftsTurno2 !== undefined
        ? { baseShiftsTurno2: rawSchedule.baseShiftsTurno2 }
        : {}),
      ...(rawSchedule?.unavailPerShiftTurno2 !== undefined
        ? { unavailPerShiftTurno2: rawSchedule.unavailPerShiftTurno2 }
        : {}),
      rosterSnapshot: rawSchedule?.rosterSnapshot ?? editedScoped.rosterSnapshot,
    };
  }

  return {
    ...(rawSchedule || editedScoped),
    ...editedScoped,
    days: mergedDays,
    hasOriginalSnapshot: hasMergedOriginal,
    originalDays: mergedOriginalDays,
    quotas: mergedQuotas,
    baseShifts: rawSchedule?.baseShifts ?? editedScoped.baseShifts,
    unavailPerShift:
      rawSchedule?.unavailPerShift ?? editedScoped.unavailPerShift,
    baseShiftsTurno2: editedScoped.baseShifts,
    unavailPerShiftTurno2: editedScoped.unavailPerShift,
    rosterSnapshot: rawSchedule?.rosterSnapshot ?? editedScoped.rosterSnapshot,
  };
}

export function filterUnavailabilitiesByEfetivo(
  unavailabilities: UnavailabilityRecord[],
  scope: EfetivoScopeValue,
  turnoSlot: 0 | 1 | 2,
  memberIds: Set<string>,
  legendas: Set<string>
): UnavailabilityRecord[] {
  if (scope === 'all' || turnoSlot === 0) return unavailabilities;
  return unavailabilities.filter((u) => {
    if (u.memberId) {
      return memberIds.has(u.memberId);
    }
    return turnoSlot === 1 && legendas.has(u.legenda.trim().toUpperCase());
  });
}

export function filterPermutasByEfetivo(
  permutas: PermutaRecord[],
  scope: EfetivoScopeValue,
  turnoSlot: 0 | 1 | 2,
  memberIds: Set<string>,
  legendas: Set<string>
): PermutaRecord[] {
  if (scope === 'all' || turnoSlot === 0) return permutas;
  const normalizedScope = normalizeEfetivo(scope);
  return permutas.filter((p) => {
    if (p.efetivo) {
      return normalizeEfetivo(p.efetivo) === normalizedScope;
    }
    if (p.requesterMemberId) {
      return memberIds.has(p.requesterMemberId);
    }
    if (p.targetMemberId) {
      return memberIds.has(p.targetMemberId);
    }
    return (
      turnoSlot === 1 &&
      (legendas.has(p.requesterLegenda.trim().toUpperCase()) ||
        legendas.has(p.targetLegenda.trim().toUpperCase()))
    );
  });
}

export function filterHistoryByEfetivo(
  history: RosterHistoryEntry[],
  scope: EfetivoScopeValue,
  memberIds: Set<string>
): RosterHistoryEntry[] {
  if (scope === 'all' || !scope) return history;
  return history.filter((h) => memberIds.has(h.memberId));
}

export function filterRosterChangesByEfetivo(
  changes: RosterChangeRecord[],
  scope: EfetivoScopeValue,
  memberIds: Set<string>
): RosterChangeRecord[] {
  if (scope === 'all' || !scope) return changes;
  return changes.filter((c) => memberIds.has(c.memberId));
}

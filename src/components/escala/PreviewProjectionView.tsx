import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  FlaskConical,
  Plus,
  RotateCcw,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  MonthlySchedule,
  RosterChangeRecord,
  RosterHistoryEntry,
  RosterMember,
  UnavailabilityReason,
  UnavailabilityRecord,
} from '../../types/escala';
import {
  addDaysIso,
  countsForShiftDiscount,
  formatIsoDate,
  formatMonthKey,
  formatRosterChangeSummary,
  getBrazilHolidayName,
  getDaysInMonth,
  getWeekdayLowerPt,
  isBlockedForDutyOnDate,
  isRosterMemberActive,
  isUnavailabilityActive,
  isWeekendDay,
  matchesUnavailabilityMember,
  MONTH_ABBR_PT,
  MONTH_NAMES_PT,
  resolveRosterForMonthWithHistory,
} from '../../lib/scheduleEngine';

interface PreviewProjectionViewProps {
  months: MonthlySchedule[];
  roster: RosterMember[];
  rosterHistory?: RosterHistoryEntry[];
  rosterChanges: RosterChangeRecord[];
  unavailabilities: UnavailabilityRecord[];
  maxSvc: number;
  minRestShifts: number;
}

interface SimulatedAbsence {
  id: string;
  legenda: string;
  startDate: string;
  endDate: string;
  reason: UnavailabilityReason;
}

interface HorizonMonth {
  year: number;
  month: number;
  monthKey: string;
  hasSchedule: boolean;
  scheduleStatus?: MonthlySchedule['status'];
}

interface SupervisorProjectionRow {
  member: RosterMember;
  legenda: string;
  realUnavailDays: number;
  simUnavailDays: number;
  totalUnavailDays: number;
  discount: number;
  formulaTarget: number;
  maxPossible: number;
  capacity: number;
  projectedShifts: number;
  limitedByCalendar: boolean;
  monthAbsences: Array<{
    id: string;
    startDate: string;
    endDate: string;
    reason: UnavailabilityReason;
    source: 'confirmado' | 'previsto' | 'simulado';
    daysInMonth: number;
  }>;
}

interface CriticalWindow {
  startDay: number;
  endDay: number;
  distinctAvailable: number;
  required: number;
}

interface MonthProjectionResult {
  year: number;
  month: number;
  monthKey: string;
  daysInMonth: number;
  rows: SupervisorProjectionRow[];
  totalCapacity: number;
  coveredByFixos: number;
  buracos: number;
  surplus: number;
  dailyAvailableCount: number[];
  zeroAvailableDays: number[];
  tightDays: number[];
  criticalWindows: CriticalWindow[];
}

const SIM_REASON_OPTIONS: UnavailabilityReason[] = [
  'Curso',
  'Missão',
  'Férias',
  'Pessoal',
  'Outro',
];

function diffDaysInclusive(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return 1;
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((endUtc - startUtc) / 86400000) + 1);
}

function formatCompactPeriod(startIso: string, endIso: string): string {
  const [sy, sm, sd] = startIso.split('-');
  const [ey, em, ed] = endIso.split('-');
  if (!sy || !sm || !sd) return startIso;
  if (!ey || !em || !ed || startIso === endIso) return `${sd}/${sm}`;
  if (sy === ey && sm === em) return `${sd}-${ed}/${sm}`;
  if (sy === ey) return `${sd}/${sm}-${ed}/${em}`;
  return `${sd}/${sm}/${sy}→${ed}/${em}/${ey}`;
}

function buildSimulatedRecord(sim: SimulatedAbsence): UnavailabilityRecord {
  return {
    id: `sim_${sim.id}`,
    legenda: sim.legenda,
    startDate: sim.startDate,
    endDate: sim.endDate,
    reason: sim.reason,
    situation: 'previsto',
    details: 'Simulação (Prévia)',
    status: 'approved',
    adminNote: '',
    createdByUid: 'simulation',
    createdByName: 'Simulação',
  };
}

function computeMonthProjection(params: {
  year: number;
  month: number;
  fixedRoster: RosterMember[];
  realUnavailabilities: UnavailabilityRecord[];
  simulatedAbsences: SimulatedAbsence[];
  baseShifts: number;
  unavailPerShift: number;
  minRestShifts: number;
}): MonthProjectionResult {
  const {
    year,
    month,
    fixedRoster,
    realUnavailabilities,
    simulatedAbsences,
    baseShifts,
    unavailPerShift,
    minRestShifts,
  } = params;

  const daysInMonth = getDaysInMonth(year, month);
  const monthKey = formatMonthKey(year, month);
  const monthStartIso = formatIsoDate(year, month, 1);
  const monthEndIso = formatIsoDate(year, month, daysInMonth);
  const minDayStep = Math.max(2, minRestShifts + 1);

  const activeRealUnavails = realUnavailabilities.filter(isUnavailabilityActive);
  const simRecords = simulatedAbsences.map(buildSimulatedRecord);
  const combinedUnavails = [...activeRealUnavails, ...simRecords];

  const dayIsos: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    dayIsos.push(formatIsoDate(year, month, d));
  }

  // Track which fixed supervisors are available on each day
  const availableLegendasPerDay: Set<string>[] = Array.from(
    { length: daysInMonth },
    () => new Set<string>()
  );

  const rawRows: Omit<SupervisorProjectionRow, 'projectedShifts'>[] = fixedRoster.map(
    (member) => {
      const upperLeg = member.legenda.trim().toUpperCase();
      let realUnavailDays = 0;
      let simUnavailDays = 0;
      let totalUnavailDays = 0;
      let maxPossible = 0;
      let lastDutyDay = -100;

      for (let d = 1; d <= daysInMonth; d++) {
        const iso = dayIsos[d - 1];
        const hasReal = activeRealUnavails.some(
          (u) =>
            countsForShiftDiscount(u.reason) &&
            matchesUnavailabilityMember(u, upperLeg, member.id) &&
            u.startDate <= iso &&
            iso <= u.endDate
        );
        const hasSim = simRecords.some(
          (u) =>
            countsForShiftDiscount(u.reason) &&
            u.legenda.trim().toUpperCase() === upperLeg &&
            u.startDate <= iso &&
            iso <= u.endDate
        );

        if (hasReal) realUnavailDays++;
        if (hasSim && !hasReal) simUnavailDays++;
        if (hasReal || hasSim) totalUnavailDays++;

        const blockInfo = isBlockedForDutyOnDate(
          iso,
          upperLeg,
          combinedUnavails,
          member.id
        );
        if (!blockInfo.blocked) {
          availableLegendasPerDay[d - 1].add(upperLeg);
          if (d - lastDutyDay >= minDayStep) {
            maxPossible++;
            lastDutyDay = d;
          }
        }
      }

      const discount = Math.floor(totalUnavailDays / unavailPerShift);
      const formulaTarget = Math.max(0, baseShifts - discount);
      const capacity = Math.min(maxPossible, formulaTarget);

      // Collect overlapping absences for display
      const monthAbsences: SupervisorProjectionRow['monthAbsences'] = [];

      for (const u of activeRealUnavails) {
        if (!matchesUnavailabilityMember(u, upperLeg, member.id)) continue;
        if (u.endDate < monthStartIso || u.startDate > monthEndIso) continue;
        const clampedStart = u.startDate < monthStartIso ? monthStartIso : u.startDate;
        const clampedEnd = u.endDate > monthEndIso ? monthEndIso : u.endDate;
        monthAbsences.push({
          id: u.id,
          startDate: u.startDate,
          endDate: u.endDate,
          reason: u.reason,
          source: u.situation === 'confirmado' ? 'confirmado' : 'previsto',
          daysInMonth: diffDaysInclusive(clampedStart, clampedEnd),
        });
      }

      for (const s of simulatedAbsences) {
        if (s.legenda.trim().toUpperCase() !== upperLeg) continue;
        if (s.endDate < monthStartIso || s.startDate > monthEndIso) continue;
        const clampedStart = s.startDate < monthStartIso ? monthStartIso : s.startDate;
        const clampedEnd = s.endDate > monthEndIso ? monthEndIso : s.endDate;
        monthAbsences.push({
          id: `sim_${s.id}`,
          startDate: s.startDate,
          endDate: s.endDate,
          reason: s.reason,
          source: 'simulado',
          daysInMonth: diffDaysInclusive(clampedStart, clampedEnd),
        });
      }

      monthAbsences.sort((a, b) => a.startDate.localeCompare(b.startDate));

      return {
        member,
        legenda: upperLeg,
        realUnavailDays,
        simUnavailDays,
        totalUnavailDays,
        discount,
        formulaTarget,
        maxPossible,
        capacity,
        limitedByCalendar: maxPossible < formulaTarget,
        monthAbsences,
      };
    }
  );

  // Distribute shifts up to daysInMonth (same trimming strategy as QuantitativeView)
  const allocated = rawRows.map((r) => r.capacity);
  let sumAlloc = allocated.reduce((acc, v) => acc + v, 0);
  while (sumAlloc > daysInMonth) {
    const maxVal = Math.max(...allocated);
    if (maxVal <= 0) break;
    for (let i = 0; i < allocated.length && sumAlloc > daysInMonth; i++) {
      if (allocated[i] === maxVal) {
        allocated[i] -= 1;
        sumAlloc -= 1;
      }
    }
  }

  const rows: SupervisorProjectionRow[] = rawRows.map((r, idx) => ({
    ...r,
    projectedShifts: allocated[idx],
  }));

  const totalCapacity = rawRows.reduce((acc, r) => acc + r.capacity, 0);
  const coveredByFixos = Math.min(daysInMonth, totalCapacity);
  const buracos = Math.max(0, daysInMonth - totalCapacity);
  const surplus = Math.max(0, totalCapacity - daysInMonth);

  const dailyAvailableCount = availableLegendasPerDay.map((set) => set.size);
  const zeroAvailableDays: number[] = [];
  const tightDays: number[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const count = dailyAvailableCount[d - 1];
    if (count === 0) zeroAvailableDays.push(d);
    if (count > 0 && count <= minRestShifts) tightDays.push(d);
  }

  // Detect consecutive windows of size minDayStep where distinct available fixed supervisors < minDayStep
  const criticalWindows: CriticalWindow[] = [];
  if (fixedRoster.length > 0 && daysInMonth >= minDayStep) {
    for (let startIdx = 0; startIdx <= daysInMonth - minDayStep; startIdx++) {
      const union = new Set<string>();
      for (let k = 0; k < minDayStep; k++) {
        availableLegendasPerDay[startIdx + k].forEach((leg) => union.add(leg));
      }
      if (union.size < minDayStep) {
        const startDay = startIdx + 1;
        const endDay = startIdx + minDayStep;
        const prev = criticalWindows[criticalWindows.length - 1];
        if (prev && startDay <= prev.endDay + 1) {
          prev.endDay = endDay;
          prev.distinctAvailable = Math.min(prev.distinctAvailable, union.size);
        } else {
          criticalWindows.push({
            startDay,
            endDay,
            distinctAvailable: union.size,
            required: minDayStep,
          });
        }
      }
    }
  }

  return {
    year,
    month,
    monthKey,
    daysInMonth,
    rows,
    totalCapacity,
    coveredByFixos,
    buracos,
    surplus,
    dailyAvailableCount,
    zeroAvailableDays,
    tightDays,
    criticalWindows,
  };
}

export const PreviewProjectionView: React.FC<PreviewProjectionViewProps> = ({
  months,
  roster,
  rosterHistory = [],
  rosterChanges,
  unavailabilities,
  maxSvc,
  minRestShifts,
}) => {
  const effectiveMaxSvc = Math.max(1, Math.round(maxSvc || 7));
  const effectiveMinRest = Math.max(1, Math.round(minRestShifts || 2));

  const scheduleByMonthKey = useMemo(
    () => new Map(months.map((m) => [m.monthKey, m])),
    [months]
  );

  // Build 1-year horizon from current date (current month through +12 months)
  const horizonMonths = useMemo<HorizonMonth[]>(() => {
    const now = new Date();
    const baseYear = now.getFullYear();
    const baseMonth = now.getMonth(); // 0-indexed
    const list: HorizonMonth[] = [];
    for (let offset = 0; offset <= 12; offset++) {
      const dt = new Date(baseYear, baseMonth + offset, 1);
      const y = dt.getFullYear();
      const m = dt.getMonth() + 1;
      const key = formatMonthKey(y, m);
      const existing = scheduleByMonthKey.get(key);
      list.push({
        year: y,
        month: m,
        monthKey: key,
        hasSchedule: Boolean(existing),
        scheduleStatus: existing?.status,
      });
    }
    return list;
  }, [scheduleByMonthKey]);

  // Default to the next month without a created schedule within the 1-year limit
  const defaultMonthKey = useMemo(() => {
    const nextUncreated = horizonMonths
      .slice(1)
      .find((item) => !item.hasSchedule);
    if (nextUncreated) return nextUncreated.monthKey;
    if (horizonMonths[0] && !horizonMonths[0].hasSchedule) {
      return horizonMonths[0].monthKey;
    }
    return horizonMonths[1]?.monthKey || horizonMonths[0]?.monthKey || '';
  }, [horizonMonths]);

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(
    () => defaultMonthKey
  );

  // Ensure selectedMonthKey is always within horizonMonths
  const activeHorizon = useMemo(() => {
    return (
      horizonMonths.find((h) => h.monthKey === selectedMonthKey) ||
      horizonMonths.find((h) => h.monthKey === defaultMonthKey) ||
      horizonMonths[0]
    );
  }, [horizonMonths, selectedMonthKey, defaultMonthKey]);

  const selectedYear = activeHorizon.year;
  const selectedMonth = activeHorizon.month;

  // Calculation parameters (default 4 days per shift reduction, matching user rule)
  const [baseShifts, setBaseShifts] = useState<number>(effectiveMaxSvc);
  const [unavailPerShift, setUnavailPerShift] = useState<4 | 5>(4);

  const clampedBaseShifts = Math.min(
    effectiveMaxSvc,
    Math.max(1, baseShifts || effectiveMaxSvc)
  );

  // Resolve month-specific effective roster via temporal history (with legacy fallback)
  const resolvedSelectedRoster = useMemo(
    () =>
      resolveRosterForMonthWithHistory(
        activeHorizon.monthKey,
        roster,
        rosterHistory,
        rosterChanges,
        scheduleByMonthKey.get(activeHorizon.monthKey)
      ),
    [
      activeHorizon.monthKey,
      roster,
      rosterHistory,
      rosterChanges,
      scheduleByMonthKey,
    ]
  );

  // Only active fixed supervisors participate in capacity/buraco projections
  const fixedRoster = useMemo(
    () =>
      resolvedSelectedRoster.roster
        .filter(
          (m) =>
            isRosterMemberActive(m) &&
            m.sup !== false &&
            m.fixo !== false &&
            m.legenda.trim() !== ''
        )
        .sort((a, b) => a.ant - b.ant),
    [resolvedSelectedRoster]
  );

  // Active Expediente supervisors (displayed for decision support, excluded from fixed math)
  const expedienteRoster = useMemo(
    () =>
      resolvedSelectedRoster.roster
        .filter(
          (m) =>
            isRosterMemberActive(m) &&
            m.sup !== false &&
            m.fixo === false &&
            m.legenda.trim() !== ''
        )
        .sort((a, b) => a.ant - b.ant),
    [resolvedSelectedRoster]
  );

  // Simulator state (client-side only; never persisted)
  const [simulatedAbsences, setSimulatedAbsences] = useState<
    SimulatedAbsence[]
  >([]);
  const [simLegenda, setSimLegenda] = useState<string>(
    () => fixedRoster[0]?.legenda.trim().toUpperCase() || ''
  );
  const [simReason, setSimReason] = useState<UnavailabilityReason>('Curso');
  const [simStartDate, setSimStartDate] = useState<string>(() =>
    formatIsoDate(selectedYear, selectedMonth, 1)
  );
  const [simDurationDays, setSimDurationDays] = useState<number>(5);
  const [simEndDate, setSimEndDate] = useState<string>(() =>
    addDaysIso(formatIsoDate(selectedYear, selectedMonth, 1), 4)
  );

  const activeSimLegenda = useMemo(() => {
    const valid = fixedRoster.some(
      (m) => m.legenda.trim().toUpperCase() === simLegenda
    );
    return valid ? simLegenda : fixedRoster[0]?.legenda.trim().toUpperCase() || '';
  }, [fixedRoster, simLegenda]);

  const selectMonthAndSyncForm = (targetKey: string) => {
    setSelectedMonthKey(targetKey);
    const target = horizonMonths.find((h) => h.monthKey === targetKey);
    if (target) {
      const startIso = formatIsoDate(target.year, target.month, 1);
      const days = Math.max(1, Math.min(31, simDurationDays || 5));
      setSimStartDate(startIso);
      setSimEndDate(addDaysIso(startIso, days - 1));
    }
  };

  // Distinct allowed years & allowed months for the currently selected year
  const allowedYears = useMemo(() => {
    const set = new Set(horizonMonths.map((h) => h.year));
    return Array.from(set).sort((a, b) => a - b);
  }, [horizonMonths]);

  const allowedMonthsForYear = useMemo(
    () => horizonMonths.filter((h) => h.year === selectedYear),
    [horizonMonths, selectedYear]
  );

  const handleYearChange = (nextYear: number) => {
    const sameMonth = horizonMonths.find(
      (h) => h.year === nextYear && h.month === selectedMonth
    );
    const fallback = horizonMonths.find((h) => h.year === nextYear);
    if (sameMonth) {
      selectMonthAndSyncForm(sameMonth.monthKey);
    } else if (fallback) {
      selectMonthAndSyncForm(fallback.monthKey);
    }
  };

  const handleMonthChange = (nextMonth: number) => {
    const found = horizonMonths.find(
      (h) => h.year === selectedYear && h.month === nextMonth
    );
    if (found) selectMonthAndSyncForm(found.monthKey);
  };

  // 12-month overview projections (using each month's resolved roster + current params + active simulations)
  const horizonSummaries = useMemo(() => {
    return horizonMonths.map((h) => {
      const resolvedMonth = resolveRosterForMonthWithHistory(
        h.monthKey,
        roster,
        rosterHistory,
        rosterChanges,
        scheduleByMonthKey.get(h.monthKey)
      );
      const monthFixedRoster = resolvedMonth.roster
        .filter(
          (m) =>
            isRosterMemberActive(m) &&
            m.sup !== false &&
            m.fixo !== false &&
            m.legenda.trim() !== ''
        )
        .sort((a, b) => a.ant - b.ant);
      const proj = computeMonthProjection({
        year: h.year,
        month: h.month,
        fixedRoster: monthFixedRoster,
        realUnavailabilities: unavailabilities,
        simulatedAbsences,
        baseShifts: clampedBaseShifts,
        unavailPerShift,
        minRestShifts: effectiveMinRest,
      });
      return {
        ...h,
        buracos: proj.buracos,
        surplus: proj.surplus,
        hasCriticalWindow: proj.criticalWindows.length > 0,
        hasScheduledChanges: resolvedMonth.appliedChanges.length > 0,
      };
    });
  }, [
    horizonMonths,
    roster,
    rosterHistory,
    rosterChanges,
    scheduleByMonthKey,
    unavailabilities,
    simulatedAbsences,
    clampedBaseShifts,
    unavailPerShift,
    effectiveMinRest,
  ]);

  // Baseline (real unavailabilities only) vs Simulated (real + simulated)
  const baseline = useMemo(
    () =>
      computeMonthProjection({
        year: selectedYear,
        month: selectedMonth,
        fixedRoster,
        realUnavailabilities: unavailabilities,
        simulatedAbsences: [],
        baseShifts: clampedBaseShifts,
        unavailPerShift,
        minRestShifts: effectiveMinRest,
      }),
    [
      selectedYear,
      selectedMonth,
      fixedRoster,
      unavailabilities,
      clampedBaseShifts,
      unavailPerShift,
      effectiveMinRest,
    ]
  );

  const projected = useMemo(
    () =>
      computeMonthProjection({
        year: selectedYear,
        month: selectedMonth,
        fixedRoster,
        realUnavailabilities: unavailabilities,
        simulatedAbsences,
        baseShifts: clampedBaseShifts,
        unavailPerShift,
        minRestShifts: effectiveMinRest,
      }),
    [
      selectedYear,
      selectedMonth,
      fixedRoster,
      unavailabilities,
      simulatedAbsences,
      clampedBaseShifts,
      unavailPerShift,
      effectiveMinRest,
    ]
  );

  const monthStartIso = formatIsoDate(selectedYear, selectedMonth, 1);
  const monthEndIso = formatIsoDate(
    selectedYear,
    selectedMonth,
    projected.daysInMonth
  );

  const overlappingSimulations = useMemo(
    () =>
      simulatedAbsences.filter(
        (s) => s.endDate >= monthStartIso && s.startDate <= monthEndIso
      ),
    [simulatedAbsences, monthStartIso, monthEndIso]
  );

  const hasActiveSimulationInMonth = overlappingSimulations.length > 0;
  const buracosDelta = projected.buracos - baseline.buracos;
  const capacityDelta = projected.totalCapacity - baseline.totalCapacity;

  const memberNameByLegenda = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of fixedRoster) {
      map.set(
        m.legenda.trim().toUpperCase(),
        `${m.grad} ${m.nomeGuerra}`.trim() || m.legenda
      );
    }
    return map;
  }, [fixedRoster]);

  const handleSimStartChange = (nextStart: string) => {
    setSimStartDate(nextStart);
    if (!nextStart) return;
    const days = Math.max(1, simDurationDays || 1);
    setSimEndDate(addDaysIso(nextStart, days - 1));
  };

  const handleSimDurationChange = (nextDaysRaw: number) => {
    const days = Math.max(1, Math.min(60, Math.round(nextDaysRaw || 1)));
    setSimDurationDays(days);
    if (simStartDate) {
      setSimEndDate(addDaysIso(simStartDate, days - 1));
    }
  };

  const handleSimEndChange = (nextEnd: string) => {
    setSimEndDate(nextEnd);
    if (simStartDate && nextEnd >= simStartDate) {
      setSimDurationDays(diffDaysInclusive(simStartDate, nextEnd));
    }
  };

  const handleAddSimulation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSimLegenda || !simStartDate || !simEndDate) return;
    const start = simStartDate <= simEndDate ? simStartDate : simEndDate;
    const end = simEndDate >= simStartDate ? simEndDate : simStartDate;
    setSimulatedAbsences((prev) => [
      ...prev,
      {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        legenda: activeSimLegenda,
        startDate: start,
        endDate: end,
        reason: simReason,
      },
    ]);
  };

  const handleRemoveSimulation = (id: string) => {
    setSimulatedAbsences((prev) => prev.filter((item) => item.id !== id));
  };

  const activeRealUnavails = useMemo(
    () => unavailabilities.filter(isUnavailabilityActive),
    [unavailabilities]
  );

  const combinedUnavailsForMatrix = useMemo(
    () => [
      ...activeRealUnavails,
      ...simulatedAbsences.map(buildSimulatedRecord),
    ],
    [activeRealUnavails, simulatedAbsences]
  );

  const daysArray = useMemo(
    () => Array.from({ length: projected.daysInMonth }, (_, i) => i + 1),
    [projected.daysInMonth]
  );

  // Expediente availability & unavailabilities in the selected month (registered only)
  const expedienteSummary = useMemo(() => {
    const daysCount = projected.daysInMonth;
    const dailyAvailableCount = Array.from({ length: daysCount }, () => 0);

    const rows = expedienteRoster.map((member) => {
      const upperLeg = member.legenda.trim().toUpperCase();
      let unavailDays = 0;
      let availableDays = 0;

      for (let d = 1; d <= daysCount; d++) {
        const iso = formatIsoDate(selectedYear, selectedMonth, d);
        const hasDirect = activeRealUnavails.some(
          (u) =>
            matchesUnavailabilityMember(u, upperLeg, member.id) &&
            u.startDate <= iso &&
            iso <= u.endDate
        );
        if (hasDirect) unavailDays++;

        const blockInfo = isBlockedForDutyOnDate(
          iso,
          upperLeg,
          activeRealUnavails,
          member.id
        );
        if (!blockInfo.blocked) {
          availableDays++;
          dailyAvailableCount[d - 1] += 1;
        }
      }

      const monthAbsences: SupervisorProjectionRow['monthAbsences'] = [];
      for (const u of activeRealUnavails) {
        if (!matchesUnavailabilityMember(u, upperLeg, member.id)) continue;
        if (u.endDate < monthStartIso || u.startDate > monthEndIso) continue;
        const clampedStart =
          u.startDate < monthStartIso ? monthStartIso : u.startDate;
        const clampedEnd = u.endDate > monthEndIso ? monthEndIso : u.endDate;
        monthAbsences.push({
          id: u.id,
          startDate: u.startDate,
          endDate: u.endDate,
          reason: u.reason,
          source: u.situation === 'confirmado' ? 'confirmado' : 'previsto',
          daysInMonth: diffDaysInclusive(clampedStart, clampedEnd),
        });
      }
      monthAbsences.sort((a, b) => a.startDate.localeCompare(b.startDate));

      return {
        member,
        legenda: upperLeg,
        unavailDays,
        availableDays,
        monthAbsences,
      };
    });

    return { rows, dailyAvailableCount };
  }, [
    expedienteRoster,
    projected.daysInMonth,
    selectedYear,
    selectedMonth,
    activeRealUnavails,
    monthStartIso,
    monthEndIso,
  ]);

  return (
    <div className="space-y-6">
      {/* Header & Period Picker */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              Prévia — {MONTH_NAMES_PT[selectedMonth - 1]} / {selectedYear}
            </h2>
            {activeHorizon.hasSchedule ? (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                {resolvedSelectedRoster.source === 'snapshot'
                  ? 'Escala já criada · efetivo congelado'
                  : 'Escala já criada'}
              </span>
            ) : (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                Escala futura
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Projeção quantitativa considerando apenas supervisores fixos (
            {fixedRoster.length} ativos) e folga mínima de {effectiveMinRest}{' '}
            {effectiveMinRest === 1 ? 'turno' : 'turnos'} (
            {effectiveMinRest * 24}h).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
            <CalendarRange className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedMonth}
              onChange={(e) => handleMonthChange(Number(e.target.value))}
              aria-label="Mês da prévia"
              className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
            >
              {allowedMonthsForYear.map((item) => (
                <option key={item.monthKey} value={item.month}>
                  {MONTH_NAMES_PT[item.month - 1]}
                  {item.hasSchedule ? ' (criada)' : ''}
                </option>
              ))}
            </select>
            <span className="text-slate-300">/</span>
            <select
              value={selectedYear}
              onChange={(e) => handleYearChange(Number(e.target.value))}
              aria-label="Ano da prévia"
              className="text-xs font-mono font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
            >
              {allowedYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Scheduled Roster Changes Applied to Selected Month */}
      {resolvedSelectedRoster.appliedChanges.length > 0 && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-950">
          <span className="font-semibold">
            Efetivo projetado com{' '}
            {resolvedSelectedRoster.appliedChanges.length}{' '}
            {resolvedSelectedRoster.appliedChanges.length === 1
              ? 'movimentação programada'
              : 'movimentações programadas'}
            :{' '}
          </span>
          <span className="text-indigo-900">
            {resolvedSelectedRoster.appliedChanges
              .map(
                (chg) =>
                  `${chg.memberLabel} (${formatRosterChangeSummary(chg.changes)})`
              )
              .join('; ')}
            .
          </span>
        </div>
      )}

      {/* 12-Month Outlook Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Horizonte de 12 meses (buracos previstos)
          </span>
          <span className="text-[11px] text-slate-400">
            Clique em um mês para detalhar
          </span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-7 xl:grid-cols-[repeat(13,minmax(0,1fr))] gap-1.5">
          {horizonSummaries.map((item) => {
            const isSelected = item.monthKey === activeHorizon.monthKey;
            const hasBuracos = item.buracos > 0;
            return (
              <button
                key={item.monthKey}
                type="button"
                onClick={() => selectMonthAndSyncForm(item.monthKey)}
                className={`px-2 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                    : hasBuracos
                    ? 'border-rose-200 bg-rose-50/40 hover:border-rose-300'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[11px] font-semibold leading-none ${
                      isSelected ? 'text-teal-900' : 'text-slate-700'
                    }`}
                  >
                    {MONTH_ABBR_PT[item.month - 1].replace('.', '')}/
                    {String(item.year).slice(-2)}
                  </span>
                  {item.hasSchedule && (
                    <span
                      title="Escala já criada"
                      className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0"
                    />
                  )}
                </div>
                <div
                  className={`mt-1.5 font-mono text-xs font-bold tabular-nums leading-none ${
                    hasBuracos
                      ? 'text-rose-700'
                      : item.hasCriticalWindow
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {hasBuracos ? `-${item.buracos}` : 'OK'}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums truncate">
                  {hasBuracos
                    ? `${item.buracos} ${item.buracos === 1 ? 'bur.' : 'bur.'}`
                    : `+${item.surplus} folga`}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-500">
            Serviços no mês
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {projected.daysInMonth}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            1 turno de 24h por dia
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-500">
            Capacidade dos fixos
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {projected.totalCapacity}
            </span>
            {hasActiveSimulationInMonth && capacityDelta !== 0 && (
              <span className="font-mono text-xs font-semibold text-indigo-700 tabular-nums">
                ({baseline.totalCapacity} → {projected.totalCapacity})
              </span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {fixedRoster.length} supervisores fixos ativos
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 ${
            projected.buracos > 0
              ? 'border-rose-300 bg-rose-50/70'
              : 'border-emerald-200 bg-emerald-50/50'
          }`}
        >
          <div
            className={`text-[11px] font-semibold ${
              projected.buracos > 0 ? 'text-rose-800' : 'text-emerald-800'
            }`}
          >
            Buracos (Expediente)
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-bold tabular-nums ${
                projected.buracos > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {projected.buracos}
            </span>
            {hasActiveSimulationInMonth && buracosDelta !== 0 && (
              <span className="font-mono text-xs font-bold text-rose-800 tabular-nums">
                ({baseline.buracos} → {projected.buracos},{' '}
                {buracosDelta > 0 ? `+${buracosDelta}` : buracosDelta})
              </span>
            )}
          </div>
          <div
            className={`mt-1 text-[11px] ${
              projected.buracos > 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {projected.buracos > 0
              ? `${projected.buracos} ${
                  projected.buracos === 1 ? 'serviço' : 'serviços'
                } para o pessoal do expediente`
              : 'Mês coberto apenas pelos fixos'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-500">
            Margem de capacidade
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-bold tabular-nums ${
                projected.surplus > 0 ? 'text-teal-700' : 'text-slate-700'
              }`}
            >
              {projected.surplus > 0 ? `+${projected.surplus}` : '0'}
            </span>
            {hasActiveSimulationInMonth &&
              projected.surplus !== baseline.surplus && (
                <span className="font-mono text-xs font-semibold text-indigo-700 tabular-nums">
                  (era +{baseline.surplus})
                </span>
              )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {projected.criticalWindows.length > 0
              ? `${projected.criticalWindows.length} ${
                  projected.criticalWindows.length === 1
                    ? 'período crítico'
                    : 'períodos críticos'
                } de folga`
              : projected.surplus > 0
              ? 'Serviços extras de folga antes de abrir buraco'
              : 'Sem margem de folga nos fixos'}
          </div>
        </div>
      </div>

      {/* Structural Critical Window Warning (if any) */}
      {projected.criticalWindows.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">
              Atenção: risco de falta de efetivo fixo em janela consecutiva
            </div>
            <p className="text-amber-800 leading-relaxed">
              Com folga mínima de {effectiveMinRest}{' '}
              {effectiveMinRest === 1 ? 'turno' : 'turnos'}, cada janela de{' '}
              {effectiveMinRest + 1} dias consecutivos exige ao menos{' '}
              {effectiveMinRest + 1} supervisores fixos distintos disponíveis.
              Períodos críticos:{' '}
              <span className="font-mono font-semibold">
                {projected.criticalWindows
                  .map((w) =>
                    w.startDay === w.endDay
                      ? `dia ${String(w.startDay).padStart(2, '0')} (${w.distinctAvailable} disp.)`
                      : `dias ${String(w.startDay).padStart(2, '0')}-${String(
                          w.endDay
                        ).padStart(2, '0')} (mín. ${w.distinctAvailable} disp.)`
                  )
                  .join('; ')}
              </span>
              .
            </p>
          </div>
        </div>
      )}

      {/* Calculation Rules + What-If Simulator */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-indigo-600 shrink-0" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
              Simulador de impacto (curso, férias ou missão)
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 text-slate-600">
              <span className="font-medium">Base/sup.:</span>
              <input
                type="number"
                min={1}
                max={effectiveMaxSvc}
                value={clampedBaseShifts}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (!Number.isFinite(v)) return;
                  setBaseShifts(
                    Math.min(effectiveMaxSvc, Math.max(1, Math.round(v)))
                  );
                }}
                className="w-14 px-2 py-1 font-mono font-semibold text-center rounded-md border border-slate-200 bg-white text-slate-900"
              />
            </label>

            <div className="flex items-center gap-1.5 text-slate-600">
              <span className="font-medium">-1 svc a cada:</span>
              <div className="inline-flex rounded-md border border-slate-200 bg-white overflow-hidden">
                {([4, 5] as const).map((daysOpt) => (
                  <button
                    key={daysOpt}
                    type="button"
                    onClick={() => setUnavailPerShift(daysOpt)}
                    className={`px-2.5 py-1 text-xs font-mono font-semibold transition-colors cursor-pointer ${
                      unavailPerShift === daysOpt
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {daysOpt}d
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-4">
          <form
            onSubmit={handleAddSimulation}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end text-xs"
          >
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Supervisor fixo
              </label>
              <select
                value={activeSimLegenda}
                onChange={(e) => setSimLegenda(e.target.value)}
                disabled={fixedRoster.length === 0}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 font-medium"
              >
                {fixedRoster.map((m) => {
                  const leg = m.legenda.trim().toUpperCase();
                  const row = baseline.rows.find((r) => r.legenda === leg);
                  const daysOut = row?.realUnavailDays ?? 0;
                  return (
                    <option key={m.id} value={leg}>
                      {`${m.grad} ${m.nomeGuerra}`.trim()} ({leg})
                      {daysOut > 0 ? ` — ${daysOut}d fora` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Motivo
              </label>
              <select
                value={simReason}
                onChange={(e) =>
                  setSimReason(e.target.value as UnavailabilityReason)
                }
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
              >
                {SIM_REASON_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Início
              </label>
              <input
                type="date"
                value={simStartDate}
                onChange={(e) => handleSimStartChange(e.target.value)}
                required
                className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-200 bg-white text-slate-800"
              />
            </div>

            <div className="lg:col-span-1">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Dias
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={simDurationDays}
                onChange={(e) =>
                  handleSimDurationChange(Number(e.target.value))
                }
                className="w-full px-2 py-1.5 font-mono text-center rounded-lg border border-slate-200 bg-white text-slate-800"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Término
              </label>
              <input
                type="date"
                value={simEndDate}
                min={simStartDate}
                onChange={(e) => handleSimEndChange(e.target.value)}
                required
                className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-200 bg-white text-slate-800"
              />
            </div>

            <div className="lg:col-span-2">
              <button
                type="submit"
                disabled={fixedRoster.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Simular</span>
              </button>
            </div>
          </form>

          {simulatedAbsences.length > 0 ? (
            <div className="space-y-3 pt-1">
              {/* Active Simulation Verdict */}
              {hasActiveSimulationInMonth && (
                <div
                  className={`rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${
                    buracosDelta > 0
                      ? 'border-rose-200 bg-rose-50/70 text-rose-900'
                      : 'border-indigo-200 bg-indigo-50/60 text-indigo-950'
                  }`}
                >
                  {buracosDelta > 0 ? (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                  )}
                  <div className="leading-relaxed">
                    <span className="font-semibold">
                      Impacto em {MONTH_NAMES_PT[selectedMonth - 1]}/
                      {selectedYear}:{' '}
                    </span>
                    {buracosDelta > 0 ? (
                      <>
                        os buracos sobem de{' '}
                        <strong className="font-mono">{baseline.buracos}</strong>{' '}
                        para{' '}
                        <strong className="font-mono">
                          {projected.buracos}
                        </strong>{' '}
                        (+{buracosDelta}{' '}
                        {buracosDelta === 1 ? 'serviço' : 'serviços'} a mais para
                        o expediente).
                      </>
                    ) : projected.buracos > 0 ? (
                      <>
                        sem aumento de buracos — mantém{' '}
                        <strong className="font-mono">
                          {projected.buracos}
                        </strong>{' '}
                        {projected.buracos === 1 ? 'buraco' : 'buracos'} para o
                        expediente (capacidade dos fixos:{' '}
                        <span className="font-mono">
                          {baseline.totalCapacity} → {projected.totalCapacity}
                        </span>
                        ).
                      </>
                    ) : (
                      <>
                        escala segue coberta pelos fixos (0 buracos)
                        {projected.surplus !== baseline.surplus
                          ? `, reduzindo a margem de +${baseline.surplus} para +${projected.surplus} serviço(s).`
                          : `, mantendo margem de +${projected.surplus} serviço(s).`}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Active Simulated Absences List */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {simulatedAbsences.map((sim) => {
                    const days = diffDaysInclusive(sim.startDate, sim.endDate);
                    const inThisMonth =
                      sim.endDate >= monthStartIso &&
                      sim.startDate <= monthEndIso;
                    return (
                      <div
                        key={sim.id}
                        className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs ${
                          inThisMonth
                            ? 'border-indigo-200 bg-indigo-50/70 text-indigo-900'
                            : 'border-slate-200 bg-slate-50 text-slate-500'
                        }`}
                      >
                        <span className="font-semibold">
                          {memberNameByLegenda.get(sim.legenda) || sim.legenda}
                        </span>
                        <span className="text-[11px] font-mono">
                          {formatCompactPeriod(sim.startDate, sim.endDate)} (
                          {days}d)
                        </span>
                        <span className="text-[11px] opacity-80">
                          {sim.reason}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveSimulation(sim.id)}
                          title="Remover simulação"
                          className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setSimulatedAbsences([])}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Limpar simulação</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              Simule um curso, férias ou missão acima para testar o impacto nos
              buracos do mês. Nada é salvo nas indisponibilidades reais.
            </p>
          )}
        </div>
      </div>

      {/* Fixed Supervisors Breakdown Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-700 shrink-0" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
              Supervisores fixos — cálculo em {MONTH_NAMES_PT[selectedMonth - 1]}
              /{selectedYear}
            </h3>
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            Fórmula: {clampedBaseShifts} - ⌊dias fora / {unavailPerShift}⌋
          </span>
        </div>

        {fixedRoster.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nenhum supervisor fixo ativo encontrado no cadastro de efetivo.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2.5 px-4 font-semibold">Supervisor</th>
                  <th className="py-2.5 px-3 font-semibold text-center">
                    Dias fora
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-center">
                    Desconto
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-center">
                    Capacidade
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-center">
                    Projeção
                  </th>
                  <th className="py-2.5 px-4 font-semibold">
                    Afastamentos no mês
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projected.rows.map((row) => {
                  const baseRow = baseline.rows.find(
                    (b) => b.legenda === row.legenda
                  );
                  const capChanged =
                    hasActiveSimulationInMonth &&
                    baseRow &&
                    baseRow.capacity !== row.capacity;

                  return (
                    <tr
                      key={row.member.id}
                      className={
                        row.simUnavailDays > 0
                          ? 'bg-indigo-50/30'
                          : 'hover:bg-slate-50/60'
                      }
                    >
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                            {row.legenda}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {`${row.member.grad} ${row.member.nomeGuerra}`.trim()}
                          </span>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={
                            row.totalUnavailDays > 0
                              ? 'font-semibold text-slate-900'
                              : 'text-slate-400'
                          }
                        >
                          {row.totalUnavailDays}d
                        </span>
                        {row.simUnavailDays > 0 && (
                          <span className="ml-1 text-[10px] font-semibold text-indigo-700">
                            (+{row.simUnavailDays}d sim.)
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                        {row.discount > 0 ? (
                          <span className="font-semibold text-amber-700">
                            -{row.discount}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            capChanged ? 'text-indigo-700' : 'text-slate-900'
                          }`}
                        >
                          {row.capacity}
                        </span>
                        {capChanged && baseRow && (
                          <span className="ml-1 text-[10px] text-slate-500">
                            (era {baseRow.capacity})
                          </span>
                        )}
                        {row.limitedByCalendar && (
                          <span
                            title={`Pela fórmula seriam ${row.formulaTarget}, mas os dias disponíveis com folga mínima comportam no máximo ${row.maxPossible}.`}
                            className="ml-1 text-[10px] text-amber-700 font-sans"
                          >
                            (máx. cal.)
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-teal-800 tabular-nums whitespace-nowrap">
                        {row.projectedShifts}
                      </td>

                      <td className="py-2.5 px-4 text-slate-600">
                        {row.monthAbsences.length === 0 ? (
                          <span className="text-slate-400">Disponível</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {row.monthAbsences.map((ab) => {
                              const countsDiscount = countsForShiftDiscount(
                                ab.reason
                              );
                              return (
                                <span
                                  key={ab.id}
                                  title={
                                    countsDiscount
                                      ? undefined
                                      : 'Bloqueia a data na escala, mas não gera desconto na quantidade de serviços.'
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] ${
                                    ab.source === 'simulado'
                                      ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                                      : !countsDiscount
                                      ? 'border-slate-200 bg-slate-50 text-slate-600'
                                      : ab.source === 'confirmado'
                                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                                      : 'border-amber-200 bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  <span className="font-mono font-medium">
                                    {formatCompactPeriod(
                                      ab.startDate,
                                      ab.endDate
                                    )}
                                  </span>
                                  <span>{ab.reason}</span>
                                  {!countsDiscount && (
                                    <span className="opacity-75">(s/ desc.)</span>
                                  )}
                                  {ab.source === 'previsto' && (
                                    <span className="opacity-75">(Prev.)</span>
                                  )}
                                  {ab.source === 'simulado' && (
                                    <span className="font-semibold">(Sim.)</span>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-800">
                  <td className="py-2.5 px-4">
                    Total ({fixedRoster.length} fixos)
                  </td>
                  <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                    {projected.rows.reduce(
                      (acc, r) => acc + r.totalUnavailDays,
                      0
                    )}
                    d
                  </td>
                  <td className="py-2.5 px-3 text-center font-mono tabular-nums text-amber-700">
                    -
                    {projected.rows.reduce((acc, r) => acc + r.discount, 0)}
                  </td>
                  <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                    {projected.totalCapacity}
                  </td>
                  <td className="py-2.5 px-3 text-center font-mono tabular-nums text-teal-800">
                    {projected.coveredByFixos} / {projected.daysInMonth}
                  </td>
                  <td className="py-2.5 px-4">
                    {projected.buracos > 0 ? (
                      <span className="text-rose-700 font-bold">
                        {projected.buracos}{' '}
                        {projected.buracos === 1 ? 'buraco' : 'buracos'} para o
                        Expediente
                      </span>
                    ) : (
                      <span className="text-emerald-700">
                        Sem buracos (+{projected.surplus} de margem)
                      </span>
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Expediente Availability Card (decision support only, excluded from fixed capacity) */}
      {expedienteRoster.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-600 shrink-0" />
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                Pessoal de Expediente — situação em{' '}
                {MONTH_NAMES_PT[selectedMonth - 1]}/{selectedYear}
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Apoio para cobertura de buracos (não entra no cálculo dos fixos)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2.5 px-4 font-semibold">Militar</th>
                  <th className="py-2.5 px-3 font-semibold text-center">
                    Dias fora
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-center">
                    Dias livres
                  </th>
                  <th className="py-2.5 px-4 font-semibold">
                    Indisponibilidades no mês
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expedienteSummary.rows.map((row) => (
                  <tr key={row.member.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                          {row.legenda}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {`${row.member.grad} ${row.member.nomeGuerra}`.trim()}
                        </span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          row.unavailDays > 0
                            ? 'font-semibold text-slate-900'
                            : 'text-slate-400'
                        }
                      >
                        {row.unavailDays}d
                      </span>
                    </td>

                    <td className="py-2.5 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          row.availableDays === 0
                            ? 'font-semibold text-rose-700'
                            : 'font-semibold text-teal-800'
                        }
                      >
                        {row.availableDays}d
                      </span>
                      <span className="text-slate-400">
                        /{projected.daysInMonth}
                      </span>
                    </td>

                    <td className="py-2.5 px-4 text-slate-600">
                      {row.monthAbsences.length === 0 ? (
                        <span className="text-emerald-700">
                          Disponível o mês todo
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {row.monthAbsences.map((ab) => (
                            <span
                              key={ab.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] ${
                                ab.source === 'confirmado'
                                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                              }`}
                            >
                              <span className="font-mono font-medium">
                                {formatCompactPeriod(ab.startDate, ab.endDate)}
                              </span>
                              <span>{ab.reason}</span>
                              {ab.source === 'previsto' && (
                                <span className="opacity-75">(Prev.)</span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Daily Availability Matrix (Fixed + Expediente) */}
      {(fixedRoster.length > 0 || expedienteRoster.length > 0) && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
              Mapa diário de disponibilidade (fixos e expediente)
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-200 border border-rose-300" />
                Confirmado
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-200 border border-amber-300" />
                Previsto
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-3.5 rounded-sm bg-amber-100 border border-amber-300 text-amber-800 font-mono text-[9px] font-bold inline-flex items-center justify-center">
                  V
                </span>
                Véspera (Férias/Curso/Missão)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-indigo-200 border border-indigo-400" />
                Simulado
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[10px] border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="sticky left-0 z-10 bg-slate-50 py-1.5 px-3 text-left font-semibold text-slate-600 border-r border-slate-200 min-w-[115px]">
                    Militar
                  </th>
                  {daysArray.map((d) => {
                    const wknd = isWeekendDay(selectedYear, selectedMonth, d);
                    const holiday = getBrazilHolidayName(
                      selectedYear,
                      selectedMonth,
                      d
                    );
                    const wd = getWeekdayLowerPt(
                      selectedYear,
                      selectedMonth,
                      d
                    );
                    return (
                      <th
                        key={d}
                        title={holiday || undefined}
                        className={`py-1 px-0.5 text-center font-mono border-r border-slate-100 min-w-[24px] ${
                          wknd || holiday ? 'text-rose-600' : 'text-slate-600'
                        }`}
                      >
                        <div className="leading-none font-bold">
                          {String(d).padStart(2, '0')}
                        </div>
                        <div className="text-[9px] font-sans font-normal opacity-80 mt-0.5">
                          {wd.slice(0, 1).toUpperCase()}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projected.rows.map((row) => (
                  <tr key={row.member.id}>
                    <td className="sticky left-0 z-10 bg-white py-1.5 px-3 border-r border-slate-200 whitespace-nowrap font-medium text-slate-800">
                      <span className="font-mono font-bold text-teal-800 mr-1.5">
                        {row.legenda}
                      </span>
                      <span>{row.member.nomeGuerra}</span>
                    </td>
                    {daysArray.map((d) => {
                      const iso = formatIsoDate(selectedYear, selectedMonth, d);
                      const simHit = simulatedAbsences.find(
                        (s) =>
                          s.legenda.trim().toUpperCase() === row.legenda &&
                          s.startDate <= iso &&
                          iso <= s.endDate
                      );
                      const realBlock = isBlockedForDutyOnDate(
                        iso,
                        row.legenda,
                        activeRealUnavails,
                        row.member.id
                      );
                      const fullBlock = isBlockedForDutyOnDate(
                        iso,
                        row.legenda,
                        combinedUnavailsForMatrix,
                        row.member.id
                      );

                      let cellClass = 'bg-white';
                      let cellLabel = '';
                      let title = `${row.member.nomeGuerra} — Disponível`;

                      if (realBlock.blocked) {
                        if (realBlock.isEveBlock) {
                          const eveReason =
                            realBlock.record?.reason || 'Férias';
                          cellClass = 'bg-amber-100/80 text-amber-800 font-semibold';
                          cellLabel = 'V';
                          title = `${row.member.nomeGuerra} — Véspera de ${eveReason}`;
                        } else if (realBlock.record?.situation === 'confirmado') {
                          cellClass = 'bg-rose-200/85 text-rose-900 font-bold';
                          cellLabel = (realBlock.record.reason || 'I')
                            .slice(0, 1)
                            .toUpperCase();
                          title = `${row.member.nomeGuerra} — ${realBlock.record.reason} (Confirmado)`;
                        } else {
                          cellClass = 'bg-amber-200/85 text-amber-900 font-bold';
                          cellLabel = (realBlock.record?.reason || 'P')
                            .slice(0, 1)
                            .toUpperCase();
                          title = `${row.member.nomeGuerra} — ${
                            realBlock.record?.reason || 'Indisponível'
                          } (Previsto)`;
                        }
                      } else if (simHit) {
                        cellClass = 'bg-indigo-200/90 text-indigo-950 font-bold';
                        cellLabel = simHit.reason.slice(0, 1).toUpperCase();
                        title = `${row.member.nomeGuerra} — ${simHit.reason} (Simulado)`;
                      } else if (fullBlock.blocked && fullBlock.isEveBlock) {
                        const eveReason = fullBlock.record?.reason || 'Férias';
                        cellClass = 'bg-indigo-100/80 text-indigo-800 font-semibold';
                        cellLabel = 'V';
                        title = `${row.member.nomeGuerra} — Véspera de ${eveReason} (Simulado)`;
                      }

                      return (
                        <td
                          key={d}
                          title={title}
                          className={`py-1 px-0.5 text-center border-r border-slate-100 ${cellClass}`}
                        >
                          {cellLabel}
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {/* Subtotal: Fixed Supervisors Available */}
                <tr className="bg-slate-50 border-t border-slate-200 font-mono font-bold">
                  <td className="sticky left-0 z-10 bg-slate-50 py-1.5 px-3 border-r border-slate-200 text-left font-sans text-slate-700 whitespace-nowrap">
                    Disp. (Fixos)
                  </td>
                  {daysArray.map((d) => {
                    const count = projected.dailyAvailableCount[d - 1] ?? 0;
                    const cls =
                      count === 0
                        ? 'bg-rose-600 text-white'
                        : count <= effectiveMinRest
                        ? 'bg-amber-200 text-amber-950'
                        : 'text-slate-700';
                    return (
                      <td
                        key={d}
                        title={`Dia ${String(d).padStart(2, '0')}: ${count} supervisor(es) fixo(s) disponíveis`}
                        className={`py-1.5 px-0.5 text-center border-r border-slate-100 tabular-nums ${cls}`}
                      >
                        {count}
                      </td>
                    );
                  })}
                </tr>

                {/* Expediente Group */}
                {expedienteSummary.rows.length > 0 && (
                  <>
                    <tr className="bg-slate-100/80 border-t border-slate-200">
                      <td
                        colSpan={daysArray.length + 1}
                        className="sticky left-0 py-1 px-3 text-[10px] font-bold uppercase tracking-wide text-slate-500"
                      >
                        Pessoal de Expediente (apoio)
                      </td>
                    </tr>
                    {expedienteSummary.rows.map((row) => (
                      <tr key={row.member.id}>
                        <td className="sticky left-0 z-10 bg-white py-1.5 px-3 border-r border-slate-200 whitespace-nowrap font-medium text-slate-700">
                          <span className="font-mono font-bold text-slate-500 mr-1.5">
                            {row.legenda}
                          </span>
                          <span>{row.member.nomeGuerra}</span>
                        </td>
                        {daysArray.map((d) => {
                          const iso = formatIsoDate(
                            selectedYear,
                            selectedMonth,
                            d
                          );
                          const realBlock = isBlockedForDutyOnDate(
                            iso,
                            row.legenda,
                            activeRealUnavails,
                            row.member.id
                          );

                          let cellClass = 'bg-white';
                          let cellLabel = '';
                          let title = `${row.member.nomeGuerra} (Expediente) — Disponível`;

                          if (realBlock.blocked) {
                            if (realBlock.isEveBlock) {
                              const eveReason =
                                realBlock.record?.reason || 'Férias';
                              cellClass =
                                'bg-amber-100/80 text-amber-800 font-semibold';
                              cellLabel = 'V';
                              title = `${row.member.nomeGuerra} (Expediente) — Véspera de ${eveReason}`;
                            } else if (
                              realBlock.record?.situation === 'confirmado'
                            ) {
                              cellClass =
                                'bg-rose-200/85 text-rose-900 font-bold';
                              cellLabel = (realBlock.record.reason || 'I')
                                .slice(0, 1)
                                .toUpperCase();
                              title = `${row.member.nomeGuerra} (Expediente) — ${realBlock.record.reason} (Confirmado)`;
                            } else {
                              cellClass =
                                'bg-amber-200/85 text-amber-900 font-bold';
                              cellLabel = (realBlock.record?.reason || 'P')
                                .slice(0, 1)
                                .toUpperCase();
                              title = `${row.member.nomeGuerra} (Expediente) — ${
                                realBlock.record?.reason || 'Indisponível'
                              } (Previsto)`;
                            }
                          }

                          return (
                            <td
                              key={d}
                              title={title}
                              className={`py-1 px-0.5 text-center border-r border-slate-100 ${cellClass}`}
                            >
                              {cellLabel}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
              {expedienteSummary.rows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 font-mono font-bold">
                    <td className="sticky left-0 z-10 bg-slate-50 py-1.5 px-3 border-r border-slate-200 text-left font-sans text-slate-600 whitespace-nowrap">
                      Disp. (Exp.)
                    </td>
                    {daysArray.map((d) => {
                      const count =
                        expedienteSummary.dailyAvailableCount[d - 1] ?? 0;
                      const cls =
                        count === 0
                          ? 'bg-rose-100 text-rose-800'
                          : 'text-slate-600';
                      return (
                        <td
                          key={d}
                          title={`Dia ${String(d).padStart(2, '0')}: ${count} militar(es) do expediente disponível(is)`}
                          className={`py-1.5 px-0.5 text-center border-r border-slate-100 tabular-nums ${cls}`}
                        >
                          {count}
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

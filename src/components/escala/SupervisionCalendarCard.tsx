import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
} from 'lucide-react';
import type {
  GlobalSettings,
  MonthlySchedule,
  RosterMember,
} from '../../types/escala';
import {
  DEFAULT_EFETIVO_TURNO1_ID,
  DEFAULT_EFETIVO_TURNO2_ID,
  normalizeEfetivo,
} from '../../types/escala';
import {
  addDaysIso,
  formatIsoDate,
  getAdjacentMonthKey,
  getBrazilHolidayName,
  getDaysInMonth,
  getScheduleDisplayStatus,
  getWeekdayNumber,
  getWeekdayShortPt,
  isWeekendDay,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';

interface SupervisionCalendarCardProps {
  months: MonthlySchedule[];
  roster: RosterMember[];
  settings: GlobalSettings;
  viewerLegenda?: string;
  turno1Label?: string;
  turno2Label?: string;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
  onOpenScheduleMonth?: (monthKey: string) => void;
}

const WEEKDAY_HEADERS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const MONTH_SHORT_CAP_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseMonthKey(key: string): { year: number; month: number } {
  const [y, m] = key.split('-').map(Number);
  return {
    year: y || new Date().getFullYear(),
    month: m || new Date().getMonth() + 1,
  };
}

function formatDateBr(iso: string): string {
  const p = iso.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

function formatMonthChip(month: number, year: number): string {
  const mon = MONTH_SHORT_CAP_PT[month - 1] || String(month).padStart(2, '0');
  return `${mon}/${String(year).slice(-2)}`;
}

export const SupervisionCalendarCard: React.FC<SupervisionCalendarCardProps> = ({
  months,
  roster,
  settings,
  viewerLegenda = '',
  turno1Label = 'IOP',
  turno2Label = 'COM',
  turno1EfetivoId = DEFAULT_EFETIVO_TURNO1_ID,
  turno2EfetivoId = DEFAULT_EFETIVO_TURNO2_ID,
  onOpenScheduleMonth,
}) => {
  const todayIso = useMemo(() => getTodayIsoLocal(), []);
  const currentMonthKey = todayIso.slice(0, 7);
  const myLeg = viewerLegenda.trim().toUpperCase();

  const sortedMonths = useMemo(
    () => [...months].sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
    [months]
  );

  const monthByKey = useMemo(() => {
    const map = new Map<string, MonthlySchedule>();
    for (const m of sortedMonths) {
      map.set(m.monthKey, m);
    }
    return map;
  }, [sortedMonths]);

  const initialCalendarMonthKey = useMemo(() => {
    if (monthByKey.has(currentMonthKey)) return currentMonthKey;
    const futureMonth = sortedMonths.find((m) => m.monthKey >= currentMonthKey);
    if (futureMonth) return futureMonth.monthKey;
    return sortedMonths[sortedMonths.length - 1]?.monthKey || currentMonthKey;
  }, [monthByKey, sortedMonths, currentMonthKey]);

  const [expanded, setExpanded] = useState(false);
  const [activeMonthKey, setActiveMonthKey] = useState<string>(
    initialCalendarMonthKey
  );
  const [selectedIso, setSelectedIso] = useState<string>(todayIso);

  // Horizontal swipe / drag state for month navigation
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    pointerId: number | null;
    lockedAxis: 'none' | 'x' | 'y';
    moved: boolean;
  }>({
    startX: 0,
    startY: 0,
    pointerId: null,
    lockedAxis: 'none',
    moved: false,
  });

  const rosterByLegenda = useMemo(() => {
    const map = new Map<string, RosterMember>();
    for (const r of roster) {
      const leg = r.legenda.trim().toUpperCase();
      if (leg) map.set(leg, r);
    }
    return map;
  }, [roster]);

  const rosterByEfetivoAndLeg = useMemo(() => {
    const t1Map = new Map<string, RosterMember>();
    const t2Map = new Map<string, RosterMember>();
    const t1Norm = normalizeEfetivo(turno1EfetivoId);
    const t2Norm = normalizeEfetivo(turno2EfetivoId);
    for (const r of roster) {
      const leg = r.legenda.trim().toUpperCase();
      if (!leg) continue;
      const ef = normalizeEfetivo(r.efetivo);
      if (ef === t1Norm) t1Map.set(leg, r);
      if (ef === t2Norm) t2Map.set(leg, r);
    }
    return { t1Map, t2Map };
  }, [roster, turno1EfetivoId, turno2EfetivoId]);

  const formatSupervisorFull = (leg: string, slot: 1 | 2 = 1) => {
    const clean = leg.trim().toUpperCase();
    if (!clean) return '';
    const member =
      (slot === 2
        ? rosterByEfetivoAndLeg.t2Map.get(clean)
        : rosterByEfetivoAndLeg.t1Map.get(clean)) ||
      rosterByLegenda.get(clean);
    if (!member) return clean;
    return `${member.grad} ${member.nomeGuerra}`.trim();
  };

  const dayLookup = useMemo(() => {
    const map = new Map<
      string,
      {
        monthKey: string;
        year: number;
        month: number;
        day: number;
        turno1: string;
        turno2: string;
        status: MonthlySchedule['status'];
      }
    >();
    for (const m of sortedMonths) {
      for (const row of m.days) {
        const iso = formatIsoDate(m.year, m.month, row.day);
        map.set(iso, {
          monthKey: m.monthKey,
          year: m.year,
          month: m.month,
          day: row.day,
          turno1: row.turno1.trim().toUpperCase(),
          turno2: row.turno2.trim().toUpperCase(),
          status: m.status,
        });
      }
    }
    return map;
  }, [sortedMonths]);

  // Strip: 7 days in a single row — yesterday (-1), today (0), +1..+5
  const stripDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, idx) => {
      const offset = idx - 1; // -1 (ontem), 0 (hoje), +1..+5
      const iso = addDaysIso(todayIso, offset);
      const [y, m, d] = iso.split('-').map(Number);
      const entry = dayLookup.get(iso) || null;
      const weekdayIdx = getWeekdayNumber(y, m, d) - 1;
      return {
        iso,
        offset,
        day: d,
        month: m,
        year: y,
        isYesterday: offset === -1,
        isToday: offset === 0,
        weekdayHeader: WEEKDAY_HEADERS[weekdayIdx] || getWeekdayShortPt(y, m, d),
        weekday: getWeekdayShortPt(y, m, d),
        isWeekend: isWeekendDay(y, m, d),
        holidayName: getBrazilHolidayName(y, m, d),
        entry,
      };
    });
  }, [dayLookup, todayIso]);

  const hasAnyStripData = stripDays.some((d) => d.entry !== null);

  const hasAnyTurno2 = useMemo(
    () =>
      sortedMonths.some((m) => m.days.some((d) => d.turno2.trim() !== '')),
    [sortedMonths]
  );

  // Expanded monthly calendar data
  const { year: calYear, month: calMonth } = useMemo(
    () => parseMonthKey(activeMonthKey),
    [activeMonthKey]
  );

  const activeSchedule = monthByKey.get(activeMonthKey) || null;

  const calendarCells = useMemo(() => {
    const daysInMonth = getDaysInMonth(calYear, calMonth);
    const leadingBlanks = getWeekdayNumber(calYear, calMonth, 1) - 1; // 0=Dom..6=Sáb
    const cells: Array<
      | { kind: 'blank'; key: string }
      | {
          kind: 'day';
          key: string;
          iso: string;
          day: number;
          weekday: string;
          isToday: boolean;
          isWeekend: boolean;
          holidayName: string | null;
          turno1: string;
          turno2: string;
          hasMonthSchedule: boolean;
        }
    > = [];

    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ kind: 'blank', key: `blank-${activeMonthKey}-${i}` });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = formatIsoDate(calYear, calMonth, day);
      const entry = dayLookup.get(iso) || null;
      cells.push({
        kind: 'day',
        key: iso,
        iso,
        day,
        weekday: getWeekdayShortPt(calYear, calMonth, day),
        isToday: iso === todayIso,
        isWeekend: isWeekendDay(calYear, calMonth, day),
        holidayName: getBrazilHolidayName(calYear, calMonth, day),
        turno1: entry?.turno1 || '',
        turno2: entry?.turno2 || '',
        hasMonthSchedule: Boolean(activeSchedule),
      });
    }

    return cells;
  }, [calYear, calMonth, activeMonthKey, dayLookup, todayIso, activeSchedule]);

  const navigateMonth = (delta: -1 | 1) => {
    const nextKey = getAdjacentMonthKey(activeMonthKey, delta);
    setActiveMonthKey(nextKey);
    if (nextKey === currentMonthKey) {
      setSelectedIso(todayIso);
    } else {
      const { year, month } = parseMonthKey(nextKey);
      setSelectedIso(formatIsoDate(year, month, 1));
    }
  };

  const jumpToMonth = (monthKey: string) => {
    setActiveMonthKey(monthKey);
    if (monthKey === currentMonthKey) {
      setSelectedIso(todayIso);
    } else {
      const { year, month } = parseMonthKey(monthKey);
      setSelectedIso(formatIsoDate(year, month, 1));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only primary mouse button or touch
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
      lockedAxis: 'none',
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;

    if (state.lockedAxis === 'none') {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        state.lockedAxis = 'x';
        state.moved = true;
      } else if (Math.abs(dy) > 12) {
        state.lockedAxis = 'y';
        return;
      } else {
        return;
      }
    }

    if (state.lockedAxis === 'x') {
      const damped = Math.max(-96, Math.min(96, dx * 0.45));
      setDragOffsetX(damped);
    }
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startX;
    const wasHorizontal = state.lockedAxis === 'x';

    state.pointerId = null;
    state.lockedAxis = 'none';
    setIsDragging(false);
    setDragOffsetX(0);

    if (wasHorizontal) {
      if (dx <= -48) {
        navigateMonth(1);
      } else if (dx >= 48) {
        navigateMonth(-1);
      }
      // Keep moved flag briefly so trailing click on day button is ignored
      window.setTimeout(() => {
        dragRef.current.moved = false;
      }, 60);
    } else {
      state.moved = false;
    }
  };

  const selectedDayInfo = useMemo(() => {
    const targetIso = selectedIso.startsWith(activeMonthKey)
      ? selectedIso
      : activeMonthKey === currentMonthKey
      ? todayIso
      : formatIsoDate(calYear, calMonth, 1);
    const [y, m, d] = targetIso.split('-').map(Number);
    const entry = dayLookup.get(targetIso) || null;
    return {
      iso: targetIso,
      weekday: getWeekdayShortPt(y, m, d),
      holidayName: getBrazilHolidayName(y, m, d),
      entry,
    };
  }, [selectedIso, activeMonthKey, currentMonthKey, todayIso, calYear, calMonth, dayLookup]);

  const handleToggleExpand = () => {
    setExpanded((prev) => {
      const next = !prev;
      if (next) {
        // Ensure we open on the current month (or closest available)
        if (monthByKey.has(currentMonthKey)) {
          setActiveMonthKey(currentMonthKey);
          setSelectedIso(todayIso);
        } else {
          setActiveMonthKey(initialCalendarMonthKey);
        }
      }
      return next;
    });
  };

  if (months.length === 0 && !hasAnyStripData) {
    return null;
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      {/* Header — clickable to expand/collapse */}
      <button
        type="button"
        onClick={handleToggleExpand}
        aria-expanded={expanded}
        className="w-full px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <CalendarDays
            className="w-4 h-4 text-teal-700 shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-sm font-semibold text-slate-900">Supervisão</h2>
          <span className="text-xs text-slate-400 hidden sm:inline tabular-nums">
            · Turno {settings.turnoInicio} ({settings.turnoDuracaoHrs}h)
          </span>
        </div>

        <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 whitespace-nowrap shrink-0">
          <span>{expanded ? 'Recolher' : 'Calendário mensal'}</span>
          {expanded ? (
            <ChevronUp className="w-4 h-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {!expanded ? (
        /* Collapsed single-row 7-day strip matching expanded calendar cell size */
        <div
          role="button"
          tabIndex={0}
          onClick={handleToggleExpand}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleToggleExpand();
            }
          }}
          aria-label="Expandir calendário mensal da Supervisão"
          className="px-4 py-3 sm:px-5 sm:py-4 cursor-pointer hover:bg-slate-50/40 transition-colors"
        >
          {/* Weekday headers */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5">
            {stripDays.map((item) => (
              <div
                key={`hdr-${item.iso}`}
                className={`text-center text-[11px] leading-tight py-0.5 ${
                  item.isToday
                    ? 'font-bold text-teal-700'
                    : item.isWeekend
                    ? 'font-semibold text-rose-700'
                    : item.isYesterday
                    ? 'font-medium text-slate-400'
                    : 'font-semibold text-slate-500'
                }`}
              >
                {item.isToday ? 'Hoje' : item.weekdayHeader}
              </div>
            ))}
          </div>

          {/* 7 compact day cells matching the expanded monthly calendar */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {stripDays.map((item) => {
              const dayStr = String(item.day).padStart(2, '0');
              const leg = item.entry?.turno1 || '';
              const leg2 = item.entry?.turno2 || '';
              const hasGap = Boolean(item.entry && !leg);
              const isMine =
                myLeg !== '' && (leg === myLeg || leg2 === myLeg);

              const supFull = leg ? formatSupervisorFull(leg, 1) : '';
              const sup2Full = leg2 ? formatSupervisorFull(leg2, 2) : '';
              const hasAnyLeg = Boolean(leg || leg2);
              const showDualSlots = hasAnyTurno2 && Boolean(item.entry) && hasAnyLeg;
              const titleParts = [
                `${item.isYesterday ? 'Ontem' : item.isToday ? 'Hoje' : item.weekday} ${formatDateBr(item.iso)}`,
                item.holidayName || '',
                hasAnyLeg
                  ? [
                      leg2
                        ? `${turno2Label}: ${leg2}${sup2Full ? ` — ${sup2Full}` : ''}`
                        : '',
                      leg
                        ? `${hasAnyTurno2 ? `${turno1Label}: ` : ''}${leg}${supFull ? ` — ${supFull}` : ''}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Sem escala',
              ].filter(Boolean);

              return (
                <div
                  key={item.iso}
                  title={titleParts.join(' · ')}
                  className={`relative min-h-[52px] sm:min-h-[58px] p-1.5 rounded-lg border flex flex-col items-center justify-between transition-colors ${
                    !item.entry
                      ? item.isToday
                        ? 'border-emerald-200 bg-emerald-50/70 text-slate-400'
                        : 'border-slate-100 bg-slate-50/40 text-slate-400'
                      : item.isYesterday
                      ? 'border-slate-200/80 bg-slate-100/70 text-slate-500'
                      : hasGap && !leg2
                      ? 'border-red-200 bg-red-50/60 text-red-800'
                      : item.isToday
                      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                      : isMine
                      ? 'border-teal-400 bg-teal-50/80 text-teal-950'
                      : 'border-slate-200/90 bg-white text-slate-900'
                  } ${
                    item.isToday ? 'ring-2 ring-inset ring-teal-600' : ''
                  }`}
                >
                  <span
                    className={`self-start text-[10px] sm:text-[11px] font-mono tabular-nums leading-none ${
                      item.isToday
                        ? 'font-bold text-teal-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {dayStr}
                  </span>

                  <span
                    className={`${
                      showDualSlots
                        ? 'text-xs sm:text-base'
                        : 'text-sm sm:text-base'
                    } font-bold font-mono leading-none my-auto pb-1 whitespace-nowrap`}
                  >
                    {showDualSlots ? (
                      <>
                        <span
                          className={
                            !leg2
                              ? 'text-red-500'
                              : item.isYesterday
                              ? 'text-blue-700/75'
                              : 'text-blue-700'
                          }
                        >
                          {leg2 || '—'}
                        </span>{' '}
                        <span
                          className={
                            !leg
                              ? 'text-red-500'
                              : item.isYesterday
                              ? 'text-emerald-700/75'
                              : 'text-emerald-700'
                          }
                        >
                          {leg || '—'}
                        </span>
                      </>
                    ) : (
                      <span
                        className={
                          hasGap
                            ? 'text-red-500'
                            : !item.entry
                            ? 'text-slate-300'
                            : ''
                        }
                      >
                        {leg || '—'}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Expanded swipeable monthly calendar */
        <div className="p-4 sm:p-5 space-y-4">
          {/* Month bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => navigateMonth(-1)}
                aria-label="Mês anterior"
                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="px-2 min-w-[165px] text-center">
                <div className="text-sm font-bold text-slate-900 leading-tight">
                  {MONTH_NAMES_PT[calMonth - 1]} {calYear}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {!activeSchedule
                    ? 'Escala não lançada'
                    : getScheduleDisplayStatus(activeSchedule).label}
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigateMonth(1)}
                aria-label="Próximo mês"
                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {activeMonthKey !== currentMonthKey && (
                <button
                  type="button"
                  onClick={() => jumpToMonth(currentMonthKey)}
                  className="px-2.5 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Hoje
                </button>
              )}

              {sortedMonths.length > 1 && (
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {sortedMonths.slice(-5).map((m) => {
                    const isActive = m.monthKey === activeMonthKey;
                    return (
                      <button
                        key={m.monthKey}
                        type="button"
                        onClick={() => jumpToMonth(m.monthKey)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                          isActive
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {formatMonthChip(m.month, m.year)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Swipeable Calendar Grid */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishPointerDrag}
            onPointerCancel={finishPointerDrag}
            className="touch-pan-y select-none overflow-hidden"
          >
            <div
              style={{
                transform: `translate3d(${dragOffsetX}px, 0, 0)`,
              }}
              className={
                isDragging
                  ? 'will-change-transform'
                  : 'transition-transform duration-200 ease-out will-change-transform'
              }
            >
              {/* Weekday headers */}
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5">
                {WEEKDAY_HEADERS.map((wd, idx) => (
                  <div
                    key={wd}
                    className={`text-center text-[11px] font-semibold py-1 ${
                      idx === 0 || idx === 6
                        ? 'text-rose-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* Day cells */}
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {calendarCells.map((cell) => {
                  if (cell.kind === 'blank') {
                    return <div key={cell.key} className="min-h-[52px] sm:min-h-[58px]" />;
                  }

                  const dayStr = String(cell.day).padStart(2, '0');
                  const isMine =
                    myLeg !== '' &&
                    (cell.turno1 === myLeg || cell.turno2 === myLeg);
                  const hasGap = cell.hasMonthSchedule && !cell.turno1;
                  const isSelected = selectedDayInfo.iso === cell.iso;

                  const supFull = cell.turno1
                    ? formatSupervisorFull(cell.turno1, 1)
                    : '';
                  const sup2Full = cell.turno2
                    ? formatSupervisorFull(cell.turno2, 2)
                    : '';
                  const hasAnyCellLeg = Boolean(cell.turno1 || cell.turno2);
                  const showDualCellSlots =
                    hasAnyTurno2 && cell.hasMonthSchedule && hasAnyCellLeg;
                  const cellTitle = [
                    `${cell.weekday}, ${formatDateBr(cell.iso)}`,
                    cell.holidayName || '',
                    hasAnyCellLeg
                      ? [
                          cell.turno2
                            ? `${turno2Label}: ${cell.turno2}${sup2Full ? ` — ${sup2Full}` : ''}`
                            : '',
                          cell.turno1
                            ? `${hasAnyTurno2 ? `${turno1Label}: ` : ''}${cell.turno1}${supFull ? ` — ${supFull}` : ''}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : cell.hasMonthSchedule
                      ? 'Sem supervisor escalado'
                      : 'Escala não lançada',
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <button
                      key={cell.key}
                      type="button"
                      onClick={() => {
                        if (dragRef.current.moved) return;
                        setSelectedIso(cell.iso);
                      }}
                      title={cellTitle}
                      className={`relative min-h-[52px] sm:min-h-[58px] p-1.5 rounded-lg border flex flex-col items-center justify-between transition-colors cursor-pointer ${
                        !cell.hasMonthSchedule
                          ? cell.isToday
                            ? 'border-emerald-200 bg-emerald-50/70 text-slate-400 hover:border-emerald-300'
                            : 'border-slate-100 bg-slate-50/40 text-slate-400 hover:border-slate-200'
                          : hasGap && !cell.turno2
                          ? 'border-red-200 bg-red-50/60 text-red-800 hover:border-red-300'
                          : cell.isToday
                          ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950 hover:bg-emerald-50'
                          : isMine
                          ? 'border-teal-400 bg-teal-50/80 text-teal-950 hover:border-teal-500'
                          : 'border-slate-200/90 bg-white text-slate-900 hover:border-slate-300 hover:bg-slate-50/60'
                      } ${
                        cell.isToday
                          ? 'ring-2 ring-inset ring-teal-600'
                          : isSelected
                          ? 'ring-2 ring-inset ring-slate-900/60'
                          : ''
                      }`}
                    >
                      <span
                        className={`self-start text-[10px] sm:text-[11px] font-mono tabular-nums leading-none ${
                          cell.isToday
                            ? 'font-bold text-teal-700'
                            : 'text-slate-400'
                        }`}
                      >
                        {dayStr}
                      </span>

                      <span
                        className={`${
                          showDualCellSlots
                            ? 'text-xs sm:text-base'
                            : 'text-sm sm:text-base'
                        } font-bold font-mono leading-none my-auto pb-1 whitespace-nowrap`}
                      >
                        {showDualCellSlots ? (
                          <>
                            <span
                              className={
                                !cell.turno2 ? 'text-red-500' : 'text-blue-700'
                              }
                            >
                              {cell.turno2 || '—'}
                            </span>{' '}
                            <span
                              className={
                                !cell.turno1
                                  ? 'text-red-500'
                                  : 'text-emerald-700'
                              }
                            >
                              {cell.turno1 || '—'}
                            </span>
                          </>
                        ) : (
                          <span
                            className={
                              hasGap
                                ? 'text-red-500'
                                : !cell.hasMonthSchedule
                                ? 'text-slate-300'
                                : ''
                            }
                          >
                            {cell.turno1 || '—'}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Selected day details + open full month link */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {selectedDayInfo.weekday}, {formatDateBr(selectedDayInfo.iso)}
              </span>
              {selectedDayInfo.holidayName && (
                <span className="text-rose-700 font-medium">
                  · {selectedDayInfo.holidayName}
                </span>
              )}
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              {selectedDayInfo.entry?.turno1 || selectedDayInfo.entry?.turno2 ? (
                <span>
                  {selectedDayInfo.entry.turno2 && (
                    <span className="text-blue-700 font-medium">
                      <span className="text-[10px] font-semibold mr-1">
                        {turno2Label}:
                      </span>
                      <strong className="font-mono">
                        {selectedDayInfo.entry.turno2}
                      </strong>
                      {formatSupervisorFull(selectedDayInfo.entry.turno2, 2) ? (
                        <span className="text-slate-600 font-normal">
                          {' '}
                          —{' '}
                          {formatSupervisorFull(selectedDayInfo.entry.turno2, 2)}
                        </span>
                      ) : null}
                    </span>
                  )}
                  {selectedDayInfo.entry.turno1 && (
                    <span
                      className={
                        hasAnyTurno2 ? 'text-emerald-700 font-medium' : ''
                      }
                    >
                      {selectedDayInfo.entry.turno2 ? (
                        <span className="text-slate-400 font-normal"> · </span>
                      ) : null}
                      {hasAnyTurno2 && (
                        <span className="text-[10px] font-semibold mr-1">
                          {turno1Label}:
                        </span>
                      )}
                      <strong
                        className={`font-mono ${
                          hasAnyTurno2 ? '' : 'text-slate-900'
                        }`}
                      >
                        {selectedDayInfo.entry.turno1}
                      </strong>
                      {formatSupervisorFull(selectedDayInfo.entry.turno1, 1) && (
                        <span className="text-slate-600 font-normal">
                          {' '}
                          — {formatSupervisorFull(selectedDayInfo.entry.turno1, 1)}
                        </span>
                      )}
                    </span>
                  )}
                </span>
              ) : selectedDayInfo.entry ? (
                <span className="text-red-700">Sem supervisor escalado</span>
              ) : (
                <span className="text-slate-500">Escala ainda não lançada</span>
              )}
            </div>

            {activeSchedule && onOpenScheduleMonth && (
              <button
                type="button"
                onClick={() => onOpenScheduleMonth(activeSchedule.monthKey)}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Abrir escala de {formatMonthChip(calMonth, calYear)}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Subtle legend & swipe hint */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>Arraste para o lado para navegar pelos meses</span>
            <div className="flex flex-wrap items-center gap-3 text-slate-500">
              {hasAnyTurno2 && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                  <strong className="text-blue-700">{turno2Label}</strong>
                  <strong className="text-emerald-700">{turno1Label}</strong>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-50 border-2 border-teal-600 inline-block" />
                <span>Hoje</span>
              </span>
              {myLeg && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-teal-100 border border-teal-400 inline-block" />
                  <span>Meu serviço ({myLeg})</span>
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

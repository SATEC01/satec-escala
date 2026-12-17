import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarOff,
  ArrowRight,
  Plus,
  Check,
  X,
  Users,
  Loader2,
  Share2,
} from 'lucide-react';
import type {
  GlobalSettings,
  MonthlySchedule,
  RosterFull,
  UnavailabilityRecord,
} from '../../types/escala';
import {
  formatIsoDate,
  getBrazilHolidayName,
  getWeekdayShortPt,
  isWeekendDay,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';

interface AdminHomeViewProps {
  member: RosterFull | null;
  userDisplayName: string;
  isSuperAdmin: boolean;
  roster: RosterFull[];
  months: MonthlySchedule[];
  unavailabilities: UnavailabilityRecord[];
  settings: GlobalSettings;
  onOpenScheduleMonth: (monthKey: string) => void;
  onOpenPublishMonth: (monthKey: string) => void;
  onOpenUnavailabilities: () => void;
  onOpenRoster: () => void;
  onOpenNewMonthModal: () => void;
  onUpdateUnavailabilityStatus: (
    item: UnavailabilityRecord,
    status: 'approved' | 'rejected' | 'cancelled',
    adminNote: string
  ) => Promise<void>;
}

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

function formatMonthShortYear(month: number, year: number): string {
  const m = MONTH_SHORT_CAP_PT[month - 1] || String(month).padStart(2, '0');
  const yy = String(year).slice(-2);
  return `${m}/${yy}`;
}

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, offsetDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

function formatDateBr(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function countDaysInclusive(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return 1;
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

export const AdminHomeView: React.FC<AdminHomeViewProps> = ({
  member,
  userDisplayName,
  isSuperAdmin,
  roster,
  months,
  unavailabilities,
  settings,
  onOpenScheduleMonth,
  onOpenPublishMonth,
  onOpenUnavailabilities,
  onOpenRoster,
  onOpenNewMonthModal,
  onUpdateUnavailabilityStatus,
}) => {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAllUpcomingUnavail, setShowAllUpcomingUnavail] = useState(false);

  const todayIso = useMemo(() => getTodayIsoLocal(), []);

  const displayName = member
    ? `${member.grad} ${member.nomeGuerra}`.trim()
    : userDisplayName || 'Administrador';

  const rosterByLegenda = useMemo(() => {
    const map = new Map<string, RosterFull>();
    for (const r of roster) {
      const leg = r.legenda.trim().toUpperCase();
      if (leg) map.set(leg, r);
    }
    return map;
  }, [roster]);

  const activeDutyRoster = useMemo(
    () =>
      roster.filter(
        (r) => r.active && r.sup !== false && r.legenda.trim() !== ''
      ),
    [roster]
  );

  const fixedCount = useMemo(
    () => activeDutyRoster.filter((r) => r.fixo !== false).length,
    [activeDutyRoster]
  );

  const eventualCount = activeDutyRoster.length - fixedCount;

  // Lookup map: YYYY-MM-DD -> shift row + monthKey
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
    for (const m of months) {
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
  }, [months]);

  const todayDuty = useMemo(
    () => dayLookup.get(todayIso) || null,
    [dayLookup, todayIso]
  );

  // Next 7 days strip (only if at least one of the next 7 days exists in loaded months)
  const nextSevenDays = useMemo(() => {
    const items = Array.from({ length: 7 }, (_, idx) => {
      const iso = addDaysIso(todayIso, idx);
      const [y, m, d] = iso.split('-').map(Number);
      const entry = dayLookup.get(iso) || null;
      return {
        iso,
        day: d,
        month: m,
        year: y,
        isToday: idx === 0,
        weekday: getWeekdayShortPt(y, m, d),
        isWeekend: isWeekendDay(y, m, d),
        holidayName: getBrazilHolidayName(y, m, d),
        entry,
      };
    });
    return items.some((i) => i.entry !== null) ? items : [];
  }, [dayLookup, todayIso]);

  const activeMonths = useMemo(() => {
    const sorted = [...months].sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey)
    );
    const nonArchived = sorted.filter((m) => m.status !== 'archived');
    if (nonArchived.length > 0) return nonArchived;
    return sorted.slice(-3);
  }, [months]);

  const pendingUnavailabilities = useMemo(
    () =>
      unavailabilities
        .filter((u) => u.status === 'pending')
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [unavailabilities]
  );

  const upcomingApprovedUnavailabilities = useMemo(
    () =>
      unavailabilities
        .filter((u) => u.status === 'approved' && u.endDate >= todayIso)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [unavailabilities, todayIso]
  );

  const unavailableTodayCount = useMemo(
    () =>
      upcomingApprovedUnavailabilities.filter(
        (u) => u.startDate <= todayIso && u.endDate >= todayIso
      ).length,
    [upcomingApprovedUnavailabilities, todayIso]
  );

  const handleQuickDecision = async (
    item: UnavailabilityRecord,
    status: 'approved' | 'rejected'
  ) => {
    setProcessingId(item.id);
    setActionError(null);
    try {
      await onUpdateUnavailabilityStatus(item, status, '');
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar a solicitação.'
      );
    } finally {
      setProcessingId(null);
    }
  };

  const formatSupervisorLabel = (legenda: string) => {
    const leg = legenda.trim().toUpperCase();
    const found = rosterByLegenda.get(leg);
    if (!found) return leg || '—';
    return `${found.grad} ${found.nomeGuerra}`.trim() + ` (${leg})`;
  };

  const visibleUpcomingUnavail = showAllUpcomingUnavail
    ? upcomingApprovedUnavailabilities
    : upcomingApprovedUnavailabilities.slice(0, 6);

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Greeting & Quick Actions */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Olá, {displayName}
          </h2>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {isSuperAdmin ? 'Administrador' : 'Escalante'}
            {' · '}
            {activeDutyRoster.length} supervisores ativos na escala
            {' · '}
            {months.length}{' '}
            {months.length === 1 ? 'competência' : 'competências'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenRoster}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Users className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
            <span>Efetivo</span>
          </button>
          <button
            type="button"
            onClick={onOpenNewMonthModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Novo mês</span>
          </button>
        </div>
      </div>

      {/* Single-elevation Summary Strip */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden grid grid-cols-2 lg:grid-cols-4">
        <div className="p-4 border-b lg:border-b-0 border-r border-slate-100">
          <p className="text-xs text-slate-500">Plantão hoje</p>
          <p className="mt-1 text-base font-bold text-slate-900 truncate">
            {todayDuty?.turno1 ? todayDuty.turno1 : '—'}
            {todayDuty?.turno2 ? ` / ${todayDuty.turno2}` : ''}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 truncate">
            {todayDuty?.turno1
              ? (() => {
                  const sup = rosterByLegenda.get(todayDuty.turno1);
                  return sup
                    ? `${sup.grad} ${sup.nomeGuerra}`.trim()
                    : `Início ${settings.turnoInicio}`;
                })()
              : 'Sem escala para hoje'}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenUnavailabilities}
          className="p-4 text-left hover:bg-slate-50/70 transition-colors cursor-pointer border-b lg:border-b-0 lg:border-r border-slate-100"
        >
          <p className="text-xs text-slate-500">Pendências</p>
          <p
            className={`mt-1 text-base font-bold font-mono tabular-nums ${
              pendingUnavailabilities.length > 0
                ? 'text-amber-700'
                : 'text-slate-900'
            }`}
          >
            {pendingUnavailabilities.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {pendingUnavailabilities.length === 0
              ? 'Tudo revisado'
              : 'Aguardando aprovação'}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenUnavailabilities}
          className="p-4 text-left hover:bg-slate-50/70 transition-colors cursor-pointer border-r border-slate-100"
        >
          <p className="text-xs text-slate-500">Indisponíveis hoje</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {unavailableTodayCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {upcomingApprovedUnavailabilities.length} ativas/futuras
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenRoster}
          className="p-4 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-500">Efetivo na escala</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {activeDutyRoster.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {fixedCount} fixos · {eventualCount} eventuais
          </p>
        </button>
      </section>

      {/* Próximos 7 dias de plantão (quando houver escala cobrindo a semana atual) */}
      {nextSevenDays.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarDays
                className="w-4 h-4 text-teal-700 shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Plantões dos próximos 7 dias
              </h2>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              Turno {settings.turnoInicio} · {settings.turnoDuracaoHrs}h
            </span>
          </div>

          <div className="p-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {nextSevenDays.map((item) => {
                const dayStr = String(item.day).padStart(2, '0');
                const isSpecial = item.isWeekend || Boolean(item.holidayName);
                const leg = item.entry?.turno1 || '';
                const hasGap = Boolean(item.entry && !leg);

                return (
                  <button
                    key={item.iso}
                    type="button"
                    disabled={!item.entry}
                    onClick={() =>
                      item.entry && onOpenScheduleMonth(item.entry.monthKey)
                    }
                    title={
                      item.holidayName
                        ? `${item.weekday} ${dayStr} — ${item.holidayName}`
                        : `${item.weekday} ${dayStr}`
                    }
                    className={`px-3 py-2.5 rounded-lg border text-center transition-colors flex flex-col items-center justify-center ${
                      !item.entry
                        ? 'border-slate-100 bg-slate-50/40 text-slate-400 cursor-default'
                        : item.isToday
                        ? 'border-teal-600 bg-teal-50/80 text-teal-950 cursor-pointer'
                        : hasGap
                        ? 'border-red-200 bg-red-50/60 text-red-900 cursor-pointer'
                        : isSpecial
                        ? 'border-amber-200 bg-amber-50/60 text-amber-950 hover:border-amber-300 cursor-pointer'
                        : 'border-slate-200 bg-slate-50/50 text-slate-900 hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-semibold tracking-wide leading-none ${
                        item.isToday
                          ? 'text-teal-700'
                          : isSpecial
                          ? 'text-amber-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {item.isToday ? 'HOJE' : item.weekday} {dayStr}
                    </span>
                    <span
                      className={`mt-1.5 text-sm font-bold font-mono leading-none ${
                        hasGap ? 'text-red-600' : ''
                      }`}
                    >
                      {leg || '—'}
                    </span>
                    {item.entry?.turno2 && (
                      <span className="mt-1 text-[10px] font-mono text-teal-700 leading-none">
                        + {item.entry.turno2}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Solicitações pendentes de aprovação */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarOff
              className="w-4 h-4 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Indisponibilidades aguardando aprovação
            </h2>
          </div>

          <button
            type="button"
            onClick={onOpenUnavailabilities}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Gerenciar todas</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          {actionError && (
            <div className="mb-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {actionError}
            </div>
          )}

          {pendingUnavailabilities.length === 0 ? (
            <p className="text-sm text-slate-500 py-2">
              Nenhuma solicitação pendente de aprovação no momento.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingUnavailabilities.map((item) => {
                const days = countDaysInclusive(item.startDate, item.endDate);
                const periodLabel =
                  item.startDate === item.endDate
                    ? formatDateBr(item.startDate)
                    : `${formatDateBr(item.startDate)} a ${formatDateBr(
                        item.endDate
                      )}`;
                const isBusy = processingId === item.id;

                return (
                  <div
                    key={item.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-slate-900">
                          {formatSupervisorLabel(item.legenda)}
                        </span>
                        <span className="text-xs font-mono text-slate-700 tabular-nums">
                          · {periodLabel}
                        </span>
                        <span className="text-xs text-slate-500 tabular-nums">
                          ({days} {days === 1 ? 'dia' : 'dias'})
                        </span>
                      </div>

                      <div className="mt-0.5 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium text-slate-800">
                          {item.reason}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.situation === 'confirmado'
                            ? 'Confirmado'
                            : 'Previsto'}
                        </span>
                        {item.details && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-500 truncate max-w-md">
                              {item.details}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickDecision(item, 'approved')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        {isBusy ? (
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>Aprovar</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickDecision(item, 'rejected')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-red-200 hover:text-red-700 hover:bg-red-50/60 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Recusar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Escalas em andamento e futuras */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays
              className="w-4 h-4 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Situação das escalas
            </h2>
          </div>

          <span className="text-xs text-slate-500">
            Preenchimento e publicação por competência
          </span>
        </div>

        <div className="p-5">
          {activeMonths.length === 0 ? (
            <div className="py-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-500">
                Nenhuma escala mensal cadastrada ainda.
              </p>
              <button
                type="button"
                onClick={onOpenNewMonthModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Criar primeira escala</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {activeMonths.map((m) => {
                const filledDays = m.days.filter(
                  (d) => d.turno1.trim() !== ''
                ).length;
                const missingDays = Math.max(0, m.daysInMonth - filledDays);
                const statusLabel =
                  m.status === 'published'
                    ? 'Publicada'
                    : m.status === 'archived'
                    ? 'Arquivada'
                    : 'Rascunho';
                const statusClass =
                  m.status === 'published'
                    ? 'text-emerald-700'
                    : m.status === 'archived'
                    ? 'text-slate-500'
                    : 'text-amber-700';

                return (
                  <div
                    key={m.monthKey}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <span className="text-sm font-bold text-slate-900">
                          {MONTH_NAMES_PT[m.month - 1]} / {m.year}
                        </span>
                        <span className="text-xs text-slate-400 tabular-nums">
                          ({formatMonthShortYear(m.month, m.year)})
                        </span>
                        <span className={`text-xs font-semibold ${statusClass}`}>
                          · {statusLabel}
                        </span>
                      </div>

                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {filledDays}/{m.daysInMonth} dias preenchidos
                        {missingDays > 0 ? (
                          <span className="text-amber-700 font-medium">
                            {' · '}
                            {missingDays === 1
                              ? '1 dia em aberto'
                              : `${missingDays} dias em aberto`}
                          </span>
                        ) : (
                          <span className="text-emerald-700"> · Completa</span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenScheduleMonth(m.monthKey)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:text-slate-900 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Abrir escala</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {m.status !== 'archived' && (
                        <button
                          type="button"
                          onClick={() => onOpenPublishMonth(m.monthKey)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Publicar</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Próximas indisponibilidades aprovadas da equipe */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarOff
              className="w-4 h-4 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Indisponibilidades da equipe (ativas e futuras)
            </h2>
          </div>

          <button
            type="button"
            onClick={onOpenUnavailabilities}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Ver todas</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          {upcomingApprovedUnavailabilities.length === 0 ? (
            <p className="text-sm text-slate-500 py-2">
              Nenhuma indisponibilidade aprovada ativa ou futura registrada para
              o efetivo.
            </p>
          ) : (
            <>
              <div className="divide-y divide-slate-100">
                {visibleUpcomingUnavail.map((item) => {
                  const days = countDaysInclusive(item.startDate, item.endDate);
                  const isNow =
                    item.startDate <= todayIso && item.endDate >= todayIso;
                  const periodLabel =
                    item.startDate === item.endDate
                      ? formatDateBr(item.startDate)
                      : `${formatDateBr(item.startDate)} a ${formatDateBr(
                          item.endDate
                        )}`;

                  return (
                    <div
                      key={item.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-slate-900">
                            {formatSupervisorLabel(item.legenda)}
                          </span>
                          <span className="text-xs font-mono text-slate-700 tabular-nums">
                            · {periodLabel}
                          </span>
                          <span className="text-xs text-slate-500 tabular-nums">
                            ({days} {days === 1 ? 'dia' : 'dias'})
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-medium text-slate-800">
                            {item.reason}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {item.situation === 'confirmado'
                              ? 'Confirmado'
                              : 'Previsto'}
                          </span>
                          {item.details && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-500 truncate max-w-md">
                                {item.details}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          isNow ? 'text-amber-700' : 'text-slate-500'
                        }`}
                      >
                        {isNow ? 'Em curso' : 'Programada'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {upcomingApprovedUnavailabilities.length > 6 && (
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowAllUpcomingUnavail((prev) => !prev)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showAllUpcomingUnavail
                      ? 'Mostrar menos'
                      : `Ver todas (${upcomingApprovedUnavailabilities.length})`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
};

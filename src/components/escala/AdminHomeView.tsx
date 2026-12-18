import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarOff,
  ArrowLeftRight,
  ArrowRight,
  Calendar,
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
  PermutaRecord,
  RosterFull,
  UnavailabilityRecord,
} from '../../types/escala';
import {
  formatIsoDate,
  getBrazilHolidayName,
  getWeekdayShortPt,
  isUnavailabilityActive,
  isWeekendDay,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';
import { PermutaImpactStrip } from './PermutaImpactStrip';

interface AdminHomeViewProps {
  member: RosterFull | null;
  userDisplayName: string;
  isSuperAdmin: boolean;
  roster: RosterFull[];
  months: MonthlySchedule[];
  unavailabilities: UnavailabilityRecord[];
  permutas: PermutaRecord[];
  settings: GlobalSettings;
  onOpenScheduleMonth: (monthKey: string) => void;
  onOpenPublishMonth: (monthKey: string) => void;
  onOpenUnavailabilities: () => void;
  onOpenPermutas: () => void;
  onOpenRoster: () => void;
  onOpenNewMonthModal: () => void;
  onConfirmUnavailability: (item: UnavailabilityRecord) => Promise<void>;
  onAcceptPermuta: (item: PermutaRecord) => Promise<string | null>;
  onRejectPermuta: (item: PermutaRecord) => Promise<void>;
  onAcknowledgePermuta: (item: PermutaRecord) => Promise<void>;
  onSyncPermutaCalendar: (item: PermutaRecord) => Promise<string | null>;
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
  permutas,
  settings,
  onOpenScheduleMonth,
  onOpenPublishMonth,
  onOpenUnavailabilities,
  onOpenPermutas,
  onOpenRoster,
  onOpenNewMonthModal,
  onConfirmUnavailability,
  onAcceptPermuta,
  onRejectPermuta,
  onAcknowledgePermuta,
  onSyncPermutaCalendar,
}) => {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAllConfirmedUnavail, setShowAllConfirmedUnavail] = useState(false);
  const [permutaBusyId, setPermutaBusyId] = useState<string | null>(null);
  const [permutaNotice, setPermutaNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const myLeg = (member?.legenda || '').trim().toUpperCase();

  const actionablePermutas = useMemo(
    () =>
      permutas.filter(
        (p) =>
          p.status === 'pending' ||
          (p.status === 'approved' &&
            (p.calendarSyncStatus === 'pending' ||
              p.calendarSyncStatus === 'failed'))
      ),
    [permutas]
  );

  const pendingCientePermutas = useMemo(() => {
    if (!myLeg) return [];
    return permutas.filter(
      (p) =>
        p.status === 'approved' &&
        p.respondedByRole === 'admin' &&
        (p.requesterLegenda === myLeg || p.targetLegenda === myLeg) &&
        !(p.acknowledgedByLegendas || []).includes(myLeg)
    );
  }, [permutas, myLeg]);

  const handleAdminPermutaAction = async (
    item: PermutaRecord,
    action: 'accept' | 'reject' | 'sync' | 'ack'
  ) => {
    setPermutaBusyId(item.id);
    setPermutaNotice(null);
    try {
      if (action === 'accept') {
        const msg = await onAcceptPermuta(item);
        setPermutaNotice({
          type: msg && msg.includes('pendente') ? 'warning' : 'success',
          text: msg || 'Permuta aceita e escala atualizada.',
        });
      } else if (action === 'reject') {
        await onRejectPermuta(item);
        setPermutaNotice({
          type: 'success',
          text: 'Solicitação de permuta recusada.',
        });
      } else if (action === 'ack') {
        await onAcknowledgePermuta(item);
        setPermutaNotice({
          type: 'success',
          text: 'Ciência registrada com sucesso.',
        });
      } else {
        const msg = await onSyncPermutaCalendar(item);
        setPermutaNotice({
          type: msg && msg.includes('Erro') ? 'error' : 'success',
          text: msg || 'Google Calendar atualizado.',
        });
      }
    } catch (err: unknown) {
      setPermutaNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao processar ação na permuta.',
      });
    } finally {
      setPermutaBusyId(null);
    }
  };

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

  const activeFutureUnavailabilities = useMemo(
    () =>
      unavailabilities
        .filter((u) => isUnavailabilityActive(u) && u.endDate >= todayIso)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [unavailabilities, todayIso]
  );

  const forecastUnavailabilities = useMemo(
    () =>
      activeFutureUnavailabilities.filter((u) => u.situation === 'previsto'),
    [activeFutureUnavailabilities]
  );

  const confirmedUnavailabilities = useMemo(
    () =>
      activeFutureUnavailabilities.filter((u) => u.situation !== 'previsto'),
    [activeFutureUnavailabilities]
  );

  const unavailableTodayCount = useMemo(
    () =>
      activeFutureUnavailabilities.filter(
        (u) => u.startDate <= todayIso && u.endDate >= todayIso
      ).length,
    [activeFutureUnavailabilities, todayIso]
  );

  const handleQuickConfirm = async (item: UnavailabilityRecord) => {
    setConfirmingId(item.id);
    setActionError(null);
    try {
      await onConfirmUnavailability(item);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar a indisponibilidade.'
      );
    } finally {
      setConfirmingId(null);
    }
  };

  const formatSupervisorLabel = (legenda: string) => {
    const leg = legenda.trim().toUpperCase();
    const found = rosterByLegenda.get(leg);
    if (!found) return leg || '—';
    return `${found.grad} ${found.nomeGuerra}`.trim() + ` (${leg})`;
  };

  const visibleConfirmedUnavail = showAllConfirmedUnavail
    ? confirmedUnavailabilities
    : confirmedUnavailabilities.slice(0, 6);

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
          <p className="text-xs text-slate-500">Previsões em aberto</p>
          <p
            className={`mt-1 text-base font-bold font-mono tabular-nums ${
              forecastUnavailabilities.length > 0
                ? 'text-amber-700'
                : 'text-slate-900'
            }`}
          >
            {forecastUnavailabilities.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {forecastUnavailabilities.length === 0
              ? 'Todas confirmadas'
              : 'Aguardando confirmação'}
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
            {activeFutureUnavailabilities.length} ativas/futuras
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
                        : hasGap
                        ? 'border-red-200 bg-red-50/60 text-red-900 cursor-pointer'
                        : isSpecial
                        ? item.isToday
                          ? 'border-rose-500 bg-rose-50 text-rose-950 cursor-pointer'
                          : 'border-rose-200 bg-rose-50/70 text-rose-900 hover:border-rose-300 cursor-pointer'
                        : item.isToday
                        ? 'border-teal-600 bg-teal-50/80 text-teal-950 cursor-pointer'
                        : 'border-slate-200 bg-slate-50/50 text-slate-900 hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-semibold tracking-wide leading-none ${
                        isSpecial
                          ? 'text-rose-700'
                          : item.isToday
                          ? 'text-teal-700'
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

      {/* Avisos de permutas já efetivadas aguardando Ciente do admin envolvido */}
      {pendingCientePermutas.length > 0 && (
        <section className="rounded-xl border border-teal-300 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-teal-100 bg-teal-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ArrowLeftRight
                className="w-4 h-4 text-teal-700 shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Permuta efetivada — aguardando ciência
              </h2>
              <span className="font-mono text-xs font-semibold text-teal-700 tabular-nums">
                {pendingCientePermutas.length}
              </span>
            </div>
          </div>

          <div className="p-5 divide-y divide-slate-100">
            {pendingCientePermutas.map((item) => {
              const isBusy = permutaBusyId === item.id;
              return (
                <div
                  key={item.id}
                  className="py-4 first:pt-0 last:pb-0 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0 space-y-1 text-xs">
                      <p className="text-[11px] font-semibold text-teal-800">
                        Troca já efetivada na escala por{' '}
                        {item.respondedByName || 'Escalante/Admin'}
                      </p>
                      <div className="font-medium text-slate-900">
                        <span className="font-mono text-[11px] uppercase text-slate-400 mr-2">
                          {item.type === 'casada' ? 'Casada' : 'Simples'}
                        </span>
                        {item.type === 'casada' ? (
                          <>
                            <strong>{formatSupervisorLabel(item.requesterLegenda)}</strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.fromDate)})
                            </span>{' '}
                            ⇄{' '}
                            <strong>{formatSupervisorLabel(item.targetLegenda)}</strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.toDate)})
                            </span>
                          </>
                        ) : (
                          <>
                            <strong>{formatSupervisorLabel(item.requesterLegenda)}</strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.fromDate)})
                            </span>{' '}
                            →{' '}
                            <strong>{formatSupervisorLabel(item.targetLegenda)}</strong>
                          </>
                        )}
                      </div>
                      {item.reason && (
                        <p className="text-slate-500">{item.reason}</p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAdminPermutaAction(item, 'ack')}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Ciente</span>
                    </button>
                  </div>

                  <PermutaImpactStrip
                    permuta={item}
                    viewerLegenda={myLeg}
                    months={months}
                    mode="applied"
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Permutas pendentes */}
      {(actionablePermutas.length > 0 || permutaNotice) && (
        <section className="rounded-xl border border-amber-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-amber-100 bg-amber-50/50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ArrowLeftRight
                className="w-4 h-4 text-amber-700 shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Permutas pendentes
              </h2>
              {actionablePermutas.length > 0 && (
                <span className="font-mono text-xs font-semibold text-amber-700 tabular-nums">
                  {actionablePermutas.length}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenPermutas}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Gerenciar todas</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="p-5 space-y-3">
            {permutaNotice && (
              <div
                className={`p-3 rounded-lg border text-xs ${
                  permutaNotice.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : permutaNotice.type === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {permutaNotice.text}
              </div>
            )}

            {actionablePermutas.length > 0 && (
              <div className="divide-y divide-slate-100">
                {actionablePermutas.map((item) => {
                  const isBusy = permutaBusyId === item.id;
                  const isCalendarSync = item.status === 'approved';
                  return (
                    <div
                      key={item.id}
                      className="py-4 first:pt-0 last:pb-0 space-y-2"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                        <div className="min-w-0 space-y-0.5 text-xs">
                          <div className="font-medium text-slate-900">
                            <span className="font-mono text-[11px] uppercase text-slate-400 mr-2">
                              {item.type === 'casada' ? 'Casada' : 'Simples'}
                            </span>
                            {item.type === 'casada' ? (
                              <>
                                <strong>{formatSupervisorLabel(item.requesterLegenda)}</strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.fromDate)})
                                </span>{' '}
                                ⇄{' '}
                                <strong>{formatSupervisorLabel(item.targetLegenda)}</strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.toDate)})
                                </span>
                              </>
                            ) : (
                              <>
                                <strong>{formatSupervisorLabel(item.requesterLegenda)}</strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.fromDate)})
                                </span>{' '}
                                →{' '}
                                <strong>{formatSupervisorLabel(item.targetLegenda)}</strong>
                              </>
                            )}
                          </div>
                          {item.reason && (
                            <p className="text-slate-500">{item.reason}</p>
                          )}
                          {isCalendarSync && (
                            <p className="text-amber-700 font-medium">
                              Escala atualizada — falta atualizar o Google Calendar.
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isCalendarSync ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAdminPermutaAction(item, 'sync')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Calendar className="w-3.5 h-3.5" />
                              )}
                              <span>Atualizar Agenda</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleAdminPermutaAction(item, 'accept')
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                <span>Aceitar</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleAdminPermutaAction(item, 'reject')
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg cursor-pointer disabled:opacity-50"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Recusar</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {!isCalendarSync && (
                        <PermutaImpactStrip
                          permuta={item}
                          viewerLegenda={item.targetLegenda}
                          months={months}
                          mode="preview"
                          subjectName={
                            myLeg === item.targetLegenda
                              ? undefined
                              : formatSupervisorLabel(item.targetLegenda)
                          }
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Previsões de indisponibilidade a confirmar */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarOff
              className="w-4 h-4 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Indisponibilidades a confirmar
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

          {forecastUnavailabilities.length === 0 ? (
            <p className="text-sm text-slate-500 py-2">
              Nenhuma indisponibilidade prevista em aberto no momento.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {forecastUnavailabilities.map((item) => {
                const days = countDaysInclusive(item.startDate, item.endDate);
                const periodLabel =
                  item.startDate === item.endDate
                    ? formatDateBr(item.startDate)
                    : `${formatDateBr(item.startDate)} a ${formatDateBr(
                        item.endDate
                      )}`;
                const isBusy = confirmingId === item.id;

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
                        <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                          {days}d
                        </span>
                      </div>

                      <div className="mt-0.5 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium text-slate-800">
                          {item.reason}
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

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-semibold text-amber-700">
                        Previsto
                      </span>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickConfirm(item)}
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
                        <span>Confirmar</span>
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
                      {m.status === 'draft' && (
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

      {/* Indisponibilidades confirmadas da equipe */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarOff
              className="w-4 h-4 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Indisponibilidades confirmadas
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
          {confirmedUnavailabilities.length === 0 ? (
            <p className="text-sm text-slate-500 py-2">
              Nenhuma indisponibilidade confirmada ativa ou futura registrada
              para o efetivo.
            </p>
          ) : (
            <>
              <div className="divide-y divide-slate-100">
                {visibleConfirmedUnavail.map((item) => {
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
                          <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                            {days}d
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-medium text-slate-800">
                            {item.reason}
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
                          isNow ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {isNow ? 'Em curso · Confirmado' : 'Confirmado'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {confirmedUnavailabilities.length > 6 && (
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowAllConfirmedUnavail((prev) => !prev)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showAllConfirmedUnavail
                      ? 'Mostrar menos'
                      : `Ver todas (${confirmedUnavailabilities.length})`}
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

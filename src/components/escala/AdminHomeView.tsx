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
  DEFAULT_EFETIVO_TURNO1_ID,
  DEFAULT_EFETIVO_TURNO2_ID,
  normalizeEfetivo,
} from '../../types/escala';
import {
  formatIsoDate,
  getScheduleDisplayStatus,
  isUnavailabilityActive,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';
import { PermutaImpactStrip } from './PermutaImpactStrip';
import { SupervisionCalendarCard } from './SupervisionCalendarCard';

interface AdminHomeViewProps {
  member: RosterFull | null;
  userDisplayName: string;
  roster: RosterFull[];
  months: MonthlySchedule[];
  unavailabilities: UnavailabilityRecord[];
  permutas: PermutaRecord[];
  settings: GlobalSettings;
  accessLabel: string;
  dualTeamMode?: boolean;
  turno1Label?: string;
  turno2Label?: string;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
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
  roster,
  months,
  unavailabilities,
  permutas,
  settings,
  accessLabel,
  dualTeamMode = false,
  turno1Label = 'IOP',
  turno2Label = 'COM',
  turno1EfetivoId = DEFAULT_EFETIVO_TURNO1_ID,
  turno2EfetivoId = DEFAULT_EFETIVO_TURNO2_ID,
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
        (p.status === 'approved' || p.status === 'rejected') &&
        (p.requesterLegenda === myLeg ||
          p.targetLegenda === myLeg ||
          p.solicitanteLegenda === myLeg) &&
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
          text: msg || 'Permuta aprovada, escala atualizada e envolvidos notificados.',
        });
      } else if (action === 'reject') {
        await onRejectPermuta(item);
        setPermutaNotice({
          type: 'success',
          text: 'Solicitação de permuta recusada. Os envolvidos foram notificados.',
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
            Atualizado: {accessLabel}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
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
          {(() => {
            const resolveSlotSup = (leg: string, slot: 1 | 2) => {
              const clean = leg.trim().toUpperCase();
              if (!clean) return null;
              const targetEf = normalizeEfetivo(
                slot === 2 ? turno2EfetivoId : turno1EfetivoId
              );
              if (dualTeamMode) {
                const scoped = roster.find(
                  (r) =>
                    normalizeEfetivo(r.efetivo) === targetEf &&
                    r.legenda.trim().toUpperCase() === clean
                );
                if (scoped) return scoped;
              }
              return rosterByLegenda.get(clean) || null;
            };
            const t1 = todayDuty?.turno1 || '';
            const t2 = todayDuty?.turno2 || '';
            const sup1 = t1 ? resolveSlotSup(t1, 1) : null;
            const sup2 = t2 ? resolveSlotSup(t2, 2) : null;
            if (dualTeamMode && (t1 || t2)) {
              return (
                <div className="mt-1 space-y-0.5">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    <span className="font-mono text-[10px] text-slate-500 mr-1">
                      {turno1Label}:
                    </span>
                    {t1 ? (
                      <>
                        <span className="font-mono font-bold">{t1}</span>
                        {sup1 && (
                          <span className="font-normal text-slate-600">
                            {' '}
                            {sup1.grad} {sup1.nomeGuerra}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </p>
                  <p className="text-xs font-semibold text-teal-900 truncate">
                    <span className="font-mono text-[10px] text-teal-700 mr-1">
                      {turno2Label}:
                    </span>
                    {t2 ? (
                      <>
                        <span className="font-mono font-bold">{t2}</span>
                        {sup2 && (
                          <span className="font-normal text-slate-600">
                            {' '}
                            {sup2.grad} {sup2.nomeGuerra}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </p>
                </div>
              );
            }
            return (
              <>
                <p className="mt-1 text-base font-bold text-slate-900 truncate">
                  {t1 || '—'}
                  {t2 ? ` / ${t2}` : ''}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                  {t1
                    ? sup1
                      ? `${sup1.grad} ${sup1.nomeGuerra}`.trim()
                      : `Início ${settings.turnoInicio}`
                    : 'Sem escala para hoje'}
                </p>
              </>
            );
          })()}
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

      {/* Supervisão (ontem + próximos dias + calendário mensal expansível) */}
      <SupervisionCalendarCard
        months={months}
        roster={roster}
        settings={settings}
        viewerLegenda={myLeg}
        turno1Label={turno1Label}
        turno2Label={turno2Label}
        turno1EfetivoId={turno1EfetivoId}
        turno2EfetivoId={turno2EfetivoId}
        onOpenScheduleMonth={onOpenScheduleMonth}
      />

      {/* Notificações de permutas aprovadas ou recusadas aguardando Ciente */}
      {pendingCientePermutas.length > 0 && (
        <section className="rounded-xl border border-teal-300 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-teal-100 bg-teal-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ArrowLeftRight
                className="w-4 h-4 text-teal-700 shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Notificações de permutas — aguardando ciência
              </h2>
              <span className="font-mono text-xs font-semibold text-teal-700 tabular-nums">
                {pendingCientePermutas.length}
              </span>
            </div>
          </div>

          <div className="p-5 divide-y divide-slate-100">
            {pendingCientePermutas.map((item) => {
              const isBusy = permutaBusyId === item.id;
              const isRejected = item.status === 'rejected';
              const solicitanteLabel =
                item.solicitanteName ||
                item.requesterName ||
                item.requesterLegenda;
              return (
                <div
                  key={item.id}
                  className="py-4 first:pt-0 last:pb-0 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0 space-y-1 text-xs">
                      <p
                        className={`text-[11px] font-semibold ${
                          isRejected ? 'text-rose-700' : 'text-teal-800'
                        }`}
                      >
                        {isRejected
                          ? `Permuta recusada por ${
                              item.respondedByName || 'Chefia/Escalante'
                            }`
                          : `Permuta aprovada e aplicada na escala por ${
                              item.respondedByName || 'Chefia/Escalante'
                            }`}
                      </p>
                      <div className="font-medium text-slate-900">
                        <span className="font-mono text-[11px] uppercase text-slate-400 mr-2">
                          {item.type === 'casada' ? 'Casada' : 'Simples'}
                        </span>
                        {item.type === 'casada' ? (
                          <>
                            <strong>
                              {formatSupervisorLabel(item.requesterLegenda)}
                            </strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.fromDate)})
                            </span>{' '}
                            ⇄{' '}
                            <strong>
                              {formatSupervisorLabel(item.targetLegenda)}
                            </strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.toDate)})
                            </span>
                          </>
                        ) : (
                          <>
                            <strong>
                              {formatSupervisorLabel(item.requesterLegenda)}
                            </strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.fromDate)})
                            </span>{' '}
                            →{' '}
                            <strong>
                              {formatSupervisorLabel(item.targetLegenda)}
                            </strong>
                          </>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Solicitante:{' '}
                        <strong className="font-medium text-slate-700">
                          {solicitanteLabel}
                        </strong>
                        {item.reason ? ` · ${item.reason}` : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAdminPermutaAction(item, 'ack')}
                      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50 shrink-0 ${
                        isRejected
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : 'bg-teal-700 hover:bg-teal-800'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Ciente</span>
                    </button>
                  </div>

                  {!isRejected && (
                    <PermutaImpactStrip
                      permuta={item}
                      viewerLegenda={myLeg}
                      months={months}
                      mode="applied"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Permutas pendentes de aprovação */}
      {(actionablePermutas.length > 0 || permutaNotice) && (
        <section className="rounded-xl border border-amber-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-amber-100 bg-amber-50/50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ArrowLeftRight
                className="w-4 h-4 text-amber-700 shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Permutas pendentes de aprovação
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
                  const solicitanteLabel =
                    item.solicitanteName ||
                    item.requesterName ||
                    item.requesterLegenda;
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
                                <strong>
                                  {formatSupervisorLabel(item.requesterLegenda)}
                                </strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.fromDate)})
                                </span>{' '}
                                ⇄{' '}
                                <strong>
                                  {formatSupervisorLabel(item.targetLegenda)}
                                </strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.toDate)})
                                </span>
                              </>
                            ) : (
                              <>
                                <strong>
                                  {formatSupervisorLabel(item.requesterLegenda)}
                                </strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.fromDate)})
                                </span>{' '}
                                →{' '}
                                <strong>
                                  {formatSupervisorLabel(item.targetLegenda)}
                                </strong>
                              </>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Solicitante:{' '}
                            <strong className="font-medium text-slate-700">
                              {solicitanteLabel}
                            </strong>
                            {item.reason ? ` · ${item.reason}` : ''}
                          </p>
                          {isCalendarSync && (
                            <p className="text-amber-700 font-medium">
                              Escala atualizada — falta atualizar o Google
                              Calendar.
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isCalendarSync ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleAdminPermutaAction(item, 'sync')
                              }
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
                                <span>Aprovar</span>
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
                const filledDaysTurno2 = m.days.filter(
                  (d) => (d.turno2 || '').trim() !== ''
                ).length;
                const missingDays = Math.max(0, m.daysInMonth - filledDays);
                const displayStatus = getScheduleDisplayStatus(m);
                const statusLabel = displayStatus.label;
                const statusClass =
                  displayStatus.status === 'published'
                    ? 'text-emerald-700'
                    : displayStatus.status === 'archived'
                    ? 'text-slate-500'
                    : displayStatus.status === 'open'
                    ? 'text-sky-700'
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

                      {dualTeamMode ? (
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          <span className="font-medium text-slate-700">
                            {turno1Label}:
                          </span>{' '}
                          {filledDays}/{m.daysInMonth}
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="font-medium text-teal-800">
                            {turno2Label}:
                          </span>{' '}
                          {filledDaysTurno2}/{m.daysInMonth}
                        </p>
                      ) : (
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
                      )}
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

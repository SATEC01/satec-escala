import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarOff,
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  Plus,
  Clock,
  Check,
  X,
  Loader2,
} from 'lucide-react';
import type {
  GlobalSettings,
  MonthlySchedule,
  PermutaRecord,
  RosterFull,
  RosterMember,
  UnavailabilityRecord,
} from '../../types/escala';
import {
  formatIsoDate,
  getBrazilHolidayName,
  getWeekdayShortPt,
  isUnavailabilityActive,
  isWeekendDay,
} from '../../lib/scheduleEngine';
import { PermutaImpactStrip } from './PermutaImpactStrip';
import { SupervisionCalendarCard } from './SupervisionCalendarCard';

interface SupervisorHomeViewProps {
  member: RosterFull | null;
  roster: RosterMember[];
  userDisplayName: string;
  userLegenda: string;
  userUid: string;
  months: MonthlySchedule[];
  unavailabilities: UnavailabilityRecord[];
  permutas: PermutaRecord[];
  isAdmin: boolean;
  settings: GlobalSettings;
  accessLabel: string;
  onOpenScheduleMonth: (monthKey: string) => void;
  onOpenUnavailabilities: () => void;
  onOpenPermutas: () => void;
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

function diffDaysFromToday(isoDate: string, todayIso: string): number {
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [iy, im, id] = isoDate.split('-').map(Number);
  const tUtc = Date.UTC(ty, tm - 1, td);
  const iUtc = Date.UTC(iy, im - 1, id);
  return Math.round((iUtc - tUtc) / 86400000);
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

interface DutyShiftItem {
  monthKey: string;
  year: number;
  month: number;
  day: number;
  iso: string;
  weekday: string;
  isWeekend: boolean;
  holidayName: string | null;
  slotLabel: string | null;
  monthStatus: MonthlySchedule['status'];
}

interface MonthShiftGroup {
  monthKey: string;
  label: string;
  status: MonthlySchedule['status'];
  shifts: DutyShiftItem[];
}

export const SupervisorHomeView: React.FC<SupervisorHomeViewProps> = ({
  member,
  roster,
  userDisplayName,
  userLegenda,
  userUid,
  months,
  unavailabilities,
  permutas,
  isAdmin,
  settings,
  accessLabel,
  onOpenScheduleMonth,
  onOpenUnavailabilities,
  onOpenPermutas,
  onConfirmUnavailability,
  onAcceptPermuta,
  onRejectPermuta,
  onAcknowledgePermuta,
  onSyncPermutaCalendar,
}) => {
  const [showPastShifts, setShowPastShifts] = useState(false);
  const [showPastUnavail, setShowPastUnavail] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [permutaBusyId, setPermutaBusyId] = useState<string | null>(null);
  const [permutaNotice, setPermutaNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const leg = userLegenda.trim().toUpperCase();
  const todayIso = useMemo(() => getTodayIsoLocal(), []);

  const displayName = member
    ? `${member.grad} ${member.nomeGuerra}`.trim()
    : userDisplayName || 'Supervisor';

  const { upcomingGroups, pastGroups, nextShift } =
    useMemo(() => {
      if (!leg) {
        return {
          upcomingGroups: [] as MonthShiftGroup[],
          pastGroups: [] as MonthShiftGroup[],
          nextShift: null as DutyShiftItem | null,
        };
      }

      const sortedMonths = [...months].sort((a, b) =>
        a.monthKey.localeCompare(b.monthKey)
      );

      const upcoming: MonthShiftGroup[] = [];
      const past: MonthShiftGroup[] = [];
      let firstUpcoming: DutyShiftItem | null = null;

      for (const m of sortedMonths) {
        const monthUpcoming: DutyShiftItem[] = [];
        const monthPast: DutyShiftItem[] = [];

        const sortedDays = [...m.days].sort((a, b) => a.day - b.day);
        const myId = member?.id || '';
        for (const row of sortedDays) {
          const inT1 = row.turno1MemberId
            ? Boolean(myId && row.turno1MemberId === myId)
            : row.turno1.trim().toUpperCase() === leg;
          const inT2 = row.turno2MemberId
            ? Boolean(myId && row.turno2MemberId === myId)
            : row.turno2.trim().toUpperCase() === leg;
          if (!inT1 && !inT2) continue;

          const iso = formatIsoDate(m.year, m.month, row.day);
          const item: DutyShiftItem = {
            monthKey: m.monthKey,
            year: m.year,
            month: m.month,
            day: row.day,
            iso,
            weekday: getWeekdayShortPt(m.year, m.month, row.day),
            isWeekend: isWeekendDay(m.year, m.month, row.day),
            holidayName: getBrazilHolidayName(m.year, m.month, row.day),
            slotLabel: inT1 && inT2 ? '1º/2º' : inT2 ? '2º T' : null,
            monthStatus: m.status,
          };

          if (iso >= todayIso) {
            monthUpcoming.push(item);
            if (!firstUpcoming) firstUpcoming = item;
          } else {
            monthPast.push(item);
          }
        }

        if (monthUpcoming.length > 0) {
          upcoming.push({
            monthKey: m.monthKey,
            label: formatMonthShortYear(m.month, m.year),
            status: m.status,
            shifts: monthUpcoming,
          });
        }
        if (monthPast.length > 0) {
          past.push({
            monthKey: m.monthKey,
            label: formatMonthShortYear(m.month, m.year),
            status: m.status,
            shifts: monthPast,
          });
        }
      }

      return {
        upcomingGroups: upcoming,
        pastGroups: past.reverse(),
        nextShift: firstUpcoming,
      };
    }, [leg, member?.id, months, todayIso]);

  const { activeUnavailabilities, pastUnavailabilities } = useMemo(() => {
    const myId = member?.id || '';
    const mine = unavailabilities.filter(
      (u) =>
        isUnavailabilityActive(u) &&
        ((u.memberId && myId && u.memberId === myId) ||
          (!u.memberId && leg && u.legenda.trim().toUpperCase() === leg) ||
          u.createdByUid === userUid)
    );

    const active = mine
      .filter((u) => u.endDate >= todayIso)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));

    const past = mine
      .filter((u) => u.endDate < todayIso)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));

    return { activeUnavailabilities: active, pastUnavailabilities: past };
  }, [unavailabilities, leg, userUid, todayIso]);

  const nextShiftCountdown = useMemo(() => {
    if (!nextShift) return null;
    const diff = diffDaysFromToday(nextShift.iso, todayIso);
    if (diff === 0) return 'Hoje';
    if (diff === 1) return 'Amanhã';
    return `Em ${diff} dias`;
  }, [nextShift, todayIso]);

  const handleConfirm = async (item: UnavailabilityRecord) => {
    setConfirmingId(item.id);
    setConfirmError(null);
    try {
      await onConfirmUnavailability(item);
    } catch (err: unknown) {
      setConfirmError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar a indisponibilidade.'
      );
    } finally {
      setConfirmingId(null);
    }
  };

  const actionablePermutas = useMemo(() => {
    if (!isAdmin) return [];
    return permutas.filter((p) => {
      if (p.status === 'pending') return true;
      if (
        p.status === 'approved' &&
        (p.calendarSyncStatus === 'pending' ||
          p.calendarSyncStatus === 'failed')
      ) {
        return true;
      }
      return false;
    });
  }, [permutas, isAdmin]);

  // Notificações de permutas aprovadas ou recusadas aguardando "Ciente" do envolvido
  const pendingCientePermutas = useMemo(() => {
    if (!leg) return [];
    return permutas.filter((p) => {
      if (p.status !== 'approved' && p.status !== 'rejected') return false;
      const involvesMe =
        p.requesterLegenda === leg ||
        p.targetLegenda === leg ||
        p.solicitanteLegenda === leg;
      if (!involvesMe) return false;
      const acks = p.acknowledgedByLegendas || [];
      return !acks.includes(leg);
    });
  }, [permutas, leg]);

  const handleHomePermutaAction = async (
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
          text:
            msg || 'Permuta aprovada, escala atualizada e envolvidos notificados.',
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
            : 'Não foi possível concluir a ação na permuta.',
      });
    } finally {
      setPermutaBusyId(null);
    }
  };

  const renderMonthGroup = (
    group: MonthShiftGroup,
    highlightFirstIso?: string
  ) => (
    <div key={group.monthKey} className="py-4 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-baseline gap-2.5">
          <h3 className="text-sm font-bold text-slate-900 tabular-nums">
            {group.label}
          </h3>
          <span className="text-xs text-slate-500 tabular-nums">
            {group.shifts.length}{' '}
            {group.shifts.length === 1 ? 'serviço' : 'serviços'}
            {group.status === 'draft' ? ' · Rascunho' : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOpenScheduleMonth(group.monthKey)}
          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>Abrir escala</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {group.shifts.map((shift) => {
          const isNext = highlightFirstIso === shift.iso;
          const isSpecialDay = shift.isWeekend || Boolean(shift.holidayName);
          const dayStr = String(shift.day).padStart(2, '0');

          return (
            <button
              key={`${shift.iso}-${shift.slotLabel || 't1'}`}
              type="button"
              onClick={() => onOpenScheduleMonth(shift.monthKey)}
              title={
                shift.holidayName
                  ? `${shift.weekday} ${dayStr} — ${shift.holidayName}`
                  : `${shift.weekday} ${dayStr}`
              }
              className={`min-w-[66px] px-3 py-2 rounded-lg border text-center transition-colors cursor-pointer flex flex-col items-center justify-center ${
                isSpecialDay
                  ? isNext
                    ? 'border-rose-500 bg-rose-50 text-rose-950'
                    : 'border-rose-200 bg-rose-50/70 text-rose-900 hover:border-rose-300'
                  : isNext
                  ? 'border-teal-600 bg-teal-50/80 text-teal-950'
                  : 'border-slate-200 bg-slate-50/60 text-slate-900 hover:border-slate-300 hover:bg-slate-100/70'
              }`}
            >
              <span
                className={`text-[10px] font-semibold tracking-wide leading-none ${
                  isSpecialDay
                    ? 'text-rose-700'
                    : isNext
                    ? 'text-teal-700'
                    : 'text-slate-500'
                }`}
              >
                {shift.weekday}
              </span>
              <span className="mt-1 text-base font-bold font-mono tabular-nums leading-none">
                {dayStr}
              </span>
              {shift.slotLabel && (
                <span
                  className={`mt-1 text-[10px] font-medium leading-none ${
                    isSpecialDay ? 'text-rose-700' : 'text-teal-700'
                  }`}
                >
                  {shift.slotLabel}
                </span>
              )}
              {shift.holidayName && !shift.slotLabel && (
                <span className="mt-1 text-[9px] font-medium text-rose-700 leading-none">
                  Feriado
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Greeting & Quick Summary */}
      <div>
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
          Olá, {displayName}
        </h2>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          Atualizado: {accessLabel}
        </p>
      </div>

      {/* Notificações de permutas aprovadas ou recusadas (aguardando Ciente) */}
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

            <button
              type="button"
              onClick={onOpenPermutas}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Ver permutas</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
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
                              {item.requesterName || item.requesterLegenda}
                            </strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.fromDate)})
                            </span>{' '}
                            ⇄{' '}
                            <strong>
                              {item.targetName || item.targetLegenda}
                            </strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.toDate)})
                            </span>
                          </>
                        ) : (
                          <>
                            <strong>
                              {item.requesterName || item.requesterLegenda}
                            </strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateBr(item.fromDate)})
                            </span>{' '}
                            →{' '}
                            <strong>
                              {item.targetName || item.targetLegenda}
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
                      onClick={() => handleHomePermutaAction(item, 'ack')}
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
                      viewerLegenda={leg}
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

      {/* Permutas pendentes de aprovação / agenda (somente Admin e Escalante) */}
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
              <span>Ver permutas</span>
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
                  const impactViewerLeg =
                    leg && leg === item.targetLegenda
                      ? leg
                      : item.targetLegenda;
                  const showSubjectName =
                    Boolean(leg) && leg !== item.targetLegenda
                      ? item.targetName || item.targetLegenda
                      : undefined;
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
                                  {item.requesterName || item.requesterLegenda}
                                </strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.fromDate)})
                                </span>{' '}
                                ⇄{' '}
                                <strong>
                                  {item.targetName || item.targetLegenda}
                                </strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.toDate)})
                                </span>
                              </>
                            ) : (
                              <>
                                <strong>
                                  {item.requesterName || item.requesterLegenda}
                                </strong>{' '}
                                <span className="font-mono text-slate-600 tabular-nums">
                                  ({formatDateBr(item.fromDate)})
                                </span>{' '}
                                →{' '}
                                <strong>
                                  {item.targetName || item.targetLegenda}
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
                                handleHomePermutaAction(item, 'sync')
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
                                  handleHomePermutaAction(item, 'accept')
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
                                  handleHomePermutaAction(item, 'reject')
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
                          viewerLegenda={impactViewerLeg}
                          months={months}
                          mode="preview"
                          subjectName={showSubjectName}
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

      {/* Next Shift Highlight */}
      {nextShift && (
        <section className="rounded-xl border border-teal-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-teal-700">
              Próximo serviço · {nextShiftCountdown}
            </p>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
                {nextShift.weekday}, {String(nextShift.day).padStart(2, '0')}{' '}
                {formatMonthShortYear(nextShift.month, nextShift.year)}
              </span>
              {nextShift.holidayName && (
                <span className="text-xs font-medium text-rose-700">
                  · {nextShift.holidayName}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 flex items-center gap-1.5 tabular-nums">
              <Clock
                className="w-3.5 h-3.5 text-slate-400 shrink-0"
                aria-hidden="true"
              />
              <span>
                Início às {settings.turnoInicio} · {settings.turnoDuracaoHrs}h
                de serviço
                {nextShift.monthStatus === 'draft'
                  ? ' · Escala em rascunho'
                  : ''}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenScheduleMonth(nextShift.monthKey)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Ver no mês</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </section>
      )}

      {/* Supervisão (ontem + próximos dias + calendário mensal expansível) */}
      <SupervisionCalendarCard
        months={months}
        roster={roster}
        settings={settings}
        viewerLegenda={leg}
        onOpenScheduleMonth={onOpenScheduleMonth}
      />

      {/* Meus próximos serviços */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays
              className="w-4 h-4 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Meus próximos serviços
            </h2>
          </div>
        </div>

        <div className="p-5">
          {upcomingGroups.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">
              Nenhum serviço futuro lançado para a legenda{' '}
              <strong className="text-slate-700">{leg || '—'}</strong> nas
              escalas disponíveis.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingGroups.map((group) =>
                renderMonthGroup(group, nextShift?.iso)
              )}
            </div>
          )}

          {pastGroups.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPastShifts((prev) => !prev)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {showPastShifts
                  ? 'Ocultar serviços anteriores'
                  : `Ver serviços anteriores (${pastGroups.reduce(
                      (acc, g) => acc + g.shifts.length,
                      0
                    )})`}
              </button>

              {showPastShifts && (
                <div className="mt-4 divide-y divide-slate-100 opacity-80">
                  {pastGroups.map((group) => renderMonthGroup(group))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Minhas Indisponibilidades */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarOff
              className="w-4 h-4 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Minhas indisponibilidades
            </h2>
          </div>

          <button
            type="button"
            onClick={onOpenUnavailabilities}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Informar indisponibilidade</span>
          </button>
        </div>

        <div className="p-5">
          {confirmError && (
            <div className="mb-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {confirmError}
            </div>
          )}

          {activeUnavailabilities.length === 0 ? (
            <div className="py-4 text-center space-y-2">
              <p className="text-sm text-slate-500">
                Você não possui indisponibilidades ativas ou futuras informadas.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {activeUnavailabilities.map((item) => {
                const days = countDaysInclusive(item.startDate, item.endDate);
                const isForecast = item.situation === 'previsto';
                const isConfirming = confirmingId === item.id;
                const periodLabel =
                  item.startDate === item.endDate
                    ? formatDateBr(item.startDate)
                    : `${formatDateBr(item.startDate)} a ${formatDateBr(
                        item.endDate
                      )}`;

                return (
                  <div
                    key={item.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                          {periodLabel}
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

                    <div className="shrink-0 flex items-center gap-3">
                      <span
                        className={`text-xs font-semibold ${
                          isForecast ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {isForecast ? 'Previsto' : 'Confirmado'}
                      </span>

                      {isForecast && (
                        <button
                          type="button"
                          disabled={isConfirming}
                          onClick={() => handleConfirm(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                        >
                          {isConfirming ? (
                            <Loader2
                              className="w-3.5 h-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>Confirmar</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {pastUnavailabilities.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPastUnavail((prev) => !prev)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {showPastUnavail
                  ? 'Ocultar histórico anterior'
                  : `Ver histórico anterior (${pastUnavailabilities.length})`}
              </button>

              {showPastUnavail && (
                <div className="mt-3 divide-y divide-slate-100 opacity-75">
                  {pastUnavailabilities.map((item) => {
                    const days = countDaysInclusive(
                      item.startDate,
                      item.endDate
                    );
                    const isForecast = item.situation === 'previsto';
                    const periodLabel =
                      item.startDate === item.endDate
                        ? formatDateBr(item.startDate)
                        : `${formatDateBr(item.startDate)} a ${formatDateBr(
                            item.endDate
                          )}`;

                    return (
                      <div
                        key={item.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-800 font-mono tabular-nums">
                            {periodLabel}{' '}
                            <span className="text-[11px] font-medium text-slate-400">
                              {days}d
                            </span>{' '}
                            <span className="font-sans text-slate-500">
                              · {item.reason}
                            </span>
                          </div>
                          {item.details && (
                            <div className="text-xs text-slate-500 mt-0.5 truncate">
                              {item.details}
                            </div>
                          )}
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            isForecast ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {isForecast ? 'Previsto' : 'Confirmado'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

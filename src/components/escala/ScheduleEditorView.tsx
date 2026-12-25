import React, { useMemo, useState } from 'react';
import {
  Save,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  History,
  Trash2,
  Loader2,
  SlidersHorizontal,
  Wand2,
} from 'lucide-react';
import type {
  AuditLogCategory,
  DayScheduleRow,
  GlobalSettings,
  MonthlySchedule,
  RosterMember,
  UnavailabilityRecord,
} from '../../types/escala';
import {
  DEFAULT_EFETIVO_TURNO1_ID,
  DEFAULT_EFETIVO_TURNO2_ID,
  normalizeEfetivo,
} from '../../types/escala';
import {
  autoDistributeOpenDays,
  computeMemberStats,
  formatIsoDate,
  getBrazilHolidayName,
  getDayUnavailabilities,
  getScheduleDisplayStatus,
  getSlotConflicts,
  getWeekdayShortPt,
  isBlockedForDutyOnDate,
  isWeekendDay,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';

interface ScheduleEditorViewProps {
  schedule: MonthlySchedule;
  prevMonthSchedule: MonthlySchedule | null;
  isLatestMonth: boolean;
  latestMonthLabel?: string;
  roster: RosterMember[];
  settings: GlobalSettings;
  unavailabilities: UnavailabilityRecord[];
  minRestShifts: number;
  isAdmin: boolean;
  userLegenda: string;
  dualTeamMode?: boolean;
  activeTeamLabel?: string;
  turno1Label?: string;
  turno2Label?: string;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
  onSaveSchedule: (
    updated: MonthlySchedule,
    auditInfo?: { category: AuditLogCategory; message: string }
  ) => Promise<void>;
  onDeleteSchedule: (
    target: MonthlySchedule,
    options: { clearCalendars: boolean; onProgress?: (msg: string) => void }
  ) => Promise<void>;
  onOpenQuantitative?: () => void;
}

export const ScheduleEditorView: React.FC<ScheduleEditorViewProps> = ({
  schedule,
  prevMonthSchedule,
  isLatestMonth,
  latestMonthLabel,
  roster,
  settings,
  unavailabilities,
  minRestShifts,
  isAdmin,
  userLegenda,
  dualTeamMode = false,
  activeTeamLabel = '',
  turno1Label = 'IOP',
  turno2Label = 'COM',
  turno1EfetivoId = DEFAULT_EFETIVO_TURNO1_ID,
  turno2EfetivoId = DEFAULT_EFETIVO_TURNO2_ID,
  onSaveSchedule,
  onDeleteSchedule,
  onOpenQuantitative,
}) => {
  const [draftDays, setDraftDays] = useState<DayScheduleRow[]>(schedule.days);
  const [draftNotes, setDraftNotes] = useState(schedule.notes);
  const [highlightTarget, setHighlightTarget] = useState<{
    legenda: string;
    slot: 'all' | 'turno1' | 'turno2';
    memberId?: string;
  } | null>(
    !isAdmin && userLegenda
      ? { legenda: userLegenda.trim().toUpperCase(), slot: 'all' }
      : null
  );
  const [showAllDistribution, setShowAllDistribution] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [clearCalendarsOnDelete, setClearCalendarsOnDelete] = useState(
    () => schedule.status === 'published'
  );
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const hasConfiguredCalendars = Boolean(
    settings.agendaConviteId.trim() ||
      settings.agendaEscalaId.trim() ||
      (settings.agendaEscalaTurno2Id || '').trim()
  );
  const requiresTypedConfirm = schedule.status !== 'draft';
  const monthLabel = `${MONTH_NAMES_PT[schedule.month - 1]}/${schedule.year}`;

  const activeRoster = useMemo(
    () =>
      roster.filter((m) => m.active && m.sup !== false && m.legenda.trim() !== ''),
    [roster]
  );

  const turno1Roster = useMemo(
    () =>
      dualTeamMode
        ? activeRoster.filter(
            (m) => normalizeEfetivo(m.efetivo) === normalizeEfetivo(turno1EfetivoId)
          )
        : activeRoster,
    [dualTeamMode, activeRoster, turno1EfetivoId]
  );

  const turno2Roster = useMemo(
    () =>
      dualTeamMode
        ? activeRoster.filter(
            (m) => normalizeEfetivo(m.efetivo) === normalizeEfetivo(turno2EfetivoId)
          )
        : [],
    [dualTeamMode, activeRoster, turno2EfetivoId]
  );

  const turno1MemberIdByLeg = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of turno1Roster) {
      map.set(m.legenda.trim().toUpperCase(), m.id);
    }
    return map;
  }, [turno1Roster]);

  const turno2MemberIdByLeg = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of turno2Roster) {
      map.set(m.legenda.trim().toUpperCase(), m.id);
    }
    return map;
  }, [turno2Roster]);

  const { totalQuotasAllocated, quotaGap } = useMemo(() => {
    const quotaByMemberId = new Map<string, number>();
    const legacyQuotaByLeg = new Map<string, number>();
    for (const q of schedule.quotas) {
      const val = Number(q.targetShifts) || 0;
      if (q.memberId) {
        quotaByMemberId.set(q.memberId, val);
      } else {
        legacyQuotaByLeg.set(q.legenda.trim().toUpperCase(), val);
      }
    }
    const allocated = activeRoster.reduce((sum, m) => {
      const byId = quotaByMemberId.get(m.id);
      if (byId !== undefined) return sum + byId;
      return sum + (legacyQuotaByLeg.get(m.legenda.trim().toUpperCase()) ?? 0);
    }, 0);
    return {
      totalQuotasAllocated: allocated,
      quotaGap: schedule.daysInMonth - allocated,
    };
  }, [schedule.quotas, schedule.daysInMonth, activeRoster]);

  const hasAnyAssignedDay = useMemo(
    () =>
      draftDays.some(
        (d) =>
          (d.turno1 || '').trim() !== '' ||
          (dualTeamMode && (d.turno2 || '').trim() !== '')
      ),
    [draftDays, dualTeamMode]
  );

  // Never hide already-populated schedules or Master's dual-team view behind the draft quota gate
  const isQuantitativoUnclosed =
    !dualTeamMode &&
    schedule.status === 'draft' &&
    quotaGap !== 0 &&
    !hasAnyAssignedDay;

  const workingSchedule: MonthlySchedule = useMemo(
    () => ({
      ...schedule,
      days: draftDays,
      notes: draftNotes,
    }),
    [schedule, draftDays, draftNotes]
  );

  const stats = useMemo(
    () =>
      computeMemberStats(workingSchedule, roster, settings, {
        dualTeamMode,
        turno2EfetivoId,
      }),
    [workingSchedule, roster, settings, dualTeamMode, turno2EfetivoId]
  );

  const visibleStats = useMemo(() => {
    const base = showAllDistribution
      ? stats
      : stats.filter((st) => {
          const member = activeRoster.find(
            (m) =>
              (st.memberId && m.id === st.memberId) ||
              m.legenda.toUpperCase() === st.legenda.toUpperCase()
          );
          const isFixo = member ? member.fixo !== false : true;
          return isFixo || st.scheduledShifts > 0 || st.targetShifts > 0;
        });

    if (!dualTeamMode) return base;
    // Group IOP first, then COM, preserving antiguidade within each team
    const t2Norm = normalizeEfetivo(turno2EfetivoId);
    return [...base].sort((a, b) => {
      const aGroup = normalizeEfetivo(a.efetivo) === t2Norm ? 2 : 1;
      const bGroup = normalizeEfetivo(b.efetivo) === t2Norm ? 2 : 1;
      if (aGroup !== bGroup) return aGroup - bGroup;
      return a.ant - b.ant;
    });
  }, [stats, activeRoster, showAllDistribution, dualTeamMode, turno2EfetivoId]);

  const prevMonthDays = prevMonthSchedule?.days ?? [];

  const openDaysCount = useMemo(
    () => draftDays.filter((d) => !(d.turno1 || '').trim()).length,
    [draftDays]
  );

  const isDirty = useMemo(() => {
    return (
      JSON.stringify(draftDays) !== JSON.stringify(schedule.days) ||
      draftNotes !== schedule.notes
    );
  }, [draftDays, draftNotes, schedule]);

  const totalConflictsCount = useMemo(() => {
    let count = 0;
    draftDays.forEach((row, idx) => {
      const t1MemberId =
        row.turno1MemberId ||
        turno1MemberIdByLeg.get((row.turno1 || '').trim().toUpperCase());
      count += getSlotConflicts(
        draftDays,
        idx,
        'turno1',
        prevMonthDays,
        unavailabilities,
        schedule.year,
        schedule.month,
        minRestShifts,
        t1MemberId
      ).length;
      if (dualTeamMode) {
        const t2MemberId =
          row.turno2MemberId ||
          turno2MemberIdByLeg.get((row.turno2 || '').trim().toUpperCase());
        count += getSlotConflicts(
          draftDays,
          idx,
          'turno2',
          prevMonthDays,
          unavailabilities,
          schedule.year,
          schedule.month,
          minRestShifts,
          t2MemberId
        ).length;
      }
    });
    return count;
  }, [
    draftDays,
    prevMonthDays,
    unavailabilities,
    schedule.year,
    schedule.month,
    minRestShifts,
    dualTeamMode,
    turno1MemberIdByLeg,
    turno2MemberIdByLeg,
  ]);

  const updateDayField = (
    idx: number,
    field: 'turno1' | 'turno2',
    value: string
  ) => {
    if (!isAdmin) return;
    const upper = value.toUpperCase();
    const resolvedId =
      field === 'turno1'
        ? turno1MemberIdByLeg.get(upper) || ''
        : turno2MemberIdByLeg.get(upper) || '';
    setFeedbackBanner(null);
    setDraftDays((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              [field]: upper,
              ...(field === 'turno1'
                ? { turno1MemberId: resolvedId }
                : { turno2MemberId: resolvedId }),
            }
          : row
      )
    );
  };

  const handleAutoDistribute = () => {
    if (!isAdmin || dualTeamMode || openDaysCount === 0) return;

    const result = autoDistributeOpenDays({
      days: draftDays,
      quotas: schedule.quotas,
      roster,
      prevMonthDays,
      unavailabilities,
      year: schedule.year,
      month: schedule.month,
      minRestShifts,
    });

    if (result.filledCount === 0) return;

    setDraftDays(result.days);

    if (result.totalConflictAlerts === 0) {
      setFeedbackBanner({
        type: 'success',
        text: `Distribuídos ${result.filledCount} ${
          result.filledCount === 1 ? 'dia em aberto' : 'dias em aberto'
        } sem conflitos (folga mínima e equilíbrio de FDS atendidos). Revise e clique em "Salvar alterações".`,
      });
    } else {
      const details: string[] = [];
      if (result.unavailabilityConflicts > 0) {
        details.push(
          `${result.unavailabilityConflicts} ${
            result.unavailabilityConflicts === 1
              ? 'dia com indisponibilidade'
              : 'dias com indisponibilidade'
          }`
        );
      }
      if (result.restConflicts > 0) {
        details.push(
          `${result.restConflicts} ${
            result.restConflicts === 1
              ? 'dia com folga curta'
              : 'dias com folga curta'
          }`
        );
      }
      setFeedbackBanner({
        type: 'warning',
        text: `Distribuídos ${result.filledCount} ${
          result.filledCount === 1 ? 'dia em aberto' : 'dias em aberto'
        }, mas não foi possível eliminar todos os conflitos (${details.join(
          ' e '
        )}). Faça os ajustes manuais nos dias destacados antes de salvar.`,
      });
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFeedbackBanner(null);
    try {
      const changedDays: string[] = [];
      draftDays.forEach((d, idx) => {
        const prev1 = (schedule.days[idx]?.turno1 || '').trim().toUpperCase();
        const next1 = (d.turno1 || '').trim().toUpperCase();
        if (prev1 !== next1) {
          changedDays.push(
            `Dia ${String(d.day).padStart(2, '0')}${
              dualTeamMode ? ` ${turno1Label}` : ''
            } (${prev1 || '—'} → ${next1 || '—'})`
          );
        }
        if (dualTeamMode) {
          const prev2 = (schedule.days[idx]?.turno2 || '').trim().toUpperCase();
          const next2 = (d.turno2 || '').trim().toUpperCase();
          if (prev2 !== next2) {
            changedDays.push(
              `Dia ${String(d.day).padStart(2, '0')} ${turno2Label} (${
                prev2 || '—'
              } → ${next2 || '—'})`
            );
          }
        }
      });
      const notesChanged = draftNotes !== schedule.notes;
      const parts: string[] = [];
      if (changedDays.length > 0) {
        const preview = changedDays.slice(0, 8).join(', ');
        parts.push(
          changedDays.length > 8
            ? `${preview} e mais ${changedDays.length - 8} dia(s)`
            : preview
        );
      }
      if (notesChanged) {
        parts.push('observações atualizadas');
      }
      const monthLabel = `${MONTH_NAMES_PT[schedule.month - 1]}/${schedule.year}`;
      const message =
        parts.length > 0
          ? `Alterou a escala de ${monthLabel}: ${parts.join('; ')}.`
          : `Salvou a escala de ${monthLabel}.`;

      await onSaveSchedule(workingSchedule, {
        category: 'escala',
        message,
      });
      setFeedbackBanner({
        type: 'success',
        text: 'Escala salva na nuvem.',
      });
      setTimeout(() => setFeedbackBanner(null), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreSaved = () => {
    if (!isAdmin) return;
    setDraftDays(schedule.days.map((d) => ({ ...d })));
    setDraftNotes(schedule.notes);
    setFeedbackBanner({
      type: 'success',
      text: 'Seleções restauradas para os valores salvos.',
    });
    setTimeout(() => setFeedbackBanner(null), 3000);
  };

  const openDeleteModal = () => {
    if (!isAdmin || !isLatestMonth) return;
    setClearCalendarsOnDelete(
      schedule.status === 'published' && hasConfiguredCalendars
    );
    setDeleteConfirmInput('');
    setDeleteError(null);
    setDeleteProgress(null);
    setDeleteModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!isAdmin || !isLatestMonth) return;
    if (
      requiresTypedConfirm &&
      deleteConfirmInput.trim().toUpperCase() !== 'EXCLUIR'
    ) {
      return;
    }
    setIsDeleting(true);
    setDeleteError(null);
    setDeleteProgress(
      clearCalendarsOnDelete && hasConfiguredCalendars
        ? 'Conectando ao Google Calendar...'
        : 'Excluindo escala mensal...'
    );
    try {
      await onDeleteSchedule(schedule, {
        clearCalendars: clearCalendarsOnDelete && hasConfiguredCalendars,
        onProgress: (msg) => setDeleteProgress(msg),
      });
      setDeleteModalOpen(false);
    } catch (err: unknown) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir esta escala.'
      );
    } finally {
      setIsDeleting(false);
      setDeleteProgress(null);
    }
  };

  const isSlotHighlighted = (
    value: string,
    slot: 'turno1' | 'turno2'
  ): boolean => {
    if (!highlightTarget) return false;
    const clean = value.trim().toUpperCase();
    if (!clean || clean !== highlightTarget.legenda) return false;
    if (highlightTarget.slot === 'all') return true;
    return highlightTarget.slot === slot;
  };

  const getCellStyle = (
    value: string,
    conflicts: ReturnType<typeof getSlotConflicts>,
    slot: 'turno1' | 'turno2' = 'turno1'
  ) => {
    const isHighlighted = isSlotHighlighted(value, slot);

    if (conflicts.some((c) => c.severity === 'ind')) {
      return 'bg-red-100 border-red-500 text-red-900 font-semibold focus:ring-red-500';
    }
    if (conflicts.some((c) => c.severity === 'dobra')) {
      return 'bg-fuchsia-100 border-fuchsia-400 text-fuchsia-950 font-semibold';
    }
    if (isHighlighted) {
      return 'bg-teal-100 border-teal-600 text-teal-950 font-bold';
    }
    return 'bg-white border-slate-200 text-slate-900';
  };

  const deleteModalNode = isAdmin && deleteModalOpen && (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center text-red-700 shrink-0">
            <Trash2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Excluir escala de {monthLabel}?
            </h3>
            <p className="text-slate-600 mt-1 leading-relaxed">
              Esta ação remove permanentemente o documento desta competência
              (cotas, dias preenchidos e foto do efetivo). Depois você poderá
              recriá-la pelo botão <strong>+ Novo mês</strong>.
            </p>
          </div>
        </div>

        {schedule.status === 'published' && (
          <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-950 space-y-2.5">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>Esta escala já foi publicada.</span>
            </div>
            {hasConfiguredCalendars && (
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={isDeleting}
                  checked={clearCalendarsOnDelete}
                  onChange={(e) => setClearCalendarsOnDelete(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-teal-700"
                />
                <span className="leading-snug">
                  Remover também os eventos de <strong>{monthLabel}</strong> das
                  agendas do Google Calendar (Convite e Escala).
                </span>
              </label>
            )}
          </div>
        )}

        {schedule.status === 'draft' && hasConfiguredCalendars && (
          <label className="flex items-start gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={isDeleting}
              checked={clearCalendarsOnDelete}
              onChange={(e) => setClearCalendarsOnDelete(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-teal-700"
            />
            <span className="leading-snug">
              Remover também eventuais eventos de <strong>{monthLabel}</strong>{' '}
              nas agendas do Google Calendar.
            </span>
          </label>
        )}

        {requiresTypedConfirm && (
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Digite <span className="font-mono font-bold">EXCLUIR</span> para
              confirmar:
            </label>
            <input
              type="text"
              disabled={isDeleting}
              value={deleteConfirmInput}
              onChange={(e) => setDeleteConfirmInput(e.target.value)}
              placeholder="EXCLUIR"
              className="w-full px-3 py-2 font-mono uppercase rounded-lg border border-slate-200 focus:outline-none focus:border-red-500"
            />
          </div>
        )}

        {deleteProgress && (
          <div className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
            <span>{deleteProgress}</span>
          </div>
        )}

        {deleteError && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 break-words">
            {deleteError}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => setDeleteModalOpen(false)}
            className="px-4 py-2 font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={
              isDeleting ||
              (requiresTypedConfirm &&
                deleteConfirmInput.trim().toUpperCase() !== 'EXCLUIR')
            }
            onClick={() => void handleConfirmDelete()}
            className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isDeleting ? 'Excluindo...' : 'Confirmar exclusão'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  const displayStatus = getScheduleDisplayStatus(schedule);

  if (isQuantitativoUnclosed) {
    return (
      <div className="space-y-5">
        <div className="rounded-xl border border-amber-300 bg-white p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Quantitativo de {monthLabel} ainda não fechado
                </h2>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold ${
                    displayStatus.status === 'open'
                      ? 'border-sky-300 bg-sky-50 text-sky-800'
                      : 'border-amber-300 bg-amber-50 text-amber-800'
                  }`}
                >
                  {displayStatus.label}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isAdmin
                  ? quotaGap > 0
                    ? `Ainda faltam ${quotaGap} ${
                        quotaGap === 1 ? 'serviço' : 'serviços'
                      } sem cobertura definida nas cotas. Feche a distribuição na aba Quantitativo (definindo quem cobrirá os buracos) para liberar a montagem da escala.`
                    : `As cotas atuais somam ${Math.abs(quotaGap)} ${
                        Math.abs(quotaGap) === 1
                          ? 'serviço a mais'
                          : 'serviços a mais'
                      } do que os ${
                        schedule.daysInMonth
                      } dias do mês. Ajuste o total na aba Quantitativo para liberar a montagem da escala.`
                  : 'A escala deste mês ainda está em fase de definição do quantitativo pelo escalante.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <div>
              <span className="block text-[11px] text-slate-500">
                Turnos do mês
              </span>
              <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {schedule.daysInMonth}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">
                Distribuído nas cotas
              </span>
              <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {totalQuotasAllocated}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">
                Saldo de cobertura
              </span>
              <span className="font-mono text-lg font-bold text-red-700 tabular-nums">
                {quotaGap > 0
                  ? `Faltam ${quotaGap}`
                  : `Sobra ${Math.abs(quotaGap)}`}
              </span>
            </div>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={openDeleteModal}
                disabled={!isLatestMonth}
                title={
                  isLatestMonth
                    ? `Excluir a escala de ${monthLabel}`
                    : latestMonthLabel
                    ? `Somente a última competência criada (${latestMonthLabel}) pode ser excluída.`
                    : 'Somente a última competência criada pode ser excluída.'
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-white"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir mês</span>
              </button>

              {onOpenQuantitative && (
                <button
                  type="button"
                  onClick={onOpenQuantitative}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Ir para Quantitativo</span>
                </button>
              )}
            </div>
          )}
        </div>

        {deleteModalNode}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3.5">
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-bold tracking-wide ${
              displayStatus.status === 'published'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : displayStatus.status === 'archived'
                ? 'bg-slate-100 border-slate-300 text-slate-700'
                : displayStatus.status === 'open'
                ? 'bg-sky-50 border-sky-300 text-sky-800'
                : 'bg-amber-50 border-amber-300 text-amber-800'
            }`}
          >
            {displayStatus.label}
          </span>

          <div className="text-xs text-slate-600 flex items-center gap-2">
            {totalConflictsCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 text-amber-800 font-medium">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span className="tabular-nums">
                  {totalConflictsCount} alerta(s) de conflito
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Sem conflitos detectados</span>
              </span>
            )}
          </div>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={openDeleteModal}
              disabled={isSaving || !isLatestMonth}
              title={
                isLatestMonth
                  ? `Excluir a escala de ${monthLabel}`
                  : latestMonthLabel
                  ? `Somente a última competência criada (${latestMonthLabel}) pode ser excluída.`
                  : 'Somente a última competência criada pode ser excluída.'
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-white"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Excluir mês</span>
            </button>

            <button
              type="button"
              onClick={handleAutoDistribute}
              disabled={isSaving || dualTeamMode || openDaysCount === 0}
              title={
                dualTeamMode
                  ? `Selecione ${turno1Label} ou ${turno2Label} no topo para distribuir automaticamente.`
                  : openDaysCount > 0
                  ? `Distribuir automaticamente os supervisores nos ${openDaysCount} ${
                      openDaysCount === 1 ? 'dia em aberto' : 'dias em aberto'
                    } (folga mínima e equilíbrio de FDS)`
                  : 'Todos os dias já estão preenchidos. Limpe os dias desejados ou clique em Restaurar para redistribuir.'
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-teal-50"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Distribuir</span>
            </button>

            <button
              type="button"
              onClick={handleRestoreSaved}
              disabled={isSaving || !isDirty}
              title="Restaurar os selecionados para os últimos valores salvos"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || !isDirty}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Salvando...' : 'Salvar alterações'}</span>
            </button>
          </div>
        )}
      </div>

      {feedbackBanner && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs font-medium flex items-center gap-2 ${
            feedbackBanner.type === 'warning'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedbackBanner.type === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{feedbackBanner.text}</span>
        </div>
      )}

      {/* Legend Bar for Conflict Colors */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 px-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-rose-100 border border-rose-300 inline-block" />
          <span>Fim de semana / Feriado</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-fuchsia-200 border border-fuchsia-400 inline-block" />
          <span>Dobra / Folga curta</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-red-200 border border-red-500 inline-block" />
          <span>Conflito Indisponível</span>
        </span>
        {isAdmin && prevMonthSchedule && (
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <History className="w-3.5 h-3.5" />
            <span>
              Virada do mês anterior verificada (dias{' '}
              {prevMonthDays
                .slice(-2)
                .map((d) => `${d.day}: ${d.turno1 || '-'}`)
                .join(' · ')}
              )
            </span>
          </span>
        )}
      </div>

      {/* Main Split: 31-day Schedule Grid + Live Distribution */}
      <div className="flex flex-col xl:flex-row gap-6 items-start">
        <section className="w-full xl:w-auto shrink-0 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table
              className={`table-fixed w-full text-left border-collapse text-xs ${
                dualTeamMode
                  ? isAdmin
                    ? 'sm:w-[630px]'
                    : 'sm:w-[515px]'
                  : 'sm:w-[430px]'
              }`}
            >
              <thead>
                <tr className="bg-slate-50 font-semibold text-slate-600">
                  <th
                    rowSpan={2}
                    className="py-2 px-2 text-center w-11 border-b border-slate-200 align-middle"
                  >
                    Dia
                  </th>
                  <th
                    rowSpan={2}
                    className="py-2 px-2 text-center w-12 border-b border-slate-200 align-middle"
                  >
                    Sem
                  </th>
                  <th
                    colSpan={isAdmin ? 3 : 2}
                    className={`pt-2 pb-1 px-2 text-center border-b border-slate-200 ${
                      dualTeamMode ? 'border-l border-slate-200' : ''
                    }`}
                  >
                    {dualTeamMode
                      ? `SUP ${turno1Label}`
                      : activeTeamLabel
                      ? `Legenda · ${activeTeamLabel}`
                      : 'Legenda'}
                  </th>
                  {dualTeamMode && (
                    <th
                      colSpan={isAdmin ? 3 : 2}
                      className="pt-2 pb-1 px-2 text-center border-b border-l border-slate-200 text-teal-800 bg-teal-50/40"
                    >
                      SUP {turno2Label}
                    </th>
                  )}
                  <th
                    rowSpan={2}
                    className={`py-2 px-2 text-center w-28 border-b border-slate-200 align-middle ${
                      dualTeamMode ? 'border-l border-slate-200' : ''
                    }`}
                  >
                    Indisponível
                  </th>
                </tr>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold text-slate-500">
                  <th
                    className={`py-1 px-1 text-center w-14 ${
                      dualTeamMode ? 'border-l border-slate-200' : ''
                    }`}
                  >
                    Original
                  </th>
                  <th className="py-1 px-1 text-center w-12">Salvo</th>
                  {isAdmin && (
                    <th className="py-1 px-1 text-center w-16">Selecionado</th>
                  )}
                  {dualTeamMode && (
                    <>
                      <th className="py-1 px-1 text-center w-14 border-l border-slate-200 bg-teal-50/30">
                        Original
                      </th>
                      <th className="py-1 px-1 text-center w-12 bg-teal-50/30">
                        Salvo
                      </th>
                      {isAdmin && (
                        <th className="py-1 px-1 text-center w-16 bg-teal-50/30">
                          Selecionado
                        </th>
                      )}
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {draftDays.map((row, idx) => {
                  const weekend = isWeekendDay(
                    schedule.year,
                    schedule.month,
                    row.day
                  );
                  const holidayName = getBrazilHolidayName(
                    schedule.year,
                    schedule.month,
                    row.day
                  );
                  const isHighlightDay = weekend || Boolean(holidayName);
                  const wdShort = getWeekdayShortPt(
                    schedule.year,
                    schedule.month,
                    row.day
                  );

                  const t1MemberId =
                    row.turno1MemberId ||
                    turno1MemberIdByLeg.get(
                      (row.turno1 || '').trim().toUpperCase()
                    );
                  const c1 = getSlotConflicts(
                    draftDays,
                    idx,
                    'turno1',
                    prevMonthDays,
                    unavailabilities,
                    schedule.year,
                    schedule.month,
                    minRestShifts,
                    t1MemberId
                  );
                  const t2MemberId = dualTeamMode
                    ? row.turno2MemberId ||
                      turno2MemberIdByLeg.get(
                        (row.turno2 || '').trim().toUpperCase()
                      )
                    : undefined;
                  const c2 = dualTeamMode
                    ? getSlotConflicts(
                        draftDays,
                        idx,
                        'turno2',
                        prevMonthDays,
                        unavailabilities,
                        schedule.year,
                        schedule.month,
                        minRestShifts,
                        t2MemberId
                      )
                    : [];
                  const dayInd = getDayUnavailabilities(
                    schedule.year,
                    schedule.month,
                    row.day,
                    unavailabilities
                  );
                  const isIndHighlighted =
                    Boolean(highlightTarget) &&
                    dayInd.legendas.includes(highlightTarget!.legenda);

                  const originalTurno1 = schedule.hasOriginalSnapshot
                    ? (schedule.originalDays[idx]?.turno1 || '')
                        .trim()
                        .toUpperCase()
                    : '';
                  const savedTurno1 = (schedule.days[idx]?.turno1 || '')
                    .trim()
                    .toUpperCase();
                  const hasUnsavedChange1 =
                    savedTurno1 !== row.turno1.trim().toUpperCase();
                  const isOrigHighlighted1 = isSlotHighlighted(
                    originalTurno1,
                    'turno1'
                  );
                  const isSavedHighlighted1 = isSlotHighlighted(
                    savedTurno1,
                    'turno1'
                  );

                  const originalTurno2 =
                    dualTeamMode && schedule.hasOriginalSnapshot
                      ? (schedule.originalDays[idx]?.turno2 || '')
                          .trim()
                          .toUpperCase()
                      : '';
                  const savedTurno2 = dualTeamMode
                    ? (schedule.days[idx]?.turno2 || '').trim().toUpperCase()
                    : '';
                  const hasUnsavedChange2 =
                    dualTeamMode &&
                    savedTurno2 !== (row.turno2 || '').trim().toUpperCase();
                  const isOrigHighlighted2 =
                    dualTeamMode &&
                    isSlotHighlighted(originalTurno2, 'turno2');
                  const isSavedHighlighted2 =
                    dualTeamMode && isSlotHighlighted(savedTurno2, 'turno2');

                  const dayIso = formatIsoDate(
                    schedule.year,
                    schedule.month,
                    row.day
                  );

                  return (
                    <tr
                      key={row.day}
                      className={
                        isHighlightDay ? 'bg-rose-50/70' : 'hover:bg-slate-50/70'
                      }
                    >
                      <td
                        title={holidayName || undefined}
                        className="py-1.5 px-2 text-center font-mono font-semibold tabular-nums text-slate-900"
                      >
                        {String(row.day).padStart(2, '0')}
                      </td>
                      <td
                        title={holidayName || undefined}
                        className={`py-1.5 px-2 text-center font-mono text-[11px] ${
                          isHighlightDay
                            ? 'text-rose-800 font-semibold'
                            : 'text-slate-500'
                        }`}
                      >
                        {wdShort}
                      </td>

                      {/* Turno 1 (or active single team) */}
                      <td
                        className={`py-1 px-1 ${
                          dualTeamMode ? 'border-l border-slate-100' : ''
                        }`}
                      >
                        <div
                          title={
                            schedule.hasOriginalSnapshot
                              ? `Original publicado: ${originalTurno1 || '—'}`
                              : 'Será preenchido ao publicar na Agenda'
                          }
                          className={`py-1 text-center font-mono text-xs rounded border select-none ${
                            isOrigHighlighted1
                              ? 'bg-teal-100 border-teal-600 text-teal-950 font-bold'
                              : schedule.hasOriginalSnapshot &&
                                originalTurno1 !== savedTurno1
                              ? 'bg-slate-100 border-slate-300 text-slate-800 font-semibold'
                              : 'bg-slate-50 border-slate-200/80 text-slate-500'
                          }`}
                        >
                          {originalTurno1 || '—'}
                        </div>
                      </td>
                      <td className="py-1 px-1">
                        <div
                          title={
                            !isAdmin && c1.length > 0
                              ? c1.map((c) => c.detail).join(' | ')
                              : hasUnsavedChange1
                              ? `Último salvo: ${savedTurno1 || '—'}`
                              : `Salvo: ${savedTurno1 || '—'}`
                          }
                          className={`py-1 text-center font-mono text-xs rounded border select-none ${
                            hasUnsavedChange1
                              ? 'bg-amber-100 border-amber-300 text-amber-900 font-bold'
                              : !isAdmin &&
                                c1.some((c) => c.severity === 'ind')
                              ? 'bg-red-100 border-red-500 text-red-900 font-semibold'
                              : !isAdmin &&
                                c1.some((c) => c.severity === 'dobra')
                              ? 'bg-fuchsia-100 border-fuchsia-400 text-fuchsia-950 font-semibold'
                              : isSavedHighlighted1
                              ? 'bg-teal-100 border-teal-600 text-teal-950 font-bold'
                              : 'bg-slate-50 border-slate-200/80 text-slate-700 font-medium'
                          }`}
                        >
                          {savedTurno1 || '—'}
                        </div>
                      </td>
                      {isAdmin && (
                        <td className="py-1 px-1">
                          <select
                            value={row.turno1}
                            onChange={(e) =>
                              updateDayField(idx, 'turno1', e.target.value)
                            }
                            title={
                              c1.map((c) => c.detail).join(' | ') || undefined
                            }
                            aria-label={`Dia ${row.day} ${
                              dualTeamMode ? `SUP ${turno1Label}` : 'Legenda'
                            }`}
                            className={`w-full px-1 py-1 text-center font-mono text-xs rounded border focus:outline-none focus:ring-1 focus:ring-teal-600 ${getCellStyle(
                              row.turno1,
                              c1,
                              'turno1'
                            )}`}
                          >
                            <option
                              value=""
                              className="bg-white text-slate-900 font-normal"
                            >
                              —
                            </option>
                            {turno1Roster.map((m) => {
                              const isIndOption = isBlockedForDutyOnDate(
                                dayIso,
                                m.legenda,
                                unavailabilities,
                                m.id
                              ).blocked;
                              return (
                                <option
                                  key={m.id}
                                  value={m.legenda}
                                  className={
                                    isIndOption
                                      ? 'bg-red-100 text-red-800 font-semibold'
                                      : 'bg-white text-slate-900 font-normal'
                                  }
                                >
                                  {m.legenda}
                                </option>
                              );
                            })}
                          </select>
                        </td>
                      )}

                      {/* Turno 2 (Master "Todos" dual-team view) */}
                      {dualTeamMode && (
                        <>
                          <td className="py-1 px-1 border-l border-slate-200/80 bg-teal-50/15">
                            <div
                              title={
                                schedule.hasOriginalSnapshot
                                  ? `Original publicado (${turno2Label}): ${
                                      originalTurno2 || '—'
                                    }`
                                  : 'Será preenchido ao publicar na Agenda'
                              }
                              className={`py-1 text-center font-mono text-xs rounded border select-none ${
                                isOrigHighlighted2
                                  ? 'bg-teal-100 border-teal-600 text-teal-950 font-bold'
                                  : schedule.hasOriginalSnapshot &&
                                    originalTurno2 !== savedTurno2
                                  ? 'bg-slate-100 border-slate-300 text-slate-800 font-semibold'
                                  : 'bg-slate-50 border-slate-200/80 text-slate-500'
                              }`}
                            >
                              {originalTurno2 || '—'}
                            </div>
                          </td>
                          <td className="py-1 px-1 bg-teal-50/15">
                            <div
                              title={
                                !isAdmin && c2.length > 0
                                  ? c2.map((c) => c.detail).join(' | ')
                                  : hasUnsavedChange2
                                  ? `Último salvo (${turno2Label}): ${
                                      savedTurno2 || '—'
                                    }`
                                  : `Salvo (${turno2Label}): ${
                                      savedTurno2 || '—'
                                    }`
                              }
                              className={`py-1 text-center font-mono text-xs rounded border select-none ${
                                hasUnsavedChange2
                                  ? 'bg-amber-100 border-amber-300 text-amber-900 font-bold'
                                  : !isAdmin &&
                                    c2.some((c) => c.severity === 'ind')
                                  ? 'bg-red-100 border-red-500 text-red-900 font-semibold'
                                  : !isAdmin &&
                                    c2.some((c) => c.severity === 'dobra')
                                  ? 'bg-fuchsia-100 border-fuchsia-400 text-fuchsia-950 font-semibold'
                                  : isSavedHighlighted2
                                  ? 'bg-teal-100 border-teal-600 text-teal-950 font-bold'
                                  : 'bg-slate-50 border-slate-200/80 text-teal-900 font-medium'
                              }`}
                            >
                              {savedTurno2 || '—'}
                            </div>
                          </td>
                          {isAdmin && (
                            <td className="py-1 px-1 bg-teal-50/15">
                              <select
                                value={row.turno2 || ''}
                                onChange={(e) =>
                                  updateDayField(idx, 'turno2', e.target.value)
                                }
                                title={
                                  c2.map((c) => c.detail).join(' | ') ||
                                  undefined
                                }
                                aria-label={`Dia ${row.day} SUP ${turno2Label}`}
                                className={`w-full px-1 py-1 text-center font-mono text-xs rounded border focus:outline-none focus:ring-1 focus:ring-teal-600 ${getCellStyle(
                                  row.turno2 || '',
                                  c2,
                                  'turno2'
                                )}`}
                              >
                                <option
                                  value=""
                                  className="bg-white text-slate-900 font-normal"
                                >
                                  —
                                </option>
                                {turno2Roster.map((m) => {
                                  const isIndOption = isBlockedForDutyOnDate(
                                    dayIso,
                                    m.legenda,
                                    unavailabilities,
                                    m.id
                                  ).blocked;
                                  return (
                                    <option
                                      key={m.id}
                                      value={m.legenda}
                                      className={
                                        isIndOption
                                          ? 'bg-red-100 text-red-800 font-semibold'
                                          : 'bg-white text-slate-900 font-normal'
                                      }
                                    >
                                      {m.legenda}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>
                          )}
                        </>
                      )}

                      <td
                        className={`py-1 px-2 ${
                          dualTeamMode ? 'border-l border-slate-100' : ''
                        }`}
                      >
                        <div
                          title={dayInd.tooltip || undefined}
                          className={`px-2 py-1 font-mono text-xs text-center rounded truncate ${
                            isIndHighlighted
                              ? 'bg-red-100 text-red-900 font-semibold border border-red-300'
                              : dayInd.text
                              ? 'bg-slate-100/90 text-slate-800 font-medium'
                              : 'text-slate-400'
                          }`}
                        >
                          {dayInd.text || '—'}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Column: Live Distribution */}
        <section className="flex-1 min-w-0 w-full space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Distribuição
                  {activeTeamLabel ? ` · ${activeTeamLabel}` : ''}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Selecione para destacar
                </p>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none ml-auto">
                <input
                  type="checkbox"
                  checked={showAllDistribution}
                  onChange={(e) => setShowAllDistribution(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Mostrar todos</span>
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Militar</th>
                    <th className="py-2.5 px-2 text-right">Meta</th>
                    <th className="py-2.5 px-2 text-right">Esc</th>
                    <th className="py-2.5 px-2 text-right">Saldo</th>
                    <th className="py-2.5 px-3 text-right text-red-700">FDS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleStats.map((st) => {
                    const isTurno2Member =
                      dualTeamMode &&
                      normalizeEfetivo(st.efetivo) ===
                        normalizeEfetivo(turno2EfetivoId);
                    const memberSlot: 'turno1' | 'turno2' = isTurno2Member
                      ? 'turno2'
                      : 'turno1';
                    const isSelected = Boolean(
                      highlightTarget &&
                        (highlightTarget.memberId && st.memberId
                          ? highlightTarget.memberId === st.memberId
                          : highlightTarget.legenda ===
                              st.legenda.toUpperCase() &&
                            (highlightTarget.slot === 'all' ||
                              highlightTarget.slot === memberSlot))
                    );
                    const rowKey =
                      st.memberId || `${memberSlot}-${st.legenda}`;
                    return (
                      <tr
                        key={rowKey}
                        onClick={() =>
                          setHighlightTarget(
                            isSelected
                              ? null
                              : {
                                  legenda: st.legenda.toUpperCase(),
                                  slot: dualTeamMode ? memberSlot : 'all',
                                  memberId: st.memberId,
                                }
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-teal-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-mono font-bold w-4 ${
                                isTurno2Member
                                  ? 'text-teal-700'
                                  : 'text-slate-900'
                              }`}
                            >
                              {st.legenda}
                            </span>
                            <span className="text-slate-800 font-medium truncate max-w-[140px]">
                              {st.grad} {st.nomeGuerra}
                            </span>
                            {dualTeamMode && (
                              <span
                                className={`ml-auto text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded ${
                                  isTurno2Member
                                    ? 'bg-teal-50 text-teal-800 border border-teal-200'
                                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                                }`}
                              >
                                {isTurno2Member ? turno2Label : turno1Label}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">
                          {st.targetShifts}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {st.scheduledShifts}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded font-semibold ${
                              st.balance === 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : st.balance < 0
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {st.balance > 0 ? `+${st.balance}` : st.balance}
                          </span>
                        </td>
                        <td
                          className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-red-700"
                          title={`Sábados: ${st.saturdays} · Domingos: ${st.sundays}`}
                        >
                          {st.weekends}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Notes */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Observações do mês
            </label>
            {isAdmin ? (
              <textarea
                rows={3}
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="Anotações gerais da escala mensal..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-teal-600 focus:outline-none"
              />
            ) : (
              <p className="text-xs text-slate-600 whitespace-pre-wrap">
                {draftNotes || 'Nenhuma observação registrada para este mês.'}
              </p>
            )}
          </div>
        </section>
      </div>

      {deleteModalNode}
    </div>
  );
};

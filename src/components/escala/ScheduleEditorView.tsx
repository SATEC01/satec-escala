import React, { useMemo, useState } from 'react';
import {
  Save,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  History,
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
  computeMemberStats,
  formatIsoDate,
  getBrazilHolidayName,
  getDayUnavailabilities,
  getSlotConflicts,
  getWeekdayShortPt,
  isBlockedForDutyOnDate,
  isWeekendDay,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';

interface ScheduleEditorViewProps {
  schedule: MonthlySchedule;
  prevMonthSchedule: MonthlySchedule | null;
  roster: RosterMember[];
  settings: GlobalSettings;
  unavailabilities: UnavailabilityRecord[];
  minRestShifts: number;
  isAdmin: boolean;
  userLegenda: string;
  onSaveSchedule: (
    updated: MonthlySchedule,
    auditInfo?: { category: AuditLogCategory; message: string }
  ) => Promise<void>;
}

export const ScheduleEditorView: React.FC<ScheduleEditorViewProps> = ({
  schedule,
  prevMonthSchedule,
  roster,
  settings,
  unavailabilities,
  minRestShifts,
  isAdmin,
  userLegenda,
  onSaveSchedule,
}) => {
  const [draftDays, setDraftDays] = useState<DayScheduleRow[]>(schedule.days);
  const [draftNotes, setDraftNotes] = useState(schedule.notes);
  const [highlightLeg, setHighlightLeg] = useState<string>(
    !isAdmin && userLegenda ? userLegenda : ''
  );
  const [showAllDistribution, setShowAllDistribution] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const activeRoster = useMemo(
    () =>
      roster.filter((m) => m.active && m.sup !== false && m.legenda.trim() !== ''),
    [roster]
  );

  const workingSchedule: MonthlySchedule = useMemo(
    () => ({
      ...schedule,
      days: draftDays,
      notes: draftNotes,
    }),
    [schedule, draftDays, draftNotes]
  );

  const stats = useMemo(
    () => computeMemberStats(workingSchedule, roster, settings),
    [workingSchedule, roster, settings]
  );

  const visibleStats = useMemo(() => {
    if (showAllDistribution) return stats;
    const fixoByLeg = new Map(
      activeRoster.map((m) => [m.legenda.toUpperCase(), m.fixo !== false])
    );
    return stats.filter((st) => {
      const isFixo = fixoByLeg.get(st.legenda.toUpperCase()) ?? true;
      return isFixo || st.scheduledShifts > 0;
    });
  }, [stats, activeRoster, showAllDistribution]);

  const prevMonthDays = prevMonthSchedule?.days ?? [];

  const isDirty = useMemo(() => {
    return (
      JSON.stringify(draftDays) !== JSON.stringify(schedule.days) ||
      draftNotes !== schedule.notes
    );
  }, [draftDays, draftNotes, schedule]);

  const totalConflictsCount = useMemo(() => {
    let count = 0;
    draftDays.forEach((_, idx) => {
      count += getSlotConflicts(
        draftDays,
        idx,
        'turno1',
        prevMonthDays,
        unavailabilities,
        schedule.year,
        schedule.month,
        minRestShifts
      ).length;
    });
    return count;
  }, [
    draftDays,
    prevMonthDays,
    unavailabilities,
    schedule.year,
    schedule.month,
    minRestShifts,
  ]);

  const updateDayField = (
    idx: number,
    field: 'turno1',
    value: string
  ) => {
    if (!isAdmin) return;
    setSaveFeedback(null);
    setDraftDays((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              [field]: value.toUpperCase(),
              turno2: '',
              exp: '',
              inst: '',
              mis: '',
            }
          : row
      )
    );
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveFeedback(null);
    try {
      const changedDays: string[] = [];
      draftDays.forEach((d, idx) => {
        const prev = (schedule.days[idx]?.turno1 || '').trim().toUpperCase();
        const next = (d.turno1 || '').trim().toUpperCase();
        if (prev !== next) {
          changedDays.push(
            `Dia ${String(d.day).padStart(2, '0')} (${prev || '—'} → ${
              next || '—'
            })`
          );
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
      setSaveFeedback('Escala salva na nuvem.');
      setTimeout(() => setSaveFeedback(null), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreSaved = () => {
    if (!isAdmin) return;
    setDraftDays(schedule.days.map((d) => ({ ...d })));
    setDraftNotes(schedule.notes);
    setSaveFeedback('Seleções restauradas para os valores salvos.');
    setTimeout(() => setSaveFeedback(null), 3000);
  };

  const getCellStyle = (
    value: string,
    conflicts: ReturnType<typeof getSlotConflicts>
  ) => {
    const clean = value.trim().toUpperCase();
    const isHighlighted =
      highlightLeg !== '' && clean === highlightLeg.toUpperCase();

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

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3.5">
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-bold tracking-wide ${
              schedule.status === 'published'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : schedule.status === 'archived'
                ? 'bg-slate-100 border-slate-300 text-slate-700'
                : 'bg-amber-50 border-amber-300 text-amber-800'
            }`}
          >
            {schedule.status === 'published'
              ? 'Publicada'
              : schedule.status === 'archived'
              ? 'Arquivada'
              : 'Rascunho'}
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

      {saveFeedback && (
        <div className="px-4 py-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium">
          {saveFeedback}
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
            <table className="table-fixed w-full sm:w-[430px] text-left border-collapse text-xs">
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
                    className="pt-2 pb-1 px-2 text-center border-b border-slate-200"
                  >
                    Legenda
                  </th>
                  <th
                    rowSpan={2}
                    className="py-2 px-2 text-center w-28 border-b border-slate-200 align-middle"
                  >
                    Indisponível
                  </th>
                </tr>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold text-slate-500">
                  <th className="py-1 px-1 text-center w-14">Original</th>
                  <th className="py-1 px-1 text-center w-12">Salvo</th>
                  {isAdmin && (
                    <th className="py-1 px-1 text-center w-16">Selecionado</th>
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

                  const c1 = getSlotConflicts(
                    draftDays,
                    idx,
                    'turno1',
                    prevMonthDays,
                    unavailabilities,
                    schedule.year,
                    schedule.month,
                    minRestShifts
                  );
                  const dayInd = getDayUnavailabilities(
                    schedule.year,
                    schedule.month,
                    row.day,
                    unavailabilities
                  );
                  const isIndHighlighted =
                    highlightLeg !== '' &&
                    dayInd.legendas.includes(highlightLeg.toUpperCase());
                  const originalTurno1 = schedule.hasOriginalSnapshot
                    ? (schedule.originalDays[idx]?.turno1 || '')
                        .trim()
                        .toUpperCase()
                    : '';
                  const savedTurno1 = (schedule.days[idx]?.turno1 || '')
                    .trim()
                    .toUpperCase();
                  const hasUnsavedChange =
                    savedTurno1 !== row.turno1.trim().toUpperCase();
                  const isOrigHighlighted =
                    highlightLeg !== '' &&
                    originalTurno1 === highlightLeg.toUpperCase();
                  const isSavedHighlighted =
                    highlightLeg !== '' &&
                    savedTurno1 === highlightLeg.toUpperCase();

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
                      <td className="py-1 px-1">
                        <div
                          title={
                            schedule.hasOriginalSnapshot
                              ? `Original publicado: ${originalTurno1 || '—'}`
                              : 'Será preenchido ao publicar na Agenda'
                          }
                          className={`py-1 text-center font-mono text-xs rounded border select-none ${
                            isOrigHighlighted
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
                              : hasUnsavedChange
                              ? `Último salvo: ${savedTurno1 || '—'}`
                              : `Salvo: ${savedTurno1 || '—'}`
                          }
                          className={`py-1 text-center font-mono text-xs rounded border select-none ${
                            hasUnsavedChange
                              ? 'bg-amber-100 border-amber-300 text-amber-900 font-bold'
                              : !isAdmin &&
                                c1.some((c) => c.severity === 'ind')
                              ? 'bg-red-100 border-red-500 text-red-900 font-semibold'
                              : !isAdmin &&
                                c1.some((c) => c.severity === 'dobra')
                              ? 'bg-fuchsia-100 border-fuchsia-400 text-fuchsia-950 font-semibold'
                              : isSavedHighlighted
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
                            aria-label={`Dia ${row.day} Legenda`}
                            className={`w-full px-1 py-1 text-center font-mono text-xs rounded border focus:outline-none focus:ring-1 focus:ring-teal-600 ${getCellStyle(
                              row.turno1,
                              c1
                            )}`}
                          >
                            <option
                              value=""
                              className="bg-white text-slate-900 font-normal"
                            >
                              —
                            </option>
                            {activeRoster.map((m) => {
                              const dayIso = formatIsoDate(
                                schedule.year,
                                schedule.month,
                                row.day
                              );
                              const isIndOption = isBlockedForDutyOnDate(
                                dayIso,
                                m.legenda,
                                unavailabilities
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

                      <td className="py-1 px-2">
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
                    <th className="py-2.5 px-3 text-right">FDS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleStats.map((st) => {
                    const isSelected =
                      highlightLeg &&
                      st.legenda.toUpperCase() === highlightLeg.toUpperCase();
                    return (
                      <tr
                        key={st.legenda}
                        onClick={() =>
                          setHighlightLeg(isSelected ? '' : st.legenda)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-teal-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-teal-800 w-4">
                              {st.legenda}
                            </span>
                            <span className="text-slate-800 font-medium truncate max-w-[140px]">
                              {st.grad} {st.nomeGuerra}
                            </span>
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
                          className="py-2 px-3 text-right font-mono tabular-nums text-slate-700"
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
    </div>
  );
};

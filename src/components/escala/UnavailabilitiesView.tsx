import React, { useMemo, useState } from 'react';
import { Check, Send, Trash2, CalendarOff, Pencil, Loader2 } from 'lucide-react';
import type {
  MonthlySchedule,
  RosterMember,
  UnavailabilityReason,
  UnavailabilityRecord,
  UnavailabilitySituation,
} from '../../types/escala';
import { UNAVAILABILITY_REASONS } from '../../types/escala';
import { isUnavailabilityActive } from '../../lib/scheduleEngine';

interface UnavailabilitiesViewProps {
  schedule: MonthlySchedule | null;
  roster: RosterMember[];
  unavailabilities: UnavailabilityRecord[];
  isAdmin: boolean;
  userUid: string;
  userLegenda: string;
  currentUserLabel: string;
  onCreate: (payload: {
    legenda: string;
    startDate: string;
    endDate: string;
    reason: UnavailabilityReason;
    situation: UnavailabilitySituation;
    details: string;
    createdByUid: string;
    createdByName: string;
  }) => Promise<void>;
  onUpdate: (
    id: string,
    payload: {
      legenda: string;
      startDate: string;
      endDate: string;
      reason: UnavailabilityReason;
      situation: UnavailabilitySituation;
      details: string;
    }
  ) => Promise<void>;
  onConfirmSituation: (item: UnavailabilityRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

function formatDateBr(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatPeriodBr(startIso: string, endIso: string): string {
  if (startIso === endIso) return formatDateBr(startIso);
  const s = startIso.split('-');
  const e = endIso.split('-');
  if (s.length !== 3 || e.length !== 3) {
    return `${formatDateBr(startIso)} → ${formatDateBr(endIso)}`;
  }
  const [sy, sm, sd] = s;
  const [ey, em, ed] = e;
  if (sy === ey && sm === em) {
    return `${sd} - ${ed}/${em}/${ey}`;
  }
  if (sy === ey) {
    return `${sd}/${sm} - ${ed}/${em}/${ey}`;
  }
  return `${sd}/${sm}/${sy} → ${ed}/${em}/${ey}`;
}

function countDaysInclusive(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return 1;
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

function parseTimestamp(val: unknown): Date | null {
  if (!val) return null;
  let date: Date | null = null;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    date = (val as { toDate: () => Date }).toDate();
  } else if (typeof (val as { seconds?: number }).seconds === 'number') {
    date = new Date((val as { seconds: number }).seconds * 1000);
  } else if (val instanceof Date) {
    date = val;
  } else if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date || Number.isNaN(date.getTime())) return null;
  return date;
}

function formatDateTimeBr(date: Date | null): string {
  if (!date) return '';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export const UnavailabilitiesView: React.FC<UnavailabilitiesViewProps> = ({
  schedule,
  roster,
  unavailabilities,
  isAdmin,
  userUid,
  userLegenda,
  currentUserLabel,
  onCreate,
  onUpdate,
  onConfirmSituation,
  onDelete,
}) => {
  const activeRoster = useMemo(
    () =>
      roster.filter(
        (m) => m.active && m.sup !== false && m.legenda.trim() !== ''
      ),
    [roster]
  );

  const defaultDate = useMemo(() => {
    if (schedule) {
      return `${schedule.year}-${String(schedule.month).padStart(2, '0')}-01`;
    }
    return new Date().toISOString().slice(0, 10);
  }, [schedule]);

  const normalizedUserLegenda = userLegenda.trim().toUpperCase();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLockedConfirmed, setEditingLockedConfirmed] = useState(false);
  const [legenda, setLegenda] = useState(
    !isAdmin && normalizedUserLegenda ? normalizedUserLegenda : ''
  );
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [reason, setReason] = useState<UnavailabilityReason | ''>('');
  const [situation, setSituation] =
    useState<UnavailabilitySituation>('previsto');
  const [details, setDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [filterMonthOnly, setFilterMonthOnly] = useState(false);
  const [filterMineOnly, setFilterMineOnly] = useState(false);
  const [filterSituation, setFilterSituation] = useState<
    'all' | 'previsto' | 'confirmado'
  >('all');

  const memberNameByLeg = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of roster) {
      map.set(m.legenda.toUpperCase(), `${m.grad} ${m.nomeGuerra}`.trim());
    }
    return map;
  }, [roster]);

  const filteredList = useMemo(() => {
    let list = unavailabilities.filter(isUnavailabilityActive);
    if (filterMonthOnly && schedule) {
      const monthStart = `${schedule.year}-${String(schedule.month).padStart(
        2,
        '0'
      )}-01`;
      const monthEnd = `${schedule.year}-${String(schedule.month).padStart(
        2,
        '0'
      )}-${String(schedule.daysInMonth).padStart(2, '0')}`;
      list = list.filter(
        (u) => u.startDate <= monthEnd && u.endDate >= monthStart
      );
    }
    if (filterMineOnly) {
      list = list.filter(
        (u) =>
          u.createdByUid === userUid ||
          (Boolean(normalizedUserLegenda) &&
            u.legenda.trim().toUpperCase() === normalizedUserLegenda)
      );
    }
    if (filterSituation === 'previsto') {
      list = list.filter((u) => u.situation === 'previsto');
    } else if (filterSituation === 'confirmado') {
      list = list.filter((u) => u.situation !== 'previsto');
    }
    return [...list].sort((a, b) => {
      const cmp = a.startDate.localeCompare(b.startDate);
      if (cmp !== 0) return cmp;
      const cmpEnd = a.endDate.localeCompare(b.endDate);
      if (cmpEnd !== 0) return cmpEnd;
      return a.legenda.localeCompare(b.legenda);
    });
  }, [
    unavailabilities,
    filterMonthOnly,
    filterMineOnly,
    filterSituation,
    schedule,
    userUid,
    normalizedUserLegenda,
  ]);

  const canManageItem = (item: UnavailabilityRecord) =>
    isAdmin ||
    item.createdByUid === userUid ||
    (Boolean(normalizedUserLegenda) &&
      item.legenda.trim().toUpperCase() === normalizedUserLegenda);

  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    if (val && endDate < val) {
      setEndDate(val);
    }
  };

  const handleStartEdit = (item: UnavailabilityRecord) => {
    setFormError(null);
    setFormSuccess(null);
    setEditingId(item.id);
    const currentSit: UnavailabilitySituation =
      item.situation === 'previsto' ? 'previsto' : 'confirmado';
    setEditingLockedConfirmed(currentSit === 'confirmado');
    setLegenda(item.legenda);
    setStartDate(item.startDate);
    setEndDate(item.endDate);
    setReason(item.reason);
    setSituation(currentSit);
    setDetails(item.details || '');
  };

  const resetFormFields = () => {
    setEditingLockedConfirmed(false);
    setLegenda(!isAdmin && normalizedUserLegenda ? normalizedUserLegenda : '');
    setStartDate(defaultDate);
    setEndDate(defaultDate);
    setReason('');
    setSituation('previsto');
    setDetails('');
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setFormError(null);
    resetFormFields();
  };

  const handleConfirm = async (item: UnavailabilityRecord) => {
    setConfirmingId(item.id);
    setListError(null);
    try {
      await onConfirmSituation(item);
      if (editingId === item.id) {
        setSituation('confirmado');
        setEditingLockedConfirmed(true);
      }
    } catch (err: unknown) {
      setListError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar a indisponibilidade.'
      );
    } finally {
      setConfirmingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const targetLegenda = !isAdmin ? normalizedUserLegenda : legenda;

    if (!targetLegenda) {
      setFormError(
        !isAdmin
          ? 'Seu usuário não possui legenda vinculada para informar indisponibilidade.'
          : 'Selecione a legenda do militar.'
      );
      return;
    }
    if (!reason) {
      setFormError('Selecione o motivo da indisponibilidade.');
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setFormError(
        'Informe um período válido (data final igual ou posterior à inicial).'
      );
      return;
    }

    const finalSituation: UnavailabilitySituation = editingLockedConfirmed
      ? 'confirmado'
      : situation;

    setIsSubmitting(true);
    try {
      if (editingId) {
        await onUpdate(editingId, {
          legenda: targetLegenda,
          startDate,
          endDate,
          reason,
          situation: finalSituation,
          details: details.trim(),
        });
        setEditingId(null);
        resetFormFields();
        setFormSuccess('Indisponibilidade atualizada e aplicada na escala.');
      } else {
        await onCreate({
          legenda: targetLegenda,
          startDate,
          endDate,
          reason,
          situation: finalSituation,
          details: details.trim(),
          createdByUid: userUid,
          createdByName: currentUserLabel,
        });
        resetFormFields();
        setFormSuccess(
          'Indisponibilidade informada e aplicada automaticamente na escala.'
        );
      }
      setTimeout(() => setFormSuccess(null), 3500);
    } catch (err: unknown) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar indisponibilidade.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Registration Form */}
      <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarOff className="w-4 h-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">
              {editingId
                ? 'Editar indisponibilidade'
                : 'Informar indisponibilidade'}
            </h2>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={handleCancelEdit}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Cancelar
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Legenda do militar *
            </label>
            <select
              value={!isAdmin ? normalizedUserLegenda : legenda}
              onChange={(e) => setLegenda(e.target.value)}
              disabled={!isAdmin}
              required
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-700"
            >
              <option value="">Selecione...</option>
              {activeRoster.map((m) => (
                <option key={m.id} value={m.legenda}>
                  {m.legenda} — {m.grad} {m.nomeGuerra}
                </option>
              ))}
            </select>
            {!isAdmin && !normalizedUserLegenda && (
              <p className="mt-1 text-[11px] text-amber-700">
                Seu usuário não possui legenda vinculada para informar
                indisponibilidade.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Data de início *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Data final *
              </label>
              <input
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Motivo *
              </label>
              <select
                value={reason}
                onChange={(e) =>
                  setReason(e.target.value as UnavailabilityReason | '')
                }
                required
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none"
              >
                <option value="">Selecione...</option>
                {UNAVAILABILITY_REASONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Situação *
              </label>
              <select
                value={editingLockedConfirmed ? 'confirmado' : situation}
                onChange={(e) =>
                  setSituation(e.target.value as UnavailabilitySituation)
                }
                disabled={editingLockedConfirmed}
                required
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
              >
                {!editingLockedConfirmed && (
                  <option value="previsto">Previsto</option>
                )}
                <option value="confirmado">Confirmado</option>
              </select>
              {editingLockedConfirmed && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Já confirmada — não pode voltar para previsto.
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Detalhes
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Informações complementares (curso, documento, local ou observações)..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-teal-600 focus:outline-none"
            />
          </div>

          {formError && (
            <div className="p-2.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs">
              {formError}
            </div>
          )}
          {formSuccess && (
            <div className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium">
              {formSuccess}
            </div>
          )}

          <div className="flex items-center gap-2.5">
            {editingId && (
              <button
                type="button"
                onClick={handleCancelEdit}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
            )}
            <button
              type="submit"
              disabled={
                isSubmitting ||
                !(isAdmin ? legenda : normalizedUserLegenda) ||
                !reason
              }
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {isSubmitting
                  ? 'Salvando...'
                  : editingId
                  ? 'Salvar alterações'
                  : 'Informar indisponibilidade'}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* Registered Unavailabilities List */}
      <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900 flex items-baseline gap-2">
            <span>Indisponibilidades informadas</span>
            <span className="text-sm font-mono font-medium text-slate-400 tabular-nums">
              {filteredList.length}
            </span>
          </h2>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2">
            {schedule && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 hover:text-slate-900 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={filterMonthOnly}
                  onChange={(e) => setFilterMonthOnly(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Somente mês selecionado</span>
              </label>
            )}

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 hover:text-slate-900 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={filterMineOnly}
                onChange={(e) => setFilterMineOnly(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Somente eu</span>
            </label>

            <select
              value={filterSituation}
              onChange={(e) =>
                setFilterSituation(
                  e.target.value as 'all' | 'previsto' | 'confirmado'
                )
              }
              aria-label="Filtrar por situação"
              className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-700 focus:bg-white focus:border-teal-600 focus:outline-none cursor-pointer"
            >
              <option value="all">Todas</option>
              <option value="previsto">Previstas</option>
              <option value="confirmado">Confirmadas</option>
            </select>
          </div>
        </div>

        {listError && (
          <div className="mx-5 mt-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
            {listError}
          </div>
        )}

        {filteredList.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhuma indisponibilidade informada.
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80">
            {filteredList.map((item, idx) => {
              const memberName = memberNameByLeg.get(
                item.legenda.toUpperCase()
              );
              const daysCount = countDaysInclusive(
                item.startDate,
                item.endDate
              );
              const isEditingThis = editingId === item.id;
              const isForecast = item.situation === 'previsto';
              const manageable = canManageItem(item);
              const isConfirming = confirmingId === item.id;

              const createdDate = parseTimestamp(item.createdAt);
              const updatedDate = parseTimestamp(item.updatedAt);
              const isEdited =
                Boolean(item.updatedByName) ||
                (createdDate !== null &&
                  updatedDate !== null &&
                  updatedDate.getTime() - createdDate.getTime() > 2000);
              const timestampText = formatDateTimeBr(
                isEdited ? updatedDate || createdDate : createdDate
              );
              const actionAuthor = isEdited
                ? item.updatedByName ||
                  (item.createdByUid === userUid ? currentUserLabel : '')
                : item.createdByName ||
                  (item.createdByUid === userUid ? currentUserLabel : '');

              return (
                <div
                  key={item.id}
                  className={`p-4 space-y-2 transition-colors ${
                    isEditingThis
                      ? 'bg-teal-50/70'
                      : idx % 2 === 1
                      ? 'bg-slate-50/85 hover:bg-slate-100/70'
                      : 'bg-white hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-medium text-slate-900 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-slate-900">
                        {memberName || item.legenda}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono text-slate-700 tabular-nums">
                        {formatPeriodBr(item.startDate, item.endDate)}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                        {daysCount}d
                      </span>
                    </div>

                    <span
                      className={`text-xs font-semibold ${
                        isForecast ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {isForecast ? 'Previsto' : 'Confirmado'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 whitespace-pre-wrap">
                    <span className="font-semibold text-slate-800">
                      {item.reason}
                    </span>
                    {item.details ? `. ${item.details}` : ''}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                    <div className="flex flex-wrap items-center gap-4">
                      {manageable && isForecast && (
                        <button
                          type="button"
                          disabled={isConfirming}
                          onClick={() => handleConfirm(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                        >
                          {isConfirming ? (
                            <Loader2
                              className="w-3 h-3 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Check className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>Confirmar</span>
                        </button>
                      )}

                      {manageable && (
                        <button
                          type="button"
                          onClick={() => handleStartEdit(item)}
                          className="inline-flex items-center gap-1 text-xs text-teal-700 hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Editar</span>
                        </button>
                      )}

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (editingId === item.id) handleCancelEdit();
                            await onDelete(item.id);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Excluir</span>
                        </button>
                      )}
                    </div>

                    {timestampText && (
                      <span className="text-[11px] text-slate-400 tabular-nums ml-auto">
                        {isEdited ? 'Editado em' : 'Informado em'}{' '}
                        {timestampText}
                        {actionAuthor ? ` por ${actionAuthor}` : ''}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

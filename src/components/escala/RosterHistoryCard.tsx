import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  History,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  RosterChangePatch,
  RosterFull,
  RosterHistoryEntry,
} from '../../types/escala';
import {
  formatRosterChangeSummary,
  getAvailableLegendasAtDate,
  getTodayIsoDate,
  isRosterMemberActive,
  resolveMemberAtDate,
} from '../../lib/scheduleEngine';

interface RosterHistoryCardProps {
  roster: RosterFull[];
  rosterHistory: RosterHistoryEntry[];
  graduacoesOptions: string[];
  canManageUsers: boolean;
  onCreateHistoryEntry: (payload: {
    memberId: string;
    effectiveDate: string;
    changes: RosterChangePatch;
    note: string;
  }) => Promise<void>;
  onDeleteHistoryEntry: (entry: RosterHistoryEntry) => Promise<void>;
}

function formatDateBr(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getDefaultNextMonthStartIso(): string {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const y = next.getFullYear();
  const m = String(next.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export const RosterHistoryCard: React.FC<RosterHistoryCardProps> = ({
  roster,
  rosterHistory,
  graduacoesOptions,
  canManageUsers,
  onCreateHistoryEntry,
  onDeleteHistoryEntry,
}) => {
  const todayIso = useMemo(() => getTodayIsoDate(), []);

  // New history entry form state
  const [memberId, setMemberId] = useState<string>('');
  const [effectiveDate, setEffectiveDate] = useState<string>(
    getDefaultNextMonthStartIso
  );
  const [gradInput, setGradInput] = useState<string>('');
  const [legendaInput, setLegendaInput] = useState<string>('');
  const [statusPreset, setStatusPreset] = useState<
    | ''
    | 'fixo'
    | 'expediente'
    | 'nao_concorre'
    | 'desativar'
    | 'excluir'
    | 'reativar'
  >('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formMsg, setFormMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Filter state
  const [filterMemberId, setFilterMemberId] = useState<string>('');
  const [onlyScheduled, setOnlyScheduled] = useState<boolean>(false);
  const [showBaselines, setShowBaselines] = useState<boolean>(false);

  const memberById = useMemo(() => {
    const map = new Map<string, RosterFull>();
    for (const m of roster) map.set(m.id, m);
    return map;
  }, [roster]);

  const sortedRoster = useMemo(
    () =>
      [...roster].sort((a, b) => {
        const aEx = a.excluso ? 1 : 0;
        const bEx = b.excluso ? 1 : 0;
        if (aEx !== bEx) return aEx - bEx;
        return a.ant - b.ant;
      }),
    [roster]
  );

  const selectedMember = memberId ? memberById.get(memberId) || null : null;

  const selectedMemberAtDate = useMemo(() => {
    if (!selectedMember || !effectiveDate) return null;
    return resolveMemberAtDate(selectedMember, effectiveDate, rosterHistory);
  }, [selectedMember, effectiveDate, rosterHistory]);

  const { available: availableLegendasOnDate } = useMemo(() => {
    if (!memberId || !effectiveDate) {
      return { available: [] as string[], takenBy: new Map() };
    }
    return getAvailableLegendasAtDate(
      effectiveDate,
      memberId,
      roster,
      rosterHistory
    );
  }, [memberId, effectiveDate, roster, rosterHistory]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageUsers || !selectedMember || !effectiveDate) return;

    const changes: RosterChangePatch = {};
    if (gradInput.trim()) changes.grad = gradInput.trim().slice(0, 20);
    if (legendaInput) changes.legenda = legendaInput.trim().toUpperCase();

    if (statusPreset === 'fixo') {
      changes.active = true;
      changes.excluso = false;
      changes.sup = true;
      changes.fixo = true;
    } else if (statusPreset === 'expediente') {
      changes.active = true;
      changes.excluso = false;
      changes.sup = true;
      changes.fixo = false;
    } else if (statusPreset === 'nao_concorre') {
      changes.sup = false;
      changes.fixo = false;
    } else if (statusPreset === 'desativar') {
      changes.active = false;
    } else if (statusPreset === 'excluir') {
      changes.active = false;
      changes.excluso = true;
    } else if (statusPreset === 'reativar') {
      changes.active = true;
      changes.excluso = false;
    }

    if (Object.keys(changes).length === 0) {
      setFormMsg({
        type: 'error',
        text: 'Informe ao menos uma alteração (graduação, legenda ou situação).',
      });
      return;
    }

    // Validate legenda rule on effectiveDate
    const currentAtDate = selectedMemberAtDate || selectedMember;
    const resultingActive =
      changes.excluso === true
        ? false
        : changes.active !== undefined
        ? changes.active
        : isRosterMemberActive(currentAtDate);
    const resultingSup =
      changes.sup !== undefined ? changes.sup : currentAtDate.sup !== false;
    const resultingLegenda = (
      changes.legenda !== undefined ? changes.legenda : currentAtDate.legenda
    )
      .trim()
      .toUpperCase();

    if (resultingActive && resultingSup && !resultingLegenda) {
      setFormMsg({
        type: 'error',
        text: 'Usuário supervisor ativo precisa de uma legenda disponível nessa data.',
      });
      return;
    }

    if (
      resultingActive &&
      resultingLegenda &&
      !availableLegendasOnDate.includes(resultingLegenda)
    ) {
      setFormMsg({
        type: 'error',
        text: `A legenda "${resultingLegenda}" já está ocupada por outro usuário ativo em ${formatDateBr(
          effectiveDate
        )}.`,
      });
      return;
    }

    setIsSaving(true);
    setFormMsg(null);
    try {
      await onCreateHistoryEntry({
        memberId: selectedMember.id,
        effectiveDate,
        changes,
        note: noteInput.trim(),
      });
      setGradInput('');
      setLegendaInput('');
      setStatusPreset('');
      setNoteInput('');
      setFormMsg({
        type: 'success',
        text:
          effectiveDate <= todayIso
            ? 'Alteração registrada no histórico e aplicada ao cadastro atual.'
            : `Alteração programada para ${formatDateBr(effectiveDate)}.`,
      });
      setTimeout(() => setFormMsg(null), 5000);
    } catch (err) {
      setFormMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível salvar no histórico.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (entry: RosterHistoryEntry) => {
    if (!canManageUsers || entry.isBaseline || entry.effectiveDate <= todayIso) {
      return;
    }
    setDeletingId(entry.id);
    setFormMsg(null);
    try {
      await onDeleteHistoryEntry(entry);
    } catch (err) {
      setFormMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível cancelar a alteração agendada.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const filteredHistory = useMemo(() => {
    return [...rosterHistory]
      .filter((entry) => {
        if (onlyScheduled && (entry.isBaseline || entry.effectiveDate <= todayIso)) {
          return false;
        }
        if (!showBaselines && entry.isBaseline) return false;
        if (filterMemberId && entry.memberId !== filterMemberId) return false;
        return true;
      })
      .sort((a, b) => {
        const dCmp = a.effectiveDate.localeCompare(b.effectiveDate);
        if (dCmp !== 0) return dCmp;
        return a.id.localeCompare(b.id);
      });
  }, [rosterHistory, onlyScheduled, showBaselines, filterMemberId, todayIso]);

  const scheduledCount = useMemo(
    () =>
      rosterHistory.filter((h) => !h.isBaseline && h.effectiveDate > todayIso)
        .length,
    [rosterHistory, todayIso]
  );

  const baselineCount = useMemo(
    () => rosterHistory.filter((h) => h.isBaseline).length,
    [rosterHistory]
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-4 h-4 text-teal-700 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Histórico e Alterações Programadas do Efetivo
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Registre promoções de graduação, trocas de legenda ou mudanças de
                situação com data exata de vigência. As escalas consultam
                automaticamente o estado válido em cada data.
              </p>
            </div>
          </div>
          {rosterHistory.length > 0 && (
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {rosterHistory.length} registro(s) · {baselineCount} base
            </span>
          )}
        </div>

        <div className="p-6 space-y-5">
          {canManageUsers && (
            <form
              onSubmit={handleCreateSubmit}
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs"
            >
              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                <CalendarClock className="w-3.5 h-3.5 text-teal-700" />
                <span>Nova alteração por data de vigência</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Usuário *
                  </label>
                  <select
                    required
                    value={memberId}
                    onChange={(e) => {
                      setMemberId(e.target.value);
                      setLegendaInput('');
                      setFormMsg(null);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">Selecione...</option>
                    {sortedRoster.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.legenda ? `[${m.legenda}] ` : ''}
                        {m.grad} {m.nomeGuerra}
                        {m.excluso ? ' (excluso)' : !m.active ? ' (inativo)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    A partir de (data) *
                  </label>
                  <input
                    type="date"
                    required
                    value={effectiveDate}
                    onChange={(e) => {
                      setEffectiveDate(e.target.value);
                      setLegendaInput('');
                      setFormMsg(null);
                    }}
                    className="w-full px-2.5 py-2 font-mono rounded-lg border border-slate-200 bg-white"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Nova Graduação
                  </label>
                  <select
                    disabled={!memberId || graduacoesOptions.length === 0}
                    value={gradInput}
                    onChange={(e) => setGradInput(e.target.value)}
                    title={
                      graduacoesOptions.length === 0
                        ? 'Cadastre as graduações no card Sistema'
                        : undefined
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    <option value="">
                      {selectedMemberAtDate?.grad
                        ? `Manter (${selectedMemberAtDate.grad})`
                        : graduacoesOptions.length === 0
                        ? 'Nenhuma configurada'
                        : 'Sem alteração'}
                    </option>
                    {graduacoesOptions.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Nova Legenda (disponíveis)
                  </label>
                  <select
                    disabled={!memberId}
                    value={legendaInput}
                    onChange={(e) => setLegendaInput(e.target.value)}
                    className="w-full px-2.5 py-2 font-mono rounded-lg border border-slate-200 bg-white disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    <option value="">
                      {selectedMemberAtDate?.legenda
                        ? `Manter (${selectedMemberAtDate.legenda})`
                        : 'Sem alteração'}
                    </option>
                    {availableLegendasOnDate.map((letter) => (
                      <option key={letter} value={letter}>
                        {letter}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Situação / Papel
                  </label>
                  <select
                    value={statusPreset}
                    onChange={(e) =>
                      setStatusPreset(
                        e.target.value as typeof statusPreset
                      )
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">Sem alteração</option>
                    <option value="fixo">Supervisor Fixo</option>
                    <option value="expediente">Supervisor Expediente</option>
                    <option value="nao_concorre">
                      Não concorre à escala (Sup: Não)
                    </option>
                    <option value="desativar">Desativar temporariamente</option>
                    <option value="excluir">Excluir (arquivar)</option>
                    <option value="reativar">Reativar cadastro</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Observação
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    placeholder="Ex.: Promoção a 1S, assume legenda A"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSaving || !memberId}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>Registrar alteração</span>
                  </button>
                </div>
              </div>

              {formMsg && (
                <div
                  className={`p-2.5 rounded-lg border text-xs ${
                    formMsg.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-800'
                  }`}
                >
                  {formMsg.text}
                </div>
              )}
            </form>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={filterMemberId}
                onChange={(e) => setFilterMemberId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700"
              >
                <option value="">Todos os usuários</option>
                {sortedRoster.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.grad} {m.nomeGuerra}
                    {m.legenda ? ` (${m.legenda})` : ''}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyScheduled}
                  onChange={(e) => setOnlyScheduled(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Somente agendadas ({scheduledCount})</span>
              </label>

              {!onlyScheduled && (
                <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showBaselines}
                    onChange={(e) => setShowBaselines(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>Mostrar carga inicial ({baselineCount})</span>
                </label>
              )}
            </div>
          </div>

          {/* History list */}
          {filteredHistory.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-lg">
              {rosterHistory.length === 0
                ? 'Nenhum registro no histórico temporal ainda.'
                : 'Nenhuma alteração registrada com o filtro atual.'}
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Vigência</th>
                    <th className="px-3 py-2 font-medium">Usuário</th>
                    <th className="px-3 py-2 font-medium">Alterações</th>
                    <th className="px-3 py-2 font-medium">Observação</th>
                    {canManageUsers && (
                      <th className="px-3 py-2 font-medium text-right">Ação</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistory.map((entry) => {
                    const member = memberById.get(entry.memberId);
                    const memberLabel = member
                      ? `${member.grad} ${member.nomeGuerra}`.trim()
                      : entry.memberId;
                    const isFuture = entry.effectiveDate > todayIso;
                    return (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span>{formatDateBr(entry.effectiveDate)}</span>
                            {isFuture && (
                              <span className="font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                                Agendada
                              </span>
                            )}
                            {entry.isBaseline && (
                              <span className="font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                Base
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                          {memberLabel}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          {formatRosterChangeSummary(entry.changes)}
                        </td>
                        <td className="px-3 py-2.5 text-slate-500">
                          {entry.note || '—'}
                        </td>
                        {canManageUsers && (
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {isFuture && !entry.isBaseline ? (
                              <button
                                type="button"
                                disabled={deletingId === entry.id}
                                onClick={() => void handleDelete(entry)}
                                title="Cancelar alteração agendada"
                                className="inline-flex items-center gap-1 px-2 py-1 text-red-600 hover:bg-red-50 rounded cursor-pointer disabled:opacity-50"
                              >
                                {deletingId === entry.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {entry.isBaseline ? 'Base' : 'Executada'}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
  );
};

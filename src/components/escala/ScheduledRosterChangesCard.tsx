import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  RosterChangePatch,
  RosterChangeRecord,
  RosterFull,
} from '../../types/escala';
import {
  findDuplicateActiveLegendas,
  formatMonthKey,
  formatRosterChangeSummary,
  MONTH_NAMES_PT,
  projectRosterForMonth,
} from '../../lib/scheduleEngine';

interface ScheduledRosterChangesCardProps {
  roster: RosterFull[];
  rosterChanges: RosterChangeRecord[];
  canManageUsers: boolean;
  onCreateChange: (payload: {
    effectiveMonth: string;
    memberId: string;
    memberLabel: string;
    changes: RosterChangePatch;
    note: string;
  }) => Promise<void>;
  onUpdateChange: (
    id: string,
    payload: {
      effectiveMonth: string;
      memberId: string;
      memberLabel: string;
      changes: RosterChangePatch;
      note: string;
    }
  ) => Promise<void>;
  onDeleteChange: (id: string) => Promise<void>;
  onApplyChanges: (changes: RosterChangeRecord[]) => Promise<void>;
}

type SituationMode = 'keep' | 'active' | 'inactive' | 'excluso';
type RoleMode = 'keep' | 'fixo' | 'expediente' | 'nao_sup';

function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const mIdx = Number(mStr) - 1;
  if (!yStr || mIdx < 0 || mIdx > 11) return monthKey;
  return `${MONTH_NAMES_PT[mIdx]}/${yStr}`;
}

export const ScheduledRosterChangesCard: React.FC<
  ScheduledRosterChangesCardProps
> = ({
  roster,
  rosterChanges,
  canManageUsers,
  onCreateChange,
  onUpdateChange,
  onDeleteChange,
  onApplyChanges,
}) => {
  const now = new Date();
  const currentMonthKey = formatMonthKey(now.getFullYear(), now.getMonth() + 1);
  const nextMonthDt = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formMonth, setFormMonth] = useState<number>(nextMonthDt.getMonth() + 1);
  const [formYear, setFormYear] = useState<number>(nextMonthDt.getFullYear());
  const [formMemberId, setFormMemberId] = useState<string>('');
  const [situationMode, setSituationMode] = useState<SituationMode>('keep');
  const [roleMode, setRoleMode] = useState<RoleMode>('keep');
  const [newLegenda, setNewLegenda] = useState<string>('');
  const [newGrad, setNewGrad] = useState<string>('');
  const [newAnt, setNewAnt] = useState<string>('');
  const [newCrtec, setNewCrtec] = useState<string>('');
  const [formNote, setFormNote] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showAppliedHistory, setShowAppliedHistory] = useState(false);

  const pendingChanges = useMemo(
    () =>
      rosterChanges
        .filter((c) => !c.applied)
        .sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth)),
    [rosterChanges]
  );

  const duePendingChanges = useMemo(
    () => pendingChanges.filter((c) => c.effectiveMonth <= currentMonthKey),
    [pendingChanges, currentMonthKey]
  );

  const appliedChanges = useMemo(
    () =>
      rosterChanges
        .filter((c) => c.applied)
        .sort((a, b) => b.effectiveMonth.localeCompare(a.effectiveMonth)),
    [rosterChanges]
  );

  const memberById = useMemo(() => {
    const map = new Map<string, RosterFull>();
    for (const m of roster) map.set(m.id, m);
    return map;
  }, [roster]);

  const selectableMembers = useMemo(
    () =>
      [...roster].sort((a, b) => {
        if (Boolean(a.excluso) !== Boolean(b.excluso)) {
          return a.excluso ? 1 : -1;
        }
        return a.ant - b.ant;
      }),
    [roster]
  );

  const buildPatchFromForm = (): RosterChangePatch => {
    const patch: RosterChangePatch = {};
    if (situationMode === 'active') {
      patch.active = true;
      patch.excluso = false;
    } else if (situationMode === 'inactive') {
      patch.active = false;
      patch.excluso = false;
    } else if (situationMode === 'excluso') {
      patch.excluso = true;
      patch.active = false;
    }

    if (roleMode === 'fixo') {
      patch.sup = true;
      patch.fixo = true;
    } else if (roleMode === 'expediente') {
      patch.sup = true;
      patch.fixo = false;
    } else if (roleMode === 'nao_sup') {
      patch.sup = false;
      patch.fixo = false;
    }

    const legClean = newLegenda
      .replace(/[^a-zA-Z]/g, '')
      .toUpperCase()
      .slice(0, 1);
    if (legClean) patch.legenda = legClean;
    if (newGrad.trim()) patch.grad = newGrad.trim().slice(0, 20);
    if (newAnt.trim() !== '') {
      const parsedAnt = Number(newAnt);
      if (Number.isFinite(parsedAnt) && parsedAnt >= 0 && parsedAnt <= 999) {
        patch.ant = Math.round(parsedAnt);
      }
    }
    if (newCrtec.trim()) patch.crtecCode = newCrtec.trim().toUpperCase().slice(0, 10);
    return patch;
  };

  const formEffectiveMonth = formatMonthKey(formYear, formMonth);

  // Live collision detection on the target effectiveMonth
  const duplicateLegendasInMonth = useMemo(() => {
    if (!isModalOpen || !formMemberId) return [];
    const proposedPatch = buildPatchFromForm();
    if (Object.keys(proposedPatch).length === 0) return [];
    const targetMember = memberById.get(formMemberId);
    const simulatedList: RosterChangeRecord[] = [
      ...pendingChanges.filter((c) => c.id !== editingId),
      {
        id: editingId || '__draft__',
        effectiveMonth: formEffectiveMonth,
        memberId: formMemberId,
        memberLabel: targetMember
          ? `${targetMember.grad} ${targetMember.nomeGuerra}`.trim()
          : formMemberId,
        changes: proposedPatch,
        note: formNote,
        applied: false,
        createdByUid: '',
      },
    ];
    const { roster: projected } = projectRosterForMonth(
      formEffectiveMonth,
      roster,
      simulatedList
    );
    return findDuplicateActiveLegendas(projected);
  }, [
    isModalOpen,
    formMemberId,
    formEffectiveMonth,
    situationMode,
    roleMode,
    newLegenda,
    newGrad,
    newAnt,
    newCrtec,
    formNote,
    pendingChanges,
    editingId,
    roster,
    memberById,
  ]);

  const openNewModal = () => {
    setEditingId(null);
    setFormMonth(nextMonthDt.getMonth() + 1);
    setFormYear(nextMonthDt.getFullYear());
    setFormMemberId(selectableMembers[0]?.id || '');
    setSituationMode('keep');
    setRoleMode('keep');
    setNewLegenda('');
    setNewGrad('');
    setNewAnt('');
    setNewCrtec('');
    setFormNote('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (item: RosterChangeRecord) => {
    const [yStr, mStr] = item.effectiveMonth.split('-');
    setEditingId(item.id);
    setFormYear(Number(yStr) || nextMonthDt.getFullYear());
    setFormMonth(Number(mStr) || nextMonthDt.getMonth() + 1);
    setFormMemberId(item.memberId);

    if (item.changes.excluso === true) setSituationMode('excluso');
    else if (item.changes.active === true) setSituationMode('active');
    else if (item.changes.active === false) setSituationMode('inactive');
    else setSituationMode('keep');

    if (item.changes.sup === false) setRoleMode('nao_sup');
    else if (item.changes.fixo === true) setRoleMode('fixo');
    else if (item.changes.fixo === false) setRoleMode('expediente');
    else setRoleMode('keep');

    setNewLegenda(item.changes.legenda || '');
    setNewGrad(item.changes.grad || '');
    setNewAnt(item.changes.ant !== undefined ? String(item.changes.ant) : '');
    setNewCrtec(item.changes.crtecCode || '');
    setFormNote(item.note || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!formMemberId) {
      setFormError('Selecione um militar.');
      return;
    }
    const patch = buildPatchFromForm();
    if (Object.keys(patch).length === 0) {
      setFormError(
        'Escolha pelo menos uma alteração (situação, enquadramento, legenda, graduação, antiguidade ou CRTEC).'
      );
      return;
    }

    const member = memberById.get(formMemberId);
    const memberLabel = member
      ? `${member.grad} ${member.nomeGuerra}`.trim() || member.legenda
      : formMemberId;

    setIsSaving(true);
    try {
      const payload = {
        effectiveMonth: formEffectiveMonth,
        memberId: formMemberId,
        memberLabel,
        changes: patch,
        note: formNote.trim(),
      };
      if (editingId) {
        await onUpdateChange(editingId, payload);
        setActionMsg({
          type: 'success',
          text: `Movimentação de ${memberLabel} atualizada para ${formatMonthLabel(
            formEffectiveMonth
          )}.`,
        });
      } else {
        await onCreateChange(payload);
        setActionMsg({
          type: 'success',
          text: `Movimentação de ${memberLabel} programada para ${formatMonthLabel(
            formEffectiveMonth
          )}.`,
        });
      }
      setIsModalOpen(false);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setFormError(raw || 'Não foi possível salvar a movimentação programada.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleApplyBatch = async (
    items: RosterChangeRecord[],
    keyLabel: string
  ) => {
    if (items.length === 0) return;
    setApplyingKey(keyLabel);
    setActionMsg(null);
    try {
      await onApplyChanges(items);
      setActionMsg({
        type: 'success',
        text: `${items.length} ${
          items.length === 1
            ? 'movimentação efetivada'
            : 'movimentações efetivadas'
        } no cadastro atual.`,
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setActionMsg({
        type: 'error',
        text: raw || 'Falha ao efetivar movimentações.',
      });
    } finally {
      setApplyingKey(null);
    }
  };

  const handleDelete = async (id: string) => {
    setActionMsg(null);
    try {
      await onDeleteChange(id);
      setConfirmDeleteId(null);
      setActionMsg({
        type: 'success',
        text: 'Movimentação programada removida.',
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setActionMsg({
        type: 'error',
        text: raw || 'Falha ao remover movimentação.',
      });
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <CalendarClock className="w-4 h-4 text-teal-700 mt-1 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Movimentações Programadas
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Agende saídas, entradas, troca de Fixo/Expediente, legenda ou
              graduação para um mês futuro sem alterar escalas anteriores.
            </p>
          </div>
        </div>
        {canManageUsers && (
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Programar alteração</span>
          </button>
        )}
      </div>

      <div className="p-6 space-y-4 text-xs">
        {actionMsg && (
          <div
            className={`p-3 rounded-lg border font-medium ${
              actionMsg.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {actionMsg.text}
          </div>
        )}

        {/* Due movements alert */}
        {canManageUsers && duePendingChanges.length > 0 && (
          <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  {duePendingChanges.length}{' '}
                  {duePendingChanges.length === 1
                    ? 'movimentação já está na vigência'
                    : 'movimentações já estão na vigência'}{' '}
                  (até {formatMonthLabel(currentMonthKey)})
                </div>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  Efetive para aplicar as alterações no cadastro atual e nas
                  permissões de acesso. Escalas com foto congelada não são
                  alteradas.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={applyingKey !== null}
              onClick={() => handleApplyBatch(duePendingChanges, 'all_due')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {applyingKey === 'all_due' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Efetivando...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Efetivar agora ({duePendingChanges.length})</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Pending list */}
        {pendingChanges.length === 0 ? (
          <p className="text-slate-500">
            Nenhuma movimentação futura programada no momento.
          </p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-3">Vigência</th>
                  <th className="py-2.5 px-3">Militar</th>
                  <th className="py-2.5 px-3">Alteração</th>
                  <th className="py-2.5 px-3">Observação</th>
                  {canManageUsers && (
                    <th className="py-2.5 px-3 text-right">Ações</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingChanges.map((item) => {
                  const currentMember = memberById.get(item.memberId);
                  const displayName = currentMember
                    ? `${currentMember.grad} ${currentMember.nomeGuerra}`.trim()
                    : item.memberLabel;
                  const isDue = item.effectiveMonth <= currentMonthKey;

                  return (
                    <tr
                      key={item.id}
                      className={isDue ? 'bg-amber-50/40' : 'hover:bg-slate-50'}
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono font-semibold text-slate-800">
                        {formatMonthLabel(item.effectiveMonth)}
                        {isDue && (
                          <span className="ml-1.5 font-sans text-[10px] font-bold text-amber-800">
                            (Vigente)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {displayName}
                        </span>
                        {currentMember?.legenda && (
                          <span className="ml-1.5 font-mono text-[11px] font-bold text-teal-800">
                            ({currentMember.legenda})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 font-medium">
                        {formatRosterChangeSummary(item.changes)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        {item.note || '—'}
                      </td>
                      {canManageUsers && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {confirmDeleteId === item.id ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDelete(item.id)}
                                className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded hover:bg-red-700 cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={applyingKey !== null}
                                onClick={() =>
                                  void handleApplyBatch([item], item.id)
                                }
                                title="Aplicar agora no cadastro atual"
                                className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer disabled:opacity-50"
                              >
                                {applyingKey === item.id
                                  ? 'Aplicando...'
                                  : 'Efetivar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                title="Editar movimentação"
                                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                title="Cancelar movimentação"
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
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

        {/* Applied history toggle */}
        {appliedChanges.length > 0 && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowAppliedHistory((v) => !v)}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {showAppliedHistory
                ? `Ocultar efetivadas (${appliedChanges.length})`
                : `Ver histórico de efetivadas (${appliedChanges.length})`}
            </button>

            {showAppliedHistory && (
              <div className="mt-2 divide-y divide-slate-100 border border-slate-200 rounded-lg bg-slate-50/50">
                {appliedChanges.map((item) => (
                  <div
                    key={item.id}
                    className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="font-mono font-semibold text-slate-700">
                        {formatMonthLabel(item.effectiveMonth)}
                      </span>
                      <span className="font-semibold text-slate-800">
                        {item.memberLabel}
                      </span>
                      <span>— {formatRosterChangeSummary(item.changes)}</span>
                      {item.note && (
                        <span className="text-slate-400">({item.note})</span>
                      )}
                    </div>
                    {item.appliedBy && (
                      <span className="text-slate-400">
                        Efetivada por {item.appliedBy}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Scheduled Movement Modal */}
      {isModalOpen && canManageUsers && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold text-slate-900">
              {editingId
                ? 'Editar movimentação programada'
                : 'Programar movimentação de efetivo'}
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  A partir do mês
                </label>
                <select
                  value={formMonth}
                  onChange={(e) => setFormMonth(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                >
                  {MONTH_NAMES_PT.map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Ano
                </label>
                <input
                  type="number"
                  min={2024}
                  max={2050}
                  value={formYear}
                  onChange={(e) =>
                    setFormYear(Number(e.target.value) || now.getFullYear())
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Militar
              </label>
              <select
                value={formMemberId}
                onChange={(e) => setFormMemberId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
              >
                {selectableMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.legenda ? `${m.legenda} — ` : ''}
                    {`${m.grad} ${m.nomeGuerra}`.trim()}
                    {m.excluso
                      ? ' [Excluso]'
                      : !m.active
                      ? ' [Inativo]'
                      : m.sup === false
                      ? ' [Sem escala]'
                      : m.fixo === false
                      ? ' [Expediente]'
                      : ' [Fixo]'}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Situação no sistema
                </label>
                <select
                  value={situationMode}
                  onChange={(e) =>
                    setSituationMode(e.target.value as SituationMode)
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="keep">Manter atual</option>
                  <option value="active">Ativar</option>
                  <option value="inactive">Desativar (inativo)</option>
                  <option value="excluso">Excluir (arquivar cadastro)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Enquadramento na escala
                </label>
                <select
                  value={roleMode}
                  onChange={(e) => setRoleMode(e.target.value as RoleMode)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="keep">Manter atual</option>
                  <option value="fixo">Supervisor Fixo</option>
                  <option value="expediente">Supervisor Expediente</option>
                  <option value="nao_sup">Não concorre (Sup: Não)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Nova legenda
                </label>
                <input
                  type="text"
                  maxLength={1}
                  value={newLegenda}
                  onChange={(e) =>
                    setNewLegenda(
                      e.target.value
                        .replace(/[^a-zA-Z]/g, '')
                        .toUpperCase()
                        .slice(0, 1)
                    )
                  }
                  placeholder="Manter"
                  className="w-full px-2.5 py-2 font-mono font-bold text-center rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Nova grad.
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={newGrad}
                  onChange={(e) => setNewGrad(e.target.value)}
                  placeholder="Manter"
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Nova ant.
                </label>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={newAnt}
                  onChange={(e) => setNewAnt(e.target.value)}
                  placeholder="Manter"
                  className="w-full px-2.5 py-2 font-mono text-center rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Novo CRTEC
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={newCrtec}
                  onChange={(e) => setNewCrtec(e.target.value.toUpperCase())}
                  placeholder="Manter"
                  className="w-full px-2.5 py-2 font-mono text-center rounded-lg border border-slate-200"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Observação (opcional)
              </label>
              <input
                type="text"
                maxLength={300}
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                placeholder="Ex.: Transferência, promoção, assume vaga fixa..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>

            {duplicateLegendasInMonth.length > 0 && (
              <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 flex items-start gap-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <strong>Atenção — conflito de legenda em {formatMonthLabel(formEffectiveMonth)}:</strong>{' '}
                  {duplicateLegendasInMonth
                    .map(
                      (dup) =>
                        `a letra ${dup.legenda} ficaria duplicada entre ${dup.members
                          .map((m) => `${m.grad} ${m.nomeGuerra}`.trim())
                          .join(' e ')}`
                    )
                    .join('; ')}
                  . Programe também a saída ou troca da outra pessoa para o mesmo mês.
                </div>
              </div>
            )}

            {formError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 break-words">
                {formError}
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
              >
                {isSaving
                  ? 'Salvando...'
                  : editingId
                  ? 'Salvar alteração'
                  : 'Programar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};

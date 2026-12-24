import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Save,
  Plus,
  Trash2,
  GripVertical,
  Check,
  Loader2,
  Wrench,
} from 'lucide-react';
import {
  formatEfetivoLabel,
  normalizeEfetivo,
  normalizeGraduacoesInput,
  parseGraduacoesList,
  type EfetivoType,
  type GlobalSettings,
  type RosterChangePatch,
  type RosterFull,
  type RosterHistoryEntry,
  type Service24hConfig,
} from '../../types/escala';
import { isBootstrapAdminEmail } from '../../lib/auth';
import { Service24hView } from './Service24hView';
import { ExpedienteWorkloadCard } from './ExpedienteWorkloadCard';
import { DatabaseBackupCard } from './DatabaseBackupCard';
import { RosterHistoryCard } from './RosterHistoryCard';
import {
  calcNightShiftDurationMinutes,
  formatDurationShortPt,
} from './PrintAdicionalNoturnoSheet';
import type {
  DatabaseRestoreResult,
  RestorableCollectionName,
} from '../../lib/firestoreService';

interface UnlinkedDbAccount {
  source: 'team_members' | 'admins';
  email: string;
  legenda: string;
  role: 'admin' | 'supervisor';
  admin: boolean;
  active: boolean;
}

interface SettingsAndRosterViewProps {
  settings: GlobalSettings;
  roster: RosterFull[];
  rosterHistory: RosterHistoryEntry[];
  service24hConfig: Service24hConfig;
  unlinkedDbAccounts?: UnlinkedDbAccount[];
  isAdmin: boolean;
  canManageUsers: boolean;
  isMasterUser: boolean;
  isConsoleEnv?: boolean;
  maintenanceMode?: boolean;
  onToggleMaintenanceMode?: (enabled: boolean) => Promise<void>;
  userEmail?: string;
  onSaveSettings: (updated: GlobalSettings) => Promise<void>;
  onSaveService24h: (updated: Service24hConfig) => Promise<void>;
  onSaveMember: (member: RosterFull) => Promise<void>;
  onArchiveMember: (member: RosterFull) => Promise<void>;
  onDeleteMember: (memberId: string, email?: string) => Promise<void>;
  onReorderRoster: (ordered: RosterFull[]) => Promise<void>;
  onCreateHistoryEntry: (payload: {
    memberId: string;
    effectiveDate: string;
    changes: RosterChangePatch;
    note: string;
  }) => Promise<void>;
  onDeleteHistoryEntry: (entry: RosterHistoryEntry) => Promise<void>;
  onBackupExported?: (info: {
    totalDocs: number;
    filename: string;
  }) => Promise<void>;
  onBackupRestored?: (info: {
    result: DatabaseRestoreResult;
    collections: RestorableCollectionName[];
  }) => Promise<void>;
}

function formatSaveError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error) {
      return `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
    }
  } catch {
    // not JSON
  }
  return raw || 'Erro ao salvar dados no Firestore.';
}

export const SettingsAndRosterView: React.FC<SettingsAndRosterViewProps> = ({
  settings,
  roster,
  rosterHistory,
  service24hConfig,
  unlinkedDbAccounts = [],
  isAdmin,
  canManageUsers,
  isMasterUser,
  isConsoleEnv = false,
  maintenanceMode = false,
  onToggleMaintenanceMode,
  userEmail = '',
  onSaveSettings,
  onSaveService24h,
  onSaveMember,
  onArchiveMember,
  onDeleteMember: _onDeleteMember,
  onReorderRoster,
  onCreateHistoryEntry,
  onDeleteHistoryEntry,
  onBackupExported,
  onBackupRestored,
}) => {
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);
  const [maintenanceError, setMaintenanceError] = useState<string | null>(null);
  const [draftSettings, setDraftSettings] = useState<GlobalSettings>(settings);
  const [savingSection, setSavingSection] = useState<
    'unidade' | 'sistema' | 'agenda' | 'crtec' | null
  >(null);
  const [savedSectionMsg, setSavedSectionMsg] = useState<{
    section: 'unidade' | 'sistema' | 'agenda' | 'crtec';
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [orderedRoster, setOrderedRoster] = useState<RosterFull[]>(roster);
  const [showExcluded, setShowExcluded] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<{
    rowId: string;
    text: string;
  } | null>(null);
  const inlineNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const [rosterMsg, setRosterMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [editingMember, setEditingMember] = useState<RosterFull | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [isSavingMember, setIsSavingMember] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeletingMember, setIsDeletingMember] = useState(false);

  useEffect(() => {
    setDraftSettings(settings);
  }, [settings]);

  useEffect(() => {
    setOrderedRoster(roster);
  }, [roster]);

  useEffect(() => {
    return () => {
      if (inlineNoticeTimerRef.current) {
        clearTimeout(inlineNoticeTimerRef.current);
      }
    };
  }, []);

  const excludedCount = useMemo(
    () => orderedRoster.filter((m) => Boolean(m.excluso)).length,
    [orderedRoster]
  );

  const visibleRoster = useMemo(
    () =>
      showExcluded
        ? orderedRoster
        : orderedRoster.filter((m) => !Boolean(m.excluso)),
    [orderedRoster, showExcluded]
  );

  const supervisorByLegenda = useMemo(() => {
    const map = new Map<string, RosterFull>();
    for (const m of orderedRoster) {
      if (m.excluso) continue;
      const key = m.legenda.trim().toUpperCase();
      if (key) map.set(key, m);
    }
    return map;
  }, [orderedRoster]);

  const fixedSupervisorsCount = useMemo(
    () =>
      orderedRoster.filter(
        (m) =>
          !m.excluso &&
          m.active &&
          m.sup !== false &&
          m.fixo !== false &&
          m.legenda.trim() !== ''
      ).length,
    [orderedRoster]
  );

  const maxAllowedMinRest = Math.max(1, fixedSupervisorsCount - 1);
  const clampMinRest = (val: number) =>
    Math.min(maxAllowedMinRest, Math.max(1, Math.round(val || 1)));

  const [draftMaxSvc, setDraftMaxSvc] = useState<number>(
    service24hConfig.maxSvc ?? 7
  );
  const [draftMinRestShifts, setDraftMinRestShifts] = useState<number>(() =>
    Math.min(
      Math.max(1, fixedSupervisorsCount - 1),
      Math.max(1, Math.round(service24hConfig.minRestShifts ?? 2))
    )
  );

  useEffect(() => {
    setDraftMaxSvc(service24hConfig.maxSvc ?? 7);
    setDraftMinRestShifts(
      Math.min(
        maxAllowedMinRest,
        Math.max(1, Math.round(service24hConfig.minRestShifts ?? 2))
      )
    );
  }, [
    service24hConfig.maxSvc,
    service24hConfig.minRestShifts,
    maxAllowedMinRest,
  ]);

  const graduacoesOptions = useMemo(
    () => parseGraduacoesList(settings.graduacoes),
    [settings.graduacoes]
  );

  const draftGraduacoesPreview = useMemo(
    () => parseGraduacoesList(draftSettings.graduacoes),
    [draftSettings.graduacoes]
  );

  const handleSaveSettingsSection = async (
    section: 'unidade' | 'agenda' | 'crtec',
    e: React.FormEvent
  ) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSection(section);
    setSavedSectionMsg(null);
    const messages: Record<'unidade' | 'agenda' | 'crtec', string> = {
      unidade: 'Parâmetros da unidade atualizados na nuvem.',
      agenda: 'Configurações do Google Agenda atualizadas na nuvem.',
      crtec: 'Mapeamento CRTEC atualizado na nuvem.',
    };
    try {
      await onSaveSettings(draftSettings);
      setSavedSectionMsg({ section, type: 'success', text: messages[section] });
      setTimeout(() => {
        setSavedSectionMsg((prev) =>
          prev?.section === section && prev.type === 'success' ? null : prev
        );
      }, 3000);
    } catch (err: unknown) {
      setSavedSectionMsg({
        section,
        type: 'error',
        text: formatSaveError(err),
      });
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveSistema = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    const normalizedGraduacoes = normalizeGraduacoesInput(
      draftSettings.graduacoes || ''
    ).slice(0, 300);
    const nextTurnoInicio =
      (draftSettings.turnoInicio || '06:30').trim().slice(0, 10) || '06:30';
    const nextTurnoDuracaoHrs = Math.min(
      48,
      Math.max(1, Number(draftSettings.turnoDuracaoHrs) || 24)
    );
    const nextAdicNoturnoInicio =
      (draftSettings.adicNoturnoInicio || '22:00').trim().slice(0, 10) ||
      '22:00';
    const nextAdicNoturnoFim =
      (draftSettings.adicNoturnoFim || '05:00').trim().slice(0, 10) || '05:00';
    const nextChInst = Math.min(
      24,
      Math.max(0, Number(draftSettings.chInst) || 0)
    );
    const nextEfetivoTiop = Math.min(
      100,
      Math.max(1, Math.round(Number(draftSettings.efetivoTiop) || 12))
    );
    const nextCalLocal = (draftSettings.calLocal || '').trim().slice(0, 200);
    const nextCalDescricao = (draftSettings.calDescricao || '')
      .trim()
      .slice(0, 200);
    const nextMaxSvc = Math.min(
      31,
      Math.max(1, Math.round(Number(draftMaxSvc) || 7))
    );
    const nextMinRest = clampMinRest(draftMinRestShifts);

    const nextSettings: GlobalSettings = {
      ...draftSettings,
      graduacoes: normalizedGraduacoes,
      turnoInicio: nextTurnoInicio,
      turnoDuracaoHrs: nextTurnoDuracaoHrs,
      chTurno: nextTurnoDuracaoHrs,
      adicNoturnoInicio: nextAdicNoturnoInicio,
      adicNoturnoFim: nextAdicNoturnoFim,
      chInst: nextChInst,
      efetivoTiop: nextEfetivoTiop,
      calLocal: nextCalLocal,
      calDescricao: nextCalDescricao,
    };

    setDraftSettings(nextSettings);
    setDraftMaxSvc(nextMaxSvc);
    setDraftMinRestShifts(nextMinRest);

    const settingsChanged =
      (settings.graduacoes || '') !== normalizedGraduacoes ||
      settings.turnoInicio !== nextTurnoInicio ||
      settings.turnoDuracaoHrs !== nextTurnoDuracaoHrs ||
      settings.chTurno !== nextTurnoDuracaoHrs ||
      (settings.adicNoturnoInicio || '22:00') !== nextAdicNoturnoInicio ||
      (settings.adicNoturnoFim || '05:00') !== nextAdicNoturnoFim ||
      settings.chInst !== nextChInst ||
      settings.efetivoTiop !== nextEfetivoTiop ||
      settings.calLocal !== nextCalLocal ||
      settings.calDescricao !== nextCalDescricao;

    const service24hChanged =
      (service24hConfig.maxSvc ?? 7) !== nextMaxSvc ||
      (service24hConfig.minRestShifts ?? 2) !== nextMinRest;

    setSavingSection('sistema');
    setSavedSectionMsg(null);
    try {
      if (settingsChanged || !service24hChanged) {
        await onSaveSettings(nextSettings);
      }
      if (service24hChanged) {
        await onSaveService24h({
          ...service24hConfig,
          maxSvc: nextMaxSvc,
          minRestShifts: nextMinRest,
        });
      }
      setSavedSectionMsg({
        section: 'sistema',
        type: 'success',
        text: 'Parâmetros do sistema atualizados na nuvem.',
      });
      setTimeout(() => {
        setSavedSectionMsg((prev) =>
          prev?.section === 'sistema' && prev.type === 'success' ? null : prev
        );
      }, 3000);
    } catch (err: unknown) {
      setSavedSectionMsg({
        section: 'sistema',
        type: 'error',
        text: formatSaveError(err),
      });
    } finally {
      setSavingSection(null);
    }
  };

  const handleAddNewMember = () => {
    if (!canManageUsers) return;
    setConfirmDelete(false);
    setMemberError(null);
    const nextAnt =
      orderedRoster.length > 0
        ? Math.max(...orderedRoster.map((m) => m.ant)) + 1
        : 1;
    setEditingMember({
      id: `mem-${Date.now()}`,
      legenda: '',
      nomeGuerra: '',
      grad: '',
      esp: '',
      ant: nextAnt,
      crtecCode: '',
      active: true,
      role: 'supervisor',
      sup: true,
      fixo: true,
      admin: false,
      efetivo: '',
      saram: '',
      contato: '',
      email: '',
    });
  };

  const usedLegendasByOthers = useMemo(() => {
    const used = new Set<string>();
    if (!editingMember) return used;
    for (const m of orderedRoster) {
      if (m.id === editingMember.id) continue;
      if (m.excluso || !m.active) continue;
      const leg = m.legenda.trim().toUpperCase();
      if (leg) used.add(leg);
    }
    return used;
  }, [orderedRoster, editingMember]);

  const availableLegendaLetters = useMemo(() => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    return alphabet.filter((letter) => !usedLegendasByOthers.has(letter));
  }, [usedLegendasByOthers]);

  const handleSaveMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !canManageUsers ||
      !editingMember ||
      !editingMember.nomeGuerra.trim()
    ) {
      return;
    }
    const normalizedLegenda = editingMember.legenda.trim().toUpperCase();
    const normalizedEfetivo = normalizeEfetivo(editingMember.efetivo);
    const isSupervisor = editingMember.sup !== false;
    const willBeActive = !editingMember.excluso && editingMember.active;

    if (isSupervisor && !normalizedLegenda) {
      setMemberError('Usuário supervisor precisa ter uma legenda selecionada.');
      return;
    }
    if (isSupervisor && !normalizedEfetivo) {
      setMemberError(
        'Usuário supervisor precisa ter o efetivo definido (IOP ou TEL).'
      );
      return;
    }
    if (
      willBeActive &&
      normalizedLegenda &&
      usedLegendasByOthers.has(normalizedLegenda)
    ) {
      setMemberError(
        `A legenda "${normalizedLegenda}" já está em uso por outro usuário ativo. Selecione uma letra disponível.`
      );
      return;
    }

    setIsSavingMember(true);
    setMemberError(null);
    setRosterMsg(null);
    try {
      await onSaveMember({
        ...editingMember,
        legenda: normalizedLegenda,
        efetivo: normalizedEfetivo,
      });
      setEditingMember(null);
      setConfirmDelete(false);
      setRosterMsg({
        type: 'success',
        text: 'Usuário salvo na base de dados.',
      });
      setTimeout(() => setRosterMsg(null), 4000);
    } catch (err) {
      setMemberError(formatSaveError(err));
    } finally {
      setIsSavingMember(false);
    }
  };

  const handleDeleteFromModal = async () => {
    if (!canManageUsers || !editingMember) return;
    setIsDeletingMember(true);
    setMemberError(null);
    setRosterMsg(null);
    try {
      await onArchiveMember(editingMember);
      setEditingMember(null);
      setConfirmDelete(false);
      setRosterMsg({
        type: 'success',
        text: 'Usuário marcado como excluso (acesso revogado e histórico preservado).',
      });
      setTimeout(() => setRosterMsg(null), 5000);
    } catch (err) {
      setMemberError(formatSaveError(err));
    } finally {
      setIsDeletingMember(false);
    }
  };

  const handleReactivateFromModal = async () => {
    if (!canManageUsers || !editingMember) return;
    const normalizedLegenda = editingMember.legenda.trim().toUpperCase();
    const normalizedEfetivo = normalizeEfetivo(editingMember.efetivo);
    const isSupervisor = editingMember.sup !== false;

    if (isSupervisor && !normalizedLegenda) {
      setMemberError(
        'Usuário supervisor precisa ter uma legenda selecionada antes de reativar.'
      );
      return;
    }
    if (isSupervisor && !normalizedEfetivo) {
      setMemberError(
        'Usuário supervisor precisa ter o efetivo definido (IOP ou TEL) antes de reativar.'
      );
      return;
    }
    if (normalizedLegenda && usedLegendasByOthers.has(normalizedLegenda)) {
      setMemberError(
        `A legenda "${normalizedLegenda}" já está em uso por outro usuário ativo. Escolha outra letra disponível antes de reativar.`
      );
      return;
    }

    setIsSavingMember(true);
    setMemberError(null);
    setRosterMsg(null);
    try {
      await onSaveMember({
        ...editingMember,
        legenda: normalizedLegenda,
        efetivo: normalizedEfetivo,
        excluso: false,
        active: true,
      });
      setEditingMember(null);
      setConfirmDelete(false);
      setRosterMsg({
        type: 'success',
        text: 'Usuário reativado na base de dados.',
      });
      setTimeout(() => setRosterMsg(null), 5000);
    } catch (err) {
      setMemberError(formatSaveError(err));
    } finally {
      setIsSavingMember(false);
    }
  };

  const handleInlineFieldUpdate = async (
    member: RosterFull,
    patch: Partial<Pick<RosterFull, 'role' | 'sup' | 'fixo' | 'admin' | 'efetivo'>>
  ) => {
    if (!canManageUsers) return;
    if (patch.sup === true && (!member.legenda.trim() || !member.efetivo)) {
      setConfirmDelete(false);
      const missingFields = [
        !member.legenda.trim() ? 'uma legenda' : null,
        !member.efetivo ? 'o efetivo (IOP ou TEL)' : null,
      ].filter(Boolean);
      setMemberError(
        `Usuário supervisor precisa ter ${missingFields.join(
          ' e '
        )}. Preencha e salve.`
      );
      setEditingMember({ ...member, sup: true });
      return;
    }
    if (patch.efetivo === '' && member.sup !== false) {
      setRosterMsg({
        type: 'error',
        text: 'Usuários supervisores precisam estar vinculados ao efetivo IOP ou TEL.',
      });
      return;
    }
    const updated: RosterFull = { ...member, ...patch };
    setOrderedRoster((prev) =>
      prev.map((m) => (m.id === member.id ? updated : m))
    );
    setSavingRowId(member.id);
    setRosterMsg(null);
    if (inlineNoticeTimerRef.current) {
      clearTimeout(inlineNoticeTimerRef.current);
      inlineNoticeTimerRef.current = null;
    }
    try {
      await onSaveMember(updated);
      const changedParts: string[] = [];
      if (patch.efetivo !== undefined) {
        changedParts.push(`Efetivo: ${formatEfetivoLabel(patch.efetivo)}`);
      }
      if (patch.admin !== undefined) {
        changedParts.push(`Admin: ${patch.admin ? 'Sim' : 'Não'}`);
      }
      if (patch.role !== undefined) {
        changedParts.push(`Escalante: ${patch.role === 'admin' ? 'Sim' : 'Não'}`);
      }
      if (patch.sup !== undefined) {
        changedParts.push(`Supervisor: ${patch.sup ? 'Sim' : 'Não'}`);
      }
      if (patch.fixo !== undefined) {
        changedParts.push(`Fixo: ${patch.fixo ? 'Sim' : 'Não'}`);
      }
      const memberLabel = `${member.grad} ${member.nomeGuerra}`.trim() || member.nomeGuerra;
      setInlineNotice({
        rowId: member.id,
        text: `${memberLabel} atualizado${
          changedParts.length > 0 ? ` (${changedParts.join(', ')})` : ''
        }`,
      });
      inlineNoticeTimerRef.current = setTimeout(() => {
        setInlineNotice(null);
      }, 4000);
    } catch (err) {
      setOrderedRoster(roster);
      setInlineNotice(null);
      setRosterMsg({
        type: 'error',
        text: `Não foi possível atualizar: ${formatSaveError(err)}`,
      });
    } finally {
      setSavingRowId(null);
    }
  };

  const handleDropRow = async (targetId: string) => {
    if (!canManageUsers || !draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }

    const fromIdx = orderedRoster.findIndex((m) => m.id === draggedId);
    const toIdx = orderedRoster.findIndex((m) => m.id === targetId);
    if (fromIdx === -1 || toIdx === -1) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }

    const next = [...orderedRoster];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    const reindexed = next.map((m, idx) => ({ ...m, ant: idx + 1 }));

    setOrderedRoster(reindexed);
    setDraggedId(null);
    setDragOverId(null);
    await onReorderRoster(reindexed);
  };

  const isExistingMember = editingMember
    ? orderedRoster.some((r) => r.id === editingMember.id)
    : false;
  const isBootstrapMember = editingMember
    ? isBootstrapAdminEmail(editingMember.email)
    : false;

  return (
    <div className="space-y-6">
      {/* 1. Usuários e Efetivo */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Usuários e Efetivo
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {canManageUsers
                ? 'Arraste as linhas para definir a ordem de antiguidade. O e-mail Gmail libera o acesso e envia convites na Agenda.'
                : 'Somente usuários administradores podem cadastrar, editar ou reordenar usuários.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {savingRowId ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <Loader2 className="w-3 h-3 animate-spin text-teal-700" />
                <span>Salvando...</span>
              </span>
            ) : inlineNotice ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg"
              >
                <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>{inlineNotice.text}</span>
              </span>
            ) : null}
            {excludedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowExcluded((v) => !v)}
                className="px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {showExcluded
                  ? `Ocultar excluídos (${excludedCount})`
                  : `Mostrar excluídos (${excludedCount})`}
              </button>
            )}
            {canManageUsers && (
              <button
                type="button"
                onClick={handleAddNewMember}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar usuário</span>
              </button>
            )}
          </div>
        </div>

        {rosterMsg && (
          <div
            className={`mx-6 mt-4 p-3 rounded-lg border text-xs font-medium ${
              rosterMsg.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {rosterMsg.text}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                {canManageUsers && (
                  <th className="py-2.5 pl-3 pr-1 w-8" aria-label="Ordenar" />
                )}
                <th className="py-2.5 px-3 text-center">Leg</th>
                <th className="py-2.5 px-3">Grad / Esp</th>
                <th className="py-2.5 px-3">Nome de Guerra</th>
                <th className="py-2.5 px-3 text-center">Efetivo</th>
                <th className="py-2.5 px-3">SARAM</th>
                <th className="py-2.5 px-3">Gmail</th>
                <th className="py-2.5 px-3 text-center">Admin</th>
                <th className="py-2.5 px-3 text-center">Escalante</th>
                <th className="py-2.5 px-3 text-center">Supervisor</th>
                <th className="py-2.5 px-3 text-center">Fixo</th>
                {canManageUsers && (
                  <th className="py-2.5 px-4 text-right">Ações</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRoster.map((m) => {
                const isBootstrap = isBootstrapAdminEmail(m.email);
                const isMemberAdmin = isBootstrap || Boolean(m.admin);
                const isEscalante = m.role === 'admin';
                const isSup = m.sup !== false;
                const isFixo = m.fixo !== false;
                const isDragging = draggedId === m.id;
                const isDragOver = dragOverId === m.id && draggedId !== m.id;
                const isRowBusy = savingRowId === m.id;

                return (
                  <tr
                    key={m.id}
                    draggable={canManageUsers}
                    onDragStart={(e) => {
                      if (!canManageUsers) return;
                      setDraggedId(m.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', m.id);
                    }}
                    onDragOver={(e) => {
                      if (!canManageUsers) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverId !== m.id) {
                        setDragOverId(m.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (!canManageUsers) return;
                      if (dragOverId === m.id) {
                        setDragOverId(null);
                      }
                    }}
                    onDrop={(e) => {
                      if (!canManageUsers) return;
                      e.preventDefault();
                      void handleDropRow(m.id);
                    }}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDragOverId(null);
                    }}
                    className={`transition-colors ${
                      isDragging
                        ? 'opacity-40 bg-slate-100'
                        : isDragOver
                        ? 'bg-teal-50/70 outline outline-1 outline-teal-500'
                        : inlineNotice?.rowId === m.id
                        ? 'bg-emerald-50/70'
                        : m.excluso
                        ? 'opacity-60 bg-slate-50/80 text-slate-400 hover:bg-slate-50'
                        : !m.active
                        ? 'bg-slate-50/60 text-slate-400 hover:bg-slate-50'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    {canManageUsers && (
                      <td
                        className="py-2.5 pl-3 pr-1 text-slate-400 cursor-grab active:cursor-grabbing"
                        title="Arraste para alterar a antiguidade"
                      >
                        <GripVertical className="w-4 h-4" />
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-center font-mono font-bold text-teal-800">
                      {m.legenda || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700">
                      {m.grad} {m.esp}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      <span className={m.excluso ? 'line-through text-slate-500' : ''}>
                        {m.nomeGuerra}
                      </span>
                      {m.excluso ? (
                        <span className="ml-1.5 text-[10px] text-rose-600 font-semibold">
                          (Excluso)
                        </span>
                      ) : (
                        !m.active && (
                          <span className="ml-1.5 text-[10px] text-slate-400 font-normal">
                            Inativo
                          </span>
                        )
                      )}
                    </td>
                    <td className="py-2 px-3 text-center">
                      {canManageUsers ? (
                        <select
                          value={normalizeEfetivo(m.efetivo)}
                          disabled={isRowBusy || Boolean(m.excluso)}
                          onMouseDown={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            void handleInlineFieldUpdate(m, {
                              efetivo: normalizeEfetivo(e.target.value),
                            })
                          }
                          title={
                            isSup
                              ? 'Define o efetivo do supervisor (IOP ou TEL — obrigatório para quem tira serviço)'
                              : 'Define o efetivo do usuário (IOP, TEL ou Outro)'
                          }
                          aria-label={`Efetivo ${m.nomeGuerra}`}
                          className={`px-2 py-1 text-xs rounded border focus:outline-none focus:border-teal-600 disabled:opacity-60 ${
                            m.efetivo === 'iop'
                              ? 'bg-teal-50 border-teal-200 text-teal-800 font-semibold'
                              : m.efetivo === 'tel'
                              ? 'bg-blue-50 border-blue-200 text-blue-800 font-semibold'
                              : 'bg-white border-slate-200 text-slate-500'
                          }`}
                        >
                          <option value="iop">IOP</option>
                          <option value="tel">TEL</option>
                          <option value="" disabled={isSup}>
                            Outro
                          </option>
                        </select>
                      ) : (
                        <span
                          className={
                            m.efetivo === 'iop'
                              ? 'text-teal-800 font-semibold'
                              : m.efetivo === 'tel'
                              ? 'text-blue-800 font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {m.efetivo ? formatEfetivoLabel(m.efetivo) : '—'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">
                      {m.saram || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">
                      {m.email || '—'}
                    </td>
                    <td className="py-2 px-3 text-center">
                      {canManageUsers ? (
                        <select
                          value={isMemberAdmin ? 'sim' : 'nao'}
                          disabled={isBootstrap || isRowBusy || Boolean(m.excluso)}
                          onMouseDown={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const nextAdmin = e.target.value === 'sim';
                            void handleInlineFieldUpdate(m, {
                              admin: nextAdmin,
                            });
                          }}
                          title={
                            isBootstrap
                              ? 'Administrador principal não pode ser alterado'
                              : 'Concede acesso total (inclui permissões de Escalante e gestão de usuários)'
                          }
                          aria-label={`Admin ${m.nomeGuerra}`}
                          className={`px-2 py-1 text-xs rounded border focus:outline-none focus:border-teal-600 disabled:opacity-60 ${
                            isMemberAdmin
                              ? 'bg-indigo-50 border-indigo-200 text-indigo-800 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <option value="sim">Sim</option>
                          <option value="nao">Não</option>
                        </select>
                      ) : (
                        <span
                          className={
                            isMemberAdmin
                              ? 'text-indigo-800 font-semibold'
                              : 'text-slate-600'
                          }
                        >
                          {isMemberAdmin ? 'Sim' : 'Não'}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center">
                      {canManageUsers ? (
                        <select
                          value={isEscalante ? 'sim' : 'nao'}
                          disabled={isRowBusy || Boolean(m.excluso)}
                          onMouseDown={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            void handleInlineFieldUpdate(m, {
                              role:
                                e.target.value === 'sim'
                                  ? 'admin'
                                  : 'supervisor',
                            })
                          }
                          title="Define se é Escalante oficial (exibido nas impressões e com acesso de escalante)"
                          aria-label={`Escalante ${m.nomeGuerra}`}
                          className={`px-2 py-1 text-xs rounded border focus:outline-none focus:border-teal-600 disabled:opacity-60 ${
                            isEscalante
                              ? 'bg-teal-50 border-teal-200 text-teal-800 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <option value="sim">Sim</option>
                          <option value="nao">Não</option>
                        </select>
                      ) : (
                        <span
                          className={
                            isEscalante
                              ? 'text-teal-800 font-semibold'
                              : 'text-slate-600'
                          }
                        >
                          {isEscalante ? 'Sim' : 'Não'}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center">
                      {canManageUsers ? (
                        <select
                          value={isSup ? 'sim' : 'nao'}
                          disabled={isRowBusy || Boolean(m.excluso)}
                          onMouseDown={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            void handleInlineFieldUpdate(m, {
                              sup: e.target.value === 'sim',
                            })
                          }
                          title="Definir se concorre à escala de Supervisor"
                          aria-label={`Supervisor ${m.nomeGuerra}`}
                          className={`px-2 py-1 text-xs rounded border focus:outline-none focus:border-teal-600 disabled:opacity-60 ${
                            isSup
                              ? 'bg-teal-50 border-teal-200 text-teal-800 font-semibold'
                              : 'bg-slate-100 border-slate-200 text-slate-500'
                          }`}
                        >
                          <option value="sim">Sim</option>
                          <option value="nao">Não</option>
                        </select>
                      ) : (
                        <span
                          className={
                            isSup
                              ? 'text-teal-800 font-semibold'
                              : 'text-slate-500'
                          }
                        >
                          {isSup ? 'Sim' : 'Não'}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center">
                      {!isSup ? (
                        <span
                          className="text-slate-400"
                          title="Não concorre à escala"
                        >
                          —
                        </span>
                      ) : canManageUsers ? (
                        <select
                          value={isFixo ? 'sim' : 'nao'}
                          disabled={isRowBusy || Boolean(m.excluso)}
                          onMouseDown={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            void handleInlineFieldUpdate(m, {
                              fixo: e.target.value === 'sim',
                            })
                          }
                          aria-label={`Fixo ${m.nomeGuerra}`}
                          className={`px-2 py-1 text-xs rounded border focus:outline-none focus:border-teal-600 disabled:opacity-60 ${
                            isFixo
                              ? 'bg-white border-slate-200 text-slate-800 font-medium'
                              : 'bg-amber-50 border-amber-200 text-amber-800 font-medium'
                          }`}
                        >
                          <option value="sim">Sim</option>
                          <option value="nao">Não</option>
                        </select>
                      ) : (
                        <span
                          className={
                            isFixo
                              ? 'text-slate-700 font-medium'
                              : 'text-amber-800 font-medium'
                          }
                        >
                          {isFixo ? 'Sim' : 'Não'}
                        </span>
                      )}
                    </td>
                    {canManageUsers && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={() => {
                            setConfirmDelete(false);
                            setMemberError(null);
                            setEditingMember({ ...m });
                          }}
                          className="text-teal-700 hover:underline cursor-pointer"
                        >
                          Editar
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {canManageUsers && unlinkedDbAccounts.length > 0 && (
          <div className="border-t border-slate-200 bg-amber-50/50 px-6 py-4 space-y-2.5 text-xs">
            <div className="font-semibold text-amber-900">
              Contas encontradas na base sem vínculo na lista acima ({unlinkedDbAccounts.length})
            </div>
            <div className="divide-y divide-amber-200/70 rounded-lg border border-amber-200 bg-white">
              {unlinkedDbAccounts.map((acc) => (
                <div
                  key={`${acc.source}-${acc.email}`}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium text-slate-900">
                      {acc.email}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                      {acc.admin && acc.role === 'admin'
                        ? 'Admin / Escalante'
                        : acc.admin
                        ? 'Admin'
                        : acc.role === 'admin'
                        ? 'Escalante'
                        : 'Supervisor'}
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono">
                      ({acc.source})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      setMemberError(null);
                      const nextAnt =
                        orderedRoster.length > 0
                          ? Math.max(...orderedRoster.map((m) => m.ant)) + 1
                          : 1;
                      setEditingMember({
                        id: `mem-${Date.now()}`,
                        legenda: acc.legenda.slice(0, 1).toUpperCase(),
                        nomeGuerra: acc.email.split('@')[0] || 'Admin',
                        grad: '',
                        esp: '',
                        ant: nextAnt,
                        crtecCode: '',
                        active: acc.active,
                        role: acc.role,
                        sup: false,
                        fixo: false,
                        admin: acc.admin,
                        efetivo: '',
                        saram: '',
                        contato: '',
                        email: acc.email,
                      });
                    }}
                    className="px-3 py-1.5 font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer"
                  >
                    Cadastrar na lista
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 1b. Histórico e Alterações Programadas por Data */}
      <RosterHistoryCard
        roster={orderedRoster}
        rosterHistory={rosterHistory}
        graduacoesOptions={graduacoesOptions}
        canManageUsers={canManageUsers}
        onCreateHistoryEntry={onCreateHistoryEntry}
        onDeleteHistoryEntry={onDeleteHistoryEntry}
      />

      {/* 2. Parâmetros da Unidade */}
      <form
        onSubmit={(e) => void handleSaveSettingsSection('unidade', e)}
        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Parâmetros da Unidade
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Assinaturas oficiais utilizadas nos documentos e na impressão da escala.
            </p>
          </div>
          {isAdmin ? (
            <button
              type="submit"
              disabled={savingSection !== null}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {savingSection === 'unidade' ? 'Salvando...' : 'Salvar'}
              </span>
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Somente o Escalante pode alterar estes parâmetros.
            </span>
          )}
        </div>

        <div className="p-6 space-y-4">
          {savedSectionMsg?.section === 'unidade' && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium break-words ${
                savedSectionMsg.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {savedSectionMsg.text}
            </div>
          )}

          <fieldset
            disabled={!isAdmin}
            className="disabled:opacity-80"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Escalante (Assinatura)
              </label>
              <input
                type="text"
                value={draftSettings.escalante}
                onChange={(e) =>
                  setDraftSettings({ ...draftSettings, escalante: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Ch TIOP
              </label>
              <input
                type="text"
                value={draftSettings.chTiop}
                onChange={(e) =>
                  setDraftSettings({ ...draftSettings, chTiop: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Ch STI
              </label>
              <input
                type="text"
                value={draftSettings.chSti}
                onChange={(e) =>
                  setDraftSettings({ ...draftSettings, chSti: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Ch CTR
              </label>
              <input
                type="text"
                value={draftSettings.chCtr || ''}
                onChange={(e) =>
                  setDraftSettings({ ...draftSettings, chCtr: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Ch DT
              </label>
              <input
                type="text"
                value={draftSettings.chDt}
                onChange={(e) =>
                  setDraftSettings({ ...draftSettings, chDt: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Comandante do CINDACTA I
              </label>
              <input
                type="text"
                value={draftSettings.cmte}
                onChange={(e) =>
                  setDraftSettings({ ...draftSettings, cmte: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
              />
            </div>

            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  OM ou Setor
                </label>
                <input
                  type="text"
                  maxLength={120}
                  placeholder="Ex.: CRTEC I / TIOP"
                  value={draftSettings.omSetor || ''}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      omSetor: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Ramal
                </label>
                <input
                  type="text"
                  maxLength={40}
                  placeholder="Ex.: 8346"
                  value={draftSettings.ramal || ''}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      ramal: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Tipo de Etapa
                </label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="Ex.: Mensal (10x)"
                  value={draftSettings.tipoEtapa || ''}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      tipoEtapa: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
                />
              </div>
            </div>
            </div>
          </fieldset>
        </div>
      </form>

      {/* 3. Sistema */}
      <form
        onSubmit={(e) => void handleSaveSistema(e)}
        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Sistema</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Listas, limites da escala, horários de turno e parâmetros operacionais do sistema.
            </p>
          </div>
          {isAdmin ? (
            <button
              type="submit"
              disabled={savingSection !== null}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {savingSection === 'sistema' ? 'Salvando...' : 'Salvar'}
              </span>
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Somente o Escalante pode alterar estes parâmetros.
            </span>
          )}
        </div>

        <div className="p-6 space-y-4">
          {savedSectionMsg?.section === 'sistema' && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium break-words ${
                savedSectionMsg.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {savedSectionMsg.text}
            </div>
          )}

          <fieldset disabled={!isAdmin} className="disabled:opacity-80">
            <div className="space-y-4 text-xs">
              {/* Graduações */}
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Graduações
                </label>
                <input
                  type="text"
                  maxLength={300}
                  placeholder="Informe os valores separados por vírgulas (ex.: CV, CB, 3S, 2S, 1S, SO)"
                  value={draftSettings.graduacoes || ''}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      graduacoes: e.target.value,
                    })
                  }
                  onBlur={() =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      graduacoes: normalizeGraduacoesInput(
                        prev.graduacoes || ''
                      ),
                    }))
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 disabled:bg-slate-50"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  {draftGraduacoesPreview.length > 0 ? (
                    <>
                      Valores reconhecidos ({draftGraduacoesPreview.length}):{' '}
                      <span className="font-mono text-slate-700">
                        {draftGraduacoesPreview.join(', ')}
                      </span>
                    </>
                  ) : (
                    'Opcional — informe separados por vírgulas (espaços são removidos e separadores . ; : | são convertidos automaticamente).'
                  )}
                </p>
              </div>

              {/* Regras de escala e turno */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Quantidade máxima de serviço (mês)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    step={1}
                    value={draftMaxSvc}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value));
                      setDraftMaxSvc(
                        Number.isFinite(v) ? Math.min(31, Math.max(1, v)) : 1
                      );
                    }}
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Limite mensal de serviços por militar na escala.
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Folga mínima (turnos)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={maxAllowedMinRest}
                    step={1}
                    value={draftMinRestShifts}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value));
                      setDraftMinRestShifts(
                        Number.isFinite(v) ? clampMinRest(v) : 1
                      );
                    }}
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {draftMinRestShifts *
                      (Number(draftSettings.turnoDuracaoHrs) || 24)}
                    h de folga · aceito: 1 a {maxAllowedMinRest}.
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Início do turno
                  </label>
                  <input
                    type="time"
                    value={draftSettings.turnoInicio || '06:30'}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        turnoInicio: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Horário de início do serviço (impressão e Agenda).
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Duração do turno (h)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={48}
                    step={1}
                    value={draftSettings.turnoDuracaoHrs}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      const next = Number.isFinite(v)
                        ? Math.min(48, Math.max(1, v))
                        : 24;
                      setDraftSettings({
                        ...draftSettings,
                        turnoDuracaoHrs: next,
                        chTurno: next,
                      });
                    }}
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Carga horária por turno e duração dos eventos.
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    CH Instrução (h)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={24}
                    step={0.5}
                    value={draftSettings.chInst}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setDraftSettings({
                        ...draftSettings,
                        chInst: Number.isFinite(v)
                          ? Math.min(24, Math.max(0, v))
                          : 0,
                      });
                    }}
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Horas somadas por dia de instrução (INST).
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Efetivo TIOP (impressão)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    value={draftSettings.efetivoTiop}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value));
                      setDraftSettings({
                        ...draftSettings,
                        efetivoTiop: Number.isFinite(v)
                          ? Math.min(100, Math.max(1, v))
                          : 1,
                      });
                    }}
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Efetivo total exibido no cabeçalho da escala impressa.
                  </p>
                </div>
              </div>

              {/* Adicional Noturno */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Adicional Noturno — Início
                  </label>
                  <input
                    type="time"
                    value={draftSettings.adicNoturnoInicio || '22:00'}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        adicNoturnoInicio: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Horário inicial contabilizado no relatório noturno.
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Adicional Noturno — Término
                  </label>
                  <input
                    type="time"
                    value={draftSettings.adicNoturnoFim || '05:00'}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        adicNoturnoFim: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    Duração calculada:{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      {formatDurationShortPt(
                        calcNightShiftDurationMinutes(
                          draftSettings.adicNoturnoInicio || '22:00',
                          draftSettings.adicNoturnoFim || '05:00'
                        )
                      )}
                    </span>{' '}
                    por serviço.
                  </p>
                </div>
              </div>

              {/* Identificação de local / descrição */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Local / OM (Impressão e Agenda)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="Ex.: CINDACTA I"
                    value={draftSettings.calLocal}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        calLocal: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Descrição padrão do serviço (Agenda)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="Ex.: Supervisão TIOP"
                    value={draftSettings.calDescricao}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        calDescricao: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 disabled:bg-slate-50"
                  />
                </div>
              </div>
            </div>
          </fieldset>
        </div>
      </form>

      {/* 4. Google Agenda */}
      <form
        onSubmit={(e) => void handleSaveSettingsSection('agenda', e)}
        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Google Agenda
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              IDs das agendas utilizadas na publicação mensal e no envio de convites.
            </p>
          </div>
          {isAdmin ? (
            <button
              type="submit"
              disabled={savingSection !== null}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {savingSection === 'agenda' ? 'Salvando...' : 'Salvar'}
              </span>
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Somente o Escalante pode alterar estas agendas.
            </span>
          )}
        </div>

        <div className="p-6 space-y-4">
          {savedSectionMsg?.section === 'agenda' && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium break-words ${
                savedSectionMsg.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {savedSectionMsg.text}
            </div>
          )}

          <fieldset
            disabled={!isAdmin}
            className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs disabled:opacity-80"
          >
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                ID Google Calendar (Convite)
              </label>
              <input
                type="text"
                value={draftSettings.agendaConviteId}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    agendaConviteId: e.target.value,
                  })
                }
                className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                ID Google Calendar (Escala)
              </label>
              <input
                type="text"
                value={draftSettings.agendaEscalaId}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    agendaEscalaId: e.target.value,
                  })
                }
                className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 disabled:bg-slate-50"
              />
            </div>
          </fieldset>
        </div>
      </form>

      {/* 4. Mapeamento CRTEC */}
      <form
        onSubmit={(e) => void handleSaveSettingsSection('crtec', e)}
        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Mapeamento CRTEC
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Correspondência entre as legendas TIOP e os códigos exportados para o CRTEC.
            </p>
          </div>
          {isAdmin ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setDraftSettings({
                    ...draftSettings,
                    crtecMap: [
                      ...draftSettings.crtecMap,
                      { tiop: '', crtec: '' },
                    ],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar regra</span>
              </button>
              <button
                type="submit"
                disabled={savingSection !== null}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {savingSection === 'crtec' ? 'Salvando...' : 'Salvar'}
                </span>
              </button>
            </div>
          ) : (
            <span className="text-xs text-slate-500">
              Somente o Escalante pode alterar o mapeamento.
            </span>
          )}
        </div>

        <div className="p-6 space-y-4">
          {savedSectionMsg?.section === 'crtec' && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium break-words ${
                savedSectionMsg.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {savedSectionMsg.text}
            </div>
          )}

          <fieldset
            disabled={!isAdmin}
            className="grid grid-cols-1 md:grid-cols-2 gap-2.5 disabled:opacity-80"
          >
            {draftSettings.crtecMap.map((entry, idx) => {
              const tiopKey = entry.tiop.trim().toUpperCase();
              const matchedSup = tiopKey
                ? supervisorByLegenda.get(tiopKey)
                : undefined;
              const supLabel = matchedSup
                ? `${matchedSup.grad} ${matchedSup.nomeGuerra}`.trim()
                : tiopKey
                ? 'Sem vínculo no efetivo'
                : '—';

              return (
                <div
                  key={idx}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/70"
                >
                  <span
                    title={supLabel}
                    className={`text-xs truncate flex-1 min-w-0 ${
                      matchedSup
                        ? 'font-medium text-slate-800'
                        : 'text-slate-400'
                    }`}
                  >
                    {supLabel}
                  </span>
                  <input
                    type="text"
                    value={entry.tiop}
                    onChange={(e) => {
                      const next = [...draftSettings.crtecMap];
                      next[idx] = {
                        ...next[idx],
                        tiop: e.target.value.toUpperCase(),
                      };
                      setDraftSettings({ ...draftSettings, crtecMap: next });
                    }}
                    placeholder="TIOP"
                    aria-label={`Legenda TIOP regra ${idx + 1}`}
                    className="w-14 px-2 py-1 text-xs font-mono font-bold text-center rounded border border-slate-200 bg-white text-teal-800 shrink-0"
                  />
                  <span className="text-slate-400 shrink-0" aria-hidden="true">
                    →
                  </span>
                  <input
                    type="text"
                    value={entry.crtec}
                    onChange={(e) => {
                      const next = [...draftSettings.crtecMap];
                      next[idx] = {
                        ...next[idx],
                        crtec: e.target.value.toUpperCase(),
                      };
                      setDraftSettings({ ...draftSettings, crtecMap: next });
                    }}
                    placeholder="CRTEC"
                    aria-label={`Código CRTEC regra ${idx + 1}`}
                    className="w-14 px-2 py-1 text-xs font-mono font-semibold text-center rounded border border-slate-200 bg-white text-slate-900 shrink-0"
                  />
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraftSettings({
                          ...draftSettings,
                          crtecMap: draftSettings.crtecMap.filter(
                            (_, i) => i !== idx
                          ),
                        })
                      }
                      className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0 p-1"
                      aria-label="Remover mapeamento"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </fieldset>
        </div>
      </form>

      {/* 5. Carga Horária do Expediente */}
      <ExpedienteWorkloadCard
        config={service24hConfig}
        isAdmin={isAdmin}
        onSave={onSaveService24h}
      />

      {/* 7. Serviço 24h */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Serviço 24h
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Referência da escala de 24h e teto máximo do expediente (base fixa de 22 dias).
          </p>
        </div>
        <div className="p-6">
          <Service24hView embedded config={service24hConfig} />
        </div>
      </section>

      {/* 6. Backup da Base de Dados (somente Administrador) */}
      {canManageUsers && (
        <DatabaseBackupCard
          userEmail={userEmail}
          onExported={onBackupExported}
          onRestored={onBackupRestored}
        />
      )}

      {/* 7. Trava de Manutenção (somente Master em modo Console) */}
      {isMasterUser && isConsoleEnv && onToggleMaintenanceMode && (
        <section className="rounded-xl border border-amber-200 bg-white overflow-hidden">
          <div className="px-6 py-4 border-b border-amber-100 bg-amber-50/50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <Wrench className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Modo Manutenção (Console Master)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Visível e controlável apenas pela conta master via este console.
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-semibold px-2.5 py-1 rounded-md border ${
                maintenanceMode
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              {maintenanceMode ? 'Em manutenção (travado)' : 'Sistema liberado'}
            </span>
          </div>

          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
              {maintenanceMode
                ? 'O acesso em produção está bloqueado para todos os usuários. Somente a conta master autenticada por este console consegue utilizar o sistema.'
                : 'O sistema está liberado normalmente para todos os usuários cadastrados. Ative a trava antes de realizar manutenções ou migrações.'}
            </p>
            <button
              type="button"
              disabled={togglingMaintenance}
              onClick={async () => {
                setTogglingMaintenance(true);
                setMaintenanceError(null);
                try {
                  await onToggleMaintenanceMode(!maintenanceMode);
                } catch (err: unknown) {
                  setMaintenanceError(formatSaveError(err));
                } finally {
                  setTogglingMaintenance(false);
                }
              }}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer shrink-0 disabled:opacity-60 ${
                maintenanceMode
                  ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                  : 'bg-amber-600 hover:bg-amber-700 text-white'
              }`}
            >
              {togglingMaintenance ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {togglingMaintenance
                  ? 'Aplicando...'
                  : maintenanceMode
                  ? 'Destravar sistema'
                  : 'Ativar modo manutenção'}
              </span>
            </button>
          </div>

          {maintenanceError && (
            <div className="px-6 pb-5">
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs break-words">
                {maintenanceError}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Edit/Add Member Modal */}
      {canManageUsers && editingMember && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveMemberSubmit}
            className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-slate-900">
              {isExistingMember
                ? `Editar usuário (${
                    editingMember.legenda || editingMember.nomeGuerra
                  })`
                : 'Novo usuário no efetivo'}
            </h3>

            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-3">
                <label className="block font-medium text-slate-700 mb-1">
                  Legenda{editingMember.sup !== false ? ' *' : ''}
                </label>
                {(() => {
                  const currentLeg = editingMember.legenda.trim().toUpperCase();
                  const isCurrentAvailable =
                    currentLeg !== '' &&
                    availableLegendaLetters.includes(currentLeg);
                  const isCurrentTaken =
                    currentLeg !== '' && usedLegendasByOthers.has(currentLeg);
                  return (
                    <>
                      <select
                        required={editingMember.sup !== false}
                        value={isCurrentAvailable ? currentLeg : ''}
                        onChange={(e) => {
                          setMemberError(null);
                          setEditingMember({
                            ...editingMember,
                            legenda: e.target.value,
                          });
                        }}
                        className="w-full px-3 py-2 font-mono text-center rounded-lg border border-slate-200 bg-white"
                      >
                        <option value="">
                          {editingMember.sup !== false
                            ? 'Selecione...'
                            : 'Sem legenda'}
                        </option>
                        {availableLegendaLetters.map((letter) => (
                          <option key={letter} value={letter}>
                            {letter}
                          </option>
                        ))}
                      </select>
                      {isCurrentTaken && (
                        <p className="mt-1 text-[10px] text-amber-700 leading-tight">
                          Anterior ({currentLeg}) em uso.
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="col-span-3">
                <label className="block font-medium text-slate-700 mb-1">
                  Graduação
                </label>
                {(() => {
                  const currentGrad = editingMember.grad.trim();
                  const isCustomGrad =
                    currentGrad !== '' &&
                    !graduacoesOptions.includes(currentGrad);
                  return (
                    <>
                      <select
                        value={currentGrad}
                        onChange={(e) =>
                          setEditingMember({
                            ...editingMember,
                            grad: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                      >
                        <option value="">Sem graduação</option>
                        {isCustomGrad && (
                          <option value={currentGrad}>{currentGrad}</option>
                        )}
                        {graduacoesOptions.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                      {graduacoesOptions.length === 0 && (
                        <p className="mt-1 text-[10px] text-slate-500 leading-tight">
                          Configure em Sistema.
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="col-span-6">
                <label className="block font-medium text-slate-700 mb-1">
                  Nome de Guerra *
                </label>
                <input
                  type="text"
                  required
                  value={editingMember.nomeGuerra}
                  onChange={(e) =>
                    setEditingMember({
                      ...editingMember,
                      nomeGuerra: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Nome completo
              </label>
              <input
                type="text"
                maxLength={120}
                value={editingMember.nomeCompleto || ''}
                onChange={(e) =>
                  setEditingMember({
                    ...editingMember,
                    nomeCompleto: e.target.value,
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Efetivo{editingMember.sup !== false ? ' *' : ''}
                </label>
                <select
                  required={editingMember.sup !== false}
                  value={normalizeEfetivo(editingMember.efetivo)}
                  onChange={(e) => {
                    setMemberError(null);
                    setEditingMember({
                      ...editingMember,
                      efetivo: normalizeEfetivo(e.target.value) as EfetivoType,
                    });
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="">
                    {editingMember.sup !== false ? 'Selecione...' : 'Outro'}
                  </option>
                  <option value="iop">IOP</option>
                  <option value="tel">TEL</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Antiguidade
                </label>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={editingMember.ant}
                  onChange={(e) =>
                    setEditingMember({
                      ...editingMember,
                      ant: Math.max(0, Math.round(Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Especialidade
                </label>
                <input
                  type="text"
                  value={editingMember.esp}
                  onChange={(e) =>
                    setEditingMember({ ...editingMember, esp: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  SARAM
                </label>
                <input
                  type="text"
                  value={editingMember.saram}
                  onChange={(e) =>
                    setEditingMember({ ...editingMember, saram: e.target.value })
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Telefone / Contato
                </label>
                <input
                  type="text"
                  value={editingMember.contato}
                  onChange={(e) =>
                    setEditingMember({
                      ...editingMember,
                      contato: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                E-mail (Gmail para login e convite)
              </label>
              <input
                type="email"
                value={editingMember.email}
                onChange={(e) =>
                  setEditingMember({ ...editingMember, email: e.target.value })
                }
                className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-between gap-2.5 pt-1">
              <label
                className="inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                title="Acesso total ao sistema (inclui permissões de Escalante e gestão de usuários)"
              >
                <input
                  type="checkbox"
                  checked={isBootstrapMember ? true : Boolean(editingMember.admin)}
                  disabled={isBootstrapMember}
                  onChange={(e) => {
                    setEditingMember({
                      ...editingMember,
                      admin: e.target.checked,
                    });
                  }}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Admin</span>
              </label>

              <label
                className="inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                title="Define se é Escalante oficial (exibido nas impressões e pode gerenciar escalas)"
              >
                <input
                  type="checkbox"
                  checked={editingMember.role === 'admin'}
                  onChange={(e) =>
                    setEditingMember({
                      ...editingMember,
                      role: e.target.checked ? 'admin' : 'supervisor',
                    })
                  }
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Escalante</span>
              </label>

              <label
                className="inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                title="Indica se o militar concorre à escala de Supervisor"
              >
                <input
                  type="checkbox"
                  checked={editingMember.sup !== false}
                  onChange={(e) =>
                    setEditingMember({
                      ...editingMember,
                      sup: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Supervisor</span>
              </label>

              <label
                className={`inline-flex items-center gap-2 whitespace-nowrap ${
                  editingMember.sup === false
                    ? 'opacity-50 cursor-not-allowed'
                    : 'cursor-pointer'
                }`}
                title="Marque se é fixo da escala; desmarque se é do expediente"
              >
                <input
                  type="checkbox"
                  disabled={editingMember.sup === false}
                  checked={editingMember.fixo !== false}
                  onChange={(e) =>
                    setEditingMember({
                      ...editingMember,
                      fixo: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Fixo na escala</span>
              </label>

              <label
                className={`inline-flex items-center gap-2 whitespace-nowrap ${
                  editingMember.excluso
                    ? 'opacity-50 cursor-not-allowed'
                    : 'cursor-pointer'
                }`}
                title={
                  editingMember.excluso
                    ? 'Usuário excluso (arquivado) — use Reativar usuário abaixo'
                    : 'Define se o usuário tem acesso e aparece na escala'
                }
              >
                <input
                  type="checkbox"
                  disabled={Boolean(editingMember.excluso)}
                  checked={!editingMember.excluso && editingMember.active}
                  onChange={(e) =>
                    setEditingMember({
                      ...editingMember,
                      active: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Ativo</span>
              </label>
            </div>

            {editingMember.excluso && (
              <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-xs">
                Este usuário está marcado como <strong>excluso</strong> (acesso
                revogado, histórico preservado). Clique em{' '}
                <strong>Reativar usuário</strong> abaixo caso deseje restaurá-lo
                na lista ativa.
              </div>
            )}

            {memberError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs break-words">
                {memberError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
              <div>
                {isExistingMember &&
                  !isBootstrapMember &&
                  (editingMember.excluso ? (
                    <button
                      type="button"
                      disabled={isSavingMember}
                      onClick={() => void handleReactivateFromModal()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <span>
                        {isSavingMember ? 'Reativando...' : 'Reativar usuário'}
                      </span>
                    </button>
                  ) : confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isDeletingMember}
                        onClick={() => void handleDeleteFromModal()}
                        className="px-3 py-2 font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer disabled:opacity-50"
                      >
                        {isDeletingMember ? 'Excluindo...' : 'Confirmar exclusão'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-2.5 py-2 text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      title="Marca como excluso, revoga o acesso e preserva todo o histórico"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir</span>
                    </button>
                  ))}
              </div>

              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={() => {
                    setEditingMember(null);
                    setConfirmDelete(false);
                  }}
                  className="px-4 py-2 font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingMember}
                  className="px-4 py-2 font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
                >
                  {isSavingMember ? 'Salvando...' : 'Salvar usuário'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

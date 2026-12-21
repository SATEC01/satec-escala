import React, { useMemo, useState } from 'react';
import {
  Save,
  CheckCircle2,
  AlertCircle,
  Lock,
  RefreshCw,
} from 'lucide-react';
import type {
  AuditLogCategory,
  MemberMonthQuota,
  MonthlySchedule,
  RosterChangeRecord,
  RosterMember,
  UnavailabilityRecord,
} from '../../types/escala';
import { UNAVAILABILITY_REASONS } from '../../types/escala';
import {
  areRostersStructurallyEqual,
  countsForShiftDiscount,
  formatIsoDate,
  getWeekdayNumber,
  isBlockedForDutyOnDate,
  isRosterMemberActive,
  isUnavailabilityActive,
  isWeekendDay,
  matchesUnavailabilityMember,
  MONTH_NAMES_PT,
  projectRosterForMonth,
  sanitizeRosterSnapshot,
} from '../../lib/scheduleEngine';

interface QuantitativeViewProps {
  schedule: MonthlySchedule;
  roster: RosterMember[];
  baseRoster?: RosterMember[];
  rosterChanges?: RosterChangeRecord[];
  hasHistory?: boolean;
  unavailabilities: UnavailabilityRecord[];
  maxSvc: number;
  minRestShifts: number;
  isAdmin: boolean;
  onSaveSchedule: (
    updated: MonthlySchedule,
    auditInfo?: { category: AuditLogCategory; message: string }
  ) => Promise<void>;
}

export const QuantitativeView: React.FC<QuantitativeViewProps> = ({
  schedule,
  roster,
  baseRoster,
  rosterChanges = [],
  hasHistory = false,
  unavailabilities,
  maxSvc,
  minRestShifts,
  isAdmin,
  onSaveSchedule,
}) => {
  const effectiveMaxSvc = Math.max(1, Math.round(maxSvc || 7));
  const effectiveMinRest = Math.max(1, Math.round(minRestShifts || 2));

  const activeRoster = useMemo(
    () =>
      roster.filter(
        (m) => isRosterMemberActive(m) && m.sup !== false && m.legenda.trim() !== ''
      ),
    [roster]
  );

  const memberByLeg = useMemo(
    () => new Map(activeRoster.map((m) => [m.legenda.toUpperCase(), m])),
    [activeRoster]
  );

  const [quotas, setQuotas] = useState<MemberMonthQuota[]>(() => {
    const byLeg = new Map(
      schedule.quotas.map((q) => [q.legenda.toUpperCase(), q])
    );
    return activeRoster.map(
      (m) =>
        byLeg.get(m.legenda.toUpperCase()) ?? {
          legenda: m.legenda,
          targetShifts: 0,
          restrictionNote: '',
          unavailableDays: [],
        }
    );
  });

  const [baseShifts, setBaseShifts] = useState<number>(() => {
    const saved = Number(schedule.baseShifts ?? 0);
    const initial = saved > 0 ? saved : effectiveMaxSvc;
    return Math.min(effectiveMaxSvc, Math.max(1, Math.round(initial)));
  });
  const [unavailPerShift, setUnavailPerShift] = useState<4 | 5>(() =>
    schedule.unavailPerShift === 5 ? 5 : 4
  );

  const [isSaving, setIsSaving] = useState(false);
  const [isUpdatingSnapshot, setIsUpdatingSnapshot] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning';
    message: string;
  } | null>(null);

  const hasSnapshot = Boolean(
    schedule.rosterSnapshot && schedule.rosterSnapshot.length > 0
  );

  const projectedRosterFromBase = useMemo(() => {
    if (!baseRoster) return null;
    return projectRosterForMonth(schedule.monthKey, baseRoster, rosterChanges)
      .roster;
  }, [baseRoster, schedule.monthKey, rosterChanges]);

  const snapshotDiffersFromProjected = useMemo(() => {
    if (
      schedule.status !== 'draft' ||
      !hasSnapshot ||
      !projectedRosterFromBase
    ) {
      return false;
    }
    return !areRostersStructurallyEqual(
      schedule.rosterSnapshot!,
      projectedRosterFromBase
    );
  }, [
    schedule.status,
    hasSnapshot,
    schedule.rosterSnapshot,
    projectedRosterFromBase,
  ]);

  const handleFreezeSnapshot = async () => {
    if (!isAdmin) return;
    setIsUpdatingSnapshot(true);
    setFeedback(null);
    try {
      const snapshot = sanitizeRosterSnapshot(roster);
      const monthLabel = `${MONTH_NAMES_PT[schedule.month - 1]}/${schedule.year}`;
      await onSaveSchedule(
        {
          ...schedule,
          rosterSnapshot: snapshot,
        },
        {
          category: 'escala',
          message: `Congelou a foto do efetivo da escala de ${monthLabel} (${snapshot.length} registros).`,
        }
      );
      setFeedback({
        type: 'success',
        message:
          'Efetivo do mês congelado! Alterações futuras de usuários não afetarão esta escala.',
      });
    } finally {
      setIsUpdatingSnapshot(false);
    }
  };

  const handleRefreshSnapshot = async () => {
    if (!isAdmin || !projectedRosterFromBase) return;
    setIsUpdatingSnapshot(true);
    setFeedback(null);
    try {
      const nextSnapshot = sanitizeRosterSnapshot(projectedRosterFromBase);
      const nextActiveSup = nextSnapshot.filter(
        (m) =>
          isRosterMemberActive(m) &&
          m.sup !== false &&
          m.legenda.trim() !== ''
      );
      const oldByLeg = new Map(
        quotas.map((q) => [q.legenda.toUpperCase(), q])
      );
      const oldLegByMemberId = new Map(
        (schedule.rosterSnapshot || []).map((m) => [
          m.id,
          m.legenda.trim().toUpperCase(),
        ])
      );
      const nextQuotas: MemberMonthQuota[] = nextActiveSup.map((m) => {
        const direct = oldByLeg.get(m.legenda.toUpperCase());
        const prevLeg = oldLegByMemberId.get(m.id);
        const byPrevLeg = prevLeg ? oldByLeg.get(prevLeg) : undefined;
        const found = direct || byPrevLeg;
        return found
          ? { ...found, legenda: m.legenda }
          : {
              legenda: m.legenda,
              targetShifts: 0,
              restrictionNote: '',
              unavailableDays: [],
            };
      });
      const monthLabel = `${MONTH_NAMES_PT[schedule.month - 1]}/${schedule.year}`;
      await onSaveSchedule(
        {
          ...schedule,
          rosterSnapshot: nextSnapshot,
          quotas: nextQuotas,
        },
        {
          category: 'escala',
          message: `Atualizou o efetivo congelado do rascunho de ${monthLabel} com base no cadastro/movimentações programadas.`,
        }
      );
      setQuotas(nextQuotas);
      setFeedback({
        type: 'success',
        message:
          'Efetivo do rascunho atualizado! Revise as cotas e clique em "Distribuir" se necessário.',
      });
    } finally {
      setIsUpdatingSnapshot(false);
    }
  };

  const totalNeeded = schedule.daysInMonth;
  const totalAllocated = quotas.reduce(
    (sum, q) => sum + (Number(q.targetShifts) || 0),
    0
  );
  const gap = totalNeeded - totalAllocated;

  const getUnavailableDaysCount = (legenda: string): number => {
    let count = 0;
    const upperLeg = legenda.toUpperCase();
    const memberId = memberByLeg.get(upperLeg)?.id;
    for (let d = 1; d <= schedule.daysInMonth; d++) {
      const iso = formatIsoDate(schedule.year, schedule.month, d);
      const hasActive = unavailabilities.some(
        (u) =>
          isUnavailabilityActive(u) &&
          countsForShiftDiscount(u.reason) &&
          matchesUnavailabilityMember(u, upperLeg, memberId) &&
          u.startDate <= iso &&
          iso <= u.endDate
      );
      if (hasActive) count++;
    }
    return count;
  };

  // Máximo de serviços possíveis respeitando dias livres (incluindo véspera de férias/curso/missão) e folga mínima configurada
  const getMaxPossibleShifts = (legenda: string): number => {
    let maxPossible = 0;
    const upperLeg = legenda.toUpperCase();
    const memberId = memberByLeg.get(upperLeg)?.id;
    const minDayStep = effectiveMinRest + 1;
    let lastDutyDay = -minDayStep;
    for (let d = 1; d <= schedule.daysInMonth; d++) {
      const iso = formatIsoDate(schedule.year, schedule.month, d);
      const { blocked } = isBlockedForDutyOnDate(
        iso,
        upperLeg,
        unavailabilities,
        memberId
      );
      if (!blocked && d - lastDutyDay >= minDayStep) {
        maxPossible++;
        lastDutyDay = d;
      }
    }
    return maxPossible;
  };

  const updateQuota = (
    legenda: string,
    patch: Partial<MemberMonthQuota>
  ) => {
    if (!isAdmin) return;
    setFeedback(null);
    setQuotas((prev) =>
      prev.map((q) =>
        q.legenda.toUpperCase() === legenda.toUpperCase()
          ? { ...q, ...patch }
          : q
      )
    );
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFeedback(null);
    try {
      const clampedBase = Math.min(
        effectiveMaxSvc,
        Math.max(0, Math.round(baseShifts || 0))
      );
      const prevByLeg = new Map(
        schedule.quotas.map((q) => [q.legenda.toUpperCase(), q.targetShifts])
      );
      const changedQuotas = quotas
        .filter((q) => prevByLeg.get(q.legenda.toUpperCase()) !== q.targetShifts)
        .map(
          (q) =>
            `${q.legenda}: ${prevByLeg.get(q.legenda.toUpperCase()) ?? 0} → ${
              q.targetShifts
            }`
        );
      const monthLabel = `${MONTH_NAMES_PT[schedule.month - 1]}/${schedule.year}`;
      const quotaSummary =
        changedQuotas.length > 0
          ? `; cotas: ${changedQuotas.slice(0, 10).join(', ')}${
              changedQuotas.length > 10
                ? ` (+${changedQuotas.length - 10})`
                : ''
            }`
          : '';
      await onSaveSchedule(
        {
          ...schedule,
          quotas,
          baseShifts: clampedBase,
          unavailPerShift,
        },
        {
          category: 'quantitativo',
          message: `Atualizou o quantitativo de ${monthLabel} (Base: ${clampedBase}, Ind./serviço: ${unavailPerShift} dias${quotaSummary}).`,
        }
      );
      setBaseShifts(clampedBase);
      setFeedback({
        type: 'success',
        message: 'Quantitativo e parâmetros salvos.',
      });
      setTimeout(() => setFeedback(null), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDistribute = () => {
    if (!isAdmin || quotas.length === 0) return;

    const effectiveBase = Math.min(
      effectiveMaxSvc,
      Math.max(0, Math.round(baseShifts || 0))
    );
    if (effectiveBase <= 0) {
      setFeedback({
        type: 'warning',
        message: 'Preencha a Quantidade base antes de distribuir.',
      });
      return;
    }

    const fixoIndices: number[] = [];
    const caps: number[] = quotas.map((q, idx) => {
      const member = memberByLeg.get(q.legenda.toUpperCase());
      const isFixo = member ? member.fixo !== false : true;
      if (!isFixo) return 0;
      fixoIndices.push(idx);
      const unavailDays = getUnavailableDaysCount(q.legenda);
      const discount = Math.floor(unavailDays / unavailPerShift);
      const maxPossible = getMaxPossibleShifts(q.legenda);
      return Math.min(maxPossible, Math.max(0, effectiveBase - discount));
    });

    if (fixoIndices.length === 0) {
      setFeedback({
        type: 'warning',
        message: 'Nenhum supervisor fixo ativo encontrado no efetivo.',
      });
      return;
    }

    const allocated = [...caps];
    let fixoSum = fixoIndices.reduce((sum, idx) => sum + allocated[idx], 0);

    // Se a soma dos tetos dos fixos ultrapassar os dias do mês, reduz do maior para o menor mantendo os descontos
    while (fixoSum > totalNeeded) {
      let maxVal = 0;
      for (const idx of fixoIndices) {
        if (allocated[idx] > maxVal) maxVal = allocated[idx];
      }
      if (maxVal <= 0) break;

      for (let i = fixoIndices.length - 1; i >= 0 && fixoSum > totalNeeded; i--) {
        const idx = fixoIndices[i];
        if (allocated[idx] === maxVal && allocated[idx] > 0) {
          allocated[idx] -= 1;
          fixoSum -= 1;
        }
      }
    }

    setQuotas((prev) =>
      prev.map((q, idx) => ({
        ...q,
        targetShifts: allocated[idx],
      }))
    );

    const remaining = totalNeeded - fixoSum;
    setFeedback({
      type: 'success',
      message:
        remaining > 0
          ? `Distribuído entre os supervisores fixos. Faltam ${remaining} serviço(s) para distribuir manualmente entre os supervisores de Expediente.`
          : 'Distribuído entre os supervisores fixos (mês totalmente coberto).',
    });
  };

  const { fixoQuotas, expedienteQuotas } = useMemo(() => {
    const fixos: MemberMonthQuota[] = [];
    const exp: MemberMonthQuota[] = [];
    for (const q of quotas) {
      const member = memberByLeg.get(q.legenda.toUpperCase());
      const isFixo = member ? member.fixo !== false : true;
      if (isFixo) {
        fixos.push(q);
      } else {
        exp.push(q);
      }
    }
    return { fixoQuotas: fixos, expedienteQuotas: exp };
  }, [quotas, memberByLeg]);

  return (
    <div className="space-y-5">
      {/* Top Coverage & Parameters Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">
                Turnos necessários ({schedule.daysInMonth} dias)
              </span>
              <span className="font-mono font-bold text-lg text-slate-900 tabular-nums">
                {totalNeeded}
              </span>
            </div>

            <div>
              <span className="text-xs text-slate-500 block">
                Total distribuído nas cotas
              </span>
              <span className="font-mono font-bold text-lg text-slate-900 tabular-nums">
                {totalAllocated}
              </span>
            </div>

            <div>
              <span className="text-xs text-slate-500 block">
                Saldo de cobertura
              </span>
              <span
                className={`inline-flex items-center gap-1.5 font-mono font-bold text-sm px-2.5 py-1 rounded-md tabular-nums ${
                  gap <= 0
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-red-100 text-red-800'
                }`}
              >
                {gap <= 0 ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5" />
                )}
                <span>
                  {gap === 0
                    ? '0 (Coberto)'
                    : gap > 0
                    ? `Faltam ${gap}`
                    : `Sobra ${Math.abs(gap)}`}
                </span>
              </span>
            </div>
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleDistribute}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Distribuir
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? 'Salvando...' : 'Salvar'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Monthly Distribution Parameters */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-6 text-xs">
          <div className="flex items-center gap-2.5">
            <label
              htmlFor="quant-base-shifts"
              className="font-medium text-slate-700"
            >
              Quantidade base
            </label>
            {isAdmin ? (
              <input
                id="quant-base-shifts"
                type="number"
                min={0}
                max={effectiveMaxSvc}
                step={1}
                value={baseShifts > 0 ? baseShifts : ''}
                onChange={(e) => {
                  const raw = e.target.value;
                  setFeedback(null);
                  if (raw === '') {
                    setBaseShifts(0);
                    return;
                  }
                  const val = Math.round(Number(raw));
                  setBaseShifts(
                    Number.isFinite(val)
                      ? Math.min(effectiveMaxSvc, Math.max(0, val))
                      : 0
                  );
                }}
                className="w-20 px-2.5 py-1.5 text-center font-mono font-semibold tabular-nums rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none"
              />
            ) : (
              <span className="font-mono font-semibold tabular-nums px-2.5 py-1 rounded bg-slate-100 text-slate-900">
                {baseShifts > 0 ? baseShifts : '—'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <label
              htmlFor="quant-unavail-per-shift"
              className="font-medium text-slate-700"
            >
              Indisponibilidades / serviço
            </label>
            {isAdmin ? (
              <select
                id="quant-unavail-per-shift"
                value={unavailPerShift}
                onChange={(e) => {
                  setFeedback(null);
                  setUnavailPerShift(Number(e.target.value) === 4 ? 4 : 5);
                }}
                className="px-2.5 py-1.5 font-mono font-semibold rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none"
              >
                <option value={4}>4 dias</option>
                <option value={5}>5 dias</option>
              </select>
            ) : (
              <span className="font-mono font-semibold tabular-nums px-2.5 py-1 rounded bg-slate-100 text-slate-900">
                {unavailPerShift} dias
              </span>
            )}
          </div>
        </div>
      </div>

      {!hasHistory && isAdmin && !hasSnapshot && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Esta escala ainda não tem a foto do efetivo congelada. Congele agora
              para preservar este mês contra alterações futuras nos usuários.
            </span>
          </div>
          <button
            type="button"
            disabled={isUpdatingSnapshot}
            onClick={() => void handleFreezeSnapshot()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>
              {isUpdatingSnapshot ? 'Congelando...' : 'Congelar efetivo do mês'}
            </span>
          </button>
        </div>
      )}

      {!hasHistory && isAdmin && snapshotDiffersFromProjected && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-indigo-950">
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw className="w-4 h-4 text-indigo-700 shrink-0" />
            <span>
              O efetivo atual ou as movimentações programadas até este mês diferem
              da foto salva neste rascunho.
            </span>
          </div>
          <button
            type="button"
            disabled={isUpdatingSnapshot}
            onClick={() => void handleRefreshSnapshot()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>
              {isUpdatingSnapshot ? 'Atualizando...' : 'Atualizar efetivo do mês'}
            </span>
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs font-medium ${
            feedback.type === 'warning'
              ? 'border-amber-200 bg-amber-50 text-amber-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Matrix Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Cotas e mapa mensal de indisponibilidades
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Use &ldquo;Distribuir&rdquo; para calcular automaticamente as cotas
              dos supervisores fixos e ajuste manualmente os supervisores de
              Expediente.
            </p>
          </div>
          {!hasHistory && hasSnapshot && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Lock className="w-3 h-3 text-teal-700" />
              <span>Efetivo congelado ({schedule.rosterSnapshot!.length})</span>
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">Militar</th>
                <th className="py-2.5 px-2 text-center w-20">Meta</th>
                {Array.from({ length: schedule.daysInMonth }).map((_, idx) => {
                  const d = idx + 1;
                  const wknd = isWeekendDay(schedule.year, schedule.month, d);
                  const wd = getWeekdayNumber(schedule.year, schedule.month, d);
                  const isSat = wd === 7;
                  const isSun = wd === 1;
                  return (
                    <th
                      key={d}
                      className={`py-2 px-1 text-center font-mono w-7 min-w-[28px] ${
                        wknd ? 'bg-rose-100/80 text-rose-900' : ''
                      } ${isSat ? 'border-l border-rose-200/70' : ''} ${
                        isSun ? 'border-r border-rose-200/70' : ''
                      }`}
                    >
                      {d}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[
                {
                  key: 'fixos',
                  label: 'Fixos da escala',
                  items: fixoQuotas,
                  headerClass: 'bg-slate-100/80 text-slate-600',
                },
                {
                  key: 'expediente',
                  label: 'Expediente',
                  items: expedienteQuotas,
                  headerClass: 'bg-amber-50/70 text-amber-800',
                },
              ]
                .filter((group) => group.items.length > 0)
                .map((group) => (
                  <React.Fragment key={group.key}>
                    <tr className={`border-y border-slate-200 ${group.headerClass}`}>
                      <td
                        colSpan={2 + schedule.daysInMonth}
                        className="py-1.5 px-4 text-[11px] font-semibold uppercase tracking-wide"
                      >
                        {group.label}
                      </td>
                    </tr>
                    {group.items.map((q) => {
                      const member = memberByLeg.get(q.legenda.toUpperCase());

                      return (
                        <tr key={q.legenda} className="hover:bg-slate-50/70">
                          <td className="py-2 px-4 whitespace-nowrap">
                            <span className="font-mono font-bold text-teal-800 mr-2">
                              {q.legenda}
                            </span>
                            <span className="font-medium text-slate-900">
                              {member
                                ? `${member.grad} ${member.nomeGuerra}`
                                : q.legenda}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            {isAdmin ? (
                              <input
                                type="number"
                                min={0}
                                max={31}
                                value={q.targetShifts}
                                onChange={(e) =>
                                  updateQuota(q.legenda, {
                                    targetShifts: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  })
                                }
                                aria-label={`Meta de ${q.legenda}`}
                                className="w-14 px-1.5 py-1 text-center font-mono tabular-nums rounded border border-slate-200 bg-white focus:border-teal-600 focus:outline-none"
                              />
                            ) : (
                              <span className="font-mono tabular-nums font-semibold">
                                {q.targetShifts}
                              </span>
                            )}
                          </td>
                          {(() => {
                            const getRegInd = (dayNum: number) => {
                              const iso = formatIsoDate(
                                schedule.year,
                                schedule.month,
                                dayNum
                              );
                              const matching = unavailabilities.filter(
                                (u) =>
                                  isUnavailabilityActive(u) &&
                                  matchesUnavailabilityMember(
                                    u,
                                    q.legenda,
                                    member?.id
                                  ) &&
                                  u.startDate <= iso &&
                                  iso <= u.endDate
                              );
                              return (
                                matching.find(
                                  (u) => u.situation !== 'previsto'
                                ) || matching[0]
                              );
                            };

                            const cells: React.ReactNode[] = [];
                            let day = 1;
                            let prevWasBar = false;

                            while (day <= schedule.daysInMonth) {
                              const regInd = getRegInd(day);
                              if (regInd) {
                                const regSit =
                                  regInd.situation === 'previsto'
                                    ? 'previsto'
                                    : 'confirmado';
                                let span = 1;
                                while (day + span <= schedule.daysInMonth) {
                                  const nextReg = getRegInd(day + span);
                                  const nextSit =
                                    nextReg?.situation === 'previsto'
                                      ? 'previsto'
                                      : 'confirmado';
                                  if (
                                    nextReg &&
                                    nextSit === regSit &&
                                    nextReg.reason === regInd.reason &&
                                    (nextReg.details || '') ===
                                      (regInd.details || '')
                                  ) {
                                    span++;
                                  } else {
                                    break;
                                  }
                                }
                                const letter = regInd.reason
                                  .charAt(0)
                                  .toUpperCase();
                                const sitLabel =
                                  regSit === 'previsto'
                                    ? 'Previsto'
                                    : 'Confirmado';
                                const tooltip = `${regInd.reason} (${sitLabel})${
                                  regInd.details ? ` — ${regInd.details}` : ''
                                }`;
                                const startWd = getWeekdayNumber(
                                  schedule.year,
                                  schedule.month,
                                  day
                                );
                                const endWd = getWeekdayNumber(
                                  schedule.year,
                                  schedule.month,
                                  day + span - 1
                                );

                                cells.push(
                                  <td
                                    key={`reg-${day}`}
                                    colSpan={span}
                                    className={`py-1 px-0 text-center ${
                                      prevWasBar ? 'pl-[1px]' : ''
                                    } ${
                                      startWd === 7
                                        ? 'border-l border-rose-200/70'
                                        : ''
                                    } ${
                                      endWd === 1
                                        ? 'border-r border-rose-200/70'
                                        : ''
                                    }`}
                                  >
                                    <div
                                      title={tooltip}
                                      className={`w-full h-6 rounded text-[10px] font-mono font-bold flex items-center justify-center select-none ${
                                        regSit === 'previsto'
                                          ? 'bg-orange-100 text-orange-800 border border-orange-200'
                                          : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                      }`}
                                    >
                                      {letter}
                                    </div>
                                  </td>
                                );
                                prevWasBar = true;
                                day += span;
                                continue;
                              }

                              const currDay = day;
                              const wd = getWeekdayNumber(
                                schedule.year,
                                schedule.month,
                                currDay
                              );
                              cells.push(
                                <td
                                  key={currDay}
                                  className={`py-1 px-0 h-8 ${
                                    wd === 7
                                      ? 'border-l border-rose-200/70'
                                      : ''
                                  } ${
                                    wd === 1
                                      ? 'border-r border-rose-200/70'
                                      : ''
                                  }`}
                                />
                              );
                              prevWasBar = false;
                              day += 1;
                            }

                            return cells;
                          })()}
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
          <span className="font-semibold text-slate-700">Situação:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 h-3.5 rounded bg-emerald-100 border border-emerald-200" />
            <span>Confirmado</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 h-3.5 rounded bg-orange-100 border border-orange-200" />
            <span>Previsto</span>
          </span>
          <span className="text-slate-300">|</span>
          <span className="font-semibold text-slate-700">Motivo:</span>
          {UNAVAILABILITY_REASONS.map((reason) => (
            <span key={reason} className="inline-flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-600 text-white font-mono font-bold text-[10px]">
                {reason.charAt(0).toUpperCase()}
              </span>
              <span>{reason}</span>
            </span>
          ))}
          <span className="text-slate-400">
            (T, I, P e O não descontam da meta de serviços)
          </span>
        </div>
      </div>
    </div>
  );
};

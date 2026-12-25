import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  Check,
  Info,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  MonthlySchedule,
  PermutaRecord,
  PermutaType,
  RosterFull,
  UnavailabilityRecord,
} from '../../types/escala';
import {
  DEFAULT_EFETIVO_TURNO1_ID,
  DEFAULT_EFETIVO_TURNO2_ID,
  normalizeEfetivo,
} from '../../types/escala';
import {
  addDaysIso,
  formatIsoDate,
  getWeekdayShortPt,
  isUnavailabilityActive,
} from '../../lib/scheduleEngine';
import { PermutaImpactStrip } from './PermutaImpactStrip';

interface PermutasViewProps {
  months: MonthlySchedule[];
  selectedMonthKey: string;
  roster: RosterFull[];
  unavailabilities: UnavailabilityRecord[];
  permutas: PermutaRecord[];
  isAdmin: boolean;
  userUid: string;
  userLegenda: string;
  userLabel?: string;
  dualTeamMode?: boolean;
  turno1Label?: string;
  turno2Label?: string;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
  onCreatePermuta: (payload: {
    type: PermutaType;
    requesterLegenda: string;
    requesterMemberId?: string;
    fromMonthKey: string;
    fromDay: number;
    fromDate: string;
    targetLegenda: string;
    targetMemberId?: string;
    toMonthKey: string;
    toDay: number;
    toDate: string;
    reason: string;
    efetivo?: string;
  }) => Promise<string | null>;
  onAcceptPermuta: (item: PermutaRecord) => Promise<string | null>;
  onRejectPermuta: (item: PermutaRecord) => Promise<void>;
  onCancelPermuta: (item: PermutaRecord) => Promise<void>;
  onAcknowledgePermuta: (item: PermutaRecord) => Promise<void>;
  onUndoPermuta: (item: PermutaRecord) => Promise<string | null>;
  onSyncPermutaCalendar: (item: PermutaRecord) => Promise<string | null>;
}

interface ShiftOption {
  key: string; // YYYY-MM-DD|SLOT|LEG
  slot: 1 | 2;
  efetivoId: string;
  monthKey: string;
  year: number;
  month: number;
  day: number;
  isoDate: string;
  weekday: string;
  legenda: string;
  memberId?: string;
  monthStatus: MonthlySchedule['status'];
}

interface SupervisorChoice {
  key: string; // SLOT|LEG
  slot: 1 | 2;
  efetivoId: string;
  legenda: string;
  memberId?: string;
  label: string;
  ant: number;
}

const MONTH_SHORT_LOWER_PT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateBr(iso: string): string {
  const p = iso.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

function formatDateShortBr(iso: string): string {
  const p = iso.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}` : iso;
}

function formatDaySelectLabel(day: number, month: number, weekday: string): string {
  const dd = String(day).padStart(2, '0');
  const mon = MONTH_SHORT_LOWER_PT[month - 1] || String(month).padStart(2, '0');
  return `${dd}/${mon} ${weekday}`;
}

export const PermutasView: React.FC<PermutasViewProps> = ({
  months,
  selectedMonthKey,
  roster,
  unavailabilities,
  permutas,
  isAdmin,
  userUid,
  userLegenda,
  dualTeamMode = false,
  turno1Label = 'IOP',
  turno2Label = 'COM',
  turno1EfetivoId = DEFAULT_EFETIVO_TURNO1_ID,
  turno2EfetivoId = DEFAULT_EFETIVO_TURNO2_ID,
  onCreatePermuta,
  onAcceptPermuta,
  onRejectPermuta,
  onCancelPermuta,
  onAcknowledgePermuta,
  onUndoPermuta,
  onSyncPermutaCalendar,
}) => {
  const todayIso = useMemo(() => getTodayIsoLocal(), []);
  const t1EfNorm = normalizeEfetivo(turno1EfetivoId);
  const t2EfNorm = normalizeEfetivo(turno2EfetivoId);

  const activeDutySupervisors = useMemo(
    () =>
      roster
        .filter((m) => m.active && m.sup !== false && m.legenda.trim() !== '')
        .sort((a, b) => a.ant - b.ant),
    [roster]
  );

  const memberById = useMemo(() => {
    const map = new Map<string, RosterFull>();
    for (const m of roster) {
      map.set(m.id, m);
    }
    return map;
  }, [roster]);

  const memberByLeg = useMemo(() => {
    const map = new Map<string, RosterFull>();
    for (const m of roster) {
      const leg = m.legenda.trim().toUpperCase();
      if (leg) map.set(leg, m);
    }
    return map;
  }, [roster]);

  const memberByEfetivoAndLeg = useMemo(() => {
    const map = new Map<string, RosterFull>();
    for (const m of roster) {
      const leg = m.legenda.trim().toUpperCase();
      const ef = normalizeEfetivo(m.efetivo);
      if (leg && ef) map.set(`${ef}::${leg}`, m);
    }
    return map;
  }, [roster]);

  const resolveMember = (
    leg: string,
    memberId?: string,
    efetivoId?: string
  ): RosterFull | undefined => {
    if (memberId) {
      const byId = memberById.get(memberId);
      if (byId) return byId;
    }
    const clean = leg.trim().toUpperCase();
    const ef = normalizeEfetivo(efetivoId);
    if (clean && ef) {
      const byEf = memberByEfetivoAndLeg.get(`${ef}::${clean}`);
      if (byEf) return byEf;
    }
    return memberByLeg.get(clean);
  };

  const formatSupName = (
    leg: string,
    fallbackName?: string,
    memberId?: string,
    efetivoId?: string
  ) => {
    const m = resolveMember(leg, memberId, efetivoId);
    if (m) return `${m.grad} ${m.nomeGuerra}`.trim();
    return fallbackName || leg.trim().toUpperCase();
  };

  const getTeamPrefix = (slot: 1 | 2) => {
    if (!dualTeamMode) return '';
    return `[${slot === 2 ? turno2Label : turno1Label}] `;
  };

  // All non-archived shifts from today onwards within the selected month
  const allUpcomingShifts = useMemo(() => {
    const list: ShiftOption[] = [];
    const sortedMonths = [...months]
      .filter(
        (m) =>
          m.status !== 'archived' &&
          (!selectedMonthKey || m.monthKey === selectedMonthKey)
      )
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey));

    for (const m of sortedMonths) {
      const sortedDays = [...m.days].sort((a, b) => a.day - b.day);
      for (const row of sortedDays) {
        const isoDate = formatIsoDate(m.year, m.month, row.day);
        if (isoDate < todayIso) continue;
        const weekday = getWeekdayShortPt(m.year, m.month, row.day);

        const slotEntries: Array<{
          slot: 1 | 2;
          efetivoId: string;
          leg: string;
          memberId?: string;
        }> = [];

        const leg1 = (row.turno1 || '').trim().toUpperCase();
        if (leg1) {
          slotEntries.push({
            slot: 1,
            efetivoId: dualTeamMode ? t1EfNorm : '',
            leg: leg1,
            memberId: row.turno1MemberId,
          });
        }
        const leg2 = (row.turno2 || '').trim().toUpperCase();
        if (leg2) {
          slotEntries.push({
            slot: 2,
            efetivoId: dualTeamMode ? t2EfNorm : '',
            leg: leg2,
            memberId: row.turno2MemberId,
          });
        }

        for (const entry of slotEntries) {
          list.push({
            key: `${isoDate}|${entry.slot}|${entry.leg}`,
            slot: entry.slot,
            efetivoId: entry.efetivoId,
            monthKey: m.monthKey,
            year: m.year,
            month: m.month,
            day: row.day,
            isoDate,
            weekday,
            legenda: entry.leg,
            memberId: entry.memberId,
            monthStatus: m.status,
          });
        }
      }
    }
    return list;
  }, [months, selectedMonthKey, todayIso, dualTeamMode, t1EfNorm, t2EfNorm]);

  // Supervisors who have at least one upcoming shift (today onwards)
  const scheduledSupervisors = useMemo(() => {
    const map = new Map<string, SupervisorChoice>();
    for (const s of allUpcomingShifts) {
      const choiceKey = `${s.slot}|${s.legenda}`;
      if (map.has(choiceKey)) continue;
      const m = resolveMember(s.legenda, s.memberId, s.efetivoId);
      const baseLabel = m
        ? `${m.grad} ${m.nomeGuerra}`.trim() || s.legenda
        : s.legenda;
      map.set(choiceKey, {
        key: choiceKey,
        slot: s.slot,
        efetivoId: s.efetivoId || normalizeEfetivo(m?.efetivo),
        legenda: s.legenda,
        memberId: m?.id || s.memberId,
        label: `${getTeamPrefix(s.slot)}${baseLabel}`,
        ant: m?.ant ?? 999,
      });
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        (dualTeamMode ? b.slot - a.slot : 0) ||
        a.ant - b.ant ||
        a.legenda.localeCompare(b.legenda)
    );
  }, [allUpcomingShifts, dualTeamMode, memberById, memberByLeg, memberByEfetivoAndLeg, turno1Label, turno2Label]);

  const myLeg = userLegenda.trim().toUpperCase();

  const defaultRequesterKey = useMemo(() => {
    if (myLeg) {
      const ownChoice = scheduledSupervisors.find((s) => s.legenda === myLeg);
      if (ownChoice) return ownChoice.key;
    }
    return scheduledSupervisors[0]?.key || '';
  }, [myLeg, scheduledSupervisors]);

  const [swapType, setSwapType] = useState<PermutaType>('casada');
  const [selectedRequesterKey, setSelectedRequesterKey] = useState<string>(
    defaultRequesterKey
  );
  const [fromShiftKey, setFromShiftKey] = useState<string>('');
  const [targetChoiceKey, setTargetChoiceKey] = useState<string>('');
  const [toShiftKey, setToShiftKey] = useState<string>('');
  const [reason, setReason] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formFeedback, setFormFeedback] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);

  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'approved' | 'closed'
  >('all');
  const [onlyMine, setOnlyMine] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmUndoId, setConfirmUndoId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setFromShiftKey('');
    setTargetChoiceKey('');
    setToShiftKey('');
    setFormError(null);
    setFormFeedback(null);
  }, [selectedMonthKey]);

  const effectiveRequesterChoice = useMemo(() => {
    return (
      scheduledSupervisors.find((s) => s.key === selectedRequesterKey) ||
      scheduledSupervisors.find((s) => s.key === defaultRequesterKey) ||
      null
    );
  }, [scheduledSupervisors, selectedRequesterKey, defaultRequesterKey]);

  // Days Substituído can leave
  const requesterShifts = useMemo(() => {
    if (!effectiveRequesterChoice) return [];
    return allUpcomingShifts.filter(
      (s) =>
        s.slot === effectiveRequesterChoice.slot &&
        s.legenda === effectiveRequesterChoice.legenda
    );
  }, [allUpcomingShifts, effectiveRequesterChoice]);

  const selectedFromShift = useMemo(
    () => requesterShifts.find((s) => s.key === fromShiftKey) || null,
    [requesterShifts, fromShiftKey]
  );

  // Substituto options (always within the same team/slot as Substituído)
  const substituteOptions = useMemo((): SupervisorChoice[] => {
    if (!effectiveRequesterChoice) return [];
    if (swapType === 'casada') {
      if (!selectedFromShift) return [];
      const keysInSameMonth = new Set<string>();
      for (const s of allUpcomingShifts) {
        if (
          s.slot === effectiveRequesterChoice.slot &&
          s.monthKey === selectedFromShift.monthKey &&
          s.legenda !== effectiveRequesterChoice.legenda &&
          s.isoDate !== selectedFromShift.isoDate
        ) {
          keysInSameMonth.add(`${s.slot}|${s.legenda}`);
        }
      }
      return scheduledSupervisors.filter((s) => keysInSameMonth.has(s.key));
    }

    const reqEf = effectiveRequesterChoice.efetivoId;
    return activeDutySupervisors
      .filter((m) => {
        const leg = m.legenda.trim().toUpperCase();
        if (!leg || leg === effectiveRequesterChoice.legenda) return false;
        if (dualTeamMode && reqEf) {
          return normalizeEfetivo(m.efetivo) === reqEf;
        }
        return true;
      })
      .map((m) => {
        const leg = m.legenda.trim().toUpperCase();
        const displayName = `${m.grad} ${m.nomeGuerra}`.trim() || leg;
        return {
          key: `${effectiveRequesterChoice.slot}|${leg}`,
          slot: effectiveRequesterChoice.slot,
          efetivoId: normalizeEfetivo(m.efetivo) || reqEf,
          legenda: leg,
          memberId: m.id,
          label: `${getTeamPrefix(effectiveRequesterChoice.slot)}${displayName}`,
          ant: m.ant,
        };
      });
  }, [
    swapType,
    selectedFromShift,
    allUpcomingShifts,
    scheduledSupervisors,
    activeDutySupervisors,
    effectiveRequesterChoice,
    dualTeamMode,
    turno1Label,
    turno2Label,
  ]);

  const effectiveTargetChoice = useMemo(
    () => substituteOptions.find((o) => o.key === targetChoiceKey) || null,
    [substituteOptions, targetChoiceKey]
  );

  // For troca casada: days where the chosen substitute is scheduled in the SAME MONTH
  const targetShifts = useMemo(() => {
    if (
      swapType !== 'casada' ||
      !effectiveTargetChoice ||
      !selectedFromShift
    ) {
      return [];
    }
    return allUpcomingShifts.filter(
      (s) =>
        s.slot === effectiveTargetChoice.slot &&
        s.legenda === effectiveTargetChoice.legenda &&
        s.monthKey === selectedFromShift.monthKey &&
        s.isoDate !== selectedFromShift.isoDate
    );
  }, [swapType, effectiveTargetChoice, allUpcomingShifts, selectedFromShift]);

  const selectedToShift = useMemo(
    () => targetShifts.find((s) => s.key === toShiftKey) || null,
    [targetShifts, toShiftKey]
  );

  // Map every scheduled date -> slot|legenda keys for dobra check
  const scheduledKeysByIso = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const m of months) {
      for (const row of m.days) {
        const iso = formatIsoDate(m.year, m.month, row.day);
        const set = map.get(iso) || new Set<string>();
        const t1 = row.turno1.trim().toUpperCase();
        const t2 = row.turno2.trim().toUpperCase();
        if (t1) set.add(`1|${t1}`);
        if (t2) set.add(`2|${t2}`);
        if (set.size > 0) map.set(iso, set);
      }
    }
    return map;
  }, [months]);

  // Live conflict warnings (unavailability / dobra)
  const previewWarnings = useMemo(() => {
    const warnings: string[] = [];
    if (
      !selectedFromShift ||
      !effectiveRequesterChoice ||
      !effectiveTargetChoice
    ) {
      return warnings;
    }

    const checkPersonOnDate = (
      person: SupervisorChoice,
      isoDate: string,
      ignoreIsoDate?: string
    ) => {
      const name = formatSupName(
        person.legenda,
        undefined,
        person.memberId,
        person.efetivoId
      );
      const unav = unavailabilities.find(
        (u) =>
          isUnavailabilityActive(u) &&
          ((person.memberId && u.memberId === person.memberId) ||
            (!u.memberId &&
              u.legenda.trim().toUpperCase() === person.legenda)) &&
          u.startDate <= isoDate &&
          u.endDate >= isoDate
      );
      if (unav) {
        warnings.push(
          `${name} possui indisponibilidade (${unav.reason}) em ${formatDateBr(
            isoDate
          )}.`
        );
      }

      const prev1Iso = addDaysIso(isoDate, -1);
      const next1Iso = addDaysIso(isoDate, 1);
      const prev2Iso = addDaysIso(isoDate, -2);
      const next2Iso = addDaysIso(isoDate, 2);
      const personSlotKey = `${person.slot}|${person.legenda}`;

      const dobraDates: string[] = [];
      if (
        prev1Iso !== ignoreIsoDate &&
        scheduledKeysByIso.get(prev1Iso)?.has(personSlotKey)
      ) {
        dobraDates.push(formatDateShortBr(prev1Iso));
      }
      if (
        next1Iso !== ignoreIsoDate &&
        scheduledKeysByIso.get(next1Iso)?.has(personSlotKey)
      ) {
        dobraDates.push(formatDateShortBr(next1Iso));
      }
      if (dobraDates.length > 0) {
        warnings.push(
          `${name} ficará com serviço em dias consecutivos (dobra) em ${formatDateBr(
            isoDate
          )} (escalado em ${dobraDates.join(' e ')}).`
        );
      }

      const shortRestDates: string[] = [];
      if (
        prev2Iso !== ignoreIsoDate &&
        scheduledKeysByIso.get(prev2Iso)?.has(personSlotKey)
      ) {
        shortRestDates.push(formatDateShortBr(prev2Iso));
      }
      if (
        next2Iso !== ignoreIsoDate &&
        scheduledKeysByIso.get(next2Iso)?.has(personSlotKey)
      ) {
        shortRestDates.push(formatDateShortBr(next2Iso));
      }
      if (shortRestDates.length > 0) {
        warnings.push(
          `${name} ficará com folga inferior a 2 dias (intervalo de apenas 1 dia) em ${formatDateBr(
            isoDate
          )} (escalado em ${shortRestDates.join(' e ')}).`
        );
      }

      if (scheduledKeysByIso.get(isoDate)?.has(personSlotKey)) {
        warnings.push(
          `${name} já está escalado em ${formatDateBr(isoDate)}.`
        );
      }
    };

    checkPersonOnDate(
      effectiveTargetChoice,
      selectedFromShift.isoDate,
      swapType === 'casada' ? selectedToShift?.isoDate : undefined
    );

    if (swapType === 'casada' && selectedToShift) {
      checkPersonOnDate(
        effectiveRequesterChoice,
        selectedToShift.isoDate,
        selectedFromShift.isoDate
      );
    }

    return warnings;
  }, [
    selectedFromShift,
    selectedToShift,
    swapType,
    effectiveTargetChoice,
    effectiveRequesterChoice,
    unavailabilities,
    scheduledKeysByIso,
    memberById,
    memberByLeg,
    memberByEfetivoAndLeg,
  ]);

  // Live preview record for PermutaImpactStrip (Substituto perspective)
  const previewPermuta = useMemo((): PermutaRecord | null => {
    if (
      !effectiveRequesterChoice ||
      !selectedFromShift ||
      !effectiveTargetChoice
    ) {
      return null;
    }
    if (swapType === 'casada' && !selectedToShift) {
      return null;
    }
    return {
      id: 'preview',
      type: swapType,
      efetivo: effectiveRequesterChoice.efetivoId || undefined,
      requesterUid: userUid,
      requesterEmail: '',
      requesterName: formatSupName(
        effectiveRequesterChoice.legenda,
        undefined,
        effectiveRequesterChoice.memberId,
        effectiveRequesterChoice.efetivoId
      ),
      requesterLegenda: effectiveRequesterChoice.legenda,
      requesterMemberId: effectiveRequesterChoice.memberId,
      fromMonthKey: selectedFromShift.monthKey,
      fromDay: selectedFromShift.day,
      fromDate: selectedFromShift.isoDate,
      targetLegenda: effectiveTargetChoice.legenda,
      targetMemberId: effectiveTargetChoice.memberId,
      targetName: formatSupName(
        effectiveTargetChoice.legenda,
        undefined,
        effectiveTargetChoice.memberId,
        effectiveTargetChoice.efetivoId
      ),
      targetEmail: '',
      toMonthKey: swapType === 'casada' ? selectedToShift!.monthKey : '',
      toDay: swapType === 'casada' ? selectedToShift!.day : 0,
      toDate: swapType === 'casada' ? selectedToShift!.isoDate : '',
      reason: '',
      status: 'pending',
      respondedByUid: '',
      respondedByName: '',
      respondedByRole: '',
      responseNote: '',
      calendarSyncStatus: 'not_needed',
      calendarSyncNote: '',
      createdAt: null,
      updatedAt: null,
    };
  }, [
    effectiveRequesterChoice,
    selectedFromShift,
    effectiveTargetChoice,
    swapType,
    selectedToShift,
    userUid,
    memberById,
    memberByLeg,
    memberByEfetivoAndLeg,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormFeedback(null);

    if (!effectiveRequesterChoice) {
      setFormError('Selecione o supervisor substituído.');
      return;
    }
    if (!selectedFromShift) {
      setFormError('Selecione o dia em "Sair de".');
      return;
    }
    if (!effectiveTargetChoice) {
      setFormError('Selecione o substituto.');
      return;
    }
    if (effectiveTargetChoice.legenda === effectiveRequesterChoice.legenda) {
      setFormError('Selecione outro supervisor como substituto.');
      return;
    }

    if (swapType === 'casada') {
      if (!selectedToShift) {
        setFormError('Selecione o dia do substituto para a troca casada.');
        return;
      }
      if (selectedToShift.monthKey !== selectedFromShift.monthKey) {
        setFormError('A troca casada só pode ser feita dentro do mesmo mês.');
        return;
      }
      if (selectedToShift.isoDate === selectedFromShift.isoDate) {
        setFormError('Os dias da troca casada devem ser diferentes.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const msg = await onCreatePermuta({
        type: swapType,
        requesterLegenda: effectiveRequesterChoice.legenda,
        requesterMemberId: effectiveRequesterChoice.memberId,
        fromMonthKey: selectedFromShift.monthKey,
        fromDay: selectedFromShift.day,
        fromDate: selectedFromShift.isoDate,
        targetLegenda: effectiveTargetChoice.legenda,
        targetMemberId: effectiveTargetChoice.memberId,
        toMonthKey: swapType === 'casada' ? selectedToShift!.monthKey : '',
        toDay: swapType === 'casada' ? selectedToShift!.day : 0,
        toDate: swapType === 'casada' ? selectedToShift!.isoDate : '',
        reason,
        efetivo: effectiveRequesterChoice.efetivoId || undefined,
      });

      setFromShiftKey('');
      setTargetChoiceKey('');
      setToShiftKey('');
      setReason('');
      setFormFeedback({
        type: msg && msg.includes('pendente') ? 'warning' : 'success',
        text:
          msg ||
          'Solicitação de permuta enviada! Ela já aparece na Home do administrador e do escalante para aprovação.',
      });
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Erro ao solicitar permuta.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (
    item: PermutaRecord,
    action: 'accept' | 'reject' | 'cancel' | 'sync' | 'ack' | 'undo'
  ) => {
    setBusyId(item.id);
    setActionNotice(null);
    try {
      if (action === 'accept') {
        const msg = await onAcceptPermuta(item);
        setActionNotice({
          type: msg && msg.includes('pendente') ? 'warning' : 'success',
          text: msg || 'Permuta aprovada e escala atualizada com sucesso.',
        });
      } else if (action === 'reject') {
        await onRejectPermuta(item);
        setActionNotice({
          type: 'success',
          text: 'Solicitação de permuta recusada. Os envolvidos foram notificados.',
        });
      } else if (action === 'cancel') {
        await onCancelPermuta(item);
        setActionNotice({
          type: 'success',
          text: 'Solicitação de permuta cancelada.',
        });
      } else if (action === 'ack') {
        await onAcknowledgePermuta(item);
        setActionNotice({
          type: 'success',
          text: 'Ciência registrada com sucesso.',
        });
      } else if (action === 'undo') {
        const msg = await onUndoPermuta(item);
        setConfirmUndoId(null);
        setActionNotice({
          type:
            msg && (msg.includes('pendente') || msg.includes('pendência'))
              ? 'warning'
              : 'success',
          text:
            msg ||
            'Permuta desfeita, registro excluído e escala restaurada com sucesso.',
        });
      } else if (action === 'sync') {
        const msg = await onSyncPermutaCalendar(item);
        setActionNotice({
          type: msg && msg.includes('Erro') ? 'error' : 'success',
          text: msg || 'Google Calendar atualizado com os novos turnos.',
        });
      }
    } catch (err: unknown) {
      setActionNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao processar ação na permuta.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const filteredPermutas = useMemo(() => {
    return permutas.filter((item) => {
      if (statusFilter === 'pending' && item.status !== 'pending') return false;
      if (statusFilter === 'approved' && item.status !== 'approved')
        return false;
      if (
        statusFilter === 'closed' &&
        item.status !== 'rejected' &&
        item.status !== 'cancelled'
      ) {
        return false;
      }
      if (onlyMine) {
        const involvesMe =
          item.requesterUid === userUid ||
          item.solicitanteUid === userUid ||
          (myLeg !== '' &&
            (item.requesterLegenda === myLeg ||
              item.targetLegenda === myLeg ||
              item.solicitanteLegenda === myLeg));
        if (!involvesMe) return false;
      }
      return true;
    });
  }, [permutas, statusFilter, onlyMine, userUid, myLeg]);

  const canUseForm = scheduledSupervisors.length > 0;

  return (
    <div className="space-y-6">
      {/* Formulário */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ArrowLeftRight
              className="w-4 h-4 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Solicitar permuta
            </h2>
          </div>

          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
            role="tablist"
            aria-label="Tipo de troca"
          >
            <button
              type="button"
              role="tab"
              aria-selected={swapType === 'casada'}
              onClick={() => {
                setSwapType('casada');
                setTargetChoiceKey('');
                setToShiftKey('');
                setFormError(null);
                setFormFeedback(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                swapType === 'casada'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Troca casada
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={swapType === 'simples'}
              onClick={() => {
                setSwapType('simples');
                setTargetChoiceKey('');
                setToShiftKey('');
                setFormError(null);
                setFormFeedback(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                swapType === 'simples'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Troca simples
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* Aviso obrigatório da chefia */}
          <div className="rounded-lg border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 text-sky-900 flex items-start gap-2">
            <Info
              className="w-4 h-4 text-sky-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              Ao solicitar uma permuta, a chefia entende que as partes
              envolvidas estão cientes e de acordo com a situação.
            </p>
          </div>

          {!canUseForm ? (
            <p className="text-slate-500">
              Nenhum serviço futuro encontrado no mês selecionado para solicitar
              permutas.
            </p>
          ) : (
            <>
              <div
                className={`grid grid-cols-1 md:grid-cols-2 ${
                  swapType === 'casada' ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
                } gap-4`}
              >
                {/* Substituído */}
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Substituído (sai)
                  </label>
                  <select
                    value={effectiveRequesterChoice?.key || ''}
                    onChange={(e) => {
                      setSelectedRequesterKey(e.target.value);
                      setFromShiftKey('');
                      setTargetChoiceKey('');
                      setToShiftKey('');
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
                  >
                    {scheduledSupervisors.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Sair de */}
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Sair de
                  </label>
                  <select
                    value={fromShiftKey}
                    onChange={(e) => {
                      const nextKey = e.target.value;
                      const nextShift =
                        requesterShifts.find((s) => s.key === nextKey) || null;
                      setFromShiftKey(nextKey);
                      if (
                        swapType === 'casada' &&
                        (!nextShift ||
                          !selectedFromShift ||
                          nextShift.monthKey !== selectedFromShift.monthKey)
                      ) {
                        setToShiftKey('');
                      } else if (
                        selectedToShift &&
                        nextShift &&
                        nextShift.isoDate === selectedToShift.isoDate
                      ) {
                        setToShiftKey('');
                      }
                    }}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 font-mono"
                  >
                    <option value="">
                      {requesterShifts.length === 0
                        ? 'Sem serviços neste mês'
                        : 'Selecione o dia...'}
                    </option>
                    {requesterShifts.map((s) => (
                      <option key={s.key} value={s.key}>
                        {formatDaySelectLabel(s.day, s.month, s.weekday)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Substituto */}
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Substituto (entra)
                  </label>
                  <select
                    value={effectiveTargetChoice?.key || ''}
                    onChange={(e) => {
                      setTargetChoiceKey(e.target.value);
                      setToShiftKey('');
                    }}
                    disabled={swapType === 'casada' && !selectedFromShift}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">
                      {swapType === 'casada' && !selectedFromShift
                        ? 'Escolha "Sair de" primeiro...'
                        : substituteOptions.length === 0
                        ? swapType === 'casada'
                          ? 'Nenhum disponível neste mês'
                          : 'Nenhum disponível'
                        : 'Selecione o substituto...'}
                    </option>
                    {substituteOptions.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Dia (somente troca casada) */}
                {swapType === 'casada' && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Dia
                    </label>
                    <select
                      value={toShiftKey}
                      onChange={(e) => setToShiftKey(e.target.value)}
                      disabled={!selectedFromShift || !effectiveTargetChoice}
                      required
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 font-mono disabled:bg-slate-50 disabled:text-slate-400"
                    >
                      <option value="">
                        {!selectedFromShift
                          ? 'Escolha "Sair de"...'
                          : !effectiveTargetChoice
                          ? 'Escolha o substituto...'
                          : targetShifts.length === 0
                          ? 'Sem serviços neste mês'
                          : 'Selecione o dia...'}
                      </option>
                      {targetShifts.map((s) => (
                        <option key={s.key} value={s.key}>
                          {formatDaySelectLabel(s.day, s.month, s.weekday)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {previewPermuta && effectiveTargetChoice && (
                <PermutaImpactStrip
                  permuta={previewPermuta}
                  viewerLegenda={effectiveTargetChoice.legenda}
                  months={months}
                  mode="preview"
                  slot={effectiveTargetChoice.slot}
                  subjectName={previewPermuta.targetName}
                />
              )}

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Observação
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={500}
                  placeholder="Motivo ou observação..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 focus:border-teal-600 focus:outline-none"
                />
              </div>

              {previewWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>Atenção — possível conflito detectado:</span>
                  </div>
                  <ul className="list-disc list-inside space-y-0.5 text-amber-800">
                    {previewWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {formError && (
                <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800">
                  {formError}
                </div>
              )}

              {formFeedback && (
                <div
                  className={`p-3 rounded-lg border ${
                    formFeedback.type === 'warning'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {formFeedback.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-slate-500">
                  Envia a solicitação para aprovação do administrador e do
                  escalante na Home.
                </p>
                <button
                  type="submit"
                  disabled={submitting || requesterShifts.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                  )}
                  <span>Solicitar permuta</span>
                </button>
              </div>
            </>
          )}
        </form>
      </section>

      {/* Lista de Permutas */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Permutas registradas
              </h2>
              <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">
                {filteredPermutas.length}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'all' | 'pending' | 'approved' | 'closed'
                  )
                }
                aria-label="Filtrar status de permutas"
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-700"
              >
                <option value="all">Todos os status</option>
                <option value="pending">Pendentes</option>
                <option value="approved">Aprovadas</option>
                <option value="closed">Recusadas / Canceladas</option>
              </select>

              <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyMine}
                  onChange={(e) => setOnlyMine(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Somente minhas</span>
              </label>
            </div>
          </div>

          {actionNotice && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                actionNotice.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : actionNotice.type === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {actionNotice.text}
            </div>
          )}
        </div>

        {filteredPermutas.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nenhuma permuta encontrada para os filtros selecionados.
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80">
            {filteredPermutas.map((item, idx) => {
              const isBusy = busyId === item.id;
              const isSolicitante =
                item.solicitanteUid === userUid ||
                item.requesterUid === userUid;

              const canApproveOrReject = item.status === 'pending' && isAdmin;
              const canCancel =
                item.status === 'pending' && isSolicitante && !isAdmin;
              const needsCalendarAction =
                item.status === 'approved' &&
                (item.calendarSyncStatus === 'pending' ||
                  item.calendarSyncStatus === 'failed') &&
                isAdmin;

              const ackLegs = item.acknowledgedByLegendas || [];
              const involvesMeByLeg =
                myLeg !== '' &&
                (item.requesterLegenda === myLeg ||
                  item.targetLegenda === myLeg ||
                  item.solicitanteLegenda === myLeg);
              const needsMyCiente =
                (item.status === 'approved' || item.status === 'rejected') &&
                involvesMeByLeg &&
                !ackLegs.includes(myLeg);

              const statusLabel =
                item.status === 'pending'
                  ? 'Pendente'
                  : item.status === 'approved'
                  ? 'Aprovada'
                  : item.status === 'rejected'
                  ? 'Recusada'
                  : 'Cancelada';
              const statusClass =
                item.status === 'pending'
                  ? 'text-amber-700'
                  : item.status === 'approved'
                  ? 'text-emerald-700'
                  : item.status === 'rejected'
                  ? 'text-rose-700'
                  : 'text-slate-500';

              const reqLabel = formatSupName(
                item.requesterLegenda,
                item.requesterName,
                item.requesterMemberId,
                item.efetivo
              );
              const tgtLabel = formatSupName(
                item.targetLegenda,
                item.targetName,
                item.targetMemberId,
                item.efetivo
              );
              const solicitanteLabel =
                item.solicitanteName || reqLabel || item.requesterLegenda;

              return (
                <div
                  key={item.id}
                  className={`px-5 py-3.5 transition-colors space-y-2 ${
                    idx % 2 === 1
                      ? 'bg-slate-50/85 hover:bg-slate-100/70'
                      : 'bg-white hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          {item.type === 'casada' ? 'Casada' : 'Simples'}
                        </span>

                        {item.type === 'casada' ? (
                          <span className="font-medium text-slate-900">
                            <strong>{reqLabel}</strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateShortBr(item.fromDate)})
                            </span>{' '}
                            <ArrowLeftRight
                              className="w-3.5 h-3.5 inline text-teal-700 mx-0.5"
                              aria-hidden="true"
                            />{' '}
                            <strong>{tgtLabel}</strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateShortBr(item.toDate)})
                            </span>
                          </span>
                        ) : (
                          <span className="font-medium text-slate-900">
                            <strong>{reqLabel}</strong>{' '}
                            <span className="font-mono text-slate-600 tabular-nums">
                              ({formatDateShortBr(item.fromDate)})
                            </span>{' '}
                            <ArrowRight
                              className="w-3.5 h-3.5 inline text-teal-700 mx-0.5"
                              aria-hidden="true"
                            />{' '}
                            <strong>{tgtLabel}</strong>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                        <span>
                          Solicitante:{' '}
                          <strong className="font-medium text-slate-700">
                            {solicitanteLabel}
                          </strong>
                        </span>
                        {item.reason && (
                          <span className="text-slate-600">
                            · {item.reason}
                          </span>
                        )}
                        {item.respondedByName && item.status !== 'pending' && (
                          <span>
                            ·{' '}
                            {item.status === 'approved'
                              ? 'Aprovada'
                              : item.status === 'rejected'
                              ? 'Recusada'
                              : 'Cancelada'}{' '}
                            por{' '}
                            <strong className="font-medium text-slate-700">
                              {item.respondedByName}
                            </strong>
                          </span>
                        )}
                        {(item.status === 'approved' ||
                          item.status === 'rejected') &&
                          ackLegs.length > 0 && (
                            <span className="text-teal-700 font-medium">
                              · Ciente: {ackLegs.join(', ')}
                            </span>
                          )}
                        {item.status === 'approved' &&
                          item.calendarSyncStatus === 'synced' && (
                            <span className="text-emerald-700 font-medium">
                              · Agenda atualizada
                            </span>
                          )}
                        {item.status === 'approved' &&
                          (item.calendarSyncStatus === 'pending' ||
                            item.calendarSyncStatus === 'failed') && (
                            <span className="text-amber-700 font-medium">
                              · Agenda pendente
                              {item.calendarSyncNote
                                ? ` (${item.calendarSyncNote})`
                                : ''}
                            </span>
                          )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-semibold mr-1 ${statusClass}`}
                      >
                        {statusLabel}
                      </span>

                      {needsMyCiente && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAction(item, 'ack')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                            item.status === 'rejected'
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
                      )}

                      {canApproveOrReject && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAction(item, 'accept')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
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
                            onClick={() => handleAction(item, 'reject')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Recusar</span>
                          </button>
                        </>
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAction(item, 'cancel')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <X className="w-3.5 h-3.5" />
                          )}
                          <span>Cancelar</span>
                        </button>
                      )}

                      {needsCalendarAction && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAction(item, 'sync')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Calendar className="w-3.5 h-3.5" />
                          )}
                          <span>Atualizar Agenda</span>
                        </button>
                      )}

                      {isAdmin &&
                        item.status === 'approved' &&
                        (confirmUndoId === item.id ? (
                          <div className="inline-flex items-center gap-1.5 pl-2 border-l border-slate-200">
                            <span className="text-[11px] font-medium text-rose-700">
                              Desfazer troca?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAction(item, 'undo')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3 h-3" />
                              )}
                              <span>Confirmar</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmUndoId(null)}
                              className="px-2 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmUndoId(item.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                            title="Reverter a troca na escala e excluir este registro"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Desfazer</span>
                          </button>
                        ))}
                    </div>
                  </div>

                  {item.status === 'pending' && isAdmin && (
                    <PermutaImpactStrip
                      permuta={item}
                      viewerLegenda={item.targetLegenda}
                      months={months}
                      mode="preview"
                      subjectName={tgtLabel}
                    />
                  )}

                  {needsMyCiente && item.status === 'approved' && myLeg && (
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
        )}
      </section>
    </div>
  );
};

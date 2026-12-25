import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Moon, Printer, Table2 } from 'lucide-react';
import {
  normalizeEfetivo,
  type GlobalSettings,
  type MonthlySchedule,
  type RosterFull,
  type Service24hConfig,
  type UnavailabilityRecord,
} from '../../types/escala';
import {
  computeMemberStats,
  countsForShiftDiscount,
  formatIsoDate,
  getBrazilHolidayName,
  getExpedienteHoursForWeekday,
  getTodayIsoDate,
  getWeekdayNumber,
  getWeekdayShortPt,
  isRosterMemberActive,
  isUnavailabilityActive,
  isWeekendDay,
  matchesUnavailabilityMember,
  MONTH_ABBR_PT,
} from '../../lib/scheduleEngine';
import { PrintEtapasSheet } from './PrintEtapasSheet';
import {
  PrintAdicionalNoturnoSheet,
  type NightShiftSignerKey,
} from './PrintAdicionalNoturnoSheet';

interface PrintViewProps {
  schedule: MonthlySchedule;
  roster: RosterFull[];
  settings: GlobalSettings;
  service24hConfig: Service24hConfig;
  unavailabilities: UnavailabilityRecord[];
  turno1Label?: string;
  turno2Label?: string;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
}

const CIVIL_GRADUATIONS = new Set(['CV', 'SC']);

function getSafeAnt(ant: number | undefined): number {
  const n = Number(ant);
  return Number.isFinite(n) && n > 0 ? n : 9999;
}

function formatChPt(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.005) {
    return String(Math.round(rounded));
  }
  return rounded.toFixed(1).replace('.', ',');
}

function formatShortBrDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

export const PrintView: React.FC<PrintViewProps> = ({
  schedule,
  roster,
  settings,
  service24hConfig,
  unavailabilities,
  turno1Label = 'IOP',
  turno2Label = 'COM',
  turno1EfetivoId = '',
  turno2EfetivoId = '',
}) => {
  const [printDoc, setPrintDoc] = useState<
    'escala' | 'etapas' | 'adicional_noturno'
  >('escala');
  const [includeAutoObservations, setIncludeAutoObservations] = useState(true);
  const [highlightWeekends, setHighlightWeekends] = useState(false);
  const [selectedCvMemberId, setSelectedCvMemberId] = useState<string>('');
  const [nightDocDateIso, setNightDocDateIso] = useState<string>(() =>
    getTodayIsoDate()
  );
  const [nightSignerKey, setNightSignerKey] =
    useState<NightShiftSignerKey>('chTcst');

  const turno1EfetivoNorm = normalizeEfetivo(turno1EfetivoId);
  const turno2EfetivoNorm = normalizeEfetivo(turno2EfetivoId);

  // Identify CV / SC (civil) supervisors who actually pulled duty shifts in this month
  const cvDutySupervisors = useMemo(() => {
    const byId = new Map<string, RosterFull>();
    const byEfetivoLeg = new Map<string, RosterFull>();
    const byLegenda = new Map<string, RosterFull>();

    const prefer = (existing: RosterFull | undefined, candidate: RosterFull) =>
      !existing ||
      (isRosterMemberActive(candidate) && !isRosterMemberActive(existing));

    for (const m of roster) {
      byId.set(m.id, m);
      const leg = m.legenda.trim().toUpperCase();
      if (!leg) continue;
      if (prefer(byLegenda.get(leg), m)) {
        byLegenda.set(leg, m);
      }
      const ef = normalizeEfetivo(m.efetivo);
      if (ef) {
        const key = `${ef}::${leg}`;
        if (prefer(byEfetivoLeg.get(key), m)) {
          byEfetivoLeg.set(key, m);
        }
      }
    }

    const daysByMemberId = new Map<string, Set<number>>();
    const memberById = new Map<string, RosterFull>();

    const recordShift = (
      day: number,
      rawLegenda: string,
      rawMemberId: string | undefined,
      efetivoNorm: string
    ) => {
      const leg = (rawLegenda || '').trim().toUpperCase();
      const member =
        (rawMemberId ? byId.get(rawMemberId) : undefined) ||
        (efetivoNorm && leg
          ? byEfetivoLeg.get(`${efetivoNorm}::${leg}`)
          : undefined) ||
        (leg ? byLegenda.get(leg) : undefined);
      if (!member) return;
      if (!CIVIL_GRADUATIONS.has((member.grad || '').trim().toUpperCase())) {
        return;
      }

      memberById.set(member.id, member);
      const set = daysByMemberId.get(member.id) || new Set<number>();
      set.add(day);
      daysByMemberId.set(member.id, set);
    };

    for (const d of schedule.days) {
      if ((d.turno1 || '').trim() || d.turno1MemberId) {
        recordShift(d.day, d.turno1, d.turno1MemberId, turno1EfetivoNorm);
      }
      if ((d.turno2 || '').trim() || d.turno2MemberId) {
        recordShift(d.day, d.turno2, d.turno2MemberId, turno2EfetivoNorm);
      }
    }

    const list: Array<{ member: RosterFull; shiftDays: number[] }> = [];
    for (const [id, days] of daysByMemberId.entries()) {
      if (days.size === 0) continue;
      const member = memberById.get(id);
      if (!member) continue;
      list.push({
        member,
        shiftDays: Array.from(days).sort((a, b) => a - b),
      });
    }

    list.sort((a, b) => {
      const antDiff = getSafeAnt(a.member.ant) - getSafeAnt(b.member.ant);
      if (antDiff !== 0) return antDiff;
      return a.member.nomeGuerra.localeCompare(b.member.nomeGuerra);
    });

    return list;
  }, [roster, schedule.days, turno1EfetivoNorm, turno2EfetivoNorm]);

  useEffect(() => {
    if (cvDutySupervisors.length === 0) {
      if (selectedCvMemberId) {
        setSelectedCvMemberId('');
      }
      return;
    }
    if (
      !selectedCvMemberId ||
      !cvDutySupervisors.some((entry) => entry.member.id === selectedCvMemberId)
    ) {
      setSelectedCvMemberId(cvDutySupervisors[0].member.id);
    }
  }, [cvDutySupervisors, selectedCvMemberId]);

  const selectedCvEntry = useMemo(
    () =>
      cvDutySupervisors.find((entry) => entry.member.id === selectedCvMemberId) ||
      cvDutySupervisors[0] ||
      null,
    [cvDutySupervisors, selectedCvMemberId]
  );

  const activeSupervisors = useMemo(() => {
    return roster
      .filter(
        (m) =>
          isRosterMemberActive(m) &&
          m.sup !== false &&
          m.legenda.trim() !== ''
      )
      .sort((a, b) => {
        const legDiff = a.legenda
          .trim()
          .toUpperCase()
          .localeCompare(b.legenda.trim().toUpperCase());
        if (legDiff !== 0) return legDiff;
        const antDiff = getSafeAnt(a.ant) - getSafeAnt(b.ant);
        if (antDiff !== 0) return antDiff;
        return a.nomeGuerra.localeCompare(b.nomeGuerra);
      });
  }, [roster]);

  const expedienteSupervisors = useMemo(
    () => activeSupervisors.filter((m) => m.fixo === false),
    [activeSupervisors]
  );

  // Compute daily EXPEDIENTE list across both teams (non-Fixo, no direct unavailability, not on 24h duty, weekdays excl. holidays)
  const dailyExpediente = useMemo(() => {
    const byDay = new Map<number, string[]>();
    const expDaysByMemberId = new Map<string, number>();
    const expHoursByMemberId = new Map<string, number>();

    for (const d of schedule.days) {
      const wd = getWeekdayNumber(schedule.year, schedule.month, d.day);
      const isWknd = wd === 1 || wd === 7;
      const isHoliday = Boolean(
        getBrazilHolidayName(schedule.year, schedule.month, d.day)
      );
      if (isWknd || isHoliday) {
        byDay.set(d.day, []);
        continue;
      }

      const iso = formatIsoDate(schedule.year, schedule.month, d.day);
      const turno1Leg = (d.turno1 || '').trim().toUpperCase();
      const turno2Leg = (d.turno2 || '').trim().toUpperCase();
      const dayHours = getExpedienteHoursForWeekday(wd, service24hConfig);
      const legs: string[] = [];

      for (const m of expedienteSupervisors) {
        const leg = m.legenda.trim().toUpperCase();
        if (!leg) continue;

        const mEfetivo = normalizeEfetivo(m.efetivo);
        const onTurno1 = d.turno1MemberId
          ? d.turno1MemberId === m.id
          : Boolean(turno1Leg) &&
            leg === turno1Leg &&
            (!turno1EfetivoNorm || mEfetivo === turno1EfetivoNorm);
        const onTurno2 = d.turno2MemberId
          ? d.turno2MemberId === m.id
          : Boolean(turno2Leg) &&
            leg === turno2Leg &&
            (!turno2EfetivoNorm || mEfetivo === turno2EfetivoNorm);

        if (onTurno1 || onTurno2) continue;

        const isDirectUnavail = unavailabilities.some(
          (u) =>
            isUnavailabilityActive(u) &&
            matchesUnavailabilityMember(u, leg, m.id) &&
            u.startDate <= iso &&
            iso <= u.endDate
        );
        if (isDirectUnavail) continue;

        legs.push(leg);
        expDaysByMemberId.set(m.id, (expDaysByMemberId.get(m.id) || 0) + 1);
        expHoursByMemberId.set(
          m.id,
          (expHoursByMemberId.get(m.id) || 0) + dayHours
        );
      }

      byDay.set(d.day, legs);
    }

    return { byDay, expDaysByMemberId, expHoursByMemberId };
  }, [
    schedule.days,
    schedule.year,
    schedule.month,
    expedienteSupervisors,
    unavailabilities,
    service24hConfig,
    turno1EfetivoNorm,
    turno2EfetivoNorm,
  ]);

  // Compute daily FORA (indisponíveis) list across both teams
  const dailyFora = useMemo(() => {
    const byDay = new Map<number, string[]>();
    for (const d of schedule.days) {
      const iso = formatIsoDate(schedule.year, schedule.month, d.day);
      const legs: string[] = [];
      for (const m of activeSupervisors) {
        const leg = m.legenda.trim().toUpperCase();
        if (!leg) continue;
        const isDirectUnavail = unavailabilities.some(
          (u) =>
            isUnavailabilityActive(u) &&
            matchesUnavailabilityMember(u, leg, m.id) &&
            u.startDate <= iso &&
            iso <= u.endDate
        );
        if (isDirectUnavail && !legs.includes(leg)) {
          legs.push(leg);
        }
      }
      byDay.set(d.day, legs);
    }
    return byDay;
  }, [
    schedule.days,
    schedule.year,
    schedule.month,
    activeSupervisors,
    unavailabilities,
  ]);

  const sortedStats = useMemo(() => {
    const raw = computeMemberStats(schedule, roster, settings, {
      dualTeamMode: true,
      turno2EfetivoId: turno2EfetivoNorm || undefined,
    });
    return [...raw]
      .map((st) => {
        const expDays = st.memberId
          ? dailyExpediente.expDaysByMemberId.get(st.memberId) || 0
          : 0;
        const expHours = st.memberId
          ? dailyExpediente.expHoursByMemberId.get(st.memberId) || 0
          : 0;
        const totalHours = st.scheduledShifts * settings.chTurno + expHours;
        return {
          ...st,
          expDays,
          totalHours,
        };
      })
      .sort((a, b) => {
        const legDiff = a.legenda
          .trim()
          .toUpperCase()
          .localeCompare(b.legenda.trim().toUpperCase());
        if (legDiff !== 0) return legDiff;
        const antDiff = getSafeAnt(a.ant) - getSafeAnt(b.ant);
        if (antDiff !== 0) return antDiff;
        return a.nomeGuerra.localeCompare(b.nomeGuerra);
      });
  }, [schedule, roster, settings, dailyExpediente, turno2EfetivoNorm]);

  const efetivoTotal = useMemo(
    () =>
      activeSupervisors.length > 0
        ? activeSupervisors.length
        : settings.efetivoTiop,
    [activeSupervisors.length, settings.efetivoTiop]
  );

  const efetivoEscala = useMemo(
    () => sortedStats.filter((st) => st.scheduledShifts > 0).length,
    [sortedStats]
  );

  const escalanteLabel = useMemo(() => {
    const activeEscalantes = roster
      .filter((m) => isRosterMemberActive(m) && m.role === 'admin')
      .sort((a, b) => {
        const antDiff = getSafeAnt(a.ant) - getSafeAnt(b.ant);
        if (antDiff !== 0) return antDiff;
        return a.nomeGuerra.localeCompare(b.nomeGuerra);
      });

    const senior = activeEscalantes[0];
    if (senior) {
      const label = [senior.grad, senior.esp, senior.nomeGuerra]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (label) return label;
    }
    return settings.escalanteAbrev || settings.escalante || '—';
  }, [roster, settings.escalanteAbrev, settings.escalante]);

  const monthAbbrYear = `${MONTH_ABBR_PT[schedule.month - 1] || ''} / ${
    schedule.year
  }`;
  const monthAbbrSlashYear = `${MONTH_ABBR_PT[schedule.month - 1] || ''}/${
    schedule.year
  }`;
  const monthPadded = String(schedule.month).padStart(2, '0');
  const lastDayPadded = String(schedule.daysInMonth).padStart(2, '0');
  const periodLabel = `01/${monthPadded}/${schedule.year} À ${lastDayPadded}/${monthPadded}/${schedule.year}`;

  const autoObservations = useMemo(() => {
    const monthStart = formatIsoDate(schedule.year, schedule.month, 1);
    const monthEnd = formatIsoDate(
      schedule.year,
      schedule.month,
      schedule.daysInMonth
    );

    const lines: string[] = [];

    // Expediente supervisors
    const expMembers = activeSupervisors.filter((m) => m.fixo === false);
    if (expMembers.length > 0) {
      const expLegs = expMembers
        .map((m) => m.legenda.trim().toUpperCase())
        .join(', ');
      lines.push(`Expediente: ${expLegs}.`);
    }

    // Active formal absences intersecting the month (Férias, Curso, Missão, Atestado)
    for (const member of activeSupervisors) {
      const leg = member.legenda.trim().toUpperCase();
      const memberAbsences = unavailabilities
        .filter(
          (u) =>
            isUnavailabilityActive(u) &&
            countsForShiftDiscount(u.reason) &&
            matchesUnavailabilityMember(u, leg, member.id) &&
            u.startDate <= monthEnd &&
            u.endDate >= monthStart
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate));

      for (const abs of memberAbsences) {
        const rangeText =
          abs.startDate === abs.endDate
            ? formatShortBrDate(abs.startDate)
            : `${formatShortBrDate(abs.startDate)} a ${formatShortBrDate(
                abs.endDate
              )}`;
        lines.push(`${leg} — ${abs.reason}: ${rangeText}`);
      }
    }

    return lines;
  }, [activeSupervisors, unavailabilities, schedule.year, schedule.month, schedule.daysInMonth]);

  const totalDays = schedule.days.length;
  // Reserve rows for SUP/SVC/EXP/CH (fitting all supervisors while preserving space for Observações)
  const summarySlotCount = useMemo(() => {
    const hardMax = Math.max(1, totalDays - 2);
    const preferred = Math.max(sortedStats.length, Math.min(15, totalDays - 10));
    return Math.min(hardMax, preferred);
  }, [sortedStats.length, totalDays]);

  const obsRowSpan = Math.max(1, totalDays - summarySlotCount - 1);

  // Split bottom nominal legend into two balanced side-by-side halves
  const legendRows = useMemo(() => {
    const half = Math.ceil(activeSupervisors.length / 2);
    const rows: Array<{
      left: RosterFull | null;
      right: RosterFull | null;
    }> = [];
    for (let i = 0; i < half; i++) {
      rows.push({
        left: activeSupervisors[i] || null,
        right: activeSupervisors[i + half] || null,
      });
    }
    return rows;
  }, [activeSupervisors]);

  const trimmedNotes = (schedule.notes || '').trim();

  return (
    <div className="space-y-4 print:space-y-0">
      {/* Dynamic @page orientation for browser print / PDF export */}
      <style>{`@media print { @page { size: A4 ${
        printDoc === 'etapas' ? 'landscape' : 'portrait'
      }; margin: ${
        printDoc === 'etapas'
          ? '6mm 7mm'
          : printDoc === 'adicional_noturno'
          ? '10mm 12mm'
          : '7mm 8mm'
      }; } }`}</style>

      {/* Screen-only document switcher row (dedicated prominent line) */}
      <div
        role="tablist"
        aria-label="Tipo de documento para impressão"
        className="no-print grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={printDoc === 'escala'}
          onClick={() => setPrintDoc('escala')}
          className={`flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
            printDoc === 'escala'
              ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300 hover:bg-teal-50/40'
          }`}
        >
          <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Escala</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={printDoc === 'etapas'}
          onClick={() => setPrintDoc('etapas')}
          className={`flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
            printDoc === 'etapas'
              ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300 hover:bg-teal-50/40'
          }`}
        >
          <Table2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Etapas</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={printDoc === 'adicional_noturno'}
          onClick={() => setPrintDoc('adicional_noturno')}
          className={`flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
            printDoc === 'adicional_noturno'
              ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300 hover:bg-teal-50/40'
          }`}
        >
          <Moon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Adicional Noturno</span>
        </button>
      </div>

      {/* Screen-only toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            {printDoc === 'escala'
              ? `Escala: ${monthAbbrSlashYear}`
              : printDoc === 'etapas'
              ? `Etapas de 10x: ${monthAbbrSlashYear}`
              : `Adicional noturno: ${monthAbbrSlashYear}`}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {printDoc === 'escala' && (
            <>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeAutoObservations}
                  onChange={(e) => setIncludeAutoObservations(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Afastamentos nas Observações</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={highlightWeekends}
                  onChange={(e) => setHighlightWeekends(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Destacar FDS/Feriados</span>
              </label>
            </>
          )}

          {printDoc === 'adicional_noturno' && selectedCvEntry && (
            <>
              {cvDutySupervisors.length > 1 && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                  <span className="font-medium text-slate-600">
                    Supervisor (SC/CV):
                  </span>
                  <select
                    value={selectedCvEntry.member.id}
                    onChange={(e) => setSelectedCvMemberId(e.target.value)}
                    aria-label="Selecionar supervisor civil"
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white font-medium text-slate-800"
                  >
                    {cvDutySupervisors.map(({ member, shiftDays }) => (
                      <option key={member.id} value={member.id}>
                        {member.nomeCompleto?.trim() || member.nomeGuerra} (
                        {shiftDays.length} svc)
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <span className="font-medium text-slate-600">Assinatura:</span>
                <select
                  value={nightSignerKey}
                  onChange={(e) =>
                    setNightSignerKey(e.target.value as NightShiftSignerKey)
                  }
                  aria-label="Selecionar assinatura"
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800"
                >
                  <option value="chTcst">Ch TCST</option>
                  <option value="chTiop">Ch TIOP</option>
                  <option value="chSti">Ch STI</option>
                  <option value="chCtr">Ch CTR</option>
                  <option value="chDt">Ch DT</option>
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <span className="font-medium text-slate-600">Data:</span>
                <input
                  type="date"
                  value={nightDocDateIso}
                  onChange={(e) => setNightDocDateIso(e.target.value)}
                  aria-label="Data do documento"
                  className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white text-slate-800"
                />
              </label>
            </>
          )}

          <button
            type="button"
            disabled={printDoc === 'adicional_noturno' && !selectedCvEntry}
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir</span>
          </button>
        </div>
      </div>

      {printDoc === 'adicional_noturno' &&
        selectedCvEntry &&
        !selectedCvEntry.member.nomeCompleto?.trim() && (
          <div className="no-print rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            Dica: o campo <strong>Nome completo</strong> ainda não foi
            preenchido para{' '}
            <strong>{selectedCvEntry.member.nomeGuerra}</strong>. Você pode
            informá-lo em <strong>Configurações → Usuários e Efetivo</strong>{' '}
            para que o nome completo apareça no relatório.
          </div>
        )}

      {printDoc === 'etapas' ? (
        <PrintEtapasSheet
          schedule={schedule}
          roster={roster}
          settings={settings}
          turno1EfetivoId={turno1EfetivoId}
          turno2EfetivoId={turno2EfetivoId}
        />
      ) : printDoc === 'adicional_noturno' ? (
        selectedCvEntry ? (
          <PrintAdicionalNoturnoSheet
            schedule={schedule}
            member={selectedCvEntry.member}
            shiftDays={selectedCvEntry.shiftDays}
            settings={settings}
            documentDateIso={nightDocDateIso}
            signerKey={nightSignerKey}
          />
        ) : (
          <div className="no-print rounded-xl border border-slate-200 bg-white px-6 py-12 text-center space-y-2">
            <div className="mx-auto w-10 h-10 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center">
              <Moon className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Não há funcionário civil de serviço neste mês
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Nenhum supervisor com graduação <strong>SC</strong> ou{' '}
              <strong>CV</strong> possui serviço lançado na competência
              selecionada para gerar o relatório de Adicional Noturno.
            </p>
          </div>
        )
      ) : (
      /* Printable A4 Single-Page Official Sheet */
      <div className="print-only-container w-full max-w-[210mm] mx-auto rounded-xl border border-slate-200 bg-white px-[10mm] py-[7mm] text-black shadow-sm">
        {/* Institutional Header */}
        <div className="flex flex-col items-center text-center leading-tight mb-2.5">
          <img
            src="/brasao-republica.jpg"
            alt="Brasão da República Federativa do Brasil"
            className="w-[48px] h-[48px] object-contain mb-0.5"
          />
          <div className="text-[8px] font-normal tracking-wide uppercase">
            SERVIÇO PÚBLICO FEDERAL
          </div>
          <div className="text-[9.5px] font-bold uppercase mt-0.5">
            DEPARTAMENTO DE CONTROLE DO ESPAÇO AÉREO
          </div>
          <div className="text-[9.5px] font-bold uppercase">
            PRIMEIRO CENTRO INTEGRADO DE DEFESA AÉREA E CONTROLE DE TRÁFEGO AÉREO
          </div>
          <div className="text-[9.5px] font-bold uppercase">
            SUBDIVISÃO DE TECNOLOGIA DA INFORMAÇÃO
          </div>
          <div className="text-[9.5px] font-bold uppercase underline underline-offset-2 mt-0.5">
            ESCALA DE SUPERVISOR DE DIA À TCST
          </div>
        </div>

        {/* Main Official Bordered Table (10 unified columns: Dia, Sem, COM, IOP, EXP, FORA, SUP, SVC, EXP, CH) */}
        <table className="w-full table-fixed border-collapse border-[1.5px] border-black text-[9.5px] leading-tight">
          <colgroup>
            <col className="w-[5.5%]" />
            <col className="w-[10.5%]" />
            <col className="w-[10.5%]" />
            <col className="w-[10.5%]" />
            <col className="w-[13.5%]" />
            <col className="w-[13.5%]" />
            <col className="w-[9%]" />
            <col className="w-[9%]" />
            <col className="w-[9%]" />
            <col className="w-[9%]" />
          </colgroup>
          <tbody>
            {/* Header Row 1 */}
            <tr>
              <td
                colSpan={2}
                rowSpan={2}
                className="border border-black px-1 py-1 text-center font-bold text-[10px] align-middle"
              >
                {(settings.calLocal || 'CINDACTA I').toUpperCase()}
              </td>
              <td
                colSpan={4}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase"
              >
                ESCALA DO PERÍODO DE
              </td>
              <td
                colSpan={4}
                rowSpan={2}
                className="border border-black px-1.5 pt-5 pb-1 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.chTcst || '—'}</div>
                <div className="font-normal">Chefe da TCST</div>
              </td>
            </tr>

            {/* Header Row 2 */}
            <tr>
              <td
                colSpan={4}
                rowSpan={2}
                className="border border-black px-1 py-[3px] text-center font-bold text-[10.5px] align-middle tabular-nums"
              >
                {periodLabel}
              </td>
            </tr>

            {/* Header Row 3 */}
            <tr>
              <td
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase"
              >
                LOCALIDADE
              </td>
              <td
                colSpan={4}
                rowSpan={2}
                className="border border-black px-1.5 pt-5 pb-1 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.chTiop || '—'}</div>
                <div className="font-normal">Chefe da TIOP</div>
              </td>
            </tr>

            {/* Header Row 4 */}
            <tr>
              <td
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center"
              >
                BRASÍLIA
              </td>
              <td
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase"
              >
                EFETIVO TOTAL
              </td>
              <td
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase"
              >
                EFETIVO ESCALA
              </td>
            </tr>

            {/* Header Row 5 */}
            <tr>
              <td
                colSpan={2}
                rowSpan={2}
                className="border border-black px-1 py-1 text-center align-middle text-[8.5px] font-semibold leading-tight uppercase"
              >
                SUPERVISOR DE DIA À TCST
              </td>
              <td
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center tabular-nums"
              >
                {efetivoTotal}
              </td>
              <td
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center tabular-nums"
              >
                {efetivoEscala}
              </td>
              <td
                colSpan={4}
                rowSpan={2}
                className="border border-black px-1.5 pt-5 pb-1 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.chCtr || '—'}</div>
                <div className="font-normal">Chefe da CTR</div>
              </td>
            </tr>

            {/* Header Row 6 */}
            <tr>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase text-[9px]">
                ESCALANTE
              </td>
              <td
                colSpan={3}
                className="border border-black px-1 py-[2px] text-center truncate"
              >
                {escalanteLabel}
              </td>
            </tr>

            {/* Subheader Row Top */}
            <tr>
              <td
                colSpan={2}
                rowSpan={2}
                className="border border-black bg-black text-white px-1 py-1 text-center font-bold align-middle text-[10px]"
              >
                {monthAbbrYear}
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                {turno2Label.toUpperCase()}
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                {turno1Label.toUpperCase()}
              </td>
              <td
                rowSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase align-middle leading-tight"
              >
                EXP
              </td>
              <td
                rowSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase align-middle leading-tight"
              >
                FORA
              </td>
              <td
                rowSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase align-middle"
              >
                SUP
              </td>
              <td
                rowSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase align-middle"
              >
                SVC
              </td>
              <td
                rowSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase align-middle"
              >
                EXP
              </td>
              <td
                rowSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase align-middle"
              >
                CH
              </td>
            </tr>

            {/* Subheader Row Bottom */}
            <tr>
              <td className="border border-black px-1 py-[2px] text-center font-bold tabular-nums">
                {settings.turnoDuracaoHrs || 24}h
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold tabular-nums">
                {settings.turnoDuracaoHrs || 24}h
              </td>
            </tr>

            {/* Daily Schedule Rows (1..daysInMonth) + Right Summary & Observations */}
            {schedule.days.map((d, idx) => {
              const wknd = isWeekendDay(schedule.year, schedule.month, d.day);
              const holidayName = getBrazilHolidayName(
                schedule.year,
                schedule.month,
                d.day
              );
              const dayBg =
                highlightWeekends && (wknd || Boolean(holidayName))
                  ? 'bg-slate-100'
                  : '';
              const expLegendas = dailyExpediente.byDay.get(d.day) || [];
              const expedienteText =
                expLegendas.length > 0 ? expLegendas.join(' ') : '-';
              const foraLegendas = dailyFora.get(d.day) || [];
              const foraText =
                foraLegendas.length > 0 ? foraLegendas.join(' ') : '-';
              const statRow = idx < sortedStats.length ? sortedStats[idx] : null;

              return (
                <tr key={d.day}>
                  <td
                    className={`border border-black py-[1.5px] px-1 text-center font-bold tabular-nums ${dayBg}`}
                  >
                    {d.day}
                  </td>
                  <td
                    className={`border border-black py-[1.5px] px-1 text-center font-bold ${dayBg}`}
                  >
                    {getWeekdayShortPt(schedule.year, schedule.month, d.day)}
                  </td>
                  <td
                    className={`border border-black py-[1.5px] px-1 text-center font-bold ${dayBg}`}
                  >
                    {(d.turno2 || '').trim().toUpperCase()}
                  </td>
                  <td
                    className={`border border-black py-[1.5px] px-1 text-center font-bold ${dayBg}`}
                  >
                    {(d.turno1 || '').trim().toUpperCase()}
                  </td>
                  <td
                    className={`border border-black py-[1.5px] px-1 text-center font-semibold tracking-wide ${dayBg}`}
                  >
                    {expedienteText}
                  </td>
                  <td
                    className={`border border-black py-[1.5px] px-1 text-center font-semibold tracking-wide ${dayBg}`}
                  >
                    {foraText}
                  </td>

                  {/* Right Side Columns 7..10 */}
                  {idx < summarySlotCount && (
                    <>
                      <td className="border border-black py-[1.5px] px-1 text-center font-bold">
                        {statRow ? statRow.legenda.toUpperCase() : '\u00A0'}
                      </td>
                      <td className="border border-black py-[1.5px] px-1 text-center tabular-nums">
                        {statRow ? statRow.scheduledShifts : ''}
                      </td>
                      <td className="border border-black py-[1.5px] px-1 text-center tabular-nums">
                        {statRow ? statRow.expDays : ''}
                      </td>
                      <td className="border border-black py-[1.5px] px-1 text-center tabular-nums">
                        {statRow ? formatChPt(statRow.totalHours) : ''}
                      </td>
                    </>
                  )}

                  {idx === summarySlotCount && (
                    <td
                      colSpan={4}
                      className="border border-black py-[2px] px-1 text-center font-bold uppercase"
                    >
                      OBSERVAÇÕES
                    </td>
                  )}

                  {idx === summarySlotCount + 1 && (
                    <td
                      colSpan={4}
                      rowSpan={obsRowSpan}
                      className="border border-black p-2 align-top text-left text-[8.5px] leading-snug"
                    >
                      <div className="space-y-1">
                        {includeAutoObservations &&
                          autoObservations.map((line, lineIdx) => (
                            <div key={lineIdx} className="font-semibold">
                              {line}
                            </div>
                          ))}
                        {trimmedNotes && (
                          <div className="whitespace-pre-wrap pt-1 font-normal">
                            {trimmedNotes}
                          </div>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Bottom Nominal & Contact Legend Table (2 side-by-side halves) */}
        <table className="w-full table-fixed border-collapse border-[1.5px] border-black text-[9px] leading-tight mt-2.5">
          <colgroup>
            <col className="w-[6%]" />
            <col className="w-[26%]" />
            <col className="w-[18%]" />
            <col className="w-[6%]" />
            <col className="w-[26%]" />
            <col className="w-[18%]" />
          </colgroup>
          <tbody>
            {legendRows.map((pair, idx) => (
              <tr key={idx}>
                <td className="border border-black py-[2px] px-1 text-center font-bold">
                  {pair.left ? pair.left.legenda.toUpperCase() : '\u00A0'}
                </td>
                <td className="border border-black py-[2px] px-1.5 text-left truncate">
                  {pair.left
                    ? [pair.left.grad, pair.left.esp, pair.left.nomeGuerra]
                        .filter(Boolean)
                        .join(' ')
                    : ''}
                </td>
                <td className="border border-black py-[2px] px-1 text-center tabular-nums truncate">
                  {pair.left?.contato || ''}
                </td>
                <td className="border border-black py-[2px] px-1 text-center font-bold">
                  {pair.right ? pair.right.legenda.toUpperCase() : '\u00A0'}
                </td>
                <td className="border border-black py-[2px] px-1.5 text-left truncate">
                  {pair.right
                    ? [pair.right.grad, pair.right.esp, pair.right.nomeGuerra]
                        .filter(Boolean)
                        .join(' ')
                    : ''}
                </td>
                <td className="border border-black py-[2px] px-1 text-center tabular-nums truncate">
                  {pair.right?.contato || ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
};

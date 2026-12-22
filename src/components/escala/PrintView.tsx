import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Moon, Printer, Table2 } from 'lucide-react';
import type {
  GlobalSettings,
  MonthlySchedule,
  RosterFull,
  Service24hConfig,
  UnavailabilityRecord,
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
}

function formatChPt(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.005) {
    return String(Math.round(rounded));
  }
  return rounded.toFixed(1).replace('.', ',');
}

function formatTurnoRange(start: string, durationHrs: number): string {
  const match = (start || '06:30').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return `${start || '06:30'} às ${start || '06:30'}`;
  const startH = Number(match[1]);
  const startM = Number(match[2]);
  const startTotal = startH * 60 + startM;
  const durMin = Math.round((durationHrs || 24) * 60);
  const endTotal = ((startTotal + durMin) % (24 * 60) + 24 * 60) % (24 * 60);
  const endH = String(Math.floor(endTotal / 60)).padStart(2, '0');
  const endM = String(endTotal % 60).padStart(2, '0');
  const startStr = `${String(startH).padStart(2, '0')}:${String(startM).padStart(
    2,
    '0'
  )}`;
  return `${startStr} às ${endH}:${endM}`;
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
    useState<NightShiftSignerKey>('chTiop');

  // Identify CV (civil) supervisors who actually pulled duty shifts in this month
  const cvDutySupervisors = useMemo(() => {
    const byId = new Map<string, RosterFull>();
    const byLegenda = new Map<string, RosterFull>();

    for (const m of roster) {
      byId.set(m.id, m);
      const leg = m.legenda.trim().toUpperCase();
      if (!leg) continue;
      const existing = byLegenda.get(leg);
      if (
        !existing ||
        (isRosterMemberActive(m) && !isRosterMemberActive(existing))
      ) {
        byLegenda.set(leg, m);
      }
    }

    const daysByMemberId = new Map<string, Set<number>>();
    const memberById = new Map<string, RosterFull>();

    const recordShift = (
      day: number,
      rawLegenda: string,
      rawMemberId?: string
    ) => {
      const leg = (rawLegenda || '').trim().toUpperCase();
      const member =
        (rawMemberId ? byId.get(rawMemberId) : undefined) ||
        (leg ? byLegenda.get(leg) : undefined);
      if (!member) return;
      if (member.grad.trim().toUpperCase() !== 'CV') return;

      memberById.set(member.id, member);
      const set = daysByMemberId.get(member.id) || new Set<number>();
      set.add(day);
      daysByMemberId.set(member.id, set);
    };

    for (const d of schedule.days) {
      if ((d.turno1 || '').trim() || d.turno1MemberId) {
        recordShift(d.day, d.turno1, d.turno1MemberId);
      }
      if ((d.turno2 || '').trim() || d.turno2MemberId) {
        recordShift(d.day, d.turno2, d.turno2MemberId);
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
      const antDiff =
        (Number(a.member.ant) || 999) - (Number(b.member.ant) || 999);
      if (antDiff !== 0) return antDiff;
      return a.member.nomeGuerra.localeCompare(b.member.nomeGuerra);
    });

    return list;
  }, [roster, schedule.days]);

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
      .sort((a, b) =>
        a.legenda.trim().toUpperCase().localeCompare(b.legenda.trim().toUpperCase())
      );
  }, [roster]);

  const expedienteSupervisors = useMemo(
    () => activeSupervisors.filter((m) => m.fixo === false),
    [activeSupervisors]
  );

  // Compute daily EXPEDIENTE list (non-Fixo, no direct unavailability, not on 24h duty, weekdays excl. holidays)
  const dailyExpediente = useMemo(() => {
    const byDay = new Map<number, string[]>();
    const expDaysByLeg = new Map<string, number>();
    const expHoursByLeg = new Map<string, number>();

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
      const turnoLeg = (d.turno1 || '').trim().toUpperCase();
      const dayHours = getExpedienteHoursForWeekday(wd, service24hConfig);
      const legs: string[] = [];

      for (const m of expedienteSupervisors) {
        const leg = m.legenda.trim().toUpperCase();
        if (!leg || leg === turnoLeg) continue;

        const isDirectUnavail = unavailabilities.some(
          (u) =>
            isUnavailabilityActive(u) &&
            matchesUnavailabilityMember(u, leg, m.id) &&
            u.startDate <= iso &&
            iso <= u.endDate
        );
        if (isDirectUnavail) continue;

        legs.push(leg);
        expDaysByLeg.set(leg, (expDaysByLeg.get(leg) || 0) + 1);
        expHoursByLeg.set(leg, (expHoursByLeg.get(leg) || 0) + dayHours);
      }

      byDay.set(d.day, legs);
    }

    return { byDay, expDaysByLeg, expHoursByLeg };
  }, [
    schedule.days,
    schedule.year,
    schedule.month,
    expedienteSupervisors,
    unavailabilities,
    service24hConfig,
  ]);

  const sortedStats = useMemo(() => {
    const raw = computeMemberStats(schedule, roster, settings);
    return [...raw]
      .map((st) => {
        const leg = st.legenda.trim().toUpperCase();
        const expDays = dailyExpediente.expDaysByLeg.get(leg) || 0;
        const expHours = dailyExpediente.expHoursByLeg.get(leg) || 0;
        const totalHours = st.scheduledShifts * settings.chTurno + expHours;
        return {
          ...st,
          expDays,
          totalHours,
        };
      })
      .sort((a, b) =>
        a.legenda.trim().toUpperCase().localeCompare(b.legenda.trim().toUpperCase())
      );
  }, [schedule, roster, settings, dailyExpediente]);

  const efetivoEscala = useMemo(
    () => sortedStats.filter((st) => st.scheduledShifts > 0).length,
    [sortedStats]
  );

  const totalScheduledShifts = useMemo(
    () => sortedStats.reduce((sum, st) => sum + st.scheduledShifts, 0),
    [sortedStats]
  );

  const mediaMensal = useMemo(() => {
    if (efetivoEscala <= 0) return 0;
    return Math.round(totalScheduledShifts / efetivoEscala);
  }, [totalScheduledShifts, efetivoEscala]);

  const totalHoraInstrucao = useMemo(() => {
    const totalInstDays = sortedStats.reduce((sum, st) => sum + st.instDays, 0);
    return (totalInstDays * (settings.chInst || 0))
      .toFixed(1)
      .replace('.', ',');
  }, [sortedStats, settings.chInst]);

  const turnoRange = useMemo(
    () => formatTurnoRange(settings.turnoInicio, settings.turnoDuracaoHrs),
    [settings.turnoInicio, settings.turnoDuracaoHrs]
  );

  const escalanteLabel = useMemo(() => {
    const activeEscalantes = roster
      .filter((m) => isRosterMemberActive(m) && m.role === 'admin')
      .sort((a, b) => {
        const antDiff = (Number(a.ant) || 999) - (Number(b.ant) || 999);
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
  const periodLabel = `1/${schedule.month}/${schedule.year} À ${schedule.daysInMonth}/${schedule.month}/${schedule.year}`;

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
  // Reserve 15 rows for SUP/SVC/EXP/CH (matching official layout), shrinking gracefully if needed
  const summarySlotCount = useMemo(() => {
    const minObsBodyRows = 6;
    const maxSummaryRows = Math.max(sortedStats.length, totalDays - minObsBodyRows - 1);
    return Math.min(maxSummaryRows, Math.max(sortedStats.length, Math.min(15, totalDays - 10)));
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
          <span
            className={`text-[11px] font-normal hidden sm:inline ${
              printDoc === 'escala' ? 'text-teal-100' : 'text-slate-400'
            }`}
          >
            (A4 Retrato)
          </span>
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
          <span
            className={`text-[11px] font-normal hidden sm:inline ${
              printDoc === 'etapas' ? 'text-teal-100' : 'text-slate-400'
            }`}
          >
            (A4 Paisagem)
          </span>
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
          <span
            className={`text-[11px] font-normal hidden sm:inline ${
              printDoc === 'adicional_noturno'
                ? 'text-teal-100'
                : 'text-slate-400'
            }`}
          >
            (A4 Retrato)
          </span>
        </button>
      </div>

      {/* Screen-only toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            {printDoc === 'escala'
              ? 'Escala Oficial — A4 Retrato (página única)'
              : printDoc === 'etapas'
              ? 'Planilha de Controle de Etapas — A4 Paisagem'
              : 'Quadro de Horário de Trabalho Noturno — A4 Retrato'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {printDoc === 'escala'
              ? 'Layout oficial DECEA / CINDACTA I calibrado para caber em uma folha A4 retrato.'
              : printDoc === 'etapas'
              ? 'Planilha oficial CINDACTA I em A4 paisagem com supervisores escalados no mês (ordem de antiguidade).'
              : 'Relatório de adicional noturno exclusivo para supervisores civis (CV) escalados no mês.'}
          </p>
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
                    Supervisor (CV):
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
            <span>Imprimir / Salvar PDF</span>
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
              Nenhum supervisor com graduação <strong>CV</strong> possui serviço
              lançado na competência selecionada para gerar o relatório de
              Adicional Noturno.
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
            ESCALA DE SUPERVISOR TÉCNICO - TIOP
          </div>
        </div>

        {/* Main Official Bordered Table (8 unified columns) */}
        <table className="w-full table-fixed border-collapse border-[1.5px] border-black text-[9.5px] leading-tight">
          <colgroup>
            <col className="w-[7%]" />
            <col className="w-[12%]" />
            <col className="w-[21%]" />
            <col className="w-[20%]" />
            <col className="w-[10%]" />
            <col className="w-[10%]" />
            <col className="w-[10%]" />
            <col className="w-[10%]" />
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
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase"
              >
                ESCALA DO PERÍODO DE
              </td>
              <td
                colSpan={4}
                rowSpan={3}
                className="border border-black px-1.5 pt-5 pb-1 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.chTiop || '—'}</div>
                <div className="font-normal">Ch TIOP</div>
              </td>
            </tr>

            {/* Header Row 2 */}
            <tr>
              <td
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold tabular-nums"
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
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                EFETIVO TOTAL
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                EFETIVO ESCALA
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
              <td className="border border-black px-1 py-[2px] text-center tabular-nums">
                {settings.efetivoTiop}
              </td>
              <td className="border border-black px-1 py-[2px] text-center tabular-nums">
                {efetivoEscala}
              </td>
              <td
                colSpan={4}
                rowSpan={3}
                className="border border-black px-1.5 pt-5 pb-1 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.chSti || '—'}</div>
                <div className="font-normal">Ch STI</div>
              </td>
            </tr>

            {/* Header Row 5 */}
            <tr>
              <td
                colSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase"
              >
                ESCALA
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                MÉDIA MENSAL
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                HORA INSTRUÇÃO
              </td>
            </tr>

            {/* Header Row 6 */}
            <tr>
              <td
                colSpan={2}
                rowSpan={2}
                className="border border-black px-1 py-1 text-center align-middle text-[8.5px] leading-tight"
              >
                SUPERVISOR TÉCNICO
                <br />
                DO SAGITARIO
              </td>
              <td className="border border-black px-1 py-[2px] text-center tabular-nums">
                {mediaMensal}
              </td>
              <td className="border border-black px-1 py-[2px] text-center tabular-nums">
                {totalHoraInstrucao}
              </td>
            </tr>

            {/* Header Row 7 */}
            <tr>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                ESCALANTE
              </td>
              <td className="border border-black px-1 py-[2px] text-center truncate">
                {escalanteLabel}
              </td>
              <td
                colSpan={4}
                rowSpan={2}
                className="border border-black px-1.5 pt-5 pb-1 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.chDt || '—'}</div>
                <div className="font-normal">Ch DT</div>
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
                TURNO
              </td>
              <td
                rowSpan={2}
                className="border border-black px-1 py-[2px] text-center font-bold uppercase align-middle leading-tight"
              >
                EXPEDIENTE
              </td>
            </tr>

            {/* Subheader Row Bottom */}
            <tr>
              <td className="border border-black px-1 py-[2px] text-center font-bold tabular-nums">
                {turnoRange}
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                SUP
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                SVC
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                EXP
              </td>
              <td className="border border-black px-1 py-[2px] text-center font-bold uppercase">
                CH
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
                    {(d.turno1 || '').trim().toUpperCase()}
                  </td>
                  <td
                    className={`border border-black py-[1.5px] px-1 text-center font-semibold tracking-wide ${dayBg}`}
                  >
                    {expedienteText}
                  </td>

                  {/* Right Side Columns 5..8 */}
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

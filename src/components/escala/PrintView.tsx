import React, { useMemo } from 'react';
import { Printer } from 'lucide-react';
import type {
  GlobalSettings,
  MonthlySchedule,
  RosterMember,
  UnavailabilityRecord,
} from '../../types/escala';
import {
  computeMemberStats,
  getBrazilHolidayName,
  getDayUnavailabilities,
  getWeekdayShortPt,
  isWeekendDay,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';

interface PrintViewProps {
  schedule: MonthlySchedule;
  roster: RosterMember[];
  settings: GlobalSettings;
  unavailabilities: UnavailabilityRecord[];
}

export const PrintView: React.FC<PrintViewProps> = ({
  schedule,
  roster,
  settings,
  unavailabilities,
}) => {
  const stats = useMemo(
    () => computeMemberStats(schedule, roster, settings),
    [schedule, roster, settings]
  );

  const activeRoster = useMemo(
    () =>
      roster.filter((m) => m.active && m.sup !== false && m.legenda.trim() !== ''),
    [roster]
  );

  return (
    <div className="space-y-4">
      <div className="no-print flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Visualização oficial para impressão / PDF
          </h2>
          <p className="text-xs text-slate-500">
            Layout consolidado com grade diária (turno único 24h), distribuição,
            legenda nominal e assinaturas da cadeia de comando.
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>Imprimir / Salvar PDF</span>
        </button>
      </div>

      {/* Printable Sheet */}
      <div className="print-only-container rounded-xl border border-slate-200 bg-white p-6 text-slate-900 text-xs">
        <div className="border-b-2 border-slate-900 pb-3 mb-4 flex items-end justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              {settings.calLocal} · {settings.calDescricao}
            </div>
            <h1 className="text-lg font-bold text-slate-900 mt-0.5">
              ESCALA DE SERVIÇO —{' '}
              {MONTH_NAMES_PT[schedule.month - 1].toUpperCase()} /{' '}
              {schedule.year}
            </h1>
          </div>
          <div className="text-right text-[11px] text-slate-600">
            <div>Turno Único: {settings.turnoInicio} ({settings.turnoDuracaoHrs}h)</div>
            <div>
              Status:{' '}
              {schedule.status === 'published'
                ? 'PUBLICADA'
                : schedule.status === 'archived'
                ? 'ARQUIVADA'
                : 'RASCUNHO'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          {/* Left: 31-day table */}
          <div className="md:col-span-7">
            <table className="w-full border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-slate-100 font-bold text-slate-800">
                  <th className="border border-slate-400 py-1 px-1.5 text-center">
                    DIA
                  </th>
                  <th className="border border-slate-400 py-1 px-1.5 text-center">
                    SEM
                  </th>
                  <th className="border border-slate-400 py-1 px-2 text-center w-28">
                    LEGENDA
                  </th>
                  <th className="border border-slate-400 py-1 px-2 text-center w-28">
                    INDISPONÍVEL
                  </th>
                </tr>
              </thead>
              <tbody>
                {schedule.days.map((d) => {
                  const wknd = isWeekendDay(
                    schedule.year,
                    schedule.month,
                    d.day
                  );
                  const holidayName = getBrazilHolidayName(
                    schedule.year,
                    schedule.month,
                    d.day
                  );
                  const isHighlightDay = wknd || Boolean(holidayName);
                  const computedInd = getDayUnavailabilities(
                    schedule.year,
                    schedule.month,
                    d.day,
                    unavailabilities
                  ).text;
                  return (
                    <tr
                      key={d.day}
                      className={isHighlightDay ? 'bg-rose-50' : ''}
                    >
                      <td className="border border-slate-300 py-0.5 px-1.5 text-center font-mono font-semibold tabular-nums">
                        {String(d.day).padStart(2, '0')}
                      </td>
                      <td
                        title={holidayName || undefined}
                        className="border border-slate-300 py-0.5 px-1.5 text-center font-mono"
                      >
                        {getWeekdayShortPt(schedule.year, schedule.month, d.day)}
                      </td>
                      <td className="border border-slate-300 py-0.5 px-2 text-center font-mono font-bold">
                        {d.turno1.toUpperCase()}
                      </td>
                      <td className="border border-slate-300 py-0.5 px-2 text-center font-mono">
                        {computedInd || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Right: Distribution + Nominal Legend */}
          <div className="md:col-span-5 space-y-4">
            <table className="w-full border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-slate-100 font-bold text-slate-800">
                  <th className="border border-slate-400 py-1 px-2 text-center">
                    LEG
                  </th>
                  <th className="border border-slate-400 py-1 px-2 text-right">
                    META
                  </th>
                  <th className="border border-slate-400 py-1 px-2 text-right">
                    SVC
                  </th>
                  <th className="border border-slate-400 py-1 px-2 text-right">
                    FDS
                  </th>
                </tr>
              </thead>
              <tbody>
                {stats.map((st) => (
                  <tr key={st.legenda}>
                    <td className="border border-slate-300 py-0.5 px-2 text-center font-mono font-bold">
                      {st.legenda}
                    </td>
                    <td className="border border-slate-300 py-0.5 px-2 text-right font-mono tabular-nums">
                      {st.targetShifts}
                    </td>
                    <td className="border border-slate-300 py-0.5 px-2 text-right font-mono tabular-nums">
                      {st.scheduledShifts}
                    </td>
                    <td className="border border-slate-300 py-0.5 px-2 text-right font-mono tabular-nums">
                      {st.weekends}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <table className="w-full border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-slate-100 font-bold text-slate-800">
                  <th className="border border-slate-400 py-1 px-2 text-center">
                    LEG
                  </th>
                  <th className="border border-slate-400 py-1 px-2">
                    POSTO/GRAD · ESP · NOME DE GUERRA
                  </th>
                  <th className="border border-slate-400 py-1 px-2 text-right">
                    ANT
                  </th>
                </tr>
              </thead>
              <tbody>
                {activeRoster.map((m) => (
                  <tr key={m.id}>
                    <td className="border border-slate-300 py-0.5 px-2 text-center font-mono font-bold">
                      {m.legenda}
                    </td>
                    <td className="border border-slate-300 py-0.5 px-2">
                      {m.grad} {m.esp} {m.nomeGuerra}
                    </td>
                    <td className="border border-slate-300 py-0.5 px-2 text-right font-mono tabular-nums">
                      {m.ant}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Signatures */}
        <div className="mt-8 pt-6 grid grid-cols-2 sm:grid-cols-3 gap-6 text-center text-[11px]">
          <div className="pt-2 border-t border-slate-800">
            <div className="font-semibold">{settings.escalante}</div>
            <div className="text-slate-600">Escalante</div>
          </div>
          <div className="pt-2 border-t border-slate-800">
            <div className="font-semibold">{settings.chTiop}</div>
            <div className="text-slate-600">Ch TIOP</div>
          </div>
          <div className="pt-2 border-t border-slate-800">
            <div className="font-semibold">{settings.chSti}</div>
            <div className="text-slate-600">Ch STI</div>
          </div>
          <div className="pt-2 border-t border-slate-800">
            <div className="font-semibold">{settings.chDt}</div>
            <div className="text-slate-600">Ch DT</div>
          </div>
          <div className="pt-2 border-t border-slate-800 sm:col-span-2">
            <div className="font-semibold">{settings.cmte}</div>
            <div className="text-slate-600">Comandante do {settings.calLocal}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

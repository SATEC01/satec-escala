import React from 'react';
import type { Service24hConfig } from '../../types/escala';

interface Service24hViewProps {
  config: Service24hConfig;
  embedded?: boolean;
}

const ROWS_24H = [
  { efetivo: 4, minSvc: 7, maxSvc: 8, minHrs: 168, maxHrs: 192 },
  { efetivo: 5, minSvc: 6, maxSvc: 7, minHrs: 144, maxHrs: 168 },
  { efetivo: 6, minSvc: 5, maxSvc: 6, minHrs: 120, maxHrs: 144 },
];

const DIAS_SEG_QUI = 18;
const DIAS_SEX = 4;
const DIAS_TOTAL_MES = DIAS_SEG_QUI + DIAS_SEX; // 22 dias sendo 4 sextas-feiras

function formatHoursPt(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${String(rounded).replace('.', ',')}h`;
}

export const Service24hView: React.FC<Service24hViewProps> = ({
  config,
  embedded = false,
}) => {
  // Valores lidos diretamente do card "Carga Horária do Expediente" acima
  const fallbackSegQui = Number.isFinite(Number(config.chSegQui))
    ? Number(config.chSegQui)
    : 6.5;
  const chSeg = config.chSeg ?? fallbackSegQui;
  const chTer = config.chTer ?? fallbackSegQui;
  const chQua = config.chQua ?? fallbackSegQui;
  const chQui = config.chQui ?? fallbackSegQui;
  const chSex = config.chSex ?? 4;

  const isMonThuUniform =
    chSeg === chTer && chTer === chQua && chQua === chQui;
  const monThuDesc = [chSeg, chTer, chQua, chQui].sort((a, b) => b - a);
  // Base fixa de 22 dias úteis sendo 4 sextas-feiras (18 dias seg-qui = 4 semanas completas + 2 maiores dias)
  const totalSegQui =
    (chSeg + chTer + chQua + chQui) * 4 + monThuDesc[0] + monThuDesc[1];
  const totalSex = chSex * DIAS_SEX;
  const totalExpediente = totalSegQui + totalSex;

  return (
    <div className={embedded ? 'space-y-5' : 'space-y-6 max-w-xl'}>
      <div
        className={
          embedded
            ? 'grid grid-cols-1 lg:grid-cols-2 gap-5 items-start'
            : 'space-y-6'
        }
      >
        {/* Table 1: Serviço de escala de 24h */}
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300">
                <th
                  colSpan={3}
                  className="py-2.5 px-4 text-center font-bold text-slate-900"
                >
                  Serviço de escala de 24h
                </th>
              </tr>
              <tr className="bg-white border-b border-slate-300 text-slate-900">
                <th
                  rowSpan={2}
                  className="py-2 px-4 text-center font-bold border-r border-slate-300 w-28"
                >
                  Efetivo
                </th>
                <th
                  colSpan={2}
                  className="py-1.5 px-4 text-center font-bold border-b border-slate-300"
                >
                  Qtde de SVC
                </th>
              </tr>
              <tr className="bg-white border-b border-slate-300 text-slate-900">
                <th className="py-1.5 px-4 text-center font-bold border-r border-slate-300">
                  MIN
                </th>
                <th className="py-1.5 px-4 text-center font-bold">MAX</th>
              </tr>
            </thead>
            <tbody>
              {ROWS_24H.map((row) => {
                const withinExpediente = row.minHrs <= totalExpediente;
                return (
                  <React.Fragment key={row.efetivo}>
                    <tr className="border-b border-slate-200">
                      <td
                        rowSpan={2}
                        className="py-2 px-4 text-center font-bold font-mono tabular-nums text-slate-900 bg-slate-50 border-r border-b border-slate-300"
                      >
                        {row.efetivo}
                      </td>
                      <td className="py-2 px-4 text-center font-mono tabular-nums text-slate-900 border-r border-slate-300">
                        {row.minSvc}
                      </td>
                      <td className="py-2 px-4 text-center font-mono tabular-nums text-slate-900">
                        {row.maxSvc}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-300">
                      <td
                        className={`py-2 px-4 text-center font-mono tabular-nums text-slate-900 border-r border-slate-300 transition-colors ${
                          withinExpediente
                            ? 'bg-emerald-100/90 font-semibold'
                            : 'bg-white'
                        }`}
                      >
                        {row.minHrs}h
                      </td>
                      <td
                        className={`py-2 px-4 text-center font-mono tabular-nums text-slate-900 transition-colors ${
                          withinExpediente
                            ? 'bg-emerald-100/90 font-semibold'
                            : 'bg-white'
                        }`}
                      >
                        {row.maxHrs}h
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Table 2: Carga horária MÁXIMA do expediente (calculada do card acima) */}
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-red-600 text-white">
                <th colSpan={3} className="py-2.5 px-4 text-center font-bold">
                  Carga horária MÁXIMA do expediente
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-300">
                <td
                  className="py-2 px-3 border-r border-slate-300 w-32 font-mono tabular-nums text-slate-900"
                  title={
                    isMonThuUniform
                      ? undefined
                      : `Seg: ${formatHoursPt(chSeg)} · Ter: ${formatHoursPt(
                          chTer
                        )} · Qua: ${formatHoursPt(chQua)} · Qui: ${formatHoursPt(
                          chQui
                        )}`
                  }
                >
                  {isMonThuUniform
                    ? formatHoursPt(chSeg)
                    : `méd. ${formatHoursPt(totalSegQui / DIAS_SEG_QUI)}`}
                </td>
                <td className="py-2 px-3 text-slate-800 border-r border-slate-300">
                  x{DIAS_SEG_QUI} dias (seg-qui)
                </td>
                <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 w-28">
                  {formatHoursPt(totalSegQui)}
                </td>
              </tr>

              <tr className="border-b border-slate-300">
                <td className="py-2 px-3 border-r border-slate-300 font-mono tabular-nums text-slate-900">
                  {formatHoursPt(chSex)}
                </td>
                <td className="py-2 px-3 text-slate-800 border-r border-slate-300">
                  x{DIAS_SEX} dias (sex)
                </td>
                <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900">
                  {formatHoursPt(totalSex)}
                </td>
              </tr>

              <tr>
                <td
                  colSpan={2}
                  className="py-2.5 px-3 font-bold text-slate-900 border-r border-slate-300"
                >
                  Total ({DIAS_TOTAL_MES} dias)
                </td>
                <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums bg-red-600 text-white">
                  {formatHoursPt(totalExpediente)}
                </td>
              </tr>
            </tbody>
          </table>
          <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
            Calculado com os valores de{' '}
            <strong>Carga Horária do Expediente</strong> acima (base fixa de{' '}
            {DIAS_TOTAL_MES} dias, sendo {DIAS_SEX} sextas-feiras).
          </div>
        </div>
      </div>
    </div>
  );
};

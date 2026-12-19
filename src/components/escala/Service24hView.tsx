import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import type { Service24hConfig } from '../../types/escala';

interface Service24hViewProps {
  config: Service24hConfig;
  fixedSupervisorsCount: number;
  isAdmin: boolean;
  embedded?: boolean;
  onSave: (updated: Service24hConfig) => Promise<void>;
}

const ROWS_24H = [
  { efetivo: 4, minSvc: 7, maxSvc: 8, minHrs: 168, maxHrs: 192 },
  { efetivo: 5, minSvc: 6, maxSvc: 7, minHrs: 144, maxHrs: 168 },
  { efetivo: 6, minSvc: 5, maxSvc: 6, minHrs: 120, maxHrs: 144 },
];

const DIAS_SEG_QUI = 18;
const DIAS_SEX = 4;

function formatHoursPt(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${String(rounded).replace('.', ',')}h`;
}

export const Service24hView: React.FC<Service24hViewProps> = ({
  config,
  fixedSupervisorsCount,
  isAdmin,
  embedded = false,
  onSave,
}) => {
  const maxAllowedMinRest = Math.max(1, fixedSupervisorsCount - 1);
  const clampMinRest = (val: number) =>
    Math.min(maxAllowedMinRest, Math.max(1, Math.round(val || 1)));

  const [chSegQui, setChSegQui] = useState<number>(config.chSegQui);
  const [chSex, setChSex] = useState<number>(config.chSex);
  const [maxSvc, setMaxSvc] = useState<number>(config.maxSvc ?? 7);
  const [minRestShifts, setMinRestShifts] = useState<number>(() =>
    clampMinRest(config.minRestShifts ?? 2)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setChSegQui(config.chSegQui);
    setChSex(config.chSex);
    setMaxSvc(config.maxSvc ?? 7);
    setMinRestShifts(
      Math.min(
        maxAllowedMinRest,
        Math.max(1, Math.round(config.minRestShifts ?? 2))
      )
    );
  }, [
    config.chSegQui,
    config.chSex,
    config.maxSvc,
    config.minRestShifts,
    maxAllowedMinRest,
  ]);

  const totalSegQui = chSegQui * DIAS_SEG_QUI;
  const totalSex = chSex * DIAS_SEX;
  const totalExpediente = totalSegQui + totalSex;

  const isDirty =
    chSegQui !== config.chSegQui ||
    chSex !== config.chSex ||
    maxSvc !== (config.maxSvc ?? 7) ||
    minRestShifts !== (config.minRestShifts ?? 2);

  const handleSave = async () => {
    if (!isAdmin || !isDirty) return;
    const clampedMinRest = clampMinRest(minRestShifts);
    if (clampedMinRest !== minRestShifts) {
      setMinRestShifts(clampedMinRest);
    }
    setIsSaving(true);
    setSavedNotice(false);
    try {
      const segQuiChanged = chSegQui !== config.chSegQui;
      await onSave({
        chSegQui,
        chSeg: segQuiChanged ? chSegQui : (config.chSeg ?? chSegQui),
        chTer: segQuiChanged ? chSegQui : (config.chTer ?? chSegQui),
        chQua: segQuiChanged ? chSegQui : (config.chQua ?? chSegQui),
        chQui: segQuiChanged ? chSegQui : (config.chQui ?? chSegQui),
        chSex,
        maxSvc,
        minRestShifts: clampedMinRest,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setIsSaving(false);
    }
  };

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
                        withinExpediente ? 'bg-emerald-100/90 font-semibold' : 'bg-white'
                      }`}
                    >
                      {row.minHrs}h
                    </td>
                    <td
                      className={`py-2 px-4 text-center font-mono tabular-nums text-slate-900 transition-colors ${
                        withinExpediente ? 'bg-emerald-100/90 font-semibold' : 'bg-white'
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

        <div className="space-y-5">
          {/* Table 2: Carga horária MÁXIMA do expediente */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-red-600 text-white">
              <th
                colSpan={3}
                className="py-2.5 px-4 text-center font-bold"
              >
                Carga horária MÁXIMA do expediente
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-300">
              <td className="py-2 px-3 border-r border-slate-300 w-32">
                {isAdmin ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={24}
                      value={chSegQui}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setChSegQui(Number.isFinite(v) ? Math.min(24, Math.max(0, v)) : 0);
                        setSavedNotice(false);
                      }}
                      onBlur={handleSave}
                      aria-label="Carga horária diária de segunda a quinta"
                      className="w-20 px-2 py-1 text-center font-mono tabular-nums text-sm rounded border border-teal-500 bg-teal-50/40 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />
                    <span className="font-mono text-slate-700">h</span>
                  </div>
                ) : (
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatHoursPt(chSegQui)}
                  </span>
                )}
              </td>
              <td className="py-2 px-3 text-slate-800 border-r border-slate-300">
                x{DIAS_SEG_QUI} dias (seg-qui)
              </td>
              <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 w-28">
                {formatHoursPt(totalSegQui)}
              </td>
            </tr>

            <tr className="border-b border-slate-300">
              <td className="py-2 px-3 border-r border-slate-300">
                {isAdmin ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={24}
                      value={chSex}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setChSex(Number.isFinite(v) ? Math.min(24, Math.max(0, v)) : 0);
                        setSavedNotice(false);
                      }}
                      onBlur={handleSave}
                      aria-label="Carga horária diária de sexta-feira"
                      className="w-20 px-2 py-1 text-center font-mono tabular-nums text-sm rounded border border-teal-500 bg-teal-50/40 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />
                    <span className="font-mono text-slate-700">h</span>
                  </div>
                ) : (
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatHoursPt(chSex)}
                  </span>
                )}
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
                Total
              </td>
              <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums bg-red-600 text-white">
                {formatHoursPt(totalExpediente)}
              </td>
            </tr>
          </tbody>
        </table>
          </div>

          {/* Quantidade máxima de serviço */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3.5 flex items-center justify-between gap-4 text-sm">
            <div>
              <span className="font-semibold text-slate-900 block">
                Quantidade máxima de serviço
              </span>
              <span className="text-xs text-slate-500">
                Limite mensal de serviços por militar na construção da escala.
              </span>
            </div>
            {isAdmin ? (
              <input
                type="number"
                min={1}
                max={31}
                step={1}
                value={maxSvc}
                onChange={(e) => {
                  const v = Math.round(Number(e.target.value));
                  setMaxSvc(Number.isFinite(v) ? Math.min(31, Math.max(1, v)) : 1);
                  setSavedNotice(false);
                }}
                onBlur={handleSave}
                aria-label="Quantidade máxima de serviço"
                className="w-20 px-2 py-1.5 text-center font-mono font-bold tabular-nums text-sm rounded border border-teal-500 bg-white focus:outline-none focus:ring-1 focus:ring-teal-600 shrink-0"
              />
            ) : (
              <span className="font-mono font-bold tabular-nums text-slate-900 px-3 py-1 bg-slate-100 rounded shrink-0">
                {maxSvc}
              </span>
            )}
          </div>

          {/* Folga mínima */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3.5 flex items-center justify-between gap-4 text-sm">
            <div>
              <span className="font-semibold text-slate-900 block">
                Folga mínima
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                Em quantidade de turnos ({minRestShifts * 24}h · aceito: 1 a{' '}
                {maxAllowedMinRest}).
              </span>
            </div>
            {isAdmin ? (
              <input
                type="number"
                min={1}
                max={maxAllowedMinRest}
                step={1}
                value={minRestShifts}
                onChange={(e) => {
                  const v = Math.round(Number(e.target.value));
                  setMinRestShifts(
                    Number.isFinite(v) ? clampMinRest(v) : 1
                  );
                  setSavedNotice(false);
                }}
                onBlur={handleSave}
                aria-label="Folga mínima em turnos"
                className="w-20 px-2 py-1.5 text-center font-mono font-bold tabular-nums text-sm rounded border border-teal-500 bg-white focus:outline-none focus:ring-1 focus:ring-teal-600 shrink-0"
              />
            ) : (
              <span className="font-mono font-bold tabular-nums text-slate-900 px-3 py-1 bg-slate-100 rounded shrink-0">
                {minRestShifts}
              </span>
            )}
          </div>
        </div>
      </div>

      {isAdmin && (isDirty || isSaving || savedNotice) && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600">
            {isSaving
              ? 'Salvando parâmetros...'
              : savedNotice
              ? 'Parâmetros salvos na nuvem.'
              : 'Alterações pendentes.'}
          </span>
          {isDirty && (
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Salvar</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

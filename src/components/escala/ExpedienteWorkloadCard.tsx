import React, { useEffect, useState } from 'react';
import { Clock, Save, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { Service24hConfig } from '../../types/escala';

interface ExpedienteWorkloadCardProps {
  config: Service24hConfig;
  isAdmin: boolean;
  onSave: (updated: Service24hConfig) => Promise<void>;
}

function formatHoursPt(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  return `${String(rounded).replace('.', ',')}h`;
}

export const ExpedienteWorkloadCard: React.FC<ExpedienteWorkloadCardProps> = ({
  config,
  isAdmin,
  onSave,
}) => {
  const fallbackMonThu = Number.isFinite(Number(config.chSegQui))
    ? Number(config.chSegQui)
    : 6.5;

  const [chSeg, setChSeg] = useState<number>(config.chSeg ?? fallbackMonThu);
  const [chTer, setChTer] = useState<number>(config.chTer ?? fallbackMonThu);
  const [chQua, setChQua] = useState<number>(config.chQua ?? fallbackMonThu);
  const [chQui, setChQui] = useState<number>(config.chQui ?? fallbackMonThu);
  const [chSex, setChSex] = useState<number>(config.chSex ?? 4);
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const fb = Number.isFinite(Number(config.chSegQui))
      ? Number(config.chSegQui)
      : 6.5;
    setChSeg(config.chSeg ?? fb);
    setChTer(config.chTer ?? fb);
    setChQua(config.chQua ?? fb);
    setChQui(config.chQui ?? fb);
    setChSex(config.chSex ?? 4);
  }, [
    config.chSegQui,
    config.chSeg,
    config.chTer,
    config.chQua,
    config.chQui,
    config.chSex,
  ]);

  const weeklyTotal = chSeg + chTer + chQua + chQui + chSex;
  const currentSeg = config.chSeg ?? fallbackMonThu;
  const currentTer = config.chTer ?? fallbackMonThu;
  const currentQua = config.chQua ?? fallbackMonThu;
  const currentQui = config.chQui ?? fallbackMonThu;
  const currentSex = config.chSex ?? 4;

  const isDirty =
    chSeg !== currentSeg ||
    chTer !== currentTer ||
    chQua !== currentQua ||
    chQui !== currentQui ||
    chSex !== currentSex;

  const clampVal = (raw: string) => {
    const v = Number(raw);
    return Number.isFinite(v) ? Math.min(24, Math.max(0, v)) : 0;
  };

  const handleSave = async () => {
    if (!isAdmin || !isDirty) return;
    setIsSaving(true);
    setSavedNotice(false);
    setSaveError(null);
    try {
      const avgSegQui =
        Math.round(((chSeg + chTer + chQua + chQui) / 4) * 100) / 100;
      await onSave({
        ...config,
        chSegQui: avgSegQui,
        chSeg,
        chTer,
        chQua,
        chQui,
        chSex,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setSaveError(
          'Permissão negada no Firestore ao gravar os novos campos diários. Publique o arquivo firestore.rules atualizado no Console Firebase.'
        );
      } else {
        setSaveError('Não foi possível salvar a carga horária do expediente.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const days = [
    {
      key: 'seg',
      label: 'Segunda-feira',
      short: 'SEG',
      value: chSeg,
      setter: setChSeg,
    },
    {
      key: 'ter',
      label: 'Terça-feira',
      short: 'TER',
      value: chTer,
      setter: setChTer,
    },
    {
      key: 'qua',
      label: 'Quarta-feira',
      short: 'QUA',
      value: chQua,
      setter: setChQua,
    },
    {
      key: 'qui',
      label: 'Quinta-feira',
      short: 'QUI',
      value: chQui,
      setter: setChQui,
    },
    {
      key: 'sex',
      label: 'Sexta-feira',
      short: 'SEX',
      value: chSex,
      setter: setChSex,
    },
  ];

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Clock className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Carga Horária do Expediente
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Horas diárias de segunda a sexta utilizadas no cálculo de CH dos
              militares de Expediente (inclusive na Impressão). Sábados,
              domingos e feriados não contam expediente.
            </p>
          </div>
        </div>

        <div className="text-right text-xs">
          <span className="text-slate-500 block">Total semanal</span>
          <span className="font-mono font-bold text-sm text-teal-800 tabular-nums">
            {formatHoursPt(weeklyTotal)}
          </span>
        </div>
      </div>

      <div className="p-6 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {days.map((d) => (
            <div
              key={d.key}
              className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  {d.short}
                </span>
                <span className="text-[10px] text-slate-500 truncate">
                  {d.label}
                </span>
              </div>

              {isAdmin ? (
                <div className="flex items-center gap-1.5 mt-0.5">
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={24}
                    value={d.value}
                    onChange={(e) => {
                      d.setter(clampVal(e.target.value));
                      setSavedNotice(false);
                      setSaveError(null);
                    }}
                    aria-label={`Carga horária de ${d.label}`}
                    className="w-full px-2 py-1.5 text-center font-mono font-semibold tabular-nums text-sm rounded border border-slate-300 bg-white focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                  />
                  <span className="text-xs font-mono text-slate-600 shrink-0">
                    h
                  </span>
                </div>
              ) : (
                <div className="font-mono font-bold tabular-nums text-sm text-slate-900 py-1 text-center bg-white rounded border border-slate-200">
                  {formatHoursPt(d.value)}
                </div>
              )}
            </div>
          ))}
        </div>

        {saveError && (
          <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-red-800 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{saveError}</span>
          </div>
        )}

        {isAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs">
              {savedNotice ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Carga horária salva na nuvem.</span>
                </span>
              ) : isDirty ? (
                <span className="text-amber-700 font-medium">
                  Alterações pendentes — clique em Salvar para aplicar.
                </span>
              ) : (
                <span className="text-slate-500">
                  Sincronizado com a base de dados.
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving || !isDirty}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Salvando...' : 'Salvar carga horária'}</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

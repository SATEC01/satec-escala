import React, { useMemo } from 'react';
import type { GlobalSettings, MonthlySchedule, RosterFull } from '../../types/escala';
import { MONTH_NAMES_PT } from '../../lib/scheduleEngine';

export type NightShiftSignerKey = 'chTcst' | 'chTiop' | 'chSti' | 'chCtr' | 'chDt';

interface PrintAdicionalNoturnoSheetProps {
  schedule: MonthlySchedule;
  member: RosterFull;
  shiftDays: number[];
  settings: GlobalSettings;
  documentDateIso: string;
  signerKey: NightShiftSignerKey;
}

const SIGNER_ROLE_LABELS: Record<NightShiftSignerKey, string> = {
  chTcst: 'Chefe da TCST',
  chTiop: 'Chefe da TIOP',
  chSti: 'Chefe da STI',
  chCtr: 'Chefe da CTR',
  chDt: 'Chefe da DT',
};

function parseClockMinutes(clock: string, fallbackMinutes: number): number {
  const match = (clock || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallbackMinutes;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallbackMinutes;
  }
  return h * 60 + m;
}

export function calcNightShiftDurationMinutes(
  startClock: string,
  endClock: string
): number {
  const startMin = parseClockMinutes(startClock, 22 * 60);
  const endMin = parseClockMinutes(endClock, 5 * 60);
  if (endMin === startMin) return 0;
  return endMin > startMin ? endMin - startMin : 24 * 60 - startMin + endMin;
}

export function formatClockShortPt(clock: string, fallback: string): string {
  const match = (clock || fallback).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallback;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

export function formatDurationShortPt(totalMinutes: number): string {
  const safeMin = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safeMin / 60);
  const mins = safeMin % 60;
  return mins === 0 ? `${hours}h` : `${hours}h${String(mins).padStart(2, '0')}`;
}

function formatLongDatePt(isoDate: string): string {
  const match = (isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = (MONTH_NAMES_PT[monthIdx] || '').toLowerCase();
  if (!monthName) return isoDate;
  return `${day} de ${monthName} de ${year}`;
}

export const PrintAdicionalNoturnoSheet: React.FC<
  PrintAdicionalNoturnoSheetProps
> = ({
  schedule,
  member,
  shiftDays,
  settings,
  documentDateIso,
  signerKey,
}) => {
  const startClock = settings.adicNoturnoInicio || '22:00';
  const endClock = settings.adicNoturnoFim || '05:00';

  const startLabel = useMemo(
    () => formatClockShortPt(startClock, '22:00'),
    [startClock]
  );
  const endLabel = useMemo(
    () => formatClockShortPt(endClock, '05:00'),
    [endClock]
  );
  const durationMinutesPerShift = useMemo(
    () => calcNightShiftDurationMinutes(startClock, endClock),
    [startClock, endClock]
  );
  const durationPerShiftLabel = useMemo(
    () => formatDurationShortPt(durationMinutesPerShift),
    [durationMinutesPerShift]
  );
  const totalDurationLabel = useMemo(
    () => formatDurationShortPt(durationMinutesPerShift * shiftDays.length),
    [durationMinutesPerShift, shiftDays.length]
  );

  const monthHeaderLabel = `${(
    MONTH_NAMES_PT[schedule.month - 1] || ''
  ).toUpperCase()}/${schedule.year}`;

  const sortedDays = useMemo(
    () => [...shiftDays].sort((a, b) => a - b),
    [shiftDays]
  );

  const totalRows = Math.max(12, sortedDays.length);
  const rows = useMemo(
    () =>
      Array.from({ length: totalRows }, (_, idx) => {
        const day = sortedDays[idx] ?? null;
        const formattedDate =
          day !== null
            ? `${String(day).padStart(2, '0')}/${String(
                schedule.month
              ).padStart(2, '0')}/${schedule.year}`
            : '';
        return {
          item: String(idx + 1).padStart(2, '0'),
          formattedDate,
          hasShift: day !== null,
        };
      }),
    [totalRows, sortedDays, schedule.month, schedule.year]
  );

  const displayFullName = (
    member.nomeCompleto?.trim() || member.nomeGuerra.trim()
  ).toUpperCase();

  const signerName = useMemo(() => {
    const map: Record<NightShiftSignerKey, string> = {
      chTcst: settings.chTcst,
      chTiop: settings.chTiop,
      chSti: settings.chSti,
      chCtr: settings.chCtr,
      chDt: settings.chDt,
    };
    return (map[signerKey] || '').trim() || '—';
  }, [settings, signerKey]);

  const signerRoleLabel = SIGNER_ROLE_LABELS[signerKey];
  const dateText = formatLongDatePt(documentDateIso);

  return (
    <div className="print-only-container w-full max-w-[210mm] mx-auto rounded-xl border border-slate-200 bg-white px-[14mm] py-[12mm] text-black shadow-sm">
      {/* Institutional Header */}
      <div className="flex flex-col items-center text-center leading-snug mb-6">
        <img
          src="/brasao-republica.jpg"
          alt="Brasão da República Federativa do Brasil"
          className="w-[62px] h-[62px] object-contain grayscale mb-2"
        />
        <div className="text-[11px] font-bold uppercase">
          MINISTÉRIO DA DEFESA
        </div>
        <div className="text-[11px] font-bold uppercase mt-0.5">
          COMANDO DA AERONÁUTICA
        </div>
        <div className="text-[11px] font-bold uppercase mt-0.5">
          PRIMEIRO CENTRO INTEGRADO DE DEFESA AÉREA E CONTROLE DE TRÁFEGO AÉREO
        </div>
        <div className="text-[11px] font-bold uppercase mt-0.5">
          SUBDIVISÃO DE TECNOLOGIA DA INFORMAÇÃO
        </div>
        <div className="text-[11.5px] font-bold uppercase underline underline-offset-2 mt-1">
          QUADRO DE HORÁRIO DE TRABALHO NOTURNO
        </div>
        <div className="text-[11.5px] font-bold uppercase mt-5">
          {monthHeaderLabel}
        </div>
      </div>

      {/* Main Official Table */}
      <table className="w-full table-fixed border-collapse border-[1.25px] border-black text-[11px] leading-tight">
        <colgroup>
          <col className="w-[11%]" />
          <col className="w-[21%]" />
          <col className="w-[22%]" />
          <col className="w-[22%]" />
          <col className="w-[24%]" />
        </colgroup>
        <tbody>
          {/* NOME row */}
          <tr>
            <td
              colSpan={5}
              className="border border-black px-2 py-[5px] text-left"
            >
              <span className="font-normal">NOME:</span>
              <span className="inline-block w-8" />
              <span className="font-bold uppercase">{displayFullName}</span>
            </td>
          </tr>

          {/* Nº SARAM row */}
          <tr>
            <td
              colSpan={5}
              className="border border-black px-2 py-[5px] text-left"
            >
              <span className="font-normal">Nº SARAM:</span>
              <span className="inline-block w-2" />
              <span className="font-bold tabular-nums">
                {member.saram || ''}
              </span>
            </td>
          </tr>

          {/* Column Headers */}
          <tr>
            <th className="border border-black px-1.5 py-[5px] text-center font-bold uppercase">
              ITEM
            </th>
            <th className="border border-black px-1.5 py-[5px] text-center font-bold uppercase">
              DATA
            </th>
            <th className="border border-black px-1.5 py-[5px] text-center font-bold uppercase">
              INÍCIO
            </th>
            <th className="border border-black px-1.5 py-[5px] text-center font-bold uppercase">
              TÉRMINO
            </th>
            <th className="border border-black px-1.5 py-[5px] text-center font-bold uppercase">
              HORAS TRABALHADAS
            </th>
          </tr>

          {/* Shift rows (01..12+) */}
          {rows.map((row) => (
            <tr key={row.item}>
              <td className="border border-black px-1.5 py-[4.5px] text-center font-bold tabular-nums">
                {row.item}
              </td>
              <td className="border border-black px-1.5 py-[4.5px] text-center tabular-nums">
                {row.hasShift ? row.formattedDate : '\u00A0'}
              </td>
              <td className="border border-black px-1.5 py-[4.5px] text-center tabular-nums">
                {row.hasShift ? startLabel : '\u00A0'}
              </td>
              <td className="border border-black px-1.5 py-[4.5px] text-center tabular-nums">
                {row.hasShift ? endLabel : '\u00A0'}
              </td>
              <td className="border border-black px-1.5 py-[4.5px] text-center tabular-nums">
                {row.hasShift ? durationPerShiftLabel : '\u00A0'}
              </td>
            </tr>
          ))}

          {/* Total row */}
          <tr>
            <td
              colSpan={4}
              className="border border-black px-2 py-[5px] text-center font-bold uppercase"
            >
              TOTAL DE HORAS TRABALHADAS:
            </td>
            <td className="border border-black px-1.5 py-[5px] text-center font-bold tabular-nums">
              {totalDurationLabel}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Locality & Date */}
      <div className="mt-10 text-[11px] text-left">
        Brasília - DF{dateText ? `, ${dateText}.` : '.'}
      </div>

      {/* Signature */}
      <div className="mt-16 flex flex-col items-center text-center text-[11px] leading-snug">
        <div>{signerName}</div>
        <div>{signerRoleLabel}</div>
      </div>
    </div>
  );
};

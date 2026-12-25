import React, { useMemo } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight } from 'lucide-react';
import type { MonthlySchedule, PermutaRecord } from '../../types/escala';
import {
  addDaysIso,
  formatIsoDate,
  getWeekdayShortPt,
} from '../../lib/scheduleEngine';

interface PermutaImpactStripProps {
  permuta: PermutaRecord;
  viewerLegenda: string;
  months: MonthlySchedule[];
  /** 'preview' when swap is pending; 'applied' when already executed */
  mode: 'preview' | 'applied';
  /** Optional subject label when shown to an admin inspecting another supervisor */
  subjectName?: string;
  /** Optional schedule slot (1 = turno1, 2 = turno2) to isolate dual-team schedules */
  slot?: 1 | 2;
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

function parseIsoParts(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return {
    year: y || 2026,
    month: m || 1,
    day: d || 1,
    weekday: getWeekdayShortPt(y || 2026, m || 1, d || 1),
    monthShort: MONTH_SHORT_LOWER_PT[(m || 1) - 1] || '',
  };
}

function formatDayShort(iso: string, includeMonth: boolean): string {
  const p = parseIsoParts(iso);
  const dd = String(p.day).padStart(2, '0');
  return includeMonth ? `${dd}/${p.monthShort}` : dd;
}

interface TimelineNode {
  iso: string;
  day: number;
  month: number;
  monthShort: string;
  weekday: string;
  kind: 'prev' | 'between' | 'next' | 'enter' | 'leave';
}

export const PermutaImpactStrip: React.FC<PermutaImpactStripProps> = ({
  permuta,
  viewerLegenda,
  months,
  mode,
  subjectName,
  slot,
}) => {
  const leg = viewerLegenda.trim().toUpperCase();

  const analysis = useMemo(() => {
    if (!leg) return null;

    const reqLeg = permuta.requesterLegenda.trim().toUpperCase();
    const tgtLeg = permuta.targetLegenda.trim().toUpperCase();

    let leaveIso: string | null = null;
    let enterIso: string | null = null;

    if (leg === tgtLeg) {
      if (permuta.type === 'casada') {
        leaveIso = permuta.toDate || null;
        enterIso = permuta.fromDate || null;
      } else {
        leaveIso = null;
        enterIso = permuta.fromDate || null;
      }
    } else if (leg === reqLeg) {
      if (permuta.type === 'casada') {
        leaveIso = permuta.fromDate || null;
        enterIso = permuta.toDate || null;
      } else {
        leaveIso = permuta.fromDate || null;
        enterIso = null;
      }
    } else {
      return null;
    }

    const swapDates = [leaveIso, enterIso].filter(Boolean) as string[];
    if (swapDates.length === 0) return null;
    swapDates.sort();
    const minSwapIso = swapDates[0];
    const maxSwapIso = swapDates[swapDates.length - 1];

    // Collect all scheduled ISO dates for this supervisor across all months
    const allDatesSet = new Set<string>();
    for (const m of months) {
      for (const row of m.days) {
        const t1 = row.turno1.trim().toUpperCase();
        const t2 = row.turno2.trim().toUpperCase();
        const matches =
          slot === 1
            ? t1 === leg
            : slot === 2
            ? t2 === leg
            : t1 === leg || t2 === leg;
        if (matches) {
          allDatesSet.add(formatIsoDate(m.year, m.month, row.day));
        }
      }
    }

    // Unaffected surrounding shifts (exclude the swapped dates themselves)
    const otherShiftIsos = Array.from(allDatesSet)
      .filter((d) => d !== leaveIso && d !== enterIso)
      .sort();

    const prevIso =
      otherShiftIsos.filter((d) => d < minSwapIso).slice(-1)[0] || null;
    const nextIso =
      otherShiftIsos.find((d) => d > maxSwapIso) || null;
    const betweenIsos = otherShiftIsos.filter(
      (d) => d > minSwapIso && d < maxSwapIso
    );

    // Check if the entering shift creates a consecutive shift (dobra) or short rest (< 2 days)
    const resultingShiftSet = new Set(otherShiftIsos);
    if (enterIso) resultingShiftSet.add(enterIso);

    const hasDobra = Boolean(
      enterIso &&
        (resultingShiftSet.has(addDaysIso(enterIso, -1)) ||
          resultingShiftSet.has(addDaysIso(enterIso, 1)))
    );
    const hasShortRest = Boolean(
      enterIso &&
        (resultingShiftSet.has(addDaysIso(enterIso, -2)) ||
          resultingShiftSet.has(addDaysIso(enterIso, 2)))
    );

    // Build chronological node list
    const nodes: TimelineNode[] = [];
    const pushNode = (iso: string, kind: TimelineNode['kind']) => {
      const p = parseIsoParts(iso);
      nodes.push({
        iso,
        day: p.day,
        month: p.month,
        monthShort: p.monthShort,
        weekday: p.weekday,
        kind,
      });
    };

    if (prevIso) pushNode(prevIso, 'prev');

    if (enterIso && leaveIso) {
      if (enterIso < leaveIso) {
        pushNode(enterIso, 'enter');
        for (const bIso of betweenIsos) pushNode(bIso, 'between');
        pushNode(leaveIso, 'leave');
      } else {
        pushNode(leaveIso, 'leave');
        for (const bIso of betweenIsos) pushNode(bIso, 'between');
        pushNode(enterIso, 'enter');
      }
    } else if (enterIso) {
      pushNode(enterIso, 'enter');
    } else if (leaveIso) {
      pushNode(leaveIso, 'leave');
    }

    if (nextIso) pushNode(nextIso, 'next');

    const distinctMonths = new Set(nodes.map((n) => n.month));
    const showMonthLabel = distinctMonths.size > 1;

    // Direct arrow between adjacent enter/leave tiles (e.g. 17  21 <- 22  24)
    const directArrow: 'left' | 'right' | null =
      enterIso && leaveIso && betweenIsos.length === 0
        ? enterIso < leaveIso
          ? 'left'
          : 'right'
        : null;

    // Build natural Portuguese explanation sentence
    const fmt = (iso: string) => formatDayShort(iso, showMonthLabel);
    const swapVerb =
      enterIso && leaveIso
        ? mode === 'applied'
          ? `saiu de ${fmt(leaveIso)} para ${fmt(enterIso)}`
          : `sai de ${fmt(leaveIso)} para ${fmt(enterIso)}`
        : enterIso
        ? mode === 'applied'
          ? `entrou no dia ${fmt(enterIso)}`
          : `entra no dia ${fmt(enterIso)}`
        : leaveIso
        ? mode === 'applied'
          ? `saiu do dia ${fmt(leaveIso)}`
          : `sai do dia ${fmt(leaveIso)}`
        : '';

    let sentence = '';
    if (prevIso && nextIso) {
      sentence = `Está no dia ${fmt(prevIso)}, ${swapVerb} e está no dia ${fmt(
        nextIso
      )}.`;
    } else if (prevIso) {
      sentence = `Está no dia ${fmt(prevIso)} e ${swapVerb}.`;
    } else if (nextIso) {
      sentence = `${
        swapVerb.charAt(0).toUpperCase() + swapVerb.slice(1)
      } e está no dia ${fmt(nextIso)}.`;
    } else {
      sentence = `${swapVerb.charAt(0).toUpperCase() + swapVerb.slice(1)}.`;
    }

    return {
      nodes,
      directArrow,
      showMonthLabel,
      sentence,
      hasDobra,
      hasShortRest,
      hasBetween: betweenIsos.length > 0,
      leaveIso,
      enterIso,
    };
  }, [leg, permuta, months, mode, slot]);

  if (!analysis) return null;

  return (
    <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 space-y-2">
      {subjectName && (
        <p className="text-[11px] font-medium text-slate-500">
          Escala de <span className="text-slate-700 font-semibold">{subjectName}</span>:
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {analysis.nodes.map((node, idx) => {
          const prevNode = idx > 0 ? analysis.nodes[idx - 1] : null;
          const isSwapArrowSlot =
            analysis.directArrow !== null &&
            prevNode &&
            ((prevNode.kind === 'enter' && node.kind === 'leave') ||
              (prevNode.kind === 'leave' && node.kind === 'enter'));

          const dayStr = String(node.day).padStart(2, '0');
          const tagText =
            node.kind === 'enter'
              ? 'Entra'
              : node.kind === 'leave'
              ? 'Sai'
              : node.kind === 'prev'
              ? 'Antes'
              : node.kind === 'next'
              ? 'Depois'
              : 'Escalado';

          const hasRestAlert = analysis.hasDobra || analysis.hasShortRest;

          const tileClass =
            node.kind === 'enter'
              ? hasRestAlert
                ? 'border-amber-500 bg-amber-50 text-amber-950'
                : 'border-teal-600 bg-teal-50 text-teal-950'
              : node.kind === 'leave'
              ? 'border-dashed border-slate-300 bg-white text-slate-400'
              : 'border-slate-200 bg-white text-slate-700';

          const labelClass =
            node.kind === 'enter'
              ? hasRestAlert
                ? 'text-amber-700 font-semibold'
                : 'text-teal-700 font-semibold'
              : node.kind === 'leave'
              ? 'text-slate-400'
              : 'text-slate-400';

          return (
            <React.Fragment key={`${node.iso}-${node.kind}`}>
              {isSwapArrowSlot ? (
                <span
                  className="inline-flex items-center justify-center px-1 text-teal-700"
                  aria-label={
                    analysis.directArrow === 'left'
                      ? 'sai do dia seguinte para o anterior'
                      : 'sai do dia anterior para o seguinte'
                  }
                >
                  {analysis.directArrow === 'left' ? (
                    <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
                  ) : (
                    <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                  )}
                </span>
              ) : idx > 0 ? (
                <span
                  className="w-2.5 h-px bg-slate-300 shrink-0"
                  aria-hidden="true"
                />
              ) : null}

              <div
                className={`min-w-[54px] px-2 py-1.5 rounded-lg border text-center flex flex-col items-center justify-center ${tileClass}`}
              >
                <span className="text-[9px] font-semibold uppercase tracking-wide opacity-75 leading-none">
                  {node.weekday}
                </span>
                <span
                  className={`mt-1 text-sm font-bold font-mono tabular-nums leading-none ${
                    node.kind === 'leave' ? 'line-through' : ''
                  }`}
                >
                  {dayStr}
                  {analysis.showMonthLabel && (
                    <span className="text-[10px] font-normal ml-0.5">
                      /{node.monthShort}
                    </span>
                  )}
                </span>
                <span className={`mt-1 text-[9px] leading-none ${labelClass}`}>
                  {tagText}
                </span>
              </div>
            </React.Fragment>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600">
        <span>{analysis.sentence}</span>
        {analysis.hasDobra && (
          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Atenção: gera dobra (dias seguidos)</span>
          </span>
        )}
        {!analysis.hasDobra && analysis.hasShortRest && (
          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Atenção: folga inferior a 2 dias</span>
          </span>
        )}
      </div>
    </div>
  );
};

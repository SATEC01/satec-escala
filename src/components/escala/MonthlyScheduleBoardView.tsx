import React, { useMemo, useState } from 'react';
import {
  normalizeEfetivo,
  type MonthlySchedule,
  type RosterMember,
} from '../../types/escala';
import {
  formatIsoDate,
  getScheduleDisplayStatus,
  getWeekdayShortPt,
  isWeekendDay,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';

interface MonthlyScheduleBoardViewProps {
  schedule: MonthlySchedule;
  roster: RosterMember[];
  turno1Label?: string;
  turno2Label?: string;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
  currentMemberId?: string;
  userLegenda?: string;
  userEfetivoId?: string;
}

interface HighlightSelection {
  slot: 1 | 2;
  memberId?: string;
  legenda: string;
  label: string;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const MonthlyScheduleBoardView: React.FC<
  MonthlyScheduleBoardViewProps
> = ({
  schedule,
  roster,
  turno1Label = 'IOP',
  turno2Label = 'COM',
  turno1EfetivoId = '',
  turno2EfetivoId = '',
  currentMemberId = '',
  userLegenda = '',
  userEfetivoId = '',
}) => {
  const [selectedHighlight, setSelectedHighlight] =
    useState<HighlightSelection | null>(null);

  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const statusInfo = useMemo(
    () => getScheduleDisplayStatus(schedule),
    [schedule]
  );

  const turno1EfetivoNorm = normalizeEfetivo(turno1EfetivoId);
  const turno2EfetivoNorm = normalizeEfetivo(turno2EfetivoId);
  const userEfetivoNorm = normalizeEfetivo(userEfetivoId);
  const userLegUpper = userLegenda.trim().toUpperCase();

  const { memberById, memberByEfetivoLeg, memberByLeg } = useMemo(() => {
    const byId = new Map<string, RosterMember>();
    const byEfLeg = new Map<string, RosterMember>();
    const byLeg = new Map<string, RosterMember>();

    const prefer = (prev: RosterMember | undefined, next: RosterMember) =>
      !prev || (!prev.active && next.active) || (prev.excluso && !next.excluso);

    for (const m of roster) {
      if (m.id) byId.set(m.id, m);
      const leg = (m.legenda || '').trim().toUpperCase();
      if (!leg) continue;
      if (prefer(byLeg.get(leg), m)) {
        byLeg.set(leg, m);
      }
      const ef = normalizeEfetivo(m.efetivo);
      if (ef) {
        const key = `${ef}::${leg}`;
        if (prefer(byEfLeg.get(key), m)) {
          byEfLeg.set(key, m);
        }
      }
    }

    return {
      memberById: byId,
      memberByEfetivoLeg: byEfLeg,
      memberByLeg: byLeg,
    };
  }, [roster]);

  const resolveMember = (
    rawLeg: string | undefined,
    memberId: string | undefined,
    efetivoNorm: string
  ): RosterMember | undefined => {
    const leg = (rawLeg || '').trim().toUpperCase();
    if (!leg) return undefined;
    if (memberId) {
      const byId = memberById.get(memberId);
      if (byId) return byId;
    }
    if (efetivoNorm) {
      const byEf = memberByEfetivoLeg.get(`${efetivoNorm}::${leg}`);
      if (byEf) return byEf;
    }
    return memberByLeg.get(leg);
  };

  const rows = useMemo(() => {
    return [...schedule.days]
      .sort((a, b) => a.day - b.day)
      .map((d) => {
        const isoDate = formatIsoDate(schedule.year, schedule.month, d.day);
        const leg1 = (d.turno1 || '').trim().toUpperCase();
        const leg2 = (d.turno2 || '').trim().toUpperCase();
        const member1 = resolveMember(leg1, d.turno1MemberId, turno1EfetivoNorm);
        const member2 = resolveMember(leg2, d.turno2MemberId, turno2EfetivoNorm);
        const label1 = member1
          ? `${member1.grad} ${member1.nomeGuerra}`.trim()
          : leg1;
        const label2 = member2
          ? `${member2.grad} ${member2.nomeGuerra}`.trim()
          : leg2;

        return {
          day: d.day,
          isoDate,
          isToday: isoDate === todayIso,
          isWeekend: isWeekendDay(schedule.year, schedule.month, d.day),
          weekday: getWeekdayShortPt(schedule.year, schedule.month, d.day),
          leg1,
          memberId1: member1?.id || d.turno1MemberId || '',
          label1,
          leg2,
          memberId2: member2?.id || d.turno2MemberId || '',
          label2,
        };
      });
  }, [
    schedule,
    todayIso,
    memberById,
    memberByEfetivoLeg,
    memberByLeg,
    turno1EfetivoNorm,
    turno2EfetivoNorm,
  ]);

  const filledCounts = useMemo(() => {
    let t1 = 0;
    let t2 = 0;
    for (const r of rows) {
      if (r.leg1) t1++;
      if (r.leg2) t2++;
    }
    return { t1, t2 };
  }, [rows]);

  const isCellHighlighted = (
    slot: 1 | 2,
    leg: string,
    memberId: string
  ): boolean => {
    if (!leg) return false;
    if (selectedHighlight) {
      if (selectedHighlight.slot !== slot) return false;
      if (selectedHighlight.memberId && memberId) {
        return selectedHighlight.memberId === memberId;
      }
      return selectedHighlight.legenda === leg;
    }
    if (currentMemberId && memberId) {
      return currentMemberId === memberId;
    }
    if (!userLegUpper || leg !== userLegUpper) return false;
    if (!userEfetivoNorm) return true;
    const slotEfetivoNorm = slot === 2 ? turno2EfetivoNorm : turno1EfetivoNorm;
    return !slotEfetivoNorm || slotEfetivoNorm === userEfetivoNorm;
  };

  const toggleHighlight = (
    slot: 1 | 2,
    leg: string,
    memberId: string,
    label: string
  ) => {
    if (!leg) return;
    setSelectedHighlight((prev) => {
      if (
        prev &&
        prev.slot === slot &&
        ((prev.memberId && memberId && prev.memberId === memberId) ||
          prev.legenda === leg)
      ) {
        return null;
      }
      return { slot, memberId: memberId || undefined, legenda: leg, label };
    });
  };

  const monthTitle = `${MONTH_NAMES_PT[schedule.month - 1]} / ${schedule.year}`;

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden max-w-4xl">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Escala — {monthTitle}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            <span>{statusInfo.label}</span>
            <span aria-hidden="true"> · </span>
            <span>
              SUP {turno2Label}: {filledCounts.t2}/{schedule.daysInMonth}
            </span>
            <span aria-hidden="true"> · </span>
            <span>
              SUP {turno1Label}: {filledCounts.t1}/{schedule.daysInMonth}
            </span>
          </p>
        </div>

        {selectedHighlight && (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>
              Destacando{' '}
              <strong className="text-slate-900">
                {selectedHighlight.label}
              </strong>{' '}
              ({selectedHighlight.slot === 2 ? turno2Label : turno1Label})
            </span>
            <button
              type="button"
              onClick={() => setSelectedHighlight(null)}
              className="text-teal-700 hover:text-teal-900 font-medium underline underline-offset-2 cursor-pointer"
            >
              Limpar
            </button>
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <th className="py-2.5 px-3 text-center w-16">Dia</th>
              <th className="py-2.5 px-3 text-center w-16">Sem</th>
              <th className="py-2.5 px-4">SUP {turno2Label}</th>
              <th className="py-2.5 px-4">SUP {turno1Label}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const hi1 = isCellHighlighted(1, r.leg1, r.memberId1);
              const hi2 = isCellHighlighted(2, r.leg2, r.memberId2);

              return (
                <tr
                  key={r.day}
                  className={
                    r.isToday
                      ? 'bg-teal-50/70'
                      : r.isWeekend
                      ? 'bg-rose-50/60 hover:bg-rose-50/90'
                      : 'hover:bg-slate-50/80'
                  }
                >
                  <td className="py-2 px-3 text-center font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                    <span>{String(r.day).padStart(2, '0')}</span>
                    {r.isToday && (
                      <span className="ml-1.5 font-sans text-[10px] font-semibold text-teal-700">
                        Hoje
                      </span>
                    )}
                  </td>
                  <td
                    className={`py-2 px-3 text-center font-mono whitespace-nowrap ${
                      r.isWeekend
                        ? 'text-rose-700 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    {r.weekday}
                  </td>
                  <td
                    className={`py-2 px-4 whitespace-nowrap ${
                      hi2 ? 'bg-blue-100/70' : ''
                    }`}
                  >
                    {r.leg2 ? (
                      <button
                        type="button"
                        onClick={() =>
                          toggleHighlight(2, r.leg2, r.memberId2, r.label2)
                        }
                        title="Clique para destacar os serviços deste militar no mês"
                        className="inline-flex items-center gap-2 text-left cursor-pointer group"
                      >
                        <span className="font-mono font-bold text-blue-700 w-4 text-center">
                          {r.leg2}
                        </span>
                        <span
                          className={`${
                            hi2
                              ? 'font-semibold text-blue-950'
                              : 'text-slate-900 group-hover:text-blue-700'
                          }`}
                        >
                          {r.label2}
                        </span>
                      </button>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td
                    className={`py-2 px-4 whitespace-nowrap ${
                      hi1 ? 'bg-emerald-100/70' : ''
                    }`}
                  >
                    {r.leg1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          toggleHighlight(1, r.leg1, r.memberId1, r.label1)
                        }
                        title="Clique para destacar os serviços deste militar no mês"
                        className="inline-flex items-center gap-2 text-left cursor-pointer group"
                      >
                        <span className="font-mono font-bold text-emerald-700 w-4 text-center">
                          {r.leg1}
                        </span>
                        <span
                          className={`${
                            hi1
                              ? 'font-semibold text-emerald-950'
                              : 'text-slate-900 group-hover:text-emerald-700'
                          }`}
                        >
                          {r.label1}
                        </span>
                      </button>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};

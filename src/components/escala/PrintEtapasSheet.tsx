import React, { useMemo } from 'react';
import {
  normalizeEfetivo,
  type GlobalSettings,
  type MonthlySchedule,
  type RosterFull,
} from '../../types/escala';
import { isRosterMemberActive, MONTH_NAMES_PT } from '../../lib/scheduleEngine';

interface PrintEtapasSheetProps {
  schedule: MonthlySchedule;
  roster: RosterFull[];
  settings: GlobalSettings;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
}

interface EtapasMemberRow {
  member: RosterFull;
  days: Set<number>;
}

function getSafeAnt(ant: number | undefined): number {
  const n = Number(ant);
  return Number.isFinite(n) && n > 0 ? n : 9999;
}

export const PrintEtapasSheet: React.FC<PrintEtapasSheetProps> = ({
  schedule,
  roster,
  settings,
  turno1EfetivoId = '',
  turno2EfetivoId = '',
}) => {
  const turno1EfetivoNorm = normalizeEfetivo(turno1EfetivoId);
  const turno2EfetivoNorm = normalizeEfetivo(turno2EfetivoId);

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
      const label = [senior.grad, senior.nomeGuerra].filter(Boolean).join(' ').trim();
      if (label) return label;
    }
    return settings.escalanteAbrev || settings.escalante || '—';
  }, [roster, settings.escalanteAbrev, settings.escalante]);

  const etapasRows = useMemo<EtapasMemberRow[]>(() => {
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
    const resolvedMemberMap = new Map<string, RosterFull>();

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

      resolvedMemberMap.set(member.id, member);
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

    const rows: EtapasMemberRow[] = [];
    for (const [id, days] of daysByMemberId.entries()) {
      if (days.size === 0) continue;
      const member = resolvedMemberMap.get(id);
      if (!member) continue;
      rows.push({ member, days });
    }

    rows.sort((a, b) => {
      const antDiff = getSafeAnt(a.member.ant) - getSafeAnt(b.member.ant);
      if (antDiff !== 0) return antDiff;
      return a.member.nomeGuerra.localeCompare(b.member.nomeGuerra);
    });

    return rows;
  }, [schedule.days, roster, turno1EfetivoNorm, turno2EfetivoNorm]);

  const dayNumbers = useMemo(
    () => Array.from({ length: schedule.daysInMonth }, (_, i) => i + 1),
    [schedule.daysInMonth]
  );

  const referenceMonthLabel = `${
    MONTH_NAMES_PT[schedule.month - 1] || ''
  }/${schedule.year}`;

  return (
    <div className="overflow-x-auto print:overflow-visible">
      <div className="print-only-container w-full min-w-[260mm] print:min-w-0 max-w-[297mm] mx-auto rounded-xl border border-slate-200 bg-white px-[7mm] py-[6mm] text-black shadow-sm">
        {/* Institutional Header */}
        <div className="flex flex-col items-center text-center leading-tight mb-2.5">
          <img
            src="/brasao-republica.jpg"
            alt="Brasão da República Federativa do Brasil"
            className="w-[46px] h-[46px] object-contain grayscale mb-1"
          />
          <div className="text-[10px] font-bold uppercase">
            MINISTÉRIO DA DEFESA
          </div>
          <div className="text-[10px] font-bold uppercase mt-0.5">
            COMANDO DA AERONÁUTICA
          </div>
          <div className="text-[10px] font-bold uppercase mt-0.5">
            PRIMEIRO CENTRO INTEGRADO DE DEFESA AÉREA E CONTROLE DE TRÁFEGO AÉREO
          </div>
          <div className="text-[11px] font-bold uppercase underline underline-offset-2 mt-2">
            PLANILHA DE CONTROLE DE ETAPAS
          </div>
        </div>

        {/* Upper Official Info, Legends & Command Signatures Table */}
        <table className="w-full table-fixed border-collapse border-[1.5px] border-black text-[9px] leading-tight">
          <colgroup>
            <col className="w-[20%]" />
            <col className="w-[51%]" />
            <col className="w-[29%]" />
          </colgroup>
          <tbody>
            {/* Row 1 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                OM ou SETOR
              </td>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                ESCALA TÉCNICA
              </td>
              <td
                rowSpan={4}
                className="border border-black px-2 pt-7 pb-1.5 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.cmte || '—'}</div>
                <div className="font-normal">Comandante do CINDACTA I</div>
              </td>
            </tr>

            {/* Row 2 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center">
                {settings.omSetor || '—'}
              </td>
              <td className="border border-black px-2 py-[3px] text-left">
                <span className="font-bold">RD</span> = Radar
                <span className="inline-block w-3" />
                <span className="font-bold">TD</span> = Técnico-de-Dia
                <span className="inline-block w-3" />
                <span className="font-bold">ED</span> = Eletricista-de-Dia
                <span className="inline-block w-3" />
                <span className="font-bold">KX</span> = KT/KF
              </td>
            </tr>

            {/* Row 3 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                ESCALANTE
              </td>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                ESCALA OPERACIONAL
              </td>
            </tr>

            {/* Row 4 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center">
                {escalanteLabel}
              </td>
              <td className="border border-black px-2 py-[3px] text-left">
                <span className="font-bold">OP</span> = Operador APP/ACC/TWR/AIS/COM/MET
                <span className="inline-block w-3" />
                <span className="font-bold">EC</span> = ECM
                <span className="inline-block w-3" />
                <span className="font-bold">CC</span> = CCAM
              </td>
            </tr>

            {/* Row 5 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                RAMAL
              </td>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                ESCALA RISAER
              </td>
              <td
                rowSpan={3}
                className="border border-black px-2 pt-7 pb-1.5 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.chDt || '—'}</div>
                <div className="font-normal">Chefe da DT</div>
              </td>
            </tr>

            {/* Row 6 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center tabular-nums">
                {settings.ramal || '—'}
              </td>
              <td
                rowSpan={2}
                className="border border-black px-2 py-[3px] text-left align-middle leading-relaxed"
              >
                <div>
                  <span className="font-bold">SD</span> = Sargento-de-Dia
                  <span className="inline-block w-3" />
                  <span className="font-bold">CD</span> = Cabo-de-Dia
                  <span className="inline-block w-3" />
                  <span className="font-bold">SG</span> = Soldado-da-Guarda
                  <span className="inline-block w-3" />
                  <span className="font-bold">MD</span> = Motorista-de-Dia
                </div>
                <div>
                  <span className="font-bold">AD</span> = Armeiro-de-Dia
                  <span className="inline-block w-3" />
                  <span className="font-bold">ST</span> = Sentinela
                  <span className="inline-block w-3" />
                  <span className="font-bold">PM</span> = Permanência Hotel/Clube/Destacamento
                </div>
              </td>
            </tr>

            {/* Row 7 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                TIPO DE ETAPA
              </td>
            </tr>

            {/* Row 8 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center">
                {settings.tipoEtapa || 'Mensal (10x)'}
              </td>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                OUTROS
              </td>
              <td
                rowSpan={3}
                className="border border-black px-2 pt-7 pb-1.5 text-center align-bottom text-[8.5px] leading-snug"
              >
                <div className="font-normal">{settings.chCtr || '—'}</div>
                <div className="font-normal">Chefe do CTR</div>
              </td>
            </tr>

            {/* Row 9 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center font-bold uppercase">
                MÊS DE REFERÊNCIA
              </td>
              <td
                rowSpan={2}
                className="border border-black px-2 py-[3px] text-left align-middle leading-relaxed"
              >
                <div>
                  <span className="font-bold">AA</span> = Apoio Administrativo
                  <span className="inline-block w-3" />
                  <span className="font-bold">AT</span> = Apoio Técnico
                  <span className="inline-block w-3" />
                  <span className="font-bold">AO</span> = Apoio Operacional
                  <span className="inline-block w-3" />
                  <span className="font-bold">SP</span> = Supervisor
                </div>
                <div>
                  <span className="font-bold">MN</span> = Mantenedor
                  <span className="inline-block w-3" />
                  <span className="font-bold">TC</span> = Técnico
                  <span className="inline-block w-3" />
                  <span className="font-bold">MT</span> = Motorista
                  <span className="inline-block w-3" />
                  <span className="font-bold">TL</span> = Telefonista
                  <span className="inline-block w-3" />
                  <span className="font-bold">DP</span> = Despachante
                </div>
              </td>
            </tr>

            {/* Row 10 */}
            <tr>
              <td className="border border-black px-1.5 py-[3px] text-center">
                {referenceMonthLabel}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Daily Control Matrix Table (MILITAR x SARAM x 1..daysInMonth x TOTAL) */}
        <table className="w-full table-fixed border-collapse border-x-[1.5px] border-b-[1.5px] border-black text-[9px] leading-tight">
          <colgroup>
            <col className="w-[12.5%]" />
            <col className="w-[7.5%]" />
            {dayNumbers.map((day) => (
              <col key={day} />
            ))}
            <col className="w-[5.5%]" />
          </colgroup>
          <thead>
            <tr className="bg-[#c8c8c8]">
              <th className="border-r border-b border-black px-1.5 py-[3.5px] text-center font-bold uppercase">
                MILITAR
              </th>
              <th className="border-r border-b border-black px-1 py-[3.5px] text-center font-bold uppercase">
                SARAM
              </th>
              {dayNumbers.map((day) => (
                <th
                  key={day}
                  className="border-r border-b border-black px-0 py-[3.5px] text-center font-bold tabular-nums"
                >
                  {day}
                </th>
              ))}
              <th className="border-b border-black px-1 py-[3.5px] text-center font-bold uppercase">
                TOTAL
              </th>
            </tr>
          </thead>
          <tbody>
            {etapasRows.length === 0 ? (
              <tr>
                <td
                  colSpan={dayNumbers.length + 3}
                  className="px-3 py-5 text-center text-slate-500"
                >
                  Nenhum serviço lançado nesta competência para gerar a planilha de etapas.
                </td>
              </tr>
            ) : (
              etapasRows.map(({ member, days }) => {
                const displayName = [member.grad, member.nomeGuerra]
                  .filter(Boolean)
                  .join(' ')
                  .trim();
                return (
                  <tr key={member.id}>
                    <td className="border-r border-b border-black px-1.5 py-[3px] text-left truncate">
                      {displayName}
                    </td>
                    <td className="border-r border-b border-black px-1 py-[3px] text-center tabular-nums truncate">
                      {member.saram || ''}
                    </td>
                    {dayNumbers.map((day) => (
                      <td
                        key={day}
                        className="border-r border-b border-black px-0 py-[3px] text-center font-normal"
                      >
                        {days.has(day) ? 'SP' : ''}
                      </td>
                    ))}
                    <td className="border-b border-black px-1 py-[3px] text-center tabular-nums">
                      {days.size}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

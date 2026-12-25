import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  AlertCircle,
  AlertTriangle,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import type {
  AuditLogCategory,
  AuditLogEntry,
  GlobalSettings,
  MonthlySchedule,
  RosterFull,
} from '../../types/escala';
import {
  buildAgendaEvents,
  buildIcsFileContent,
  MONTH_NAMES_PT,
} from '../../lib/scheduleEngine';
import {
  GoogleWorkspaceError,
  publishAgendaToGoogleCalendar,
  type PublishAgendaResult,
} from '../../lib/googleIntegrations';

interface CrtecAndAgendaViewProps {
  schedule: MonthlySchedule;
  roster: RosterFull[];
  settings: GlobalSettings;
  auditLogs: AuditLogEntry[];
  currentUserLabel: string;
  isAdmin: boolean;
  activeTurnoSlot?: 0 | 1 | 2;
  turno1Label?: string;
  turno2Label?: string;
  turno1EfetivoId?: string;
  turno2EfetivoId?: string;
  workspaceToken: string | null;
  onRequestWorkspaceToken: () => Promise<string>;
  onSaveSchedule: (
    updated: MonthlySchedule,
    auditInfo?: { category: AuditLogCategory; message: string }
  ) => Promise<void>;
}

function formatPublishTimestamp(val: unknown): string | null {
  if (!val) return null;
  let date: Date | null = null;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    date = (val as { toDate: () => Date }).toDate();
  } else if (typeof (val as { seconds?: number }).seconds === 'number') {
    date = new Date((val as { seconds: number }).seconds * 1000);
  } else if (val instanceof Date) {
    date = val;
  } else if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date || Number.isNaN(date.getTime())) return null;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} às ${hh}:${min}`;
}

function resolvePublisherLabel(raw: string | undefined, roster: RosterFull[]): string | null {
  const cleaned = (raw || '').trim();
  if (!cleaned) return null;
  if (cleaned.includes('@')) {
    const lower = cleaned.toLowerCase();
    const matched = roster.find((m) => (m.email || '').trim().toLowerCase() === lower);
    if (matched) {
      const formatted = `${matched.grad} ${matched.nomeGuerra}`.trim();
      if (formatted) return formatted;
    }
    return lower.split('@')[0] || cleaned;
  }
  return cleaned;
}

export const CrtecAndAgendaView: React.FC<CrtecAndAgendaViewProps> = ({
  schedule,
  roster,
  settings,
  auditLogs,
  currentUserLabel,
  isAdmin,
  activeTurnoSlot = 1,
  turno1Label = 'IOP',
  turno2Label = 'COM',
  turno1EfetivoId,
  turno2EfetivoId,
  workspaceToken,
  onRequestWorkspaceToken,
  onSaveSchedule,
}) => {
  const [calendarTarget, setCalendarTarget] = useState<
    'both' | 'convite' | 'escala'
  >('both');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishProgress, setPublishProgress] = useState('');
  const [publishResult, setPublishResult] =
    useState<PublishAgendaResult | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  const isAlreadyPublished =
    schedule.status === 'published' ||
    (schedule.status === 'archived' && schedule.hasOriginalSnapshot) ||
    Boolean(schedule.publishedAt);

  const publishInfo = useMemo(() => {
    if (!isAlreadyPublished) return null;

    const monthLabel = `${MONTH_NAMES_PT[schedule.month - 1]}/${schedule.year}`.toLowerCase();
    const matchingPublishLog = auditLogs.find((entry) => {
      if (entry.category !== 'agenda') return false;
      const msg = entry.message.toLowerCase();
      return (
        msg.includes(monthLabel) &&
        (msg.includes('publicou a escala') || msg.includes('republicou a escala'))
      );
    });

    const dateFormatted =
      formatPublishTimestamp(schedule.publishedAt) ||
      formatPublishTimestamp(matchingPublishLog?.createdAt) ||
      formatPublishTimestamp(schedule.updatedAt);

    const byFormatted =
      resolvePublisherLabel(schedule.publishedBy, roster) ||
      resolvePublisherLabel(
        matchingPublishLog?.userName || matchingPublishLog?.userEmail,
        roster
      ) ||
      resolvePublisherLabel(schedule.updatedBy, roster);

    return {
      dateFormatted,
      byFormatted,
    };
  }, [isAlreadyPublished, schedule, auditLogs, roster]);

  const agendaEvents = useMemo(
    () =>
      buildAgendaEvents(schedule, roster, settings, {
        sourceMode:
          activeTurnoSlot === 0
            ? 'dual'
            : activeTurnoSlot === 2
            ? 'projected_turno2'
            : 'turno1',
        turno1Label,
        turno2Label,
        turno1EfetivoId,
        turno2EfetivoId,
      }),
    [
      schedule,
      roster,
      settings,
      activeTurnoSlot,
      turno1Label,
      turno2Label,
      turno1EfetivoId,
      turno2EfetivoId,
    ]
  );

  const handleDownloadIcs = () => {
    const ics = buildIcsFileContent(agendaEvents, settings);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const teamSlug =
      activeTurnoSlot === 2
        ? turno2Label.toLowerCase()
        : activeTurnoSlot === 1
        ? turno1Label.toLowerCase()
        : 'satec';
    a.download = `escala-${teamSlug}-${schedule.monthKey}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const finalizePublishedSchedule = async (result: PublishAgendaResult) => {
    if (result.createdConvite + result.createdEscala > 0) {
      const actionVerb = isAlreadyPublished ? 'Republicou' : 'Publicou';
      await onSaveSchedule(
        {
          ...schedule,
          status: schedule.status === 'archived' ? 'archived' : 'published',
          hasOriginalSnapshot: true,
          originalDays: schedule.days.map((d) => ({ ...d })),
          publishedAt: new Date().toISOString(),
          publishedBy: currentUserLabel,
        },
        {
          category: 'agenda',
          message: `${actionVerb} a escala de ${MONTH_NAMES_PT[schedule.month - 1]}/${schedule.year} no Google Calendar (Convite: +${result.createdConvite}/-${result.deletedConvite}, Escala: +${result.createdEscala}/-${result.deletedEscala}).`,
        }
      );
    }
    setPublishResult(result);
  };

  const handleConfirmPublish = async () => {
    setConfirmOpen(false);
    setIsPublishing(true);
    setPublishError(null);
    setPublishResult(null);

    try {
      let token = workspaceToken;
      if (!token) {
        setPublishProgress('Solicitando autorização ao Google Calendar...');
        token = await onRequestWorkspaceToken();
      }

      const publishOptions = {
        scopeSlot: activeTurnoSlot,
        turno1Label,
        turno2Label,
      };

      const result = await publishAgendaToGoogleCalendar(
        agendaEvents,
        settings,
        token,
        calendarTarget,
        schedule.year,
        schedule.month,
        (msg) => setPublishProgress(msg),
        publishOptions
      );
      await finalizePublishedSchedule(result);
    } catch (err: unknown) {
      if (err instanceof GoogleWorkspaceError && err.status === 401) {
        try {
          setPublishProgress('Renovando autorização do Google Calendar...');
          const freshToken = await onRequestWorkspaceToken();
          const result = await publishAgendaToGoogleCalendar(
            agendaEvents,
            settings,
            freshToken,
            calendarTarget,
            schedule.year,
            schedule.month,
            (msg) => setPublishProgress(msg),
            {
              scopeSlot: activeTurnoSlot,
              turno1Label,
              turno2Label,
            }
          );
          await finalizePublishedSchedule(result);
          return;
        } catch (retryErr: unknown) {
          setPublishError(
            retryErr instanceof Error
              ? retryErr.message
              : 'Falha ao autorizar Google Calendar.'
          );
          return;
        }
      }
      setPublishError(
        err instanceof Error
          ? err.message
          : 'Erro ao publicar eventos no Google Calendar.'
      );
    } finally {
      setIsPublishing(false);
      setPublishProgress('');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & actions */}
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Agenda Google Calendar ({MONTH_NAMES_PT[schedule.month - 1]} /{' '}
            {schedule.year})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {agendaEvents.length}{' '}
            {agendaEvents.length === 1 ? 'evento previsto' : 'eventos previstos'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadIcs}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Baixar .ICS</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={isPublishing || agendaEvents.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>
                {isAlreadyPublished
                  ? 'Republicar no Google Calendar'
                  : 'Publicar no Google Calendar'}
              </span>
            </button>
          )}
        </div>
      </div>

      {isAdmin && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-slate-600 space-y-1">
                <div>
                  <strong>Agenda Convite (Dia inteiro):</strong>{' '}
                  <span className="font-mono text-slate-800">
                    {settings.agendaConviteId || 'Não configurada'}
                  </span>
                </div>
                {(activeTurnoSlot === 0 || activeTurnoSlot === 1) && (
                  <div>
                    <strong>Agenda Escala {turno1Label} (Dia inteiro):</strong>{' '}
                    <span className="font-mono text-slate-800">
                      {settings.agendaEscalaId || 'Não configurada'}
                    </span>
                  </div>
                )}
                {(activeTurnoSlot === 0 || activeTurnoSlot === 2) && (
                  <div>
                    <strong>Agenda Escala {turno2Label} (Dia inteiro):</strong>{' '}
                    <span className="font-mono text-slate-800">
                      {settings.agendaEscalaTurno2Id || 'Não configurada'}
                    </span>
                  </div>
                )}
              </div>

              <select
                value={calendarTarget}
                onChange={(e) =>
                  setCalendarTarget(
                    e.target.value as 'both' | 'convite' | 'escala'
                  )
                }
                aria-label="Agendas de destino"
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white"
              >
                <option value="both">
                  {activeTurnoSlot === 0
                    ? isAlreadyPublished
                      ? 'Republicar em todas as agendas'
                      : 'Publicar em todas as agendas'
                    : isAlreadyPublished
                    ? 'Republicar nas duas agendas'
                    : 'Publicar nas duas agendas'}
                </option>
                <option value="convite">
                  Somente Agenda Convite (com e-mail)
                </option>
                <option value="escala">
                  {activeTurnoSlot === 0
                    ? `Somente Agendas Escala (${turno1Label} e ${turno2Label})`
                    : activeTurnoSlot === 2
                    ? `Somente Agenda Escala ${turno2Label}`
                    : `Somente Agenda Escala ${turno1Label}`}
                </option>
              </select>
            </div>
          )}

          {isPublishing && (
            <div className="p-4 rounded-xl border border-teal-200 bg-teal-50 text-teal-900 text-xs flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>
                {publishProgress ||
                  (isAlreadyPublished
                    ? 'Republicando eventos...'
                    : 'Publicando eventos...')}
              </span>
            </div>
          )}

          {publishError && (
            <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-800 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{publishError}</span>
            </div>
          )}

          {publishResult && (
            <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs space-y-1.5">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>
                  Publicação concluída: {publishResult.deletedConvite} removido(s)
                  e {publishResult.createdConvite} criado(s) na Agenda Convite
                  {activeTurnoSlot === 0
                    ? `; Escala ${turno1Label}: ${publishResult.deletedEscalaTurno1} removido(s) e ${publishResult.createdEscalaTurno1} criado(s); Escala ${turno2Label}: ${publishResult.deletedEscalaTurno2} removido(s) e ${publishResult.createdEscalaTurno2} criado(s).`
                    : `; Escala ${
                        activeTurnoSlot === 2 ? turno2Label : turno1Label
                      }: ${publishResult.deletedEscala} removido(s) e ${publishResult.createdEscala} criado(s).`}
                </span>
              </div>
              {publishResult.createdConvite + publishResult.createdEscala > 0 && (
                <div className="text-emerald-800">
                  Escala marcada como <strong>Publicada</strong> e versão{' '}
                  <strong>Original</strong> registrada automaticamente.
                </div>
              )}
              {publishResult.errors.length > 0 && (
                <div className="text-red-700">
                  Alguns eventos retornaram erro:{' '}
                  {publishResult.errors.slice(0, 3).join(' | ')}
                </div>
              )}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Título do evento</th>
                    <th className="py-2.5 px-4">Data</th>
                    <th className="py-2.5 px-4">Duração</th>
                    <th className="py-2.5 px-4">Convidado (Gmail)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {agendaEvents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="p-8 text-center text-slate-500"
                      >
                        Preencha os turnos na aba Escalar para gerar os
                        eventos da agenda.
                      </td>
                    </tr>
                  ) : (
                    agendaEvents.map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-50">
                        <td className="py-2 px-4 font-medium text-slate-900">
                          <div className="flex items-center gap-1.5">
                            {activeTurnoSlot === 0 && ev.teamLabel && (
                              <span
                                className={`inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                                  ev.turnoSlot === 2
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-teal-50 text-teal-800 border-teal-200'
                                }`}
                              >
                                {ev.teamLabel}
                              </span>
                            )}
                            <span>
                              {calendarTarget === 'convite' ? 'SUP' : ev.summary}
                            </span>
                          </div>
                          {calendarTarget === 'both' && (
                            <div className="text-[11px] font-normal text-slate-500">
                              Convite: SUP
                            </div>
                          )}
                          {calendarTarget === 'convite' && (
                            <div className="text-[11px] font-normal text-slate-500">
                              {ev.summary}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-4 font-mono tabular-nums text-slate-700">
                          {ev.displayDateTime}
                        </td>
                        <td className="py-2 px-4 text-slate-600">{ev.slot}</td>
                        <td className="py-2 px-4 font-mono text-slate-600">
                          {ev.attendeeEmail || 'Sem e-mail cadastrado'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

      {/* Explicit Confirmation Dialog before writing to Google Calendar */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              {isAlreadyPublished
                ? 'Confirmar republicação no Google Calendar'
                : 'Confirmar publicação no Google Calendar'}
            </h3>
            <div className="rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-800">
                Mês de referência
              </span>
              <span className="text-base font-bold text-teal-950">
                {MONTH_NAMES_PT[schedule.month - 1]} / {schedule.year}
              </span>
            </div>
            {isAlreadyPublished && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  {publishInfo?.dateFormatted && publishInfo?.byFormatted ? (
                    <>
                      Escala já publicada em{' '}
                      <strong className="tabular-nums font-semibold">
                        {publishInfo.dateFormatted}
                      </strong>{' '}
                      por{' '}
                      <strong className="font-semibold">
                        {publishInfo.byFormatted}
                      </strong>
                      .
                    </>
                  ) : publishInfo?.dateFormatted ? (
                    <>
                      Escala já publicada em{' '}
                      <strong className="tabular-nums font-semibold">
                        {publishInfo.dateFormatted}
                      </strong>
                      .
                    </>
                  ) : publishInfo?.byFormatted ? (
                    <>
                      Escala já publicada por{' '}
                      <strong className="font-semibold">
                        {publishInfo.byFormatted}
                      </strong>
                      .
                    </>
                  ) : (
                    <>Escala já publicada anteriormente.</>
                  )}
                </div>
              </div>
            )}
            <p className="text-xs text-slate-600 leading-relaxed">
              Esta ação removerá os eventos existentes de{' '}
              <strong className="text-slate-900">
                {MONTH_NAMES_PT[schedule.month - 1]} / {schedule.year}
              </strong>{' '}
              e criará{' '}
              <strong className="tabular-nums text-slate-900">
                {agendaEvents.length}
              </strong>{' '}
              novos eventos{' '}
              {calendarTarget === 'both'
                ? 'como eventos de dia inteiro nas agendas Convite (título "SUP", com envio de convites) e Escala.'
                : calendarTarget === 'convite'
                ? 'como eventos de dia inteiro na agenda Convite (título "SUP", com envio de convites aos e-mails da equipe).'
                : 'como eventos de dia inteiro na agenda Escala (para visualização no celular).'}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmPublish}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                {isAlreadyPublished
                  ? 'Confirmar e republicar'
                  : 'Confirmar e publicar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

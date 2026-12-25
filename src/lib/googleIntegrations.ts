import type { GlobalSettings } from '../types/escala';
import { addDaysIso, type AgendaEventDraft } from './scheduleEngine';

export class GoogleWorkspaceError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface PublishAgendaResult {
  deletedConvite: number;
  deletedEscala: number;
  deletedEscalaTurno1: number;
  deletedEscalaTurno2: number;
  createdConvite: number;
  createdEscala: number;
  createdEscalaTurno1: number;
  createdEscalaTurno2: number;
  errors: string[];
}

export interface PublishAgendaOptions {
  scopeSlot?: 0 | 1 | 2;
  turno1Label?: string;
  turno2Label?: string;
}

interface GoogleCalendarEventItem {
  id?: string;
  status?: string;
  summary?: string;
  start?: {
    dateTime?: string;
    date?: string;
  };
  extendedProperties?: {
    private?: Record<string, string>;
    shared?: Record<string, string>;
  };
}

function eventMatchesConviteSlot(
  item: GoogleCalendarEventItem,
  slot: 0 | 1 | 2
): boolean {
  if (slot === 0) return true;
  const tag =
    item.extendedProperties?.private?.satecSlot ||
    item.extendedProperties?.shared?.satecSlot ||
    '';
  if (slot === 2) return tag === '2';
  return tag === '1' || tag === '';
}

export async function publishAgendaToGoogleCalendar(
  events: AgendaEventDraft[],
  settings: GlobalSettings,
  accessToken: string,
  target: 'convite' | 'escala' | 'both',
  year: number,
  month: number,
  onProgress?: (msg: string) => void,
  options?: PublishAgendaOptions
): Promise<PublishAgendaResult> {
  const scopeSlot: 0 | 1 | 2 = options?.scopeSlot ?? 1;
  const turno1Label = options?.turno1Label || 'IOP';
  const turno2Label = options?.turno2Label || 'COM';

  let deletedConvite = 0;
  let deletedEscalaTurno1 = 0;
  let deletedEscalaTurno2 = 0;
  let createdConvite = 0;
  let createdEscalaTurno1 = 0;
  let createdEscalaTurno2 = 0;
  const errors: string[] = [];

  const pad = (n: number) => String(n).padStart(2, '0');
  const monthStartDateStr = `${year}-${pad(month)}-01`;
  const monthStartIso = `${monthStartDateStr}T00:00:00-03:00`;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextMonthStartDateStr = `${nextYear}-${pad(nextMonth)}-01`;
  const nextMonthStartIso = `${nextMonthStartDateStr}T00:00:00-03:00`;
  const queryTimeMin = `${addDaysIso(monthStartDateStr, -1)}T00:00:00Z`;
  const queryTimeMax = `${addDaysIso(nextMonthStartDateStr, 1)}T23:59:59Z`;
  const monthStartMs = Date.parse(monthStartIso);
  const nextMonthStartMs = Date.parse(nextMonthStartIso);

  const parseErrorMsg = async (res: Response) => {
    let msg = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      msg = j?.error?.message || msg;
    } catch {
      // ignore
    }
    return msg;
  };

  const listMonthEvents = async (calendarId: string): Promise<GoogleCalendarEventItem[]> => {
    const collected: GoogleCalendarEventItem[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        timeMin: queryTimeMin,
        timeMax: queryTimeMax,
        singleEvents: 'false',
        maxResults: '2500',
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          calendarId
        )}/events?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (res.status === 401) {
        throw new GoogleWorkspaceError(
          'Sessão do Google Calendar expirada. Autorize novamente.',
          401
        );
      }

      if (!res.ok) {
        throw new GoogleWorkspaceError(await parseErrorMsg(res), res.status);
      }

      const data = (await res.json()) as {
        items?: GoogleCalendarEventItem[];
        nextPageToken?: string;
      };

      for (const item of data.items ?? []) {
        if (!item.id || item.status === 'cancelled') continue;
        if (item.start?.dateTime) {
          const startMs = Date.parse(item.start.dateTime);
          if (
            !Number.isNaN(startMs) &&
            startMs >= monthStartMs &&
            startMs < nextMonthStartMs
          ) {
            collected.push(item);
          }
        } else if (item.start?.date) {
          if (
            item.start.date >= monthStartDateStr &&
            item.start.date < nextMonthStartDateStr
          ) {
            collected.push(item);
          }
        }
      }

      pageToken = data.nextPageToken;
    } while (pageToken);

    return collected;
  };

  const deleteEvent = async (calendarId: string, eventId: string) => {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        calendarId
      )}/events/${encodeURIComponent(eventId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (res.status === 401) {
      throw new GoogleWorkspaceError(
        'Sessão do Google Calendar expirada. Autorize novamente.',
        401
      );
    }

    if (res.status === 404 || res.status === 410) {
      return;
    }

    if (!res.ok) {
      throw new GoogleWorkspaceError(await parseErrorMsg(res), res.status);
    }
  };

  const clearCalendarMonth = async (
    calendarId: string,
    label: string,
    filterFn?: (item: GoogleCalendarEventItem) => boolean
  ): Promise<number> => {
    onProgress?.(`Verificando eventos anteriores em ${label}...`);
    const allExisting = await listMonthEvents(calendarId);
    const existing = filterFn ? allExisting.filter(filterFn) : allExisting;
    let deleted = 0;

    for (let i = 0; i < existing.length; i++) {
      const ev = existing[i];
      if (!ev.id) continue;
      onProgress?.(
        `Removendo eventos anteriores de ${label} (${i + 1} de ${existing.length})...`
      );
      try {
        await deleteEvent(calendarId, ev.id);
        deleted++;
      } catch (err) {
        if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
        errors.push(
          `Remoção ${label} (${ev.summary || ev.id}): ${
            err instanceof Error ? err.message : 'erro'
          }`
        );
      }
    }

    return deleted;
  };

  const postEvent = async (
    calendarId: string,
    body: Record<string, unknown>
  ) => {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        calendarId
      )}/events`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }
    );

    if (res.status === 401) {
      throw new GoogleWorkspaceError(
        'Sessão do Google Calendar expirada. Autorize novamente.',
        401
      );
    }

    if (!res.ok) {
      throw new GoogleWorkspaceError(await parseErrorMsg(res), res.status);
    }
  };

  const conviteId = (settings.agendaConviteId || '').trim();
  const escala1Id = (settings.agendaEscalaId || '').trim();
  const escala2Id = (settings.agendaEscalaTurno2Id || '').trim();
  const includeSlot1 = scopeSlot === 0 || scopeSlot === 1;
  const includeSlot2 = scopeSlot === 0 || scopeSlot === 2;
  const shouldConvite =
    (target === 'convite' || target === 'both') && Boolean(conviteId);
  const shouldEscala1 =
    (target === 'escala' || target === 'both') &&
    includeSlot1 &&
    Boolean(escala1Id);
  const shouldEscala2 =
    (target === 'escala' || target === 'both') &&
    includeSlot2 &&
    Boolean(escala2Id);
  const sameEscalaCalendar =
    shouldEscala1 && shouldEscala2 && escala1Id === escala2Id;

  if (shouldConvite) {
    try {
      deletedConvite = await clearCalendarMonth(
        conviteId,
        'Agenda Convite',
        (item) => eventMatchesConviteSlot(item, scopeSlot)
      );
    } catch (err) {
      if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
      errors.push(
        `Limpeza Agenda Convite: ${err instanceof Error ? err.message : 'erro'}`
      );
    }
  }

  if (shouldEscala1) {
    try {
      deletedEscalaTurno1 = await clearCalendarMonth(
        escala1Id,
        `Agenda Escala ${turno1Label}`
      );
    } catch (err) {
      if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
      errors.push(
        `Limpeza Agenda Escala ${turno1Label}: ${
          err instanceof Error ? err.message : 'erro'
        }`
      );
    }
  }

  if (shouldEscala2 && !sameEscalaCalendar) {
    try {
      deletedEscalaTurno2 = await clearCalendarMonth(
        escala2Id,
        `Agenda Escala ${turno2Label}`
      );
    } catch (err) {
      if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
      errors.push(
        `Limpeza Agenda Escala ${turno2Label}: ${
          err instanceof Error ? err.message : 'erro'
        }`
      );
    }
  }

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const evSlot: 1 | 2 = ev.turnoSlot === 2 ? 2 : 1;
    const evTeamLabel =
      ev.teamLabel || (evSlot === 2 ? turno2Label : turno1Label);
    onProgress?.(
      `Publicando evento ${i + 1} de ${events.length} (${ev.summary} · ${evTeamLabel} · dia ${ev.day})...`
    );

    if (
      shouldConvite &&
      ((evSlot === 1 && includeSlot1) || (evSlot === 2 && includeSlot2))
    ) {
      const payload: Record<string, unknown> = {
        summary: 'SUP',
        description: settings.calDescricao,
        location: settings.calLocal,
        start: { date: ev.startDate },
        end: { date: ev.endDate },
        extendedProperties: {
          private: {
            satecSlot: String(evSlot),
          },
        },
      };
      if (ev.attendeeEmail) {
        payload.attendees = [{ email: ev.attendeeEmail }];
      }
      try {
        await postEvent(conviteId, payload);
        createdConvite++;
      } catch (err) {
        if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
        errors.push(
          `Convite dia ${ev.day} (${ev.summary}): ${
            err instanceof Error ? err.message : 'erro'
          }`
        );
      }
    }

    if (evSlot === 1 && shouldEscala1) {
      const payload: Record<string, unknown> = {
        summary: ev.summary,
        description: settings.calDescricao,
        location: settings.calLocal,
        start: { date: ev.startDate },
        end: { date: ev.endDate },
      };
      try {
        await postEvent(escala1Id, payload);
        createdEscalaTurno1++;
      } catch (err) {
        if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
        errors.push(
          `Escala ${turno1Label} dia ${ev.day} (${ev.summary}): ${
            err instanceof Error ? err.message : 'erro'
          }`
        );
      }
    }

    if (evSlot === 2 && shouldEscala2) {
      const payload: Record<string, unknown> = {
        summary: ev.summary,
        description: settings.calDescricao,
        location: settings.calLocal,
        start: { date: ev.startDate },
        end: { date: ev.endDate },
      };
      try {
        await postEvent(escala2Id, payload);
        createdEscalaTurno2++;
      } catch (err) {
        if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
        errors.push(
          `Escala ${turno2Label} dia ${ev.day} (${ev.summary}): ${
            err instanceof Error ? err.message : 'erro'
          }`
        );
      }
    }
  }

  return {
    deletedConvite,
    deletedEscala: deletedEscalaTurno1 + deletedEscalaTurno2,
    deletedEscalaTurno1,
    deletedEscalaTurno2,
    createdConvite,
    createdEscala: createdEscalaTurno1 + createdEscalaTurno2,
    createdEscalaTurno1,
    createdEscalaTurno2,
    errors,
  };
}

export interface ClearMonthAgendaResult {
  deletedConvite: number;
  deletedEscala: number;
  errors: string[];
}

export async function clearMonthFromGoogleCalendar(
  settings: GlobalSettings,
  accessToken: string,
  year: number,
  month: number,
  onProgress?: (msg: string) => void
): Promise<ClearMonthAgendaResult> {
  const result = await publishAgendaToGoogleCalendar(
    [],
    settings,
    accessToken,
    'both',
    year,
    month,
    onProgress,
    { scopeSlot: 0 }
  );
  return {
    deletedConvite: result.deletedConvite,
    deletedEscala: result.deletedEscala,
    errors: result.errors,
  };
}

export interface SyncSpecificDaysResult {
  updatedConvite: number;
  updatedEscala: number;
  errors: string[];
}

export interface SyncSpecificDaysOptions {
  slot?: 1 | 2;
  teamLabel?: string;
}

export async function syncSpecificDaysInGoogleCalendar(
  dayUpdates: Array<{
    isoDate: string;
    newEvent: AgendaEventDraft | null;
  }>,
  settings: GlobalSettings,
  accessToken: string,
  onProgress?: (msg: string) => void,
  options?: SyncSpecificDaysOptions
): Promise<SyncSpecificDaysResult> {
  let updatedConvite = 0;
  let updatedEscala = 0;
  const errors: string[] = [];

  const slot: 1 | 2 = options?.slot === 2 ? 2 : 1;
  const escalaLabel = options?.teamLabel
    ? `Agenda Escala ${options.teamLabel}`
    : slot === 2
    ? 'Agenda Escala COM'
    : 'Agenda Escala IOP';
  const conviteId = (settings.agendaConviteId || '').trim();
  const escalaId = (
    slot === 2 ? settings.agendaEscalaTurno2Id || '' : settings.agendaEscalaId || ''
  ).trim();

  const parseErrorMsg = async (res: Response) => {
    let msg = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      msg = j?.error?.message || msg;
    } catch {
      // ignore
    }
    return msg;
  };

  const listDayEvents = async (
    calendarId: string,
    isoDate: string
  ): Promise<GoogleCalendarEventItem[]> => {
    const prevDate = addDaysIso(isoDate, -1);
    const nextDate = addDaysIso(isoDate, 2);
    const params = new URLSearchParams({
      timeMin: `${prevDate}T00:00:00Z`,
      timeMax: `${nextDate}T00:00:00Z`,
      singleEvents: 'false',
      maxResults: '250',
    });

    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        calendarId
      )}/events?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (res.status === 401) {
      throw new GoogleWorkspaceError(
        'Sessão do Google Calendar expirada. Autorize novamente.',
        401
      );
    }

    if (!res.ok) {
      throw new GoogleWorkspaceError(await parseErrorMsg(res), res.status);
    }

    const data = (await res.json()) as { items?: GoogleCalendarEventItem[] };
    const matched: GoogleCalendarEventItem[] = [];
    for (const item of data.items ?? []) {
      if (!item.id || item.status === 'cancelled') continue;
      if (item.start?.date === isoDate) {
        matched.push(item);
      } else if (item.start?.dateTime && item.start.dateTime.slice(0, 10) === isoDate) {
        matched.push(item);
      }
    }
    return matched;
  };

  const deleteEvent = async (calendarId: string, eventId: string) => {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        calendarId
      )}/events/${encodeURIComponent(eventId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (res.status === 401) {
      throw new GoogleWorkspaceError(
        'Sessão do Google Calendar expirada. Autorize novamente.',
        401
      );
    }
    if (res.status === 404 || res.status === 410) return;
    if (!res.ok) {
      throw new GoogleWorkspaceError(await parseErrorMsg(res), res.status);
    }
  };

  const postEvent = async (
    calendarId: string,
    body: Record<string, unknown>
  ) => {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        calendarId
      )}/events`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }
    );

    if (res.status === 401) {
      throw new GoogleWorkspaceError(
        'Sessão do Google Calendar expirada. Autorize novamente.',
        401
      );
    }
    if (!res.ok) {
      throw new GoogleWorkspaceError(await parseErrorMsg(res), res.status);
    }
  };

  for (const entry of dayUpdates) {
    const { isoDate, newEvent } = entry;
    const brDate = isoDate.split('-').reverse().join('/');
    onProgress?.(`Atualizando dia ${brDate} no Google Calendar...`);

    if (conviteId) {
      try {
        const existing = await listDayEvents(conviteId, isoDate);
        for (const ev of existing) {
          if (ev.id && eventMatchesConviteSlot(ev, slot)) {
            await deleteEvent(conviteId, ev.id);
          }
        }
        if (newEvent) {
          const payload: Record<string, unknown> = {
            summary: 'SUP',
            description: settings.calDescricao,
            location: settings.calLocal,
            start: { date: newEvent.startDate },
            end: { date: newEvent.endDate },
            extendedProperties: {
              private: {
                satecSlot: String(slot),
              },
            },
          };
          if (newEvent.attendeeEmail) {
            payload.attendees = [{ email: newEvent.attendeeEmail }];
          }
          await postEvent(conviteId, payload);
          updatedConvite++;
        }
      } catch (err) {
        if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
        errors.push(
          `Agenda Convite (${brDate}): ${
            err instanceof Error ? err.message : 'erro'
          }`
        );
      }
    }

    if (escalaId) {
      try {
        const existing = await listDayEvents(escalaId, isoDate);
        for (const ev of existing) {
          if (ev.id) await deleteEvent(escalaId, ev.id);
        }
        if (newEvent) {
          const payload: Record<string, unknown> = {
            summary: newEvent.summary,
            description: settings.calDescricao,
            location: settings.calLocal,
            start: { date: newEvent.startDate },
            end: { date: newEvent.endDate },
          };
          await postEvent(escalaId, payload);
          updatedEscala++;
        }
      } catch (err) {
        if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
        errors.push(
          `${escalaLabel} (${brDate}): ${
            err instanceof Error ? err.message : 'erro'
          }`
        );
      }
    }
  }

  return { updatedConvite, updatedEscala, errors };
}


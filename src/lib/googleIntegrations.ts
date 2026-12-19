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
  createdConvite: number;
  createdEscala: number;
  errors: string[];
}

interface GoogleCalendarEventItem {
  id?: string;
  status?: string;
  summary?: string;
  start?: {
    dateTime?: string;
    date?: string;
  };
}

export async function publishAgendaToGoogleCalendar(
  events: AgendaEventDraft[],
  settings: GlobalSettings,
  accessToken: string,
  target: 'convite' | 'escala' | 'both',
  year: number,
  month: number,
  onProgress?: (msg: string) => void
): Promise<PublishAgendaResult> {
  let deletedConvite = 0;
  let deletedEscala = 0;
  let createdConvite = 0;
  let createdEscala = 0;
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
    label: string
  ): Promise<number> => {
    onProgress?.(`Verificando eventos anteriores em ${label}...`);
    const existing = await listMonthEvents(calendarId);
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

  const conviteId = settings.agendaConviteId.trim();
  const escalaId = settings.agendaEscalaId.trim();
  const shouldConvite = (target === 'convite' || target === 'both') && Boolean(conviteId);
  const shouldEscala = (target === 'escala' || target === 'both') && Boolean(escalaId);

  if (shouldConvite) {
    try {
      deletedConvite = await clearCalendarMonth(conviteId, 'Agenda Convite');
    } catch (err) {
      if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
      errors.push(
        `Limpeza Agenda Convite: ${err instanceof Error ? err.message : 'erro'}`
      );
    }
  }

  if (shouldEscala) {
    try {
      deletedEscala = await clearCalendarMonth(escalaId, 'Agenda Escala');
    } catch (err) {
      if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
      errors.push(
        `Limpeza Agenda Escala: ${err instanceof Error ? err.message : 'erro'}`
      );
    }
  }

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    onProgress?.(
      `Publicando evento ${i + 1} de ${events.length} (${ev.summary} · dia ${ev.day})...`
    );

    if (shouldConvite) {
      const payload: Record<string, unknown> = {
        summary: 'SUP',
        description: settings.calDescricao,
        location: settings.calLocal,
        start: { date: ev.startDate },
        end: { date: ev.endDate },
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

    if (shouldEscala) {
      const payload: Record<string, unknown> = {
        summary: ev.summary,
        description: settings.calDescricao,
        location: settings.calLocal,
        start: { date: ev.startDate },
        end: { date: ev.endDate },
      };
      try {
        await postEvent(escalaId, payload);
        createdEscala++;
      } catch (err) {
        if (err instanceof GoogleWorkspaceError && err.status === 401) throw err;
        errors.push(
          `Escala dia ${ev.day} (${ev.summary}): ${
            err instanceof Error ? err.message : 'erro'
          }`
        );
      }
    }
  }

  return {
    deletedConvite,
    deletedEscala,
    createdConvite,
    createdEscala,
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
    onProgress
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

export async function syncSpecificDaysInGoogleCalendar(
  dayUpdates: Array<{
    isoDate: string;
    newEvent: AgendaEventDraft | null;
  }>,
  settings: GlobalSettings,
  accessToken: string,
  onProgress?: (msg: string) => void
): Promise<SyncSpecificDaysResult> {
  let updatedConvite = 0;
  let updatedEscala = 0;
  const errors: string[] = [];

  const conviteId = settings.agendaConviteId.trim();
  const escalaId = settings.agendaEscalaId.trim();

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
          if (ev.id) await deleteEvent(conviteId, ev.id);
        }
        if (newEvent) {
          const payload: Record<string, unknown> = {
            summary: 'SUP',
            description: settings.calDescricao,
            location: settings.calLocal,
            start: { date: newEvent.startDate },
            end: { date: newEvent.endDate },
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
          `Agenda Escala (${brDate}): ${
            err instanceof Error ? err.message : 'erro'
          }`
        );
      }
    }
  }

  return { updatedConvite, updatedEscala, errors };
}


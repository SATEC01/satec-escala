import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
  orderBy,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  isBootstrapAdminEmail,
  OperationType,
  handleFirestoreError,
} from './auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AuditLogCategory,
  AuditLogEntry,
  GlobalSettings,
  MonthlySchedule,
  DayScheduleRow,
  PermutaCalendarSyncStatus,
  PermutaRecord,
  PermutaStatus,
  PermutaType,
  RosterChangePatch,
  RosterChangeRecord,
  RosterFull,
  RosterHistoryEntry,
  RosterMember,
  RosterPrivate,
  ScheduleRequest,
  Service24hConfig,
  UnavailabilityReason,
  UnavailabilityRecord,
  UnavailabilitySituation,
  UserRoleInfo,
} from '../types/escala';
import { normalizeGraduacoesInput } from '../types/escala';
import {
  applyPatchToRosterMember,
  buildEmptyMonthDays,
  getDaysInMonth,
  sanitizeRosterSnapshot,
} from './scheduleEngine';

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  escalante: 'Walter Robynson de Jesus Sobrinho - SO QSS BET',
  escalanteAbrev: 'SO BET Robynson',
  chTiop: 'Diego Fernandes Marques - 1º Ten QOENG ELN',
  chSti: 'Leandro Moura Alves - Maj ELN',
  chCtr: '',
  chDt: 'André Luiz Mendes - Ten Cel QOECOM',
  cmte: 'Leonardo Machado Guimarães - Cel QOAV',
  omSetor: '',
  ramal: '',
  tipoEtapa: 'Mensal (10x)',
  graduacoes: '',
  efetivoTiop: 12,
  chTurno: 24,
  chExp: 4.5,
  chInst: 4.5,
  agendaConviteId: 'diq8fqutah2k969euf7kdcbjfo@group.calendar.google.com',
  agendaEscalaId: 'bjmfrjn6a45ctgum0bpc3cslik@group.calendar.google.com',
  calDescricao: 'Supervisão TIOP',
  calLocal: 'CINDACTA I',
  turnoInicio: '06:30',
  turnoDuracaoHrs: 24,
  adicNoturnoInicio: '22:00',
  adicNoturnoFim: '05:00',
  agendaEscalaDuracaoHrs: 1,
  crtecMap: [
    { tiop: 'S', crtec: 'N' },
    { tiop: 'G', crtec: 'U' },
  ],
};

export const DEFAULT_INITIAL_ROSTER: Array<{
  id: string;
  legenda: string;
  nomeGuerra: string;
  grad: string;
  esp: string;
  ant: number;
  crtecCode: string;
  saram: string;
  contato: string;
  email: string;
}> = [
  {
    id: 'mem-r',
    legenda: 'R',
    nomeGuerra: 'Robynson',
    grad: 'SO',
    esp: 'BET',
    ant: 1,
    crtecCode: 'R',
    saram: '304570-6',
    contato: '99988-4332',
    email: 'walter@robynson.com',
  },
  {
    id: 'mem-s',
    legenda: 'S',
    nomeGuerra: 'Sabrina',
    grad: 'SO',
    esp: 'BET',
    ant: 2,
    crtecCode: 'S',
    saram: '396260-1',
    contato: '2194-8363 / 98163-0920',
    email: 'sabrina.bastos@gmail.com',
  },
  {
    id: 'mem-l',
    legenda: 'L',
    nomeGuerra: 'Leandro',
    grad: '1S',
    esp: 'BET',
    ant: 3,
    crtecCode: 'L',
    saram: '441158-7',
    contato: '84 99191-1414',
    email: 'leandro.87dias@gmail.com',
  },
  {
    id: 'mem-i',
    legenda: 'I',
    nomeGuerra: 'Richard',
    grad: '1S',
    esp: 'BCO',
    ant: 6,
    crtecCode: 'I',
    saram: '615692-4',
    contato: '98133-7132',
    email: 'rick007ster@gmail.com',
  },
  {
    id: 'mem-g',
    legenda: 'G',
    nomeGuerra: 'Aguinaldo',
    grad: '2S',
    esp: 'SIN',
    ant: 7,
    crtecCode: 'G',
    saram: '329427-7',
    contato: '98432-2482',
    email: 'aguinaldoans@gmail.com',
  },
  {
    id: 'mem-j',
    legenda: 'J',
    nomeGuerra: 'Juliana Almeida',
    grad: '2S',
    esp: 'BET',
    ant: 8,
    crtecCode: 'J',
    saram: '657695-8',
    contato: '99502-0879',
    email: 'julianalmeida15@gmail.com',
  },
  {
    id: 'mem-u',
    legenda: 'U',
    nomeGuerra: 'Júlio',
    grad: '2S',
    esp: 'BET',
    ant: 9,
    crtecCode: 'U',
    saram: '',
    contato: '',
    email: '',
  },
  {
    id: 'mem-t',
    legenda: 'T',
    nomeGuerra: 'Tuasco',
    grad: '2S',
    esp: 'BET',
    ant: 10,
    crtecCode: 'T',
    saram: '680540-0',
    contato: '99556-3263',
    email: 'tuasco232@gmail.com',
  },
  {
    id: 'mem-c',
    legenda: 'C',
    nomeGuerra: 'Anna Carolina',
    grad: '3S',
    esp: 'BCO',
    ant: 11,
    crtecCode: 'C',
    saram: '696564-4',
    contato: '99891-8182',
    email: 'annascordeiro@gmail.com',
  },
];

export async function resolveUserRole(
  uid: string,
  email: string | null | undefined
): Promise<UserRoleInfo> {
  const emailLower = (email || '').trim().toLowerCase();
  if (!emailLower) {
    return {
      isAdmin: false,
      isSuperAdmin: false,
      isAuthorized: false,
      role: 'unauthorized',
      legenda: '',
      emailLower: '',
    };
  }

  let isSuperAdmin = isBootstrapAdminEmail(emailLower);
  let isAdmin = isSuperAdmin;
  if (!isAdmin) {
    try {
      const adminDoc = await getDoc(doc(db, 'admins', uid));
      if (adminDoc.exists()) {
        isAdmin = true;
      }
    } catch {
      // Not in admins collection or denied (expected for non-admins)
    }
  }

  let teamLegenda = '';
  let teamRole: 'admin' | 'supervisor' | null = null;
  let teamActive = false;
  let teamAdmin = false;

  try {
    const memberSnap = await getDoc(doc(db, 'team_members', emailLower));
    if (memberSnap.exists()) {
      const data = memberSnap.data();
      teamLegenda = String(data.legenda || '');
      teamRole = data.role === 'admin' ? 'admin' : 'supervisor';
      teamActive = Boolean(data.active);
      teamAdmin = Boolean(data.admin);
    }
  } catch (err) {
    if (!isAdmin) {
      handleFirestoreError(err, OperationType.GET, `team_members/${emailLower}`);
    }
  }

  if (teamActive && teamAdmin) {
    isSuperAdmin = true;
    isAdmin = true;
  }

  if (isAdmin) {
    return {
      isAdmin: true,
      isSuperAdmin,
      isAuthorized: true,
      role: 'admin',
      legenda: teamLegenda,
      emailLower,
    };
  }

  if (teamActive && teamRole) {
    return {
      isAdmin: teamRole === 'admin',
      isSuperAdmin: false,
      isAuthorized: true,
      role: teamRole,
      legenda: teamLegenda,
      emailLower,
    };
  }

  return {
    isAdmin: false,
    isSuperAdmin: false,
    isAuthorized: false,
    role: 'unauthorized',
    legenda: '',
    emailLower,
  };
}

export async function fetchGlobalSettings(): Promise<GlobalSettings | null> {
  const path = 'settings/global';
  try {
    const snap = await getDoc(doc(db, 'settings', 'global'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      escalante: String(d.escalante || ''),
      escalanteAbrev: String(d.escalanteAbrev || ''),
      chTiop: String(d.chTiop || ''),
      chSti: String(d.chSti || ''),
      chCtr: String(d.chCtr || ''),
      chDt: String(d.chDt || ''),
      cmte: String(d.cmte || ''),
      omSetor: String(d.omSetor || ''),
      ramal: String(d.ramal || ''),
      tipoEtapa: String(d.tipoEtapa || 'Mensal (10x)'),
      graduacoes: normalizeGraduacoesInput(String(d.graduacoes || '')),
      efetivoTiop: Number(d.efetivoTiop ?? 12),
      chTurno: Number(d.chTurno ?? 24),
      chExp: Number(d.chExp ?? 4.5),
      chInst: Number(d.chInst ?? 4.5),
      agendaConviteId: String(d.agendaConviteId || ''),
      agendaEscalaId: String(d.agendaEscalaId || ''),
      calDescricao: String(d.calDescricao || ''),
      calLocal: String(d.calLocal || ''),
      turnoInicio: String(d.turnoInicio || '06:30'),
      turnoDuracaoHrs: Number(d.turnoDuracaoHrs ?? 24),
      adicNoturnoInicio: String(d.adicNoturnoInicio || '22:00'),
      adicNoturnoFim: String(d.adicNoturnoFim || '05:00'),
      agendaEscalaDuracaoHrs: Number(d.agendaEscalaDuracaoHrs ?? 1),
      crtecMap: Array.isArray(d.crtecMap) ? d.crtecMap : [],
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveGlobalSettings(
  settings: GlobalSettings
): Promise<void> {
  const path = 'settings/global';
  try {
    await setDoc(doc(db, 'settings', 'global'), {
      escalante: settings.escalante.slice(0, 200),
      escalanteAbrev: settings.escalanteAbrev.slice(0, 120),
      chTiop: settings.chTiop.slice(0, 200),
      chSti: settings.chSti.slice(0, 200),
      chCtr: (settings.chCtr || '').slice(0, 200),
      chDt: settings.chDt.slice(0, 200),
      cmte: settings.cmte.slice(0, 200),
      omSetor: (settings.omSetor || '').slice(0, 120),
      ramal: (settings.ramal || '').slice(0, 40),
      tipoEtapa: (settings.tipoEtapa || '').slice(0, 80),
      graduacoes: normalizeGraduacoesInput(settings.graduacoes || '').slice(
        0,
        300
      ),
      efetivoTiop: Number(settings.efetivoTiop),
      chTurno: Number(settings.chTurno),
      chExp: Number(settings.chExp),
      chInst: Number(settings.chInst),
      agendaConviteId: settings.agendaConviteId.slice(0, 200),
      agendaEscalaId: settings.agendaEscalaId.slice(0, 200),
      calDescricao: settings.calDescricao.slice(0, 200),
      calLocal: settings.calLocal.slice(0, 200),
      turnoInicio: settings.turnoInicio.slice(0, 10),
      turnoDuracaoHrs: Number(settings.turnoDuracaoHrs),
      adicNoturnoInicio: (settings.adicNoturnoInicio || '22:00').slice(0, 10),
      adicNoturnoFim: (settings.adicNoturnoFim || '05:00').slice(0, 10),
      agendaEscalaDuracaoHrs: Number(settings.agendaEscalaDuracaoHrs),
      crtecMap: settings.crtecMap.slice(0, 30),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchRosterPublic(): Promise<RosterMember[]> {
  const path = 'roster';
  try {
    const q = query(collection(db, 'roster'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          legenda: String(data.legenda || ''),
          nomeGuerra: String(data.nomeGuerra || ''),
          grad: String(data.grad || ''),
          esp: String(data.esp || ''),
          ant: Number(data.ant ?? 99),
          crtecCode: String(data.crtecCode || data.legenda || ''),
          active: Boolean(data.active ?? true) && !Boolean(data.excluso),
          role: (data.role === 'admin' ? 'admin' : 'supervisor') as
            | 'admin'
            | 'supervisor',
          sup: data.sup !== undefined ? Boolean(data.sup) : true,
          fixo: data.fixo !== undefined ? Boolean(data.fixo) : true,
          admin: Boolean(data.admin),
          excluso: Boolean(data.excluso),
        };
      })
      .sort((a, b) => a.ant - b.ant);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface TeamMemberRecord {
  emailLower: string;
  legenda: string;
  role: 'admin' | 'supervisor';
  active: boolean;
  admin: boolean;
}

export async function fetchTeamMembersRoles(): Promise<
  Record<string, TeamMemberRecord>
> {
  const path = 'team_members';
  try {
    const q = query(collection(db, 'team_members'), limit(100));
    const snap = await getDocs(q);
    const map: Record<string, TeamMemberRecord> = {};
    snap.docs.forEach((d) => {
      const data = d.data();
      const emailLower = String(data.emailLower || d.id).toLowerCase();
      map[emailLower] = {
        emailLower,
        legenda: String(data.legenda || ''),
        role: data.role === 'admin' ? 'admin' : 'supervisor',
        active: Boolean(data.active ?? true),
        admin: Boolean(data.admin),
      };
    });
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface AdminCollectionRecord {
  uid: string;
  email: string;
  addedBy: string;
}

export async function fetchAdminsCollection(): Promise<AdminCollectionRecord[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, 'admins'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        email: String(data.email || ''),
        addedBy: String(data.addedBy || ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchRosterPrivateAll(): Promise<
  Record<string, RosterPrivate>
> {
  const path = 'roster_private';
  try {
    const q = query(collection(db, 'roster_private'), limit(100));
    const snap = await getDocs(q);
    const map: Record<string, RosterPrivate> = {};
    snap.docs.forEach((d) => {
      const data = d.data();
      map[d.id] = {
        id: d.id,
        nomeCompleto: String(data.nomeCompleto || ''),
        saram: String(data.saram || ''),
        contato: String(data.contato || ''),
        email: String(data.email || ''),
        emailLower: String(data.emailLower || ''),
      };
    });
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveRosterMemberFull(member: RosterFull): Promise<void> {
  const id = member.id.replace(/[^a-zA-Z0-9_-]/g, '');
  const emailLower = member.email.trim().toLowerCase();
  const isExcluso = Boolean(member.excluso);
  const effectiveActive = isExcluso ? false : Boolean(member.active);
  const resolvedAdmin =
    isBootstrapAdminEmail(emailLower) || (!isExcluso && Boolean(member.admin));
  const resolvedRole: 'admin' | 'supervisor' =
    member.role === 'admin' ? 'admin' : 'supervisor';
  const resolvedSup = member.sup !== false;
  const cleanLegenda = member.legenda
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 1);

  const commitWithFlag = async (includeExclusoField: boolean) => {
    const batch = writeBatch(db);
    const rosterPayload: Record<string, unknown> = {
      legenda: cleanLegenda,
      nomeGuerra: member.nomeGuerra.trim().slice(0, 80),
      grad: member.grad.trim().slice(0, 20),
      esp: member.esp.trim().slice(0, 20),
      ant: Number(member.ant),
      crtecCode: (member.crtecCode || cleanLegenda).trim().slice(0, 10),
      active: effectiveActive,
      role: resolvedRole,
      sup: resolvedSup,
      fixo: Boolean(member.fixo),
      admin: resolvedAdmin,
      updatedAt: serverTimestamp(),
    };
    if (includeExclusoField) {
      rosterPayload.excluso = isExcluso;
    }
    batch.set(doc(db, 'roster', id), rosterPayload);
    const cleanNomeCompleto = (member.nomeCompleto || '').trim().slice(0, 120);
    const privatePayload: Record<string, unknown> = {
      saram: member.saram.trim().slice(0, 30),
      contato: member.contato.trim().slice(0, 60),
      email: member.email.trim().slice(0, 200),
      emailLower: emailLower.slice(0, 200),
      updatedAt: serverTimestamp(),
    };
    if (cleanNomeCompleto || member.nomeCompleto !== undefined) {
      privatePayload.nomeCompleto = cleanNomeCompleto;
    }
    batch.set(doc(db, 'roster_private', id), privatePayload);
    if (emailLower && /^[^/]+@[^/]+\.[^/]+$/.test(emailLower)) {
      const teamRef = doc(db, 'team_members', emailLower);
      const existingTeam = await getDoc(teamRef);
      const teamLegenda = cleanLegenda;
      if (existingTeam.exists()) {
        batch.update(teamRef, {
          legenda: teamLegenda,
          role: resolvedRole,
          active: isBootstrapAdminEmail(emailLower) ? true : effectiveActive,
          admin: resolvedAdmin,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(teamRef, {
          emailLower,
          legenda: teamLegenda,
          role: resolvedRole,
          active: isBootstrapAdminEmail(emailLower) ? true : effectiveActive,
          admin: resolvedAdmin,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  };

  try {
    await commitWithFlag(true);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'permission-denied' && !isExcluso) {
      try {
        await commitWithFlag(false);
        return;
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.WRITE, `roster/${id}`);
      }
    }
    handleFirestoreError(err, OperationType.WRITE, `roster/${id}`);
  }
}

export async function archiveRosterMember(member: RosterFull): Promise<void> {
  await saveRosterMemberFull({
    ...member,
    excluso: true,
    active: false,
  });
}

export async function deleteRosterMemberFull(
  memberId: string,
  email?: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'roster', memberId));
    batch.delete(doc(db, 'roster_private', memberId));
    if (email) {
      const emailLower = email.trim().toLowerCase();
      if (emailLower && !isBootstrapAdminEmail(emailLower)) {
        batch.delete(doc(db, 'team_members', emailLower));
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `roster/${memberId}`);
  }
}

export async function saveRosterOrder(
  items: Array<{ id: string; ant: number }>
): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const item of items) {
      const id = item.id.replace(/[^a-zA-Z0-9_-]/g, '');
      batch.update(doc(db, 'roster', id), {
        ant: Number(item.ant),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'roster/reorder');
  }
}

export async function seedInitialTIOPWorkspace(
  adminEmail: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'settings', 'global'), {
      ...DEFAULT_GLOBAL_SETTINGS,
      updatedAt: serverTimestamp(),
    });

    for (const m of DEFAULT_INITIAL_ROSTER) {
      const emailLower = m.email.trim().toLowerCase();
      const initialAdmin = isBootstrapAdminEmail(emailLower);
      const initialRole: 'admin' | 'supervisor' =
        initialAdmin || m.legenda === 'R' ? 'admin' : 'supervisor';
      batch.set(doc(db, 'roster', m.id), {
        legenda: m.legenda,
        nomeGuerra: m.nomeGuerra,
        grad: m.grad,
        esp: m.esp,
        ant: m.ant,
        crtecCode: m.crtecCode,
        active: true,
        role: initialRole,
        sup: true,
        fixo: true,
        admin: initialAdmin,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'roster_private', m.id), {
        saram: m.saram,
        contato: m.contato,
        email: m.email,
        emailLower,
        updatedAt: serverTimestamp(),
      });

      if (emailLower && /^[^/]+@[^/]+\.[^/]+$/.test(emailLower)) {
        batch.set(doc(db, 'team_members', emailLower), {
          emailLower,
          legenda: m.legenda,
          role: initialRole,
          active: true,
          admin: initialAdmin,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Create January 2027 skeleton matching Escala_2027.01
    const monthKey = '2027-01';
    const daysInMonth = getDaysInMonth(2027, 1);
    batch.set(doc(db, 'months', monthKey), {
      monthKey,
      year: 2027,
      month: 1,
      daysInMonth,
      status: 'draft',
      days: buildEmptyMonthDays(daysInMonth),
      quotas: DEFAULT_INITIAL_ROSTER.map((m, idx) => ({
        legenda: m.legenda,
        targetShifts: idx < 4 ? 4 : 3,
        restrictionNote: '',
        unavailableDays: [],
      })),
      hasOriginalSnapshot: false,
      originalDays: [],
      notes: '',
      baseShifts: DEFAULT_SERVICE_24H.maxSvc,
      unavailPerShift: 5,
      updatedAt: serverTimestamp(),
      updatedBy: adminEmail.slice(0, 200),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seed_initial_tiop');
  }
}

export async function fetchAllMonths(): Promise<MonthlySchedule[]> {
  const path = 'months';
  try {
    const q = query(collection(db, 'months'), orderBy('monthKey', 'asc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        monthKey: String(data.monthKey || d.id),
        year: Number(data.year),
        month: Number(data.month),
        daysInMonth: Number(data.daysInMonth),
        status: (data.status as MonthlySchedule['status']) || 'draft',
        days: Array.isArray(data.days) ? data.days : [],
        quotas: Array.isArray(data.quotas) ? data.quotas : [],
        hasOriginalSnapshot: Boolean(data.hasOriginalSnapshot),
        originalDays: Array.isArray(data.originalDays) ? data.originalDays : [],
        notes: String(data.notes || ''),
        baseShifts:
          data.baseShifts !== undefined ? Number(data.baseShifts) : undefined,
        unavailPerShift:
          data.unavailPerShift === 4 || data.unavailPerShift === 5
            ? data.unavailPerShift
            : undefined,
        rosterSnapshot: Array.isArray(data.rosterSnapshot)
          ? (data.rosterSnapshot as RosterMember[])
          : undefined,
        publishedAt:
          typeof data.publishedAt === 'string' && data.publishedAt
            ? data.publishedAt
            : undefined,
        publishedBy:
          typeof data.publishedBy === 'string' && data.publishedBy
            ? data.publishedBy
            : undefined,
        updatedAt: data.updatedAt ?? undefined,
        updatedBy: String(data.updatedBy || ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveMonthlySchedule(
  schedule: MonthlySchedule
): Promise<void> {
  const path = `months/${schedule.monthKey}`;
  const basePayload = {
    monthKey: schedule.monthKey,
    year: Number(schedule.year),
    month: Number(schedule.month),
    daysInMonth: Number(schedule.daysInMonth),
    status: schedule.status,
    days: schedule.days.slice(0, 31),
    quotas: schedule.quotas.slice(0, 30),
    hasOriginalSnapshot: Boolean(schedule.hasOriginalSnapshot),
    originalDays: schedule.originalDays.slice(0, 31),
    notes: (schedule.notes || '').slice(0, 2000),
    baseShifts: Math.min(
      31,
      Math.max(0, Math.round(Number(schedule.baseShifts ?? 0)))
    ),
    unavailPerShift: schedule.unavailPerShift === 4 ? 4 : 5,
    updatedAt: serverTimestamp(),
    updatedBy: (auth.currentUser?.email || schedule.updatedBy || '').slice(
      0,
      200
    ),
  };

  const hasPublishMeta = Boolean(schedule.publishedAt || schedule.publishedBy);
  const hasSnapshot = Boolean(
    schedule.rosterSnapshot && schedule.rosterSnapshot.length > 0
  );
  const publishMetaPayload = hasPublishMeta
    ? {
        ...(schedule.publishedAt
          ? { publishedAt: String(schedule.publishedAt).slice(0, 40) }
          : {}),
        ...(schedule.publishedBy
          ? { publishedBy: String(schedule.publishedBy).slice(0, 200) }
          : {}),
      }
    : {};

  const fullPayload = {
    ...basePayload,
    ...publishMetaPayload,
    ...(hasSnapshot
      ? {
          rosterSnapshot: sanitizeRosterSnapshot(
            schedule.rosterSnapshot!
          ).slice(0, 60),
        }
      : {}),
  };

  try {
    await setDoc(doc(db, 'months', schedule.monthKey), fullPayload);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if ((hasSnapshot || hasPublishMeta) && code === 'permission-denied') {
      try {
        await setDoc(doc(db, 'months', schedule.monthKey), {
          ...basePayload,
          ...publishMetaPayload,
        });
        return;
      } catch {
        try {
          await setDoc(doc(db, 'months', schedule.monthKey), basePayload);
          return;
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.WRITE, path);
        }
      }
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchRequests(
  isAdmin: boolean,
  uid: string
): Promise<ScheduleRequest[]> {
  const path = 'requests';
  try {
    const q = isAdmin
      ? query(
          collection(db, 'requests'),
          orderBy('createdAt', 'desc'),
          limit(60)
        )
      : query(
          collection(db, 'requests'),
          where('requesterUid', '==', uid),
          limit(40)
        );
    const snap = await getDocs(q);
    const items: ScheduleRequest[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        monthKey: String(data.monthKey || ''),
        requesterUid: String(data.requesterUid || ''),
        requesterEmail: String(data.requesterEmail || ''),
        requesterLegenda: String(data.requesterLegenda || ''),
        type: data.type === 'swap' ? 'swap' : 'unavailability',
        targetDay: Number(data.targetDay ?? 1),
        swapWithLegenda: String(data.swapWithLegenda || ''),
        swapWithDay: Number(data.swapWithDay ?? 0),
        reason: String(data.reason || ''),
        status: data.status || 'pending',
        adminNote: String(data.adminNote || ''),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    });
    if (!isAdmin) {
      items.sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      });
    }
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createScheduleRequest(payload: {
  monthKey: string;
  requesterUid: string;
  requesterEmail: string;
  requesterLegenda: string;
  type: 'unavailability' | 'swap';
  targetDay: number;
  swapWithLegenda: string;
  swapWithDay: number;
  reason: string;
}): Promise<string> {
  const id = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `requests/${id}`;
  try {
    await setDoc(doc(db, 'requests', id), {
      monthKey: payload.monthKey,
      requesterUid: payload.requesterUid,
      requesterEmail: payload.requesterEmail.slice(0, 200),
      requesterLegenda: payload.requesterLegenda.slice(0, 8),
      type: payload.type,
      targetDay: Number(payload.targetDay),
      swapWithLegenda: payload.swapWithLegenda.slice(0, 8),
      swapWithDay: Number(payload.swapWithDay),
      reason: payload.reason.trim().slice(0, 500),
      status: 'pending',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRequestStatus(
  requestId: string,
  status: 'approved' | 'rejected' | 'cancelled',
  adminNote?: string
): Promise<void> {
  const path = `requests/${requestId}`;
  try {
    const updates: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (adminNote !== undefined) {
      updates.adminNote = adminNote.slice(0, 500);
    }
    await updateDoc(doc(db, 'requests', requestId), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteMonthSchedule(monthKey: string): Promise<void> {
  const path = `months/${monthKey}`;
  try {
    await deleteDoc(doc(db, 'months', monthKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export const DEFAULT_SERVICE_24H: Service24hConfig = {
  chSegQui: 6.5,
  chSeg: 6.5,
  chTer: 6.5,
  chQua: 6.5,
  chQui: 6.5,
  chSex: 4,
  maxSvc: 7,
  minRestShifts: 2,
};

export async function fetchService24hConfig(): Promise<Service24hConfig> {
  const path = 'service_24h/global';
  try {
    const snap = await getDoc(doc(db, 'service_24h', 'global'));
    if (!snap.exists()) return DEFAULT_SERVICE_24H;
    const d = snap.data();
    const fallbackSegQui = Number(d.chSegQui ?? 6.5);
    const chSeg = Number(d.chSeg ?? fallbackSegQui);
    const chTer = Number(d.chTer ?? fallbackSegQui);
    const chQua = Number(d.chQua ?? fallbackSegQui);
    const chQui = Number(d.chQui ?? fallbackSegQui);
    return {
      chSegQui: fallbackSegQui,
      chSeg,
      chTer,
      chQua,
      chQui,
      chSex: Number(d.chSex ?? 4),
      maxSvc: Number(d.maxSvc ?? 7),
      minRestShifts: Math.min(
        30,
        Math.max(1, Math.round(Number(d.minRestShifts ?? 2) || 2))
      ),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveService24hConfig(
  cfg: Service24hConfig
): Promise<void> {
  const path = 'service_24h/global';
  const clampH = (v: number | undefined, fallback: number) =>
    Math.min(24, Math.max(0, Number.isFinite(Number(v)) ? Number(v) : fallback));
  const baseSegQui = clampH(cfg.chSegQui, 6.5);
  const chSeg = clampH(cfg.chSeg, baseSegQui);
  const chTer = clampH(cfg.chTer, baseSegQui);
  const chQua = clampH(cfg.chQua, baseSegQui);
  const chQui = clampH(cfg.chQui, baseSegQui);
  const chSex = clampH(cfg.chSex, 4);
  const avgSegQui =
    Math.round(((chSeg + chTer + chQua + chQui) / 4) * 100) / 100;

  try {
    await setDoc(doc(db, 'service_24h', 'global'), {
      chSegQui: avgSegQui,
      chSeg,
      chTer,
      chQua,
      chQui,
      chSex,
      maxSvc: Math.min(31, Math.max(1, Math.round(Number(cfg.maxSvc) || 7))),
      minRestShifts: Math.min(
        30,
        Math.max(1, Math.round(Number(cfg.minRestShifts) || 2))
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

function mapUnavailabilityDoc(
  id: string,
  data: Record<string, unknown>
): UnavailabilityRecord {
  return {
    id,
    memberId:
      typeof data.memberId === 'string' && data.memberId
        ? data.memberId
        : undefined,
    legenda: String(data.legenda || ''),
    startDate: String(data.startDate || ''),
    endDate: String(data.endDate || ''),
    reason: (data.reason as UnavailabilityReason) || 'Outro',
    situation: data.situation === 'previsto' ? 'previsto' : 'confirmado',
    details: String(data.details || ''),
    status: (data.status as UnavailabilityRecord['status']) || 'pending',
    adminNote: String(data.adminNote || ''),
    createdByUid: String(data.createdByUid || ''),
    createdByName: data.createdByName ? String(data.createdByName) : undefined,
    updatedByName: data.updatedByName ? String(data.updatedByName) : undefined,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

export async function fetchUnavailabilities(
  _isAdmin: boolean,
  _uid: string
): Promise<UnavailabilityRecord[]> {
  const path = 'unavailabilities';
  try {
    const q = query(
      collection(db, 'unavailabilities'),
      orderBy('startDate', 'desc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapUnavailabilityDoc(d.id, d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createUnavailability(payload: {
  legenda: string;
  memberId?: string;
  startDate: string;
  endDate: string;
  reason: UnavailabilityReason;
  situation: UnavailabilitySituation;
  details: string;
  createdByUid: string;
  createdByName: string;
  status?: 'approved' | 'pending';
}): Promise<string> {
  const id = `ind_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `unavailabilities/${id}`;
  const baseData: Record<string, unknown> = {
    legenda: payload.legenda.trim().toUpperCase().slice(0, 8),
    startDate: payload.startDate,
    endDate: payload.endDate,
    reason: payload.reason,
    situation: payload.situation,
    details: payload.details.trim().slice(0, 500),
    status: payload.status || 'approved',
    adminNote: '',
    createdByUid: payload.createdByUid,
    createdByName: payload.createdByName.trim().slice(0, 100),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const withMemberId = payload.memberId
    ? { ...baseData, memberId: payload.memberId.slice(0, 128) }
    : baseData;

  try {
    await setDoc(doc(db, 'unavailabilities', id), withMemberId);
    return id;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (payload.memberId && code === 'permission-denied') {
      try {
        await setDoc(doc(db, 'unavailabilities', id), baseData);
        return id;
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.CREATE, path);
      }
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function confirmUnavailabilitySituation(
  id: string,
  updatedByName?: string
): Promise<void> {
  const path = `unavailabilities/${id}`;
  try {
    const updates: Record<string, unknown> = {
      situation: 'confirmado',
      updatedAt: serverTimestamp(),
    };
    if (updatedByName !== undefined) {
      updates.updatedByName = updatedByName.trim().slice(0, 100);
    }
    await updateDoc(doc(db, 'unavailabilities', id), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateUnavailabilityStatus(
  id: string,
  status: 'approved' | 'rejected' | 'cancelled',
  adminNote?: string,
  updatedByName?: string
): Promise<void> {
  const path = `unavailabilities/${id}`;
  try {
    const updates: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (adminNote !== undefined) {
      updates.adminNote = adminNote.slice(0, 500);
    }
    if (updatedByName !== undefined) {
      updates.updatedByName = updatedByName.trim().slice(0, 100);
    }
    await updateDoc(doc(db, 'unavailabilities', id), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateUnavailability(
  id: string,
  payload: {
    legenda: string;
    memberId?: string;
    startDate: string;
    endDate: string;
    reason: UnavailabilityReason;
    situation: UnavailabilitySituation;
    details: string;
    updatedByName?: string;
  }
): Promise<void> {
  const path = `unavailabilities/${id}`;
  const baseUpdates: Record<string, unknown> = {
    legenda: payload.legenda.trim().toUpperCase().slice(0, 8),
    startDate: payload.startDate,
    endDate: payload.endDate,
    reason: payload.reason,
    situation: payload.situation,
    details: payload.details.trim().slice(0, 500),
    updatedAt: serverTimestamp(),
  };
  if (payload.updatedByName !== undefined) {
    baseUpdates.updatedByName = payload.updatedByName.trim().slice(0, 100);
  }
  const withMemberId = payload.memberId
    ? { ...baseUpdates, memberId: payload.memberId.slice(0, 128) }
    : baseUpdates;
  try {
    await updateDoc(doc(db, 'unavailabilities', id), withMemberId);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (payload.memberId && code === 'permission-denied') {
      try {
        await updateDoc(doc(db, 'unavailabilities', id), baseUpdates);
        return;
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.UPDATE, path);
      }
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUnavailability(id: string): Promise<void> {
  const path = `unavailabilities/${id}`;
  try {
    await deleteDoc(doc(db, 'unavailabilities', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function getAuditLogCutoffDate(): Date {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 3);
  return cutoff;
}

export async function recordAuditLog(payload: {
  uid: string;
  userEmail: string;
  userName: string;
  category: AuditLogCategory;
  message: string;
}): Promise<void> {
  const msg = payload.message.trim().slice(0, 600);
  if (!msg || !payload.uid) return;
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      uid: payload.uid.slice(0, 128),
      userEmail: payload.userEmail.trim().slice(0, 200),
      userName: (payload.userName.trim() || 'Usuário').slice(0, 100),
      category: payload.category,
      message: msg,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.error('Erro ao registrar log de auditoria:', err);
  }
}

export async function pruneExpiredAuditLogs(): Promise<number> {
  try {
    const cutoff = Timestamp.fromDate(getAuditLogCutoffDate());
    const q = query(
      collection(db, 'audit_logs'),
      where('createdAt', '<', cutoff),
      limit(150)
    );
    const snap = await getDocs(q);
    if (snap.empty) return 0;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => {
      batch.delete(d.ref);
    });
    await batch.commit();
    return snap.size;
  } catch (err) {
    console.error('Erro ao descartar logs antigos:', err);
    return 0;
  }
}

export async function fetchAuditLogs(): Promise<{
  logs: AuditLogEntry[];
  prunedCount: number;
}> {
  const path = 'audit_logs';
  try {
    const prunedCount = await pruneExpiredAuditLogs();
    const cutoffMs = getAuditLogCutoffDate().getTime();
    const q = query(
      collection(db, 'audit_logs'),
      orderBy('createdAt', 'desc'),
      limit(300)
    );
    const snap = await getDocs(q);
    const logs: AuditLogEntry[] = [];
    snap.docs.forEach((d) => {
      const data = d.data();
      const ts = data.createdAt as { toDate?: () => Date; seconds?: number } | undefined;
      const ms =
        typeof ts?.toDate === 'function'
          ? ts.toDate().getTime()
          : typeof ts?.seconds === 'number'
          ? ts.seconds * 1000
          : Date.now();
      if (ms < cutoffMs) return;
      logs.push({
        id: d.id,
        uid: String(data.uid || ''),
        userEmail: String(data.userEmail || ''),
        userName: String(data.userName || 'Usuário'),
        category: (data.category as AuditLogCategory) || 'sistema',
        message: String(data.message || ''),
        createdAt: data.createdAt,
      });
    });
    return { logs, prunedCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertPushToken(payload: {
  tokenId: string;
  uid: string;
  memberId?: string;
  emailLower: string;
  legenda: string;
  userLabel: string;
  token: string;
  platform: string;
}): Promise<void> {
  const cleanId = payload.tokenId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `push_tokens/${cleanId}`;
  try {
    const ref = doc(db, 'push_tokens', cleanId);
    const common = {
      ...(payload.memberId ? { memberId: payload.memberId.slice(0, 128) } : {}),
      emailLower: payload.emailLower.trim().toLowerCase().slice(0, 200),
      legenda: payload.legenda.trim().toUpperCase().slice(0, 8),
      userLabel: payload.userLabel.trim().slice(0, 100),
      token: payload.token.trim().slice(0, 500),
      platform: payload.platform.trim().slice(0, 60),
      enabled: true,
      updatedAt: serverTimestamp(),
    };
    try {
      await updateDoc(ref, common);
    } catch {
      await setDoc(ref, {
        uid: payload.uid.slice(0, 128),
        ...common,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deletePushToken(tokenId: string): Promise<void> {
  const cleanId = tokenId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) return;
  const path = `push_tokens/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'push_tokens', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function enqueueNotification(payload: {
  id?: string;
  type: string;
  targetLegendas: string[];
  title: string;
  body: string;
  url?: string;
  tab?: string;
  tag?: string;
  createdByUid: string;
}): Promise<void> {
  const cleanTargets = Array.from(
    new Set(
      payload.targetLegendas
        .map((l) => l.trim().toUpperCase())
        .filter((l) => l.length > 0 && l.length <= 8)
    )
  ).slice(0, 30);

  if (cleanTargets.length === 0) return;

  const rawId =
    payload.id ||
    `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const cleanId = rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) return;

  try {
    await setDoc(doc(db, 'notifications_queue', cleanId), {
      type: payload.type.trim().slice(0, 60) || 'custom',
      targetLegendas: cleanTargets,
      title: payload.title.trim().slice(0, 120) || 'Escala TIOP',
      body: payload.body.trim().slice(0, 500),
      url: (payload.url || '/?tab=inicio').trim().slice(0, 200),
      tab: (payload.tab || 'inicio').trim().slice(0, 40),
      tag: (payload.tag || cleanId).trim().slice(0, 120),
      status: 'pending',
      createdByUid: payload.createdByUid.trim().slice(0, 128),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-blocking: never prevent the primary user action if queue write fails
    console.warn(
      `Falha ao enfileirar notificação (${cleanId}):`,
      err instanceof Error ? err.message : err
    );
  }
}

function mapPermutaDoc(
  id: string,
  data: Record<string, unknown>
): PermutaRecord {
  return {
    id,
    type: data.type === 'simples' ? 'simples' : 'casada',
    requesterUid: String(data.requesterUid || ''),
    requesterEmail: String(data.requesterEmail || ''),
    requesterName: String(data.requesterName || ''),
    requesterLegenda: String(data.requesterLegenda || ''),
    fromMonthKey: String(data.fromMonthKey || ''),
    fromDay: Number(data.fromDay ?? 1),
    fromDate: String(data.fromDate || ''),
    targetLegenda: String(data.targetLegenda || ''),
    targetName: String(data.targetName || ''),
    targetEmail: String(data.targetEmail || ''),
    toMonthKey: String(data.toMonthKey || ''),
    toDay: Number(data.toDay ?? 0),
    toDate: String(data.toDate || ''),
    reason: String(data.reason || ''),
    status: (data.status as PermutaStatus) || 'pending',
    respondedByUid: String(data.respondedByUid || ''),
    respondedByName: String(data.respondedByName || ''),
    respondedByRole:
      data.respondedByRole === 'admin'
        ? 'admin'
        : data.respondedByRole === 'target'
        ? 'target'
        : '',
    responseNote: String(data.responseNote || ''),
    calendarSyncStatus:
      (data.calendarSyncStatus as PermutaCalendarSyncStatus) || 'not_needed',
    calendarSyncNote: String(data.calendarSyncNote || ''),
    acknowledgedByLegendas: Array.isArray(data.acknowledgedByLegendas)
      ? data.acknowledgedByLegendas
          .map((v) => String(v || '').trim().toUpperCase())
          .filter(Boolean)
      : [],
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

export async function fetchPermutas(): Promise<PermutaRecord[]> {
  const path = 'permutas';
  try {
    const q = query(
      collection(db, 'permutas'),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapPermutaDoc(d.id, d.data()));
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    const msg = err instanceof Error ? err.message : '';
    if (
      code === 'permission-denied' ||
      msg.includes('Missing or insufficient permissions')
    ) {
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createPermuta(payload: {
  type: PermutaType;
  requesterUid: string;
  requesterEmail: string;
  requesterName: string;
  requesterLegenda: string;
  requesterMemberId?: string;
  fromMonthKey: string;
  fromDay: number;
  fromDate: string;
  targetLegenda: string;
  targetMemberId?: string;
  targetName: string;
  targetEmail: string;
  toMonthKey: string;
  toDay: number;
  toDate: string;
  reason: string;
  status?: 'pending' | 'approved';
  respondedByUid?: string;
  respondedByName?: string;
  respondedByRole?: 'target' | 'admin' | '';
  calendarSyncStatus?: PermutaCalendarSyncStatus;
  acknowledgedByLegendas?: string[];
}): Promise<string> {
  const id = `perm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `permutas/${id}`;
  const isApproved = payload.status === 'approved';
  const ackList = Array.from(
    new Set(
      (payload.acknowledgedByLegendas || [])
        .map((v) => v.trim().toUpperCase().slice(0, 8))
        .filter(Boolean)
    )
  ).slice(0, 4);
  try {
    const cleanReqId = (payload.requesterMemberId || '').trim().slice(0, 128);
    const cleanTgtId = (payload.targetMemberId || '').trim().slice(0, 128);
    const docData: Record<string, unknown> = {
      type: payload.type,
      requesterUid: payload.requesterUid.slice(0, 128),
      requesterEmail: payload.requesterEmail.trim().toLowerCase().slice(0, 200),
      requesterName: payload.requesterName.trim().slice(0, 100),
      requesterLegenda: payload.requesterLegenda.trim().toUpperCase().slice(0, 8),
      ...(cleanReqId ? { requesterMemberId: cleanReqId } : {}),
      fromMonthKey: payload.fromMonthKey,
      fromDay: Number(payload.fromDay),
      fromDate: payload.fromDate,
      targetLegenda: payload.targetLegenda.trim().toUpperCase().slice(0, 8),
      ...(cleanTgtId ? { targetMemberId: cleanTgtId } : {}),
      targetName: payload.targetName.trim().slice(0, 100),
      targetEmail: payload.targetEmail.trim().toLowerCase().slice(0, 200),
      toMonthKey: payload.type === 'casada' ? payload.toMonthKey : '',
      toDay: payload.type === 'casada' ? Number(payload.toDay) : 0,
      toDate: payload.type === 'casada' ? payload.toDate : '',
      reason: payload.reason.trim().slice(0, 500),
      status: isApproved ? 'approved' : 'pending',
      respondedByUid: isApproved
        ? (payload.respondedByUid || '').slice(0, 128)
        : '',
      respondedByName: isApproved
        ? (payload.respondedByName || '').trim().slice(0, 100)
        : '',
      respondedByRole: isApproved ? payload.respondedByRole || 'admin' : '',
      responseNote: '',
      calendarSyncStatus: isApproved
        ? payload.calendarSyncStatus || 'not_needed'
        : 'not_needed',
      calendarSyncNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (ackList.length > 0) {
      docData.acknowledgedByLegendas = ackList;
    }
    await setDoc(doc(db, 'permutas', id), docData);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePermutaRecord(
  id: string,
  updates: {
    status?: PermutaStatus;
    respondedByUid?: string;
    respondedByName?: string;
    respondedByRole?: 'target' | 'admin' | '';
    responseNote?: string;
    calendarSyncStatus?: PermutaCalendarSyncStatus;
    calendarSyncNote?: string;
  }
): Promise<void> {
  const path = `permutas/${id}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.respondedByUid !== undefined)
      payload.respondedByUid = updates.respondedByUid.slice(0, 128);
    if (updates.respondedByName !== undefined)
      payload.respondedByName = updates.respondedByName.trim().slice(0, 100);
    if (updates.respondedByRole !== undefined)
      payload.respondedByRole = updates.respondedByRole;
    if (updates.responseNote !== undefined)
      payload.responseNote = updates.responseNote.trim().slice(0, 500);
    if (updates.calendarSyncStatus !== undefined)
      payload.calendarSyncStatus = updates.calendarSyncStatus;
    if (updates.calendarSyncNote !== undefined)
      payload.calendarSyncNote = updates.calendarSyncNote.trim().slice(0, 300);

    await updateDoc(doc(db, 'permutas', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function acknowledgePermuta(
  id: string,
  legenda: string,
  existingAcks?: string[]
): Promise<void> {
  const cleanLeg = legenda.trim().toUpperCase().slice(0, 8);
  if (!cleanLeg) return;
  const path = `permutas/${id}`;
  try {
    let baseList: string[] = [];
    if (Array.isArray(existingAcks)) {
      baseList = existingAcks;
    } else {
      const snap = await getDoc(doc(db, 'permutas', id));
      if (snap.exists() && Array.isArray(snap.data().acknowledgedByLegendas)) {
        baseList = snap.data().acknowledgedByLegendas.map((v: unknown) =>
          String(v || '')
        );
      }
    }
    const nextAcks = Array.from(
      new Set(
        [...baseList, cleanLeg]
          .map((v) => v.trim().toUpperCase().slice(0, 8))
          .filter(Boolean)
      )
    ).slice(0, 4);

    await updateDoc(doc(db, 'permutas', id), {
      acknowledgedByLegendas: nextAcks,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deletePermutaRecord(id: string): Promise<void> {
  const path = `permutas/${id}`;
  try {
    await deleteDoc(doc(db, 'permutas', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function applyPermutaToMonthDays(
  monthKey: string,
  days: DayScheduleRow[],
  updatedBy: string
): Promise<void> {
  const path = `months/${monthKey}`;
  try {
    await updateDoc(doc(db, 'months', monthKey), {
      days: days.slice(0, 31),
      updatedAt: serverTimestamp(),
      updatedBy: (auth.currentUser?.email || updatedBy || '').slice(0, 200),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export const ALL_BACKUP_COLLECTIONS = [
  'settings',
  'service_24h',
  'roster',
  'roster_private',
  'roster_history',
  'roster_changes',
  'team_members',
  'admins',
  'months',
  'unavailabilities',
  'permutas',
  'requests',
  'audit_logs',
  'push_tokens',
  'notification_log',
  'notifications_queue',
] as const;

export type BackupCollectionName = (typeof ALL_BACKUP_COLLECTIONS)[number];

export type RestorableCollectionName =
  | 'settings'
  | 'service_24h'
  | 'roster'
  | 'roster_private'
  | 'roster_history'
  | 'roster_changes'
  | 'team_members'
  | 'months'
  | 'unavailabilities';

function sanitizeRosterChangePatch(
  raw: RosterChangePatch
): RosterChangePatch {
  const clean: RosterChangePatch = {};
  if (raw.excluso !== undefined) clean.excluso = Boolean(raw.excluso);
  if (raw.active !== undefined) clean.active = Boolean(raw.active);
  if (raw.sup !== undefined) clean.sup = Boolean(raw.sup);
  if (raw.fixo !== undefined) clean.fixo = Boolean(raw.fixo);
  if (raw.legenda !== undefined) {
    clean.legenda = raw.legenda
      .replace(/[^a-zA-Z]/g, '')
      .toUpperCase()
      .slice(0, 1);
  }
  if (raw.grad !== undefined) clean.grad = raw.grad.trim().slice(0, 20);
  if (raw.ant !== undefined && Number.isFinite(Number(raw.ant))) {
    clean.ant = Math.min(999, Math.max(0, Math.round(Number(raw.ant))));
  }
  if (raw.crtecCode !== undefined) {
    clean.crtecCode = raw.crtecCode.trim().slice(0, 10);
  }
  return clean;
}

export async function fetchRosterChanges(): Promise<RosterChangeRecord[]> {
  try {
    const q = query(
      collection(db, 'roster_changes'),
      orderBy('effectiveMonth', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        effectiveMonth: String(data.effectiveMonth || ''),
        memberId: String(data.memberId || ''),
        memberLabel: String(data.memberLabel || ''),
        changes: (data.changes as RosterChangePatch) || {},
        note: String(data.note || ''),
        applied: Boolean(data.applied),
        appliedAt: data.appliedAt ?? undefined,
        appliedBy: data.appliedBy ? String(data.appliedBy) : undefined,
        createdByUid: String(data.createdByUid || ''),
        createdByName: data.createdByName
          ? String(data.createdByName)
          : undefined,
        createdAt: data.createdAt ?? undefined,
        updatedAt: data.updatedAt ?? undefined,
      };
    });
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      // Rules for roster_changes may not be deployed yet — degrade gracefully
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'roster_changes');
  }
}

export async function createRosterChange(payload: {
  effectiveMonth: string;
  memberId: string;
  memberLabel: string;
  changes: RosterChangePatch;
  note: string;
  createdByUid: string;
  createdByName: string;
}): Promise<string> {
  const id = `rc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `roster_changes/${id}`;
  try {
    await setDoc(doc(db, 'roster_changes', id), {
      effectiveMonth: payload.effectiveMonth.slice(0, 7),
      memberId: payload.memberId.slice(0, 128),
      memberLabel: payload.memberLabel.trim().slice(0, 120),
      changes: sanitizeRosterChangePatch(payload.changes),
      note: payload.note.trim().slice(0, 300),
      applied: false,
      createdByUid: payload.createdByUid.slice(0, 128),
      createdByName: payload.createdByName.trim().slice(0, 100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRosterChange(
  id: string,
  payload: {
    effectiveMonth: string;
    memberId: string;
    memberLabel: string;
    changes: RosterChangePatch;
    note: string;
  }
): Promise<void> {
  const path = `roster_changes/${id}`;
  try {
    await updateDoc(doc(db, 'roster_changes', id), {
      effectiveMonth: payload.effectiveMonth.slice(0, 7),
      memberId: payload.memberId.slice(0, 128),
      memberLabel: payload.memberLabel.trim().slice(0, 120),
      changes: sanitizeRosterChangePatch(payload.changes),
      note: payload.note.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteRosterChange(id: string): Promise<void> {
  const path = `roster_changes/${id}`;
  try {
    await deleteDoc(doc(db, 'roster_changes', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchRosterHistory(): Promise<RosterHistoryEntry[]> {
  try {
    const q = query(
      collection(db, 'roster_history'),
      orderBy('effectiveDate', 'asc'),
      limit(1000)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        memberId: String(data.memberId || ''),
        effectiveDate: String(data.effectiveDate || ''),
        changes: (data.changes as RosterChangePatch) || {},
        isBaseline: Boolean(data.isBaseline),
        note: String(data.note || ''),
        createdByUid: String(data.createdByUid || ''),
        createdByName: data.createdByName
          ? String(data.createdByName)
          : undefined,
        createdAt: data.createdAt ?? undefined,
        updatedAt: data.updatedAt ?? undefined,
      };
    });
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      // Regras de roster_history ainda não publicadas — degrada com segurança
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'roster_history');
  }
}

export async function createRosterHistoryEntry(payload: {
  id?: string;
  memberId: string;
  effectiveDate: string;
  changes: RosterChangePatch;
  isBaseline?: boolean;
  note: string;
  createdByUid: string;
  createdByName: string;
}): Promise<string> {
  const rawId =
    payload.id || `rh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `roster_history/${id}`;
  try {
    const ref = doc(db, 'roster_history', id);
    const existingSnap = await getDoc(ref);
    const sanitizedChanges = sanitizeRosterChangePatch(payload.changes);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        effectiveDate: payload.effectiveDate.slice(0, 10),
        changes: sanitizedChanges,
        ...(payload.isBaseline !== undefined
          ? { isBaseline: Boolean(payload.isBaseline) }
          : {}),
        note: payload.note.trim().slice(0, 300),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        memberId: payload.memberId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
        effectiveDate: payload.effectiveDate.slice(0, 10),
        changes: sanitizedChanges,
        ...(payload.isBaseline ? { isBaseline: true } : {}),
        note: payload.note.trim().slice(0, 300),
        createdByUid: payload.createdByUid.slice(0, 128),
        createdByName: payload.createdByName.trim().slice(0, 100),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRosterHistoryEntry(
  id: string,
  payload: {
    effectiveDate: string;
    changes: RosterChangePatch;
    note: string;
  }
): Promise<void> {
  const path = `roster_history/${id}`;
  try {
    await updateDoc(doc(db, 'roster_history', id), {
      effectiveDate: payload.effectiveDate.slice(0, 10),
      changes: sanitizeRosterChangePatch(payload.changes),
      note: payload.note.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteRosterHistoryEntry(id: string): Promise<void> {
  const path = `roster_history/${id}`;
  try {
    await deleteDoc(doc(db, 'roster_history', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function applyRosterChangesToBase(
  changesToApply: RosterChangeRecord[],
  currentRosterFull: RosterFull[],
  appliedByName: string
): Promise<number> {
  const pending = changesToApply
    .filter((c) => !c.applied)
    .sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth));
  if (pending.length === 0) return 0;

  const workingMap = new Map<string, RosterFull>();
  for (const m of currentRosterFull) {
    workingMap.set(m.id, { ...m });
  }

  const touchedMemberIds = new Set<string>();
  const validChanges: RosterChangeRecord[] = [];

  for (const ch of pending) {
    const member = workingMap.get(ch.memberId);
    if (!member) continue;
    const updated = applyPatchToRosterMember(member, ch.changes);
    workingMap.set(ch.memberId, updated);
    touchedMemberIds.add(ch.memberId);
    validChanges.push(ch);
  }

  const batch = writeBatch(db);

  for (const memberId of touchedMemberIds) {
    const updated = workingMap.get(memberId);
    if (!updated) continue;
    const emailLower = updated.email.trim().toLowerCase();
    const isExcluso = Boolean(updated.excluso);
    const effectiveActive = isExcluso ? false : Boolean(updated.active);
    const resolvedAdmin =
      isBootstrapAdminEmail(emailLower) ||
      (!isExcluso && Boolean(updated.admin));
    const resolvedRole: 'admin' | 'supervisor' =
      updated.role === 'admin' ? 'admin' : 'supervisor';
    const cleanLegenda = updated.legenda
      .replace(/[^a-zA-Z]/g, '')
      .toUpperCase()
      .slice(0, 1);

    batch.set(doc(db, 'roster', memberId), {
      legenda: cleanLegenda,
      nomeGuerra: updated.nomeGuerra.trim().slice(0, 80),
      grad: updated.grad.trim().slice(0, 20),
      esp: updated.esp.trim().slice(0, 20),
      ant: Number(updated.ant),
      crtecCode: (updated.crtecCode || cleanLegenda).trim().slice(0, 10),
      active: effectiveActive,
      role: resolvedRole,
      sup: updated.sup !== false,
      fixo: Boolean(updated.fixo),
      admin: resolvedAdmin,
      excluso: isExcluso,
      updatedAt: serverTimestamp(),
    });

    if (emailLower && /^[^/]+@[^/]+\.[^/]+$/.test(emailLower)) {
      const teamRef = doc(db, 'team_members', emailLower);
      const existingTeam = await getDoc(teamRef);
      if (existingTeam.exists()) {
        batch.update(teamRef, {
          legenda: cleanLegenda,
          role: resolvedRole,
          active: isBootstrapAdminEmail(emailLower) ? true : effectiveActive,
          admin: resolvedAdmin,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(teamRef, {
          emailLower,
          legenda: cleanLegenda,
          role: resolvedRole,
          active: isBootstrapAdminEmail(emailLower) ? true : effectiveActive,
          admin: resolvedAdmin,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  for (const ch of validChanges) {
    batch.update(doc(db, 'roster_changes', ch.id), {
      applied: true,
      appliedAt: serverTimestamp(),
      appliedBy: appliedByName.trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return validChanges.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'roster_changes/apply');
  }
}

export interface DatabaseBackupPayload {
  formatVersion: 1;
  app: 'escala-tiop-bsb';
  projectId: string;
  databaseId: string;
  exportedAt: string;
  exportedBy: string;
  counts: Record<string, number>;
  collections: Record<string, Record<string, Record<string, unknown>>>;
}

export interface DatabaseRestoreResult {
  restoredCount: number;
  errorCount: number;
  perCollection: Record<string, number>;
  errors: string[];
}

function serializeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Timestamp) {
    return {
      __firestoreType: 'timestamp',
      iso: value.toDate().toISOString(),
      seconds: value.seconds,
      nanoseconds: value.nanoseconds,
    };
  }
  if (value instanceof Date) {
    return {
      __firestoreType: 'timestamp',
      iso: value.toISOString(),
      seconds: Math.floor(value.getTime() / 1000),
      nanoseconds: (value.getTime() % 1000) * 1_000_000,
    };
  }
  if (Array.isArray(value)) {
    return value.map(serializeFirestoreValue);
  }
  if (typeof value === 'object') {
    const maybeTs = value as {
      toDate?: () => Date;
      seconds?: unknown;
      nanoseconds?: unknown;
    };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      return {
        __firestoreType: 'timestamp',
        iso: d.toISOString(),
        seconds:
          typeof maybeTs.seconds === 'number'
            ? maybeTs.seconds
            : Math.floor(d.getTime() / 1000),
        nanoseconds:
          typeof maybeTs.nanoseconds === 'number' ? maybeTs.nanoseconds : 0,
      };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return value;
}

function deserializeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map(deserializeFirestoreValue);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (obj.__firestoreType === 'timestamp') {
      if (
        typeof obj.seconds === 'number' &&
        typeof obj.nanoseconds === 'number'
      ) {
        return new Timestamp(obj.seconds, obj.nanoseconds);
      }
      if (typeof obj.iso === 'string') {
        const dt = new Date(obj.iso);
        if (!Number.isNaN(dt.getTime())) {
          return Timestamp.fromDate(dt);
        }
      }
      return serverTimestamp();
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = deserializeFirestoreValue(v);
    }
    return out;
  }
  return value;
}

const CORE_EXPORT_COLLECTIONS = new Set<string>([
  'settings',
  'service_24h',
  'roster',
  'roster_private',
  'team_members',
  'months',
  'unavailabilities',
  'permutas',
]);

export async function exportFullDatabaseBackup(
  exportedBy: string
): Promise<DatabaseBackupPayload> {
  const collectionsData: Record<string, Record<string, Record<string, unknown>>> =
    {};
  const counts: Record<string, number> = {};

  for (const colName of ALL_BACKUP_COLLECTIONS) {
    try {
      const snap = await getDocs(collection(db, colName));
      const docsMap: Record<string, Record<string, unknown>> = {};
      snap.forEach((docSnap) => {
        docsMap[docSnap.id] = serializeFirestoreValue(
          docSnap.data()
        ) as Record<string, unknown>;
      });
      collectionsData[colName] = docsMap;
      counts[colName] = snap.size;
    } catch (err) {
      if (CORE_EXPORT_COLLECTIONS.has(colName)) {
        handleFirestoreError(err, OperationType.LIST, colName);
      }
      collectionsData[colName] = {};
      counts[colName] = 0;
    }
  }

  return {
    formatVersion: 1,
    app: 'escala-tiop-bsb',
    projectId: firebaseConfig.projectId || '',
    databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
    exportedAt: new Date().toISOString(),
    exportedBy: (exportedBy || auth.currentUser?.email || '').trim(),
    counts,
    collections: collectionsData,
  };
}

export async function restoreDatabaseBackup(
  payload: DatabaseBackupPayload,
  selectedCollections: RestorableCollectionName[]
): Promise<DatabaseRestoreResult> {
  const currentUid = auth.currentUser?.uid || '';
  const perCollection: Record<string, number> = {};
  const errors: string[] = [];
  let restoredCount = 0;

  for (const colName of selectedCollections) {
    const docsMap = payload.collections?.[colName];
    if (!docsMap || typeof docsMap !== 'object') {
      perCollection[colName] = 0;
      continue;
    }

    let colRestored = 0;
    for (const [docId, rawDoc] of Object.entries(docsMap)) {
      if (!rawDoc || typeof rawDoc !== 'object') continue;
      try {
        const ref = doc(db, colName, docId);
        const restored = deserializeFirestoreValue(rawDoc) as Record<
          string,
          unknown
        >;

        if (colName === 'team_members') {
          const emailKey = docId.trim().toLowerCase();
          const existingSnap = await getDoc(ref);
          const safeData: Record<string, unknown> = {
            ...restored,
            emailLower: emailKey,
            updatedAt: serverTimestamp(),
          };
          if (isBootstrapAdminEmail(emailKey)) {
            safeData.active = true;
            safeData.admin = true;
            safeData.role = 'admin';
          }
          if (existingSnap.exists()) {
            const existingCreatedAt = existingSnap.data().createdAt;
            safeData.createdAt = existingCreatedAt ?? serverTimestamp();
          } else {
            safeData.createdAt = serverTimestamp();
          }
          await setDoc(ref, safeData);
        } else if (colName === 'roster_changes' || colName === 'roster_history') {
          const existingSnap = await getDoc(ref);
          const safeData: Record<string, unknown> = {
            ...restored,
            createdByUid: existingSnap.exists()
              ? existingSnap.data().createdByUid || currentUid
              : currentUid,
            createdAt: existingSnap.exists()
              ? existingSnap.data().createdAt ?? serverTimestamp()
              : serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(ref, safeData);
        } else if (colName === 'unavailabilities') {
          const existingSnap = await getDoc(ref);
          if (existingSnap.exists()) {
            const prev = existingSnap.data();
            const safeData: Record<string, unknown> = {
              ...restored,
              createdByUid: prev.createdByUid || restored.createdByUid || currentUid,
              createdAt: prev.createdAt ?? serverTimestamp(),
              updatedAt: serverTimestamp(),
              situation:
                prev.situation === 'confirmado'
                  ? 'confirmado'
                  : restored.situation || 'confirmado',
            };
            await setDoc(ref, safeData);
          } else {
            const safeData: Record<string, unknown> = {
              ...restored,
              createdByUid: currentUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              situation:
                restored.situation === 'previsto' ? 'previsto' : 'confirmado',
              status:
                restored.status === 'pending' ? 'pending' : 'approved',
              adminNote:
                typeof restored.adminNote === 'string'
                  ? restored.adminNote
                  : '',
            };
            delete safeData.updatedByName;
            await setDoc(ref, safeData);
          }
        } else {
          const safeData: Record<string, unknown> = {
            ...restored,
            updatedAt: serverTimestamp(),
          };
          if (colName === 'months') {
            safeData.monthKey = docId;
          }
          await setDoc(ref, safeData);
        }

        colRestored++;
        restoredCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${colName}/${docId}: ${msg.slice(0, 140)}`);
      }
    }
    perCollection[colName] = colRestored;
  }

  return {
    restoredCount,
    errorCount: errors.length,
    perCollection,
    errors,
  };
}

export function subscribeMaintenanceMode(
  onChange: (enabled: boolean) => void
): () => void {
  const ref = doc(db, 'system', 'maintenance');
  return onSnapshot(
    ref,
    (snap) => {
      onChange(snap.exists() && snap.data()?.enabled === true);
    },
    () => {
      onChange(false);
    }
  );
}

export async function setMaintenanceMode(
  enabled: boolean,
  actorEmail: string
): Promise<void> {
  const path = 'system/maintenance';
  try {
    await setDoc(doc(db, 'system', 'maintenance'), {
      enabled: Boolean(enabled),
      updatedBy: actorEmail.trim().toLowerCase().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}




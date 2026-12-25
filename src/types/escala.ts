export function normalizeGraduacoesInput(raw: string): string {
  const cleaned = raw
    .replace(/\s+/g, '')
    .replace(/[,.;:|]+/g, ',')
    .replace(/^,+|,+$/g, '');
  if (!cleaned) return '';
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of cleaned.split(',')) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    unique.push(item);
  }
  return unique.join(',');
}

export function parseGraduacoesList(raw?: string): string[] {
  const normalized = normalizeGraduacoesInput(raw || '');
  return normalized ? normalized.split(',') : [];
}

export type EfetivoType = string;

export const DEFAULT_EFETIVO_TURNO1_ID = 'efetivo_1';
export const DEFAULT_EFETIVO_TURNO2_ID = 'efetivo_2';

export interface EfetivoRecord {
  id: string;
  sigla: string;
  nome: string;
  turnoSlot: 0 | 1 | 2;
  order: number;
  active: boolean;
}

export const DEFAULT_EFETIVOS: EfetivoRecord[] = [
  {
    id: DEFAULT_EFETIVO_TURNO1_ID,
    sigla: 'IOP',
    nome: 'Informática Operacional',
    turnoSlot: 1,
    order: 1,
    active: true,
  },
  {
    id: DEFAULT_EFETIVO_TURNO2_ID,
    sigla: 'COM',
    nome: 'Comunicações',
    turnoSlot: 2,
    order: 2,
    active: true,
  },
];

export function normalizeEfetivo(
  raw: unknown,
  fallbackIfMissing: EfetivoType = ''
): EfetivoType {
  if (raw === undefined || raw === null) return fallbackIfMissing;
  const val = String(raw).trim();
  const lower = val.toLowerCase();
  if (!lower || lower === 'outro' || lower === 'nenhum') return '';
  if (lower === 'iop') return DEFAULT_EFETIVO_TURNO1_ID;
  if (lower === 'tel' || lower === 'com') return DEFAULT_EFETIVO_TURNO2_ID;
  if (/^[a-zA-Z0-9_-]{1,32}$/.test(val)) return val;
  return '';
}

export function formatEfetivoLabel(
  efetivo?: EfetivoType,
  efetivos: ReadonlyArray<EfetivoRecord> = DEFAULT_EFETIVOS
): string {
  const normalized = normalizeEfetivo(efetivo);
  if (!normalized) return 'Outro';
  const match = efetivos.find((e) => e.id === normalized);
  if (match) return match.sigla;
  const fallbackMatch = DEFAULT_EFETIVOS.find((e) => e.id === normalized);
  return fallbackMatch ? fallbackMatch.sigla : normalized.toUpperCase();
}

export interface CrtecMapEntry {
  tiop: string;
  crtec: string;
}

export interface GlobalSettings {
  escalante: string;
  escalanteAbrev: string;
  chTcst: string;
  chTiop: string;
  chSti: string;
  chCtr: string;
  chDt: string;
  cmte: string;
  omSetor: string;
  ramal: string;
  tipoEtapa: string;
  graduacoes: string;
  efetivoTiop: number;
  chTurno: number;
  chExp: number;
  chInst: number;
  agendaConviteId: string;
  agendaEscalaId: string;
  agendaEscalaTurno2Id: string;
  calDescricao: string;
  calLocal: string;
  turnoInicio: string;
  turnoDuracaoHrs: number;
  adicNoturnoInicio: string;
  adicNoturnoFim: string;
  agendaEscalaDuracaoHrs: number;
  crtecMap: CrtecMapEntry[];
}

export interface RosterMember {
  id: string;
  legenda: string;
  nomeGuerra: string;
  grad: string;
  esp: string;
  ant: number;
  crtecCode: string;
  active: boolean;
  role?: 'admin' | 'supervisor';
  sup?: boolean;
  fixo?: boolean;
  admin?: boolean;
  excluso?: boolean;
  efetivo?: EfetivoType;
}

export interface RosterPrivate {
  id: string;
  nomeCompleto?: string;
  saram: string;
  contato: string;
  email: string;
  emailLower: string;
}

export interface RosterFull extends RosterMember {
  nomeCompleto?: string;
  saram: string;
  contato: string;
  email: string;
  role: 'admin' | 'supervisor';
  sup: boolean;
  fixo: boolean;
  admin: boolean;
  efetivo: EfetivoType;
}

export interface DayScheduleRow {
  day: number; // 1..31
  turno1: string; // Legenda (exibição / compatibilidade)
  turno2: string; // Legenda (exibição / compatibilidade)
  turno1MemberId?: string; // ID imutável do militar no 1º turno
  turno2MemberId?: string; // ID imutável do militar no 2º turno
  exp: string;    // Legendas separadas por espaço/vírgula
  inst: string;   // Legendas
  mis: string;    // Legendas em Missão
  ind: string;    // Legendas Indisponíveis
}

export interface MemberMonthQuota {
  memberId?: string; // ID imutável do militar
  legenda: string;
  targetShifts: number; // Quantitativo E14
  restrictionNote: string; // Quantitativo F14
  unavailableDays: number[]; // Dias marcados no Quantitativo
}

export type MonthStatus = 'draft' | 'published' | 'archived';

export interface MonthlySchedule {
  monthKey: string; // YYYY-MM
  year: number;
  month: number; // 1..12
  daysInMonth: number;
  status: MonthStatus;
  days: DayScheduleRow[];
  quotas: MemberMonthQuota[];
  hasOriginalSnapshot: boolean;
  originalDays: DayScheduleRow[];
  notes: string;
  baseShifts?: number;
  unavailPerShift?: number;
  baseShiftsTurno2?: number;
  unavailPerShiftTurno2?: number;
  rosterSnapshot?: RosterMember[];
  publishedAt?: string;
  publishedBy?: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface RosterChangePatch {
  active?: boolean;
  excluso?: boolean;
  sup?: boolean;
  fixo?: boolean;
  legenda?: string;
  grad?: string;
  ant?: number;
  crtecCode?: string;
  efetivo?: EfetivoType;
}

export interface RosterChangeRecord {
  id: string;
  effectiveMonth: string; // YYYY-MM
  memberId: string;
  memberLabel: string;
  changes: RosterChangePatch;
  note: string;
  applied: boolean;
  appliedAt?: unknown;
  appliedBy?: string;
  createdByUid: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RosterHistoryEntry {
  id: string;
  memberId: string;
  effectiveDate: string; // YYYY-MM-DD
  changes: RosterChangePatch;
  isBaseline?: boolean;
  note: string;
  createdByUid: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RequestType = 'unavailability' | 'swap';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface ScheduleRequest {
  id: string;
  monthKey: string;
  requesterUid: string;
  requesterEmail: string;
  requesterLegenda: string;
  type: RequestType;
  targetDay: number;
  swapWithLegenda: string;
  swapWithDay: number;
  reason: string;
  status: RequestStatus;
  adminNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserRoleInfo {
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isAuthorized: boolean;
  role: 'admin' | 'supervisor' | 'unauthorized';
  legenda: string;
  emailLower: string;
}

export type ConflictSeverity = 'dobra' | 'mis' | 'ind' | 'exp_inst';

export interface CellConflict {
  severity: ConflictSeverity;
  label: string;
  detail: string;
}

export interface MemberMonthStats {
  memberId?: string;
  efetivo?: EfetivoType;
  legenda: string;
  nomeGuerra: string;
  grad: string;
  esp: string;
  ant: number;
  scheduledShifts: number; // M
  targetShifts: number;    // L
  balance: number;         // J = M - L
  saturdays: number;       // O
  sundays: number;         // P
  weekends: number;        // N = O + P
  expDays: number;         // Q
  instDays: number;        // R
  totalHours: number;      // S = ROUND(M*CHTurno + Q*CHExp + R*CHInst)
  serviceDays: number[];   // Dias escalados
  minRestDays: number | null; // Menor folga entre serviços (V21)
  restrictionNote: string;
  unavailableDays: number[];
}

export interface Service24hConfig {
  chSegQui: number;
  chSeg?: number;
  chTer?: number;
  chQua?: number;
  chQui?: number;
  chSex: number;
  maxSvc: number;
  minRestShifts: number;
}

export const UNAVAILABILITY_REASONS = [
  'Curso',
  'Férias',
  'Missão',
  'Atestado',
  'TACF',
  'Insp Sau',
  'Pessoal',
  'Outro',
] as const;

export type UnavailabilityReason = (typeof UNAVAILABILITY_REASONS)[number];

export type UnavailabilitySituation = 'previsto' | 'confirmado';

export interface UnavailabilityRecord {
  id: string;
  memberId?: string;
  legenda: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  reason: UnavailabilityReason;
  situation: UnavailabilitySituation;
  details: string;
  status: RequestStatus;
  adminNote: string;
  createdByUid: string;
  createdByName?: string;
  updatedByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AuditLogCategory =
  | 'escala'
  | 'quantitativo'
  | 'indisponibilidade'
  | 'permuta'
  | 'usuario'
  | 'parametros'
  | 'servico24h'
  | 'agenda'
  | 'notificacoes'
  | 'sistema';

export type NotificationPreferenceKey =
  | 'duty_tomorrow'
  | 'schedule_draft'
  | 'schedule_published'
  | 'schedule_published_edit'
  | 'permuta_decision'
  | 'permuta_request'
  | 'unavailability_60d'
  | 'unavailability_updates';

export type NotificationPreferencesMap = Record<
  NotificationPreferenceKey,
  boolean
>;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferencesMap = {
  duty_tomorrow: true,
  schedule_draft: true,
  schedule_published: true,
  schedule_published_edit: true,
  permuta_decision: true,
  permuta_request: true,
  unavailability_60d: true,
  unavailability_updates: true,
};

export interface AuditLogEntry {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  category: AuditLogCategory;
  message: string;
  createdAt?: unknown;
}

export type PermutaType = 'casada' | 'simples';
export type PermutaStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type PermutaCalendarSyncStatus =
  | 'not_needed'
  | 'pending'
  | 'synced'
  | 'failed';

export interface PermutaRecord {
  id: string;
  type: PermutaType;
  solicitanteUid?: string;
  solicitanteName?: string;
  solicitanteEmail?: string;
  solicitanteLegenda?: string;
  requesterUid: string;
  requesterEmail: string;
  requesterName: string;
  requesterLegenda: string;
  requesterMemberId?: string;
  fromMonthKey: string;
  fromDay: number;
  fromDate: string; // YYYY-MM-DD
  targetLegenda: string;
  targetMemberId?: string;
  targetName: string;
  targetEmail: string;
  toMonthKey: string; // YYYY-MM or '' for simples
  toDay: number; // 1..31 or 0 for simples
  toDate: string; // YYYY-MM-DD or '' for simples
  reason: string;
  status: PermutaStatus;
  respondedByUid: string;
  respondedByName: string;
  respondedByRole: 'target' | 'admin' | '';
  responseNote: string;
  calendarSyncStatus: PermutaCalendarSyncStatus;
  calendarSyncNote: string;
  efetivo?: EfetivoType;
  acknowledgedByLegendas?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}


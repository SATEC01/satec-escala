import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Home,
  CalendarDays,
  SlidersHorizontal,
  CalendarOff,
  ArrowLeftRight,
  Share2,
  Printer,
  Settings,
  Plus,
  LogOut,
  Menu,
  X,
  Loader2,
  ShieldAlert,
  DatabaseZap,
  ScrollText,
  Eye,
  CalendarRange,
  CalendarClock,
  Info,
  Table2,
  Bell,
} from 'lucide-react';
import type {
  AuditLogCategory,
  AuditLogEntry,
  GlobalSettings,
  MonthlySchedule,
  NotificationPreferencesMap,
  PermutaRecord,
  PermutaType,
  RosterChangePatch,
  RosterChangeRecord,
  RosterFull,
  RosterHistoryEntry,
  RosterMember,
  Service24hConfig,
  UnavailabilityReason,
  UnavailabilityRecord,
  UnavailabilitySituation,
  UserRoleInfo,
  EfetivoRecord,
} from '../types/escala';
import {
  DEFAULT_EFETIVOS,
  DEFAULT_EFETIVO_TURNO1_ID,
  DEFAULT_NOTIFICATION_PREFERENCES,
  formatEfetivoLabel,
  normalizeEfetivo,
} from '../types/escala';
import {
  buildScopeMemberSets,
  filterHistoryByEfetivo,
  filterPermutasByEfetivo,
  filterRosterByEfetivo,
  filterRosterChangesByEfetivo,
  filterUnavailabilitiesByEfetivo,
  mergeScopedScheduleIntoRaw,
  projectScheduleForEfetivo,
  resolveEfetivoSlots,
  type EfetivoScopeValue,
} from '../lib/efetivoScope';
import {
  isAiStudioConsoleEnvironment,
  isBootstrapAdminEmail,
} from '../lib/auth';
import { PWAInstallButton } from './PWAInstallButton';
import { NotificationToggle } from './NotificationToggle';
import {
  acknowledgePermuta,
  applyPermutaToMonthDays,
  archiveRosterMember,
  confirmUnavailabilitySituation,
  createPermuta,
  createRosterHistoryEntry,
  createUnavailability,
  DEFAULT_GLOBAL_SETTINGS,
  DEFAULT_SERVICE_24H,
  deleteMonthSchedule,
  deletePermutaRecord,
  deleteRosterHistoryEntry,
  deleteRosterMemberFull,
  deleteUnavailability,
  enqueueNotification,
  fetchAdminsCollection,
  fetchAllMonths,
  fetchAuditLogs,
  fetchEfetivos,
  fetchGlobalSettings,
  fetchNotificationPreferences,
  fetchPermutas,
  fetchRosterChanges,
  fetchRosterHistory,
  fetchRosterPrivateAll,
  fetchRosterPublic,
  fetchService24hConfig,
  fetchTeamMembersRoles,
  fetchUnavailabilities,
  pruneExpiredAuditLogs,
  recordAuditLog,
  resolveUserRole,
  saveGlobalSettings,
  saveMonthlySchedule,
  saveNotificationPreferences,
  saveRosterMemberFull,
  saveRosterOrder,
  saveService24hConfig,
  initializeCleanWorkspace,
  updatePermutaRecord,
  updateUnavailability,
  type AdminCollectionRecord,
  type TeamMemberRecord,
} from '../lib/firestoreService';
import {
  attachMemberIdsToSchedule,
  buildAgendaEvents,
  buildEmptyMonthDays,
  computeFixedDistributionQuotas,
  diffRosterTrackedFields,
  findMemberIdByLegendaAtDate,
  formatAccessTimestamp,
  formatMonthKey,
  formatRosterChangeSummary,
  getAdjacentMonthKey,
  getDaysInMonth,
  getScheduleDisplayStatus,
  getTodayIsoDate,
  hydrateScheduleWithHistory,
  isRosterMemberActive,
  MONTH_ABBR_PT,
  MONTH_NAMES_PT,
  resolveMemberAtDate,
  resolveRosterForMonthWithHistory,
  sanitizeRosterSnapshot,
} from '../lib/scheduleEngine';
import {
  clearMonthFromGoogleCalendar,
  GoogleWorkspaceError,
  syncSpecificDaysInGoogleCalendar,
} from '../lib/googleIntegrations';
import { ScheduleEditorView } from './escala/ScheduleEditorView';
import { QuantitativeView } from './escala/QuantitativeView';
import { UnavailabilitiesView } from './escala/UnavailabilitiesView';
import { PermutasView } from './escala/PermutasView';
import { CrtecAndAgendaView } from './escala/CrtecAndAgendaView';
import { PrintView } from './escala/PrintView';
import { SettingsAndRosterView } from './escala/SettingsAndRosterView';
import { LogsView } from './escala/LogsView';
import { SupervisorHomeView } from './escala/SupervisorHomeView';
import { AdminHomeView } from './escala/AdminHomeView';
import { PreviewProjectionView } from './escala/PreviewProjectionView';
import { AboutView } from './escala/AboutView';
import { NotificationsView } from './escala/NotificationsView';

import { MonthlyScheduleBoardView } from './escala/MonthlyScheduleBoardView';

type SectionTab =
  | 'inicio'
  | 'escala_geral'
  | 'escala'
  | 'quantitativo'
  | 'previa'
  | 'indisponibilidades'
  | 'permutas'
  | 'crtec_agenda'
  | 'imprimir'
  | 'dados'
  | 'notificacoes'
  | 'sobre'
  | 'logs';

type WorkspaceOverlay = 'menu' | 'newMonth' | null;

interface WorkspaceHistoryState {
  escalaNav: true;
  tab: SectionTab;
  monthKey: string;
  overlay: WorkspaceOverlay;
  depth: number;
}

interface EscalaWorkspaceProps {
  user: User;
  workspaceToken: string | null;
  onRequestWorkspaceToken: () => Promise<string>;
  onLogout: () => void;
  maintenanceMode?: boolean;
  isConsoleEnv?: boolean;
  onToggleMaintenanceMode?: (enabled: boolean) => Promise<void>;
}

export const EscalaWorkspace: React.FC<EscalaWorkspaceProps> = ({
  user,
  workspaceToken,
  onRequestWorkspaceToken,
  onLogout,
  maintenanceMode = false,
  isConsoleEnv,
  onToggleMaintenanceMode,
}) => {
  const [roleInfo, setRoleInfo] = useState<UserRoleInfo | null>(null);
  const [isLoadingBoot, setIsLoadingBoot] = useState(true);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date>(() => new Date());
  const [accessNow, setAccessNow] = useState<Date>(() => new Date());
  const lastLoadedAtRef = useRef<Date>(new Date());
  const isRefreshingRef = useRef<boolean>(false);
  const lastRefreshAttemptRef = useRef<number>(0);
  const effectiveViewIsAdminRef = useRef<boolean>(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [isSeeding, setIsSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  const [settings, setSettings] = useState<GlobalSettings>(
    DEFAULT_GLOBAL_SETTINGS
  );
  const [hasSettingsDoc, setHasSettingsDoc] = useState(false);
  const [rosterPublic, setRosterPublic] = useState<RosterMember[]>([]);
  const [rosterFull, setRosterFull] = useState<RosterFull[]>([]);
  const [unlinkedDbAccounts, setUnlinkedDbAccounts] = useState<
    Array<{
      source: 'team_members' | 'admins';
      email: string;
      legenda: string;
      role: 'admin' | 'supervisor';
      admin: boolean;
      active: boolean;
    }>
  >([]);
  const [months, setMonths] = useState<MonthlySchedule[]>([]);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [unavailabilities, setUnavailabilities] = useState<
    UnavailabilityRecord[]
  >([]);
  const [permutas, setPermutas] = useState<PermutaRecord[]>([]);
  const [rosterChanges, setRosterChanges] = useState<RosterChangeRecord[]>([]);
  const [rosterHistory, setRosterHistory] = useState<RosterHistoryEntry[]>([]);
  const [service24hConfig, setService24hConfig] =
    useState<Service24hConfig>(DEFAULT_SERVICE_24H);
  const [efetivos, setEfetivos] = useState<EfetivoRecord[]>(DEFAULT_EFETIVOS);
  const [selectedEfetivoScope, setSelectedEfetivoScope] =
    useState<EfetivoScopeValue>('all');

  const [activeTab, setActiveTab] = useState<SectionTab>('escala_geral');
  const hasSetInitialTabRef = useRef(false);
  const rootTabRef = useRef<SectionTab>('escala_geral');
  const historyDepthRef = useRef(0);
  const currentOverlayRef = useRef<WorkspaceOverlay>(null);
  const activeTabRef = useRef<SectionTab>('escala_geral');
  const selectedMonthKeyRef = useRef<string>('');
  const pendingMonthOnPopRef = useRef<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [simulatedMemberId, setSimulatedMemberId] = useState<string>('');

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [prunedLogsCount, setPrunedLogsCount] = useState(0);

  const [notificationPrefs, setNotificationPrefs] =
    useState<NotificationPreferencesMap>({ ...DEFAULT_NOTIFICATION_PREFERENCES });
  const [notificationPrefsLoaded, setNotificationPrefsLoaded] = useState(false);
  const [notificationPrefsLoading, setNotificationPrefsLoading] =
    useState(false);

  const [newMonthModal, setNewMonthModal] = useState(false);
  const [newYear, setNewYear] = useState(2027);
  const [newMonth, setNewMonth] = useState(2);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    selectedMonthKeyRef.current = selectedMonthKey;
  }, [selectedMonthKey]);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as Partial<WorkspaceHistoryState> | null;
      const pendingMonth = pendingMonthOnPopRef.current;
      pendingMonthOnPopRef.current = null;

      if (state && state.escalaNav) {
        historyDepthRef.current =
          typeof state.depth === 'number' ? state.depth : 0;
        currentOverlayRef.current = state.overlay ?? null;
        const nextTab = state.tab || rootTabRef.current;
        activeTabRef.current = nextTab;
        setActiveTab(nextTab);
        const monthToApply = pendingMonth || state.monthKey;
        if (monthToApply) {
          selectedMonthKeyRef.current = monthToApply;
          setSelectedMonthKey(monthToApply);
          if (pendingMonth && state.monthKey !== pendingMonth) {
            window.history.replaceState(
              { ...state, monthKey: pendingMonth },
              ''
            );
          }
        }
        setMobileMenuOpen(state.overlay === 'menu');
        setNewMonthModal(state.overlay === 'newMonth');
      } else {
        historyDepthRef.current = 0;
        currentOverlayRef.current = null;
        activeTabRef.current = rootTabRef.current;
        setActiveTab(rootTabRef.current);
        if (pendingMonth) {
          selectedMonthKeyRef.current = pendingMonth;
          setSelectedMonthKey(pendingMonth);
        }
        setMobileMenuOpen(false);
        setNewMonthModal(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateToTab = useCallback(
    (nextTab: SectionTab, nextMonthKey?: string) => {
      const targetMonth = nextMonthKey ?? selectedMonthKeyRef.current;

      if (nextMonthKey && nextMonthKey !== selectedMonthKeyRef.current) {
        selectedMonthKeyRef.current = nextMonthKey;
        setSelectedMonthKey(nextMonthKey);
      }

      // Returning to Home (root tab): rewind pushed history so Back on Home exits the app
      if (nextTab === rootTabRef.current) {
        if (historyDepthRef.current > 0) {
          const stepsBack = historyDepthRef.current;
          setMobileMenuOpen(false);
          setNewMonthModal(false);
          window.history.go(-stepsBack);
          return;
        }
        currentOverlayRef.current = null;
        activeTabRef.current = nextTab;
        setActiveTab(nextTab);
        setMobileMenuOpen(false);
        setNewMonthModal(false);
        return;
      }

      // If an overlay (mobile drawer or modal) is currently on top of history,
      // replace that overlay entry instead of stacking an extra step.
      if (currentOverlayRef.current !== null) {
        if (nextTab === activeTabRef.current) {
          if (historyDepthRef.current > 0) {
            window.history.back();
          } else {
            currentOverlayRef.current = null;
            setMobileMenuOpen(false);
            setNewMonthModal(false);
          }
          return;
        }
        const replacedState: WorkspaceHistoryState = {
          escalaNav: true,
          tab: nextTab,
          monthKey: targetMonth,
          overlay: null,
          depth: historyDepthRef.current,
        };
        window.history.replaceState(replacedState, '');
        currentOverlayRef.current = null;
        activeTabRef.current = nextTab;
        setActiveTab(nextTab);
        setMobileMenuOpen(false);
        setNewMonthModal(false);
        return;
      }

      if (nextTab === activeTabRef.current) {
        const syncedState: WorkspaceHistoryState = {
          escalaNav: true,
          tab: nextTab,
          monthKey: targetMonth,
          overlay: null,
          depth: historyDepthRef.current,
        };
        window.history.replaceState(syncedState, '');
        return;
      }

      const nextDepth = historyDepthRef.current + 1;
      const pushedState: WorkspaceHistoryState = {
        escalaNav: true,
        tab: nextTab,
        monthKey: targetMonth,
        overlay: null,
        depth: nextDepth,
      };
      window.history.pushState(pushedState, '');
      historyDepthRef.current = nextDepth;
      activeTabRef.current = nextTab;
      setActiveTab(nextTab);
    },
    []
  );

  const openOverlay = useCallback((overlay: Exclude<WorkspaceOverlay, null>) => {
    if (currentOverlayRef.current === overlay) return;

    if (currentOverlayRef.current !== null) {
      const replacedState: WorkspaceHistoryState = {
        escalaNav: true,
        tab: activeTabRef.current,
        monthKey: selectedMonthKeyRef.current,
        overlay,
        depth: historyDepthRef.current,
      };
      window.history.replaceState(replacedState, '');
    } else {
      const nextDepth = historyDepthRef.current + 1;
      const pushedState: WorkspaceHistoryState = {
        escalaNav: true,
        tab: activeTabRef.current,
        monthKey: selectedMonthKeyRef.current,
        overlay,
        depth: nextDepth,
      };
      window.history.pushState(pushedState, '');
      historyDepthRef.current = nextDepth;
    }

    currentOverlayRef.current = overlay;
    setMobileMenuOpen(overlay === 'menu');
    setNewMonthModal(overlay === 'newMonth');
  }, []);

  const closeOverlay = useCallback(() => {
    if (currentOverlayRef.current !== null && historyDepthRef.current > 0) {
      window.history.back();
      return;
    }
    currentOverlayRef.current = null;
    setMobileMenuOpen(false);
    setNewMonthModal(false);
  }, []);

  const selectMonthKey = useCallback((monthKey: string) => {
    selectedMonthKeyRef.current = monthKey;
    setSelectedMonthKey(monthKey);
    const currentState = window.history.state as Partial<WorkspaceHistoryState> | null;
    if (currentState?.escalaNav) {
      window.history.replaceState(
        {
          ...currentState,
          monthKey,
        },
        ''
      );
    }
  }, []);

  const loadWorkspaceData = useCallback(
    async (options?: { silent?: boolean; retryAttempt?: number }) => {
      const silent = Boolean(options?.silent);
      const retryAttempt = options?.retryAttempt ?? 0;
      let scheduledAutoRetry = false;
      isRefreshingRef.current = true;
      if (!silent) {
        setIsLoadingBoot(true);
        setBootError(null);
      }
      try {
        const resolved = await resolveUserRole(user.uid, user.email);
        setRoleInfo(resolved);

        if (!resolved.isAuthorized) {
          if (!silent) setIsLoadingBoot(false);
          return;
        }

      const [
        loadedSettings,
        loadedEfetivos,
        loadedRoster,
        loadedMonths,
        loadedUnavailabilities,
        loadedService24h,
        loadedPermutas,
        loadedRosterChanges,
        loadedRosterHistory,
      ] = await Promise.all([
        fetchGlobalSettings(),
        fetchEfetivos(),
        fetchRosterPublic(),
        fetchAllMonths(),
        fetchUnavailabilities(resolved.isAdmin, user.uid),
        fetchService24hConfig(),
        fetchPermutas().catch(() => [] as PermutaRecord[]),
        fetchRosterChanges().catch(() => [] as RosterChangeRecord[]),
        fetchRosterHistory().catch(() => [] as RosterHistoryEntry[]),
      ]);
      setEfetivos(loadedEfetivos);
      setService24hConfig(loadedService24h);
      setPermutas(loadedPermutas);
      setRosterChanges(loadedRosterChanges);
      setRosterHistory(loadedRosterHistory);

      if (loadedSettings) {
        setSettings(loadedSettings);
        setHasSettingsDoc(true);
      } else {
        setHasSettingsDoc(false);
      }

      const [privMap, teamRolesMap, adminsDocs] = await Promise.all([
        fetchRosterPrivateAll(),
        fetchTeamMembersRoles(),
        resolved.isSuperAdmin
          ? fetchAdminsCollection().catch(() => [] as AdminCollectionRecord[])
          : Promise.resolve([] as AdminCollectionRecord[]),
      ]);
      let builtRosterFull: RosterFull[] = loadedRoster.map((m) => {
        const email = privMap[m.id]?.email || '';
        const emailLower = email.trim().toLowerCase();
        const teamInfo = teamRolesMap[emailLower];
        const resolvedMemberAdmin =
          isBootstrapAdminEmail(emailLower) ||
          Boolean(teamInfo?.admin) ||
          Boolean(m.admin);
        const resolvedMemberRole: 'admin' | 'supervisor' =
          teamInfo?.role === 'admin' || m.role === 'admin'
            ? 'admin'
            : 'supervisor';
        return {
          ...m,
          nomeCompleto: privMap[m.id]?.nomeCompleto || '',
          saram: privMap[m.id]?.saram || '',
          contato: privMap[m.id]?.contato || '',
          email,
          role: resolvedMemberRole,
          sup: m.sup !== undefined ? Boolean(m.sup) : true,
          fixo: m.fixo !== undefined ? Boolean(m.fixo) : true,
          admin: resolvedMemberAdmin,
          efetivo: normalizeEfetivo(m.efetivo, DEFAULT_EFETIVO_TURNO1_ID),
        };
      });

      // Auto-sync scheduled temporal history entries whose effectiveDate <= today
      let effectiveRosterPublic = loadedRoster;
      if (resolved.isSuperAdmin && loadedRosterHistory.length > 0) {
        const todayIso = getTodayIsoDate();
        const membersToSync: RosterFull[] = [];
        builtRosterFull = builtRosterFull.map((m) => {
          const resolvedToday = resolveMemberAtDate(
            m,
            todayIso,
            loadedRosterHistory
          );
          const diff = diffRosterTrackedFields(m, resolvedToday);
          if (Object.keys(diff).length === 0) return m;
          const synced: RosterFull = {
            ...m,
            legenda: resolvedToday.legenda,
            grad: resolvedToday.grad,
            active: resolvedToday.active,
            excluso: resolvedToday.excluso,
            sup: resolvedToday.sup,
            fixo: resolvedToday.fixo,
            crtecCode: resolvedToday.crtecCode,
          };
          membersToSync.push(synced);
          return synced;
        });

        if (membersToSync.length > 0) {
          effectiveRosterPublic = builtRosterFull.map(
            ({ saram: _s, contato: _c, email: _e, ...pub }) => pub
          );
          await Promise.all(
            membersToSync.map((m) =>
              saveRosterMemberFull(m).catch((err) =>
                console.warn('Falha ao sincronizar histórico efetivado:', err)
              )
            )
          );
        }
      }

      setRosterPublic(effectiveRosterPublic);
      setRosterFull(builtRosterFull);

      let initialTabForBoot: SectionTab | null = null;
      if (!hasSetInitialTabRef.current) {
        hasSetInitialTabRef.current = true;
        const userEmailLower = (user.email || '').trim().toLowerCase();
        const matchedMember = builtRosterFull.find(
          (m) => m.email.trim().toLowerCase() === userEmailLower
        );
        const effLeg = (
          resolved.legenda ||
          matchedMember?.legenda ||
          ''
        )
          .trim()
          .toUpperCase();
        const pullsDuty = Boolean(
          effLeg && (matchedMember ? matchedMember.sup !== false : true)
        );
        const defaultRootTab: SectionTab =
          pullsDuty || resolved.isAdmin ? 'inicio' : 'escala_geral';
        rootTabRef.current = defaultRootTab;

        const rawRequestedTab = new URLSearchParams(window.location.search).get(
          'tab'
        );
        const requestedTab =
          rawRequestedTab === 'servico24h' ? 'dados' : rawRequestedTab;
        const allowedDeepLinks: SectionTab[] = [
          'inicio',
          'escala_geral',
          'escala',
          'indisponibilidades',
          'permutas',
          'crtec_agenda',
          'imprimir',
          'dados',
          'notificacoes',
          'sobre',
        ];
        if (
          requestedTab &&
          allowedDeepLinks.includes(requestedTab as SectionTab) &&
          (requestedTab !== 'inicio' || defaultRootTab === 'inicio')
        ) {
          if (!resolved.isAdmin && requestedTab === 'escala') {
            initialTabForBoot = 'escala_geral';
          } else if (!resolved.isAdmin && requestedTab === 'crtec_agenda') {
            initialTabForBoot = defaultRootTab;
          } else {
            initialTabForBoot = requestedTab as SectionTab;
          }
        } else {
          initialTabForBoot = defaultRootTab;
        }
        activeTabRef.current = initialTabForBoot;
        setActiveTab(initialTabForBoot);
      }

      const computeUnlinked = (
        rosterList: RosterFull[],
        teamMap: Record<string, TeamMemberRecord>,
        adminsList: AdminCollectionRecord[]
      ) => {
        const linkedEmails = new Set(
          rosterList
            .map((r) => r.email.trim().toLowerCase())
            .filter(Boolean)
        );
        const list: Array<{
          source: 'team_members' | 'admins';
          email: string;
          legenda: string;
          role: 'admin' | 'supervisor';
          admin: boolean;
          active: boolean;
        }> = [];
        for (const tm of Object.values(teamMap)) {
          if (!linkedEmails.has(tm.emailLower)) {
            linkedEmails.add(tm.emailLower);
            list.push({
              source: 'team_members',
              email: tm.emailLower,
              legenda: tm.legenda,
              role: tm.role,
              admin: tm.admin,
              active: tm.active,
            });
          }
        }
        for (const adm of adminsList) {
          const emailLower = adm.email.trim().toLowerCase();
          if (emailLower && !linkedEmails.has(emailLower)) {
            linkedEmails.add(emailLower);
            list.push({
              source: 'admins',
              email: emailLower,
              legenda: '',
              role: 'admin',
              admin: true,
              active: true,
            });
          }
        }
        return list;
      };
      setUnlinkedDbAccounts(
        computeUnlinked(builtRosterFull, teamRolesMap, adminsDocs)
      );

      const now = new Date();
      const currentMonthKey = formatMonthKey(
        now.getFullYear(),
        now.getMonth() + 1
      );
      const prevCalendarMonthKey = getAdjacentMonthKey(currentMonthKey, -1);
      const normalizedMonths = loadedMonths.map((m) => {
        if (m.monthKey < prevCalendarMonthKey && m.status !== 'archived') {
          return { ...m, status: 'archived' as const };
        }
        if (m.monthKey >= prevCalendarMonthKey && m.status === 'archived') {
          const restoredStatus: MonthlySchedule['status'] =
            m.publishedAt || m.hasOriginalSnapshot ? 'published' : 'draft';
          return { ...m, status: restoredStatus };
        }
        return m;
      });

      if (resolved.isAdmin) {
        const statusChanged = normalizedMonths.filter(
          (m, idx) => m.status !== loadedMonths[idx].status
        );
        if (statusChanged.length > 0) {
          await Promise.all(statusChanged.map((m) => saveMonthlySchedule(m)));
          const newlyArchived = statusChanged.filter(
            (m) => m.status === 'archived'
          );
          if (newlyArchived.length > 0) {
            const archiveEmail = (user.email || '').trim().toLowerCase();
            const archiveAuthor =
              archiveEmail.split('@')[0] || user.displayName || 'Sistema';
            await Promise.all(
              newlyArchived.map((m) =>
                recordAuditLog({
                  uid: user.uid,
                  userEmail: user.email || '',
                  userName: archiveAuthor,
                  category: 'escala',
                  message: `Arquivou automaticamente a escala de ${
                    MONTH_NAMES_PT[m.month - 1]
                  }/${m.year}.`,
                })
              )
            );
          }
        }
      }

      if (resolved.isSuperAdmin) {
        void pruneExpiredAuditLogs();
      }

      setMonths(normalizedMonths);
      setUnavailabilities(loadedUnavailabilities);

      const bootSelectableMonths = resolved.isAdmin
        ? normalizedMonths
        : normalizedMonths.filter(
            (m) => getScheduleDisplayStatus(m).status !== 'open'
          );

      let resolvedInitialMonth = selectedMonthKeyRef.current;
      if (bootSelectableMonths.length > 0) {
        if (
          selectedMonthKeyRef.current &&
          bootSelectableMonths.some(
            (m) => m.monthKey === selectedMonthKeyRef.current
          )
        ) {
          resolvedInitialMonth = selectedMonthKeyRef.current;
        } else if (
          bootSelectableMonths.some((m) => m.monthKey === currentMonthKey)
        ) {
          resolvedInitialMonth = currentMonthKey;
        } else {
          const pastOrCurrent = bootSelectableMonths.filter(
            (m) => m.monthKey <= currentMonthKey
          );
          resolvedInitialMonth =
            pastOrCurrent.length > 0
              ? pastOrCurrent[pastOrCurrent.length - 1].monthKey
              : bootSelectableMonths[bootSelectableMonths.length - 1].monthKey;
        }
        selectedMonthKeyRef.current = resolvedInitialMonth;
        setSelectedMonthKey(resolvedInitialMonth);
      }

      if (initialTabForBoot) {
        const cleanUrl = window.location.pathname + window.location.hash;
        const rootState: WorkspaceHistoryState = {
          escalaNav: true,
          tab: rootTabRef.current,
          monthKey: resolvedInitialMonth,
          overlay: null,
          depth: 0,
        };
        historyDepthRef.current = 0;
        currentOverlayRef.current = null;
        window.history.replaceState(rootState, '', cleanUrl);
        if (initialTabForBoot !== rootTabRef.current) {
          const deepLinkState: WorkspaceHistoryState = {
            escalaNav: true,
            tab: initialTabForBoot,
            monthKey: resolvedInitialMonth,
            overlay: null,
            depth: 1,
          };
          window.history.pushState(deepLinkState, '');
          historyDepthRef.current = 1;
        }
      }
      const loadedNow = new Date();
      lastLoadedAtRef.current = loadedNow;
      setLastLoadedAt(loadedNow);
      setAccessNow(loadedNow);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao carregar dados do Firestore.';
      const isOfflineErr =
        /client is offline|unavailable|network|failed to get document/i.test(
          msg
        );

      if (!silent && isOfflineErr && retryAttempt < 1) {
        scheduledAutoRetry = true;
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        await loadWorkspaceData({ silent: false, retryAttempt: retryAttempt + 1 });
        return;
      }

      if (silent) {
        console.warn('Falha na atualização automática em segundo plano:', err);
      } else {
        setBootError(msg);
      }
    } finally {
      if (!scheduledAutoRetry) {
        isRefreshingRef.current = false;
        if (!silent) {
          setIsLoadingBoot(false);
        }
      }
    }
  }, [user.uid, user.email, user.displayName]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!bootError) return;
    const handleOnline = () => {
      void loadWorkspaceData();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [bootError, loadWorkspaceData]);

  useEffect(() => {
    const AUTO_REFRESH_INTERVAL_MS = 60 * 60 * 1000;
    const AUTO_REFRESH_RETRY_COOLDOWN_MS = 5 * 60 * 1000;

    const syncDayAndAutoRefresh = () => {
      const now = new Date();
      setAccessNow((prev) =>
        prev.getFullYear() === now.getFullYear() &&
        prev.getMonth() === now.getMonth() &&
        prev.getDate() === now.getDate()
          ? prev
          : now
      );

      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      if (isRefreshingRef.current) return;

      const elapsedMs = now.getTime() - lastLoadedAtRef.current.getTime();
      if (elapsedMs < AUTO_REFRESH_INTERVAL_MS) return;

      if (now.getTime() - lastRefreshAttemptRef.current < AUTO_REFRESH_RETRY_COOLDOWN_MS) {
        return;
      }

      if (currentOverlayRef.current) return;
      if (
        activeTabRef.current === 'escala' &&
        effectiveViewIsAdminRef.current
      ) {
        return;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      const activeTag = activeEl?.tagName;
      if (
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        activeTag === 'SELECT' ||
        activeEl?.isContentEditable
      ) {
        return;
      }

      lastRefreshAttemptRef.current = now.getTime();
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistration()
          .then((reg) => reg?.update())
          .catch(() => {});
      }
      void loadWorkspaceData({ silent: true });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncDayAndAutoRefresh();
    };
    const timer = window.setInterval(syncDayAndAutoRefresh, 60000);
    window.addEventListener('focus', syncDayAndAutoRefresh);
    window.addEventListener('online', syncDayAndAutoRefresh);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncDayAndAutoRefresh);
      window.removeEventListener('online', syncDayAndAutoRefresh);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadWorkspaceData]);

  const accessTimestampLabel = useMemo(
    () => formatAccessTimestamp(lastLoadedAt, accessNow),
    [lastLoadedAt, accessNow]
  );

  const loadAuditLogs = useCallback(async () => {
    setLogsLoading(true);
    setLogsError(null);
    try {
      const { logs, prunedCount } = await fetchAuditLogs();
      setAuditLogs(logs);
      setPrunedLogsCount(prunedCount);
    } catch (err: unknown) {
      setLogsError(
        err instanceof Error ? err.message : 'Erro ao carregar logs.'
      );
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (
      (activeTab === 'logs' ||
        (activeTab === 'crtec_agenda' && auditLogs.length === 0)) &&
      roleInfo?.isSuperAdmin
    ) {
      void loadAuditLogs();
    }
  }, [activeTab, roleInfo?.isSuperAdmin, auditLogs.length, loadAuditLogs]);

  const refreshRosterQuietly = useCallback(async () => {
    const [
      resolved,
      loadedRoster,
      privMap,
      teamRolesMap,
      loadedChanges,
      loadedHistory,
    ] = await Promise.all([
      resolveUserRole(user.uid, user.email),
      fetchRosterPublic(),
      fetchRosterPrivateAll(),
      fetchTeamMembersRoles(),
      fetchRosterChanges().catch(() => [] as RosterChangeRecord[]),
      fetchRosterHistory().catch(() => [] as RosterHistoryEntry[]),
    ]);
    const adminsDocs = resolved.isSuperAdmin
      ? await fetchAdminsCollection().catch(() => [] as AdminCollectionRecord[])
      : ([] as AdminCollectionRecord[]);
    setRoleInfo(resolved);
    setRosterPublic(loadedRoster);
    setRosterChanges(loadedChanges);
    setRosterHistory(loadedHistory);
    const builtRosterFull: RosterFull[] = loadedRoster.map((m) => {
      const email = privMap[m.id]?.email || '';
      const emailLower = email.trim().toLowerCase();
      const teamInfo = teamRolesMap[emailLower];
      const resolvedMemberAdmin =
        isBootstrapAdminEmail(emailLower) ||
        Boolean(teamInfo?.admin) ||
        Boolean(m.admin);
      const resolvedMemberRole: 'admin' | 'supervisor' =
        teamInfo?.role === 'admin' || m.role === 'admin'
          ? 'admin'
          : 'supervisor';
      return {
        ...m,
        nomeCompleto: privMap[m.id]?.nomeCompleto || '',
        saram: privMap[m.id]?.saram || '',
        contato: privMap[m.id]?.contato || '',
        email,
        role: resolvedMemberRole,
        sup: m.sup !== undefined ? Boolean(m.sup) : true,
        fixo: m.fixo !== undefined ? Boolean(m.fixo) : true,
        admin: resolvedMemberAdmin,
        efetivo: normalizeEfetivo(m.efetivo, DEFAULT_EFETIVO_TURNO1_ID),
      };
    });
    setRosterFull(builtRosterFull);

    const linkedEmails = new Set(
      builtRosterFull.map((r) => r.email.trim().toLowerCase()).filter(Boolean)
    );
    const unlinked: Array<{
      source: 'team_members' | 'admins';
      email: string;
      legenda: string;
      role: 'admin' | 'supervisor';
      admin: boolean;
      active: boolean;
    }> = [];
    for (const tm of Object.values(teamRolesMap)) {
      if (!linkedEmails.has(tm.emailLower)) {
        linkedEmails.add(tm.emailLower);
        unlinked.push({
          source: 'team_members',
          email: tm.emailLower,
          legenda: tm.legenda,
          role: tm.role,
          admin: tm.admin,
          active: tm.active,
        });
      }
    }
    for (const adm of adminsDocs) {
      const emailLower = adm.email.trim().toLowerCase();
      if (emailLower && !linkedEmails.has(emailLower)) {
        linkedEmails.add(emailLower);
        unlinked.push({
          source: 'admins',
          email: emailLower,
          legenda: '',
          role: 'admin',
          admin: true,
          active: true,
        });
      }
    }
    setUnlinkedDbAccounts(unlinked);
  }, [user.uid, user.email]);

  const efetivoSlots = useMemo(() => resolveEfetivoSlots(efetivos), [efetivos]);

  const hydratedMonths = useMemo(
    () =>
      rosterHistory.length > 0
        ? months.map((m) =>
            hydrateScheduleWithHistory(m, rosterPublic, rosterHistory)
          )
        : months,
    [months, rosterPublic, rosterHistory]
  );

  const isAiStudioConsoleEnv =
    isConsoleEnv ?? isAiStudioConsoleEnvironment();

  const canSimulateUser = isAiStudioConsoleEnv && Boolean(roleInfo?.isSuperAdmin);

  const simulatedMember = useMemo(() => {
    if (!canSimulateUser || !simulatedMemberId) return null;
    return rosterFull.find((m) => m.id === simulatedMemberId) || null;
  }, [canSimulateUser, simulatedMemberId, rosterFull]);

  const simulatedLabel = useMemo(() => {
    if (!simulatedMember) return '';
    return (
      `${simulatedMember.grad} ${simulatedMember.nomeGuerra}`.trim() ||
      simulatedMember.legenda ||
      'Supervisor'
    );
  }, [simulatedMember]);

  const realUserEmailLower = (user.email || '').trim().toLowerCase();
  const realUserMemberMemo = useMemo(
    () =>
      rosterFull.find(
        (m) => m.email.trim().toLowerCase() === realUserEmailLower
      ) || null,
    [rosterFull, realUserEmailLower]
  );

  const isRealMasterAccount = isBootstrapAdminEmail(user.email);
  const effectiveViewerMember = simulatedMember || realUserMemberMemo;
  const effectiveViewerEfetivo = normalizeEfetivo(
    effectiveViewerMember?.efetivo
  );
  // Master (when not simulating) sees everything and can switch between Todos / IOP / COM.
  // Users with an assigned efetivo (IOP or COM) are strictly locked to their efetivo.
  const canSwitchEfetivoScope =
    (isRealMasterAccount && !simulatedMember) || !effectiveViewerEfetivo;

  const activeEfetivoScope: EfetivoScopeValue = canSwitchEfetivoScope
    ? selectedEfetivoScope
    : effectiveViewerEfetivo;

  const activeTurnoSlot: 0 | 1 | 2 = useMemo(() => {
    if (activeEfetivoScope === 'all' || !activeEfetivoScope) return 0;
    const slot = efetivoSlots.slotByEfetivoId.get(activeEfetivoScope);
    if (slot === 1 || slot === 2) return slot;
    return activeEfetivoScope === efetivoSlots.turno2EfetivoId ? 2 : 1;
  }, [activeEfetivoScope, efetivoSlots]);

  const dualTeamMode = activeEfetivoScope === 'all' || activeTurnoSlot === 0;
  const activeEfetivoSigla = useMemo(() => {
    if (dualTeamMode) return '';
    return formatEfetivoLabel(activeEfetivoScope, efetivos);
  }, [dualTeamMode, activeEfetivoScope, efetivos]);

  const scopeMemberSets = useMemo(
    () => buildScopeMemberSets(rosterPublic, activeEfetivoScope),
    [rosterPublic, activeEfetivoScope]
  );

  const scopedRosterPublic = useMemo(
    () => filterRosterByEfetivo(rosterPublic, activeEfetivoScope),
    [rosterPublic, activeEfetivoScope]
  );

  const scopedRosterFull = useMemo(
    () => filterRosterByEfetivo(rosterFull, activeEfetivoScope),
    [rosterFull, activeEfetivoScope]
  );

  const scopedRosterHistory = useMemo(
    () =>
      filterHistoryByEfetivo(
        rosterHistory,
        activeEfetivoScope,
        scopeMemberSets.memberIds
      ),
    [rosterHistory, activeEfetivoScope, scopeMemberSets.memberIds]
  );

  const scopedRosterChanges = useMemo(
    () =>
      filterRosterChangesByEfetivo(
        rosterChanges,
        activeEfetivoScope,
        scopeMemberSets.memberIds
      ),
    [rosterChanges, activeEfetivoScope, scopeMemberSets.memberIds]
  );

  const scopedUnavailabilities = useMemo(
    () =>
      filterUnavailabilitiesByEfetivo(
        unavailabilities,
        activeEfetivoScope,
        activeTurnoSlot,
        scopeMemberSets.memberIds,
        scopeMemberSets.legendas
      ),
    [
      unavailabilities,
      activeEfetivoScope,
      activeTurnoSlot,
      scopeMemberSets.memberIds,
      scopeMemberSets.legendas,
    ]
  );

  const scopedPermutas = useMemo(
    () =>
      filterPermutasByEfetivo(
        permutas,
        activeEfetivoScope,
        activeTurnoSlot,
        scopeMemberSets.memberIds,
        scopeMemberSets.legendas
      ),
    [
      permutas,
      activeEfetivoScope,
      activeTurnoSlot,
      scopeMemberSets.memberIds,
      scopeMemberSets.legendas,
    ]
  );

  const scopedHydratedMonths = useMemo(
    () =>
      hydratedMonths.map((m) =>
        projectScheduleForEfetivo(
          m,
          activeEfetivoScope,
          activeTurnoSlot,
          scopeMemberSets.memberIds,
          scopeMemberSets.legendas
        )
      ),
    [
      hydratedMonths,
      activeEfetivoScope,
      activeTurnoSlot,
      scopeMemberSets.memberIds,
      scopeMemberSets.legendas,
    ]
  );

  const currentSchedule = useMemo(
    () =>
      scopedHydratedMonths.find((m) => m.monthKey === selectedMonthKey) || null,
    [scopedHydratedMonths, selectedMonthKey]
  );

  const currentRawSchedule = useMemo(
    () => hydratedMonths.find((m) => m.monthKey === selectedMonthKey) || null,
    [hydratedMonths, selectedMonthKey]
  );

  const currentRawMonthRoster = useMemo(() => {
    if (!currentRawSchedule) return rosterPublic;
    return resolveRosterForMonthWithHistory(
      currentRawSchedule.monthKey,
      rosterPublic,
      rosterHistory,
      rosterChanges,
      currentRawSchedule
    ).roster;
  }, [currentRawSchedule, rosterPublic, rosterHistory, rosterChanges]);

  const prevMonthSchedule = useMemo(() => {
    if (!currentSchedule) return null;
    const prevKey = getAdjacentMonthKey(currentSchedule.monthKey, -1);
    return scopedHydratedMonths.find((m) => m.monthKey === prevKey) || null;
  }, [scopedHydratedMonths, currentSchedule]);

  const enrichRosterWithPrivate = useCallback(
    (monthRoster: RosterMember[]): RosterFull[] => {
      const byId = new Map(rosterFull.map((m) => [m.id, m]));
      const byLeg = new Map(
        rosterFull
          .filter((m) => !m.excluso && m.legenda.trim() !== '')
          .map((m) => [m.legenda.trim().toUpperCase(), m])
      );
      return monthRoster.map((m) => {
        const match =
          byId.get(m.id) || byLeg.get(m.legenda.trim().toUpperCase());
        return {
          ...m,
          nomeCompleto: match?.nomeCompleto || '',
          saram: match?.saram || '',
          contato: match?.contato || '',
          email: match?.email || '',
          role: m.role || match?.role || 'supervisor',
          sup: m.sup !== undefined ? Boolean(m.sup) : true,
          fixo: m.fixo !== undefined ? Boolean(m.fixo) : true,
          admin:
            m.admin !== undefined ? m.admin : Boolean(match?.admin),
          efetivo: normalizeEfetivo(
            m.efetivo !== undefined ? m.efetivo : match?.efetivo,
            DEFAULT_EFETIVO_TURNO1_ID
          ),
        };
      });
    },
    [rosterFull]
  );

  const currentMonthRoster = useMemo(() => {
    if (!currentSchedule) return scopedRosterPublic;
    return resolveRosterForMonthWithHistory(
      currentSchedule.monthKey,
      scopedRosterPublic,
      scopedRosterHistory,
      scopedRosterChanges,
      currentSchedule
    ).roster;
  }, [
    currentSchedule,
    scopedRosterPublic,
    scopedRosterHistory,
    scopedRosterChanges,
  ]);

  const currentMonthRosterFull = useMemo<RosterFull[]>(
    () => enrichRosterWithPrivate(currentMonthRoster),
    [currentMonthRoster, enrichRosterWithPrivate]
  );

  const currentRawMonthRosterFull = useMemo<RosterFull[]>(
    () => enrichRosterWithPrivate(currentRawMonthRoster),
    [currentRawMonthRoster, enrichRosterWithPrivate]
  );

  const dueRosterChanges = useMemo(() => {
    if (rosterHistory.length > 0) return [];
    const now = new Date();
    const todayKey = formatMonthKey(now.getFullYear(), now.getMonth() + 1);
    return scopedRosterChanges.filter(
      (c) => !c.applied && c.effectiveMonth <= todayKey
    );
  }, [scopedRosterChanges, rosterHistory.length]);

  const currentUserLabel = useMemo(() => {
    const emailLower = (user.email || '').trim().toLowerCase();
    const matched = rosterFull.find(
      (m) => m.email.trim().toLowerCase() === emailLower
    );
    if (matched) {
      const formatted = `${matched.grad} ${matched.nomeGuerra}`.trim();
      if (formatted) return formatted;
    }
    return emailLower.split('@')[0] || user.displayName || 'Usuário';
  }, [rosterFull, user.email, user.displayName]);

  const activeActorLabel = simulatedMember ? simulatedLabel : currentUserLabel;

  const effectiveViewIsAdmin = simulatedMember
    ? simulatedMember.role === 'admin' || Boolean(simulatedMember.admin)
    : Boolean(roleInfo?.isAdmin);
  effectiveViewIsAdminRef.current = effectiveViewIsAdmin;

  const visibleMonths = useMemo(
    () =>
      effectiveViewIsAdmin
        ? scopedHydratedMonths
        : scopedHydratedMonths.filter(
            (m) => getScheduleDisplayStatus(m).status !== 'open'
          ),
    [scopedHydratedMonths, effectiveViewIsAdmin]
  );

  // O seletor no topo oculta competências arquivadas (mantendo do mês anterior até a última)
  // e, para não-admins, oculta também escalas em status Aberta.
  const topSelectMonths = useMemo(
    () => visibleMonths.filter((m) => m.status !== 'archived'),
    [visibleMonths]
  );

  useEffect(() => {
    if (effectiveViewIsAdmin || visibleMonths.length === 0) return;
    const isSelectedVisible = visibleMonths.some(
      (m) => m.monthKey === selectedMonthKey
    );
    if (isSelectedVisible) return;
    const now = new Date();
    const currKey = formatMonthKey(now.getFullYear(), now.getMonth() + 1);
    const fallback =
      visibleMonths.find((m) => m.monthKey === currKey) ||
      [...visibleMonths].reverse().find((m) => m.monthKey <= currKey) ||
      visibleMonths[visibleMonths.length - 1];
    if (fallback) {
      selectedMonthKeyRef.current = fallback.monthKey;
      setSelectedMonthKey(fallback.monthKey);
    }
  }, [effectiveViewIsAdmin, visibleMonths, selectedMonthKey]);

  const handleNotificationNavigateTab = useCallback(
    (rawTab: string) => {
      const tab = rawTab === 'servico24h' ? 'dados' : rawTab;
      const validTabs: SectionTab[] = [
        'inicio',
        'escala_geral',
        'escala',
        'indisponibilidades',
        'permutas',
        'crtec_agenda',
        'imprimir',
        'dados',
        'notificacoes',
        'sobre',
      ];
      if (!validTabs.includes(tab as SectionTab)) return;
      if (!effectiveViewIsAdminRef.current) {
        if (tab === 'escala') {
          navigateToTab('escala_geral');
          return;
        }
        if (tab === 'crtec_agenda') {
          navigateToTab(rootTabRef.current);
          return;
        }
      }
      if (tab === 'inicio' && rootTabRef.current !== 'inicio') {
        navigateToTab('escala_geral');
        return;
      }
      navigateToTab(tab as SectionTab);
    },
    [navigateToTab]
  );

  const logChange = useCallback(
    async (category: AuditLogCategory, message: string) => {
      const simTag = simulatedMember
        ? ` [Simulação AI Studio como ${simulatedLabel}]`
        : '';
      await recordAuditLog({
        uid: user.uid,
        userEmail: user.email || '',
        userName: currentUserLabel,
        category,
        message: `${message}${simTag}`.slice(0, 595),
      });
    },
    [user.uid, user.email, currentUserLabel, simulatedMember, simulatedLabel]
  );

  useEffect(() => {
    if (activeTab !== 'notificacoes' || notificationPrefsLoaded || !user.uid) {
      return;
    }
    let cancelled = false;
    setNotificationPrefsLoading(true);
    void fetchNotificationPreferences(user.uid)
      .then((prefs) => {
        if (cancelled) return;
        setNotificationPrefs(prefs);
        setNotificationPrefsLoaded(true);
      })
      .finally(() => {
        if (!cancelled) setNotificationPrefsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, notificationPrefsLoaded, user.uid]);

  const handleUpdateNotificationPrefs = useCallback(
    async (next: NotificationPreferencesMap, logMessage: string) => {
      const prev = notificationPrefs;
      setNotificationPrefs(next);
      const resolvedLegenda = (
        roleInfo?.legenda ||
        realUserMemberMemo?.legenda ||
        ''
      )
        .trim()
        .toUpperCase();
      try {
        await saveNotificationPreferences({
          uid: user.uid,
          emailLower: user.email || '',
          memberId: realUserMemberMemo?.id,
          legenda: resolvedLegenda,
          preferences: next,
        });
        await logChange('notificacoes', logMessage);
      } catch (err) {
        setNotificationPrefs(prev);
        throw err;
      }
    },
    [
      notificationPrefs,
      user.uid,
      user.email,
      roleInfo?.legenda,
      realUserMemberMemo?.id,
      realUserMemberMemo?.legenda,
      logChange,
    ]
  );

  const formatBrDate = (iso: string) => {
    const p = iso.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
  };

  const getTeamAdminNotificationTargets = (
    efetivoId?: string,
    excludeMemberId?: string
  ): { targetMemberIds: string[]; targetLegendas: string[] } => {
    const normEf = normalizeEfetivo(efetivoId);
    const memberIds: string[] = [];
    const legendas: string[] = [];
    for (const m of rosterPublic) {
      if (!isRosterMemberActive(m)) continue;
      if (m.role !== 'admin' && !m.admin) continue;
      if (excludeMemberId && m.id === excludeMemberId) continue;
      if (normEf) {
        const mEf = normalizeEfetivo(m.efetivo);
        if (mEf && mEf !== normEf) continue;
      }
      memberIds.push(m.id);
      const leg = (m.legenda || '').trim().toUpperCase();
      if (leg) legendas.push(leg);
    }
    return {
      targetMemberIds: Array.from(new Set(memberIds)),
      targetLegendas: Array.from(new Set(legendas)),
    };
  };

  const resolvePermutaPartyTargets = (
    item: Pick<
      PermutaRecord,
      | 'efetivo'
      | 'requesterLegenda'
      | 'requesterMemberId'
      | 'targetLegenda'
      | 'targetMemberId'
      | 'solicitanteLegenda'
      | 'solicitanteEmail'
    >,
    excludeMemberId?: string,
    excludeLegenda?: string
  ): { targetMemberIds: string[]; targetLegendas: string[] } => {
    const normEf = normalizeEfetivo(item.efetivo);
    const memberIds = new Set<string>();
    const legendas = new Set<string>();
    const exclLeg = (excludeLegenda || '').trim().toUpperCase();

    const addParty = (
      rawLeg?: string,
      rawMemberId?: string,
      rawEmail?: string
    ) => {
      const leg = (rawLeg || '').trim().toUpperCase();
      let member = rawMemberId
        ? rosterPublic.find((m) => m.id === rawMemberId)
        : undefined;
      if (!member && rawEmail) {
        const emailLow = rawEmail.trim().toLowerCase();
        member = rosterFull.find(
          (m) => (m.email || '').trim().toLowerCase() === emailLow
        );
      }
      if (!member && leg) {
        member =
          (normEf
            ? rosterPublic.find(
                (m) =>
                  isRosterMemberActive(m) &&
                  normalizeEfetivo(m.efetivo) === normEf &&
                  m.legenda.trim().toUpperCase() === leg
              )
            : undefined) ||
          rosterPublic.find(
            (m) =>
              isRosterMemberActive(m) && m.legenda.trim().toUpperCase() === leg
          );
      }

      if (member) {
        if (excludeMemberId && member.id === excludeMemberId) return;
        memberIds.add(member.id);
        const mLeg = member.legenda.trim().toUpperCase();
        if (mLeg) legendas.add(mLeg);
      } else if (leg && leg !== exclLeg) {
        legendas.add(leg);
      }
    };

    addParty(item.requesterLegenda, item.requesterMemberId);
    addParty(item.targetLegenda, item.targetMemberId);
    if (item.solicitanteLegenda || item.solicitanteEmail) {
      addParty(item.solicitanteLegenda, undefined, item.solicitanteEmail);
    }

    return {
      targetMemberIds: Array.from(memberIds),
      targetLegendas: Array.from(legendas),
    };
  };

  const handleSeedInitial = async () => {
    setIsSeeding(true);
    setSeedError(null);
    try {
      await initializeCleanWorkspace();
      await logChange('sistema', 'Inicializou a base limpa do sistema Escala SATEC.');
      await loadWorkspaceData();
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Falha ao inicializar banco de dados.';
      setSeedError(msg);
    } finally {
      setIsSeeding(false);
    }
  };

  const handleSaveSchedule = async (
    updated: MonthlySchedule,
    auditInfo?: { category: AuditLogCategory; message: string },
    options?: { isRawUnscoped?: boolean }
  ) => {
    const prevMonth =
      hydratedMonths.find((m) => m.monthKey === updated.monthKey) || null;

    const mergedRaw =
      options?.isRawUnscoped || activeTurnoSlot === 0
        ? updated
        : mergeScopedScheduleIntoRaw({
            rawSchedule: prevMonth,
            editedScoped: updated,
            turnoSlot: activeTurnoSlot,
            scopedMemberIds: scopeMemberSets.memberIds,
            scopedLegendas: scopeMemberSets.legendas,
            scopedRoster: scopedRosterPublic,
          });

    const monthFallbackRoster = resolveRosterForMonthWithHistory(
      mergedRaw.monthKey,
      rosterPublic,
      rosterHistory,
      rosterChanges,
      mergedRaw
    ).roster;
    const normalizedToSave = attachMemberIdsToSchedule(
      mergedRaw,
      rosterPublic,
      rosterHistory,
      monthFallbackRoster,
      {
        turno1EfetivoId: efetivoSlots.turno1EfetivoId,
        turno2EfetivoId: efetivoSlots.turno2EfetivoId,
      }
    );
    await saveMonthlySchedule(normalizedToSave);
    const savedLocal: MonthlySchedule = {
      ...normalizedToSave,
      updatedAt: new Date(),
      updatedBy: user.email || normalizedToSave.updatedBy,
    };
    setMonths((prev) => {
      const exists = prev.some((m) => m.monthKey === savedLocal.monthKey);
      const next = exists
        ? prev.map((m) => (m.monthKey === savedLocal.monthKey ? savedLocal : m))
        : [...prev, savedLocal];
      return next.sort((a, b) => a.monthKey.localeCompare(b.monthKey));
    });
    setSelectedMonthKey(savedLocal.monthKey);

    const monthShortYy = `${(
      MONTH_ABBR_PT[savedLocal.month - 1] || ''
    ).replace('.', '')}/${String(savedLocal.year).slice(-2)}`;

    const prevDisplayStatus = prevMonth
      ? getScheduleDisplayStatus(prevMonth).status
      : 'open';
    const nextDisplayStatus = getScheduleDisplayStatus(savedLocal).status;

    // 1. Transição Aberta -> Rascunho (primeiro salvamento com supervisor escalado)
    if (prevDisplayStatus === 'open' && nextDisplayStatus === 'draft') {
      await enqueueNotification({
        id: `schedule_draft_${savedLocal.monthKey}`,
        type: 'schedule_draft',
        targetLegendas: ['*'],
        title: 'Nova escala à vista.',
        body: `A escala de ${monthShortYy} acabou de entrar no forno. Logo teremos novidades.`,
        url: '/?tab=escala_geral',
        tab: 'escala_geral',
        tag: `schedule-draft-${savedLocal.monthKey}`,
        createdByUid: user.uid,
      });
    }

    // 2. Transição para Publicada
    if (prevMonth?.status !== 'published' && savedLocal.status === 'published') {
      await enqueueNotification({
        id: `schedule_published_${savedLocal.monthKey}`,
        type: 'schedule_published',
        targetLegendas: ['*'],
        title: 'Escala publicada.',
        body: `A escala de ${monthShortYy} acabou de ser publicada.`,
        url: '/?tab=escala_geral',
        tab: 'escala_geral',
        tag: `schedule-published-${savedLocal.monthKey}`,
        createdByUid: user.uid,
      });
    }

    // 3. Alteração manual em escala já publicada (avisa somente os supervisores afetados, com precisão por memberId)
    if (
      prevMonth &&
      prevMonth.status === 'published' &&
      savedLocal.status === 'published'
    ) {
      type SlotHolder = { leg: string; memberId?: string };
      const prevT1Map = new Map<number, SlotHolder>();
      const prevT2Map = new Map<number, SlotHolder>();
      for (const row of prevMonth.days || []) {
        prevT1Map.set(row.day, {
          leg: (row.turno1 || '').trim().toUpperCase(),
          memberId: row.turno1MemberId,
        });
        prevT2Map.set(row.day, {
          leg: (row.turno2 || '').trim().toUpperCase(),
          memberId: row.turno2MemberId,
        });
      }
      const changesByKey = new Map<
        string,
        { memberId?: string; leg: string; added: string[]; removed: string[] }
      >();
      const resolveSlotMemberId = (
        leg: string,
        memberId: string | undefined,
        slot: 1 | 2
      ): string | undefined => {
        if (memberId) return memberId;
        if (!leg) return undefined;
        const slotEf =
          slot === 2
            ? efetivoSlots.turno2EfetivoId
            : efetivoSlots.turno1EfetivoId;
        return (
          rosterPublic.find(
            (m) =>
              isRosterMemberActive(m) &&
              normalizeEfetivo(m.efetivo) === slotEf &&
              m.legenda.trim().toUpperCase() === leg
          )?.id ||
          rosterPublic.find(
            (m) =>
              isRosterMemberActive(m) && m.legenda.trim().toUpperCase() === leg
          )?.id
        );
      };
      const ensureEntry = (
        leg: string,
        memberId: string | undefined,
        slot: 1 | 2
      ) => {
        const resolvedId = resolveSlotMemberId(leg, memberId, slot);
        const key = resolvedId || `${slot}|${leg}`;
        let entry = changesByKey.get(key);
        if (!entry) {
          entry = { memberId: resolvedId, leg, added: [], removed: [] };
          changesByKey.set(key, entry);
        }
        return entry;
      };

      const monthPad = String(savedLocal.month).padStart(2, '0');
      for (const row of savedLocal.days || []) {
        const ddMm = `${String(row.day).padStart(2, '0')}/${monthPad}`;
        const prev1 = prevT1Map.get(row.day) || { leg: '' };
        const nextLeg1 = (row.turno1 || '').trim().toUpperCase();
        if (prev1.leg !== nextLeg1 || prev1.memberId !== row.turno1MemberId) {
          if (prev1.leg) ensureEntry(prev1.leg, prev1.memberId, 1).removed.push(ddMm);
          if (nextLeg1) ensureEntry(nextLeg1, row.turno1MemberId, 1).added.push(ddMm);
        }
        const prev2 = prevT2Map.get(row.day) || { leg: '' };
        const nextLeg2 = (row.turno2 || '').trim().toUpperCase();
        if (prev2.leg !== nextLeg2 || prev2.memberId !== row.turno2MemberId) {
          if (prev2.leg) ensureEntry(prev2.leg, prev2.memberId, 2).removed.push(ddMm);
          if (nextLeg2) ensureEntry(nextLeg2, row.turno2MemberId, 2).added.push(ddMm);
        }
      }

      const editStamp = Date.now();
      for (const [key, entry] of changesByKey.entries()) {
        const parts: string[] = [];
        if (entry.added.length > 0) {
          parts.push(`entrou em ${entry.added.join(', ')}`);
        }
        if (entry.removed.length > 0) {
          parts.push(`saiu de ${entry.removed.join(', ')}`);
        }
        if (parts.length === 0) continue;

        const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, '_');
        await enqueueNotification({
          id: `schedule_edit_${savedLocal.monthKey}_${safeKey}_${editStamp}`,
          type: 'schedule_published_edit',
          targetLegendas: entry.leg ? [entry.leg] : [],
          targetMemberIds: entry.memberId ? [entry.memberId] : undefined,
          title: 'Alteração na escala publicada',
          body: `A escala de ${monthShortYy} foi alterada: você ${parts.join(
            ' e '
          )}.`,
          url: '/?tab=escala_geral',
          tab: 'escala_geral',
          tag: `schedule-edit-${savedLocal.monthKey}-${safeKey}`,
          createdByUid: user.uid,
        });
      }
    }

    await logChange(
      auditInfo?.category || 'escala',
      auditInfo?.message ||
        `Atualizou a escala de ${MONTH_NAMES_PT[savedLocal.month - 1]}/${savedLocal.year}${
          activeEfetivoSigla ? ` (${activeEfetivoSigla})` : ''
        }.`
    );
  };

  const handleCreateMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = formatMonthKey(newYear, newMonth);
    const existing = months.find((m) => m.monthKey === key);
    if (existing) {
      navigateToTab('escala', existing.monthKey);
      return;
    }

    const daysInMonth = getDaysInMonth(newYear, newMonth);
    const usesHistory = rosterHistory.length > 0;
    const resolvedMonth = resolveRosterForMonthWithHistory(
      key,
      rosterPublic,
      rosterHistory,
      rosterChanges
    );
    const effectiveRoster = resolvedMonth.roster;
    const defaultBaseShifts = Math.max(
      1,
      Math.round(service24hConfig.maxSvc || 7)
    );
    const defaultUnavailPerShift: 4 | 5 = 4;
    const defaultMinRest = Math.max(
      1,
      Math.round(service24hConfig.minRestShifts || 2)
    );

    const t1Roster = filterRosterByEfetivo(
      effectiveRoster,
      efetivoSlots.turno1EfetivoId
    );
    const t2Roster = filterRosterByEfetivo(
      effectiveRoster,
      efetivoSlots.turno2EfetivoId
    );
    const t1Sets = buildScopeMemberSets(
      effectiveRoster,
      efetivoSlots.turno1EfetivoId
    );
    const t2Sets = buildScopeMemberSets(
      effectiveRoster,
      efetivoSlots.turno2EfetivoId
    );

    const t1Quotas = computeFixedDistributionQuotas({
      year: newYear,
      month: newMonth,
      daysInMonth,
      roster: t1Roster,
      unavailabilities: filterUnavailabilitiesByEfetivo(
        unavailabilities,
        efetivoSlots.turno1EfetivoId,
        1,
        t1Sets.memberIds,
        t1Sets.legendas
      ),
      baseShifts: defaultBaseShifts,
      unavailPerShift: defaultUnavailPerShift,
      minRestShifts: defaultMinRest,
    });

    const t2Quotas =
      t2Roster.length > 0
        ? computeFixedDistributionQuotas({
            year: newYear,
            month: newMonth,
            daysInMonth,
            roster: t2Roster,
            unavailabilities: filterUnavailabilitiesByEfetivo(
              unavailabilities,
              efetivoSlots.turno2EfetivoId,
              2,
              t2Sets.memberIds,
              t2Sets.legendas
            ),
            baseShifts: defaultBaseShifts,
            unavailPerShift: defaultUnavailPerShift,
            minRestShifts: defaultMinRest,
          })
        : [];

    const initialQuotas = [...t1Quotas, ...t2Quotas];

    const created: MonthlySchedule = {
      monthKey: key,
      year: newYear,
      month: newMonth,
      daysInMonth,
      status: 'draft',
      days: buildEmptyMonthDays(daysInMonth),
      quotas: initialQuotas,
      ...(usesHistory
        ? {}
        : { rosterSnapshot: sanitizeRosterSnapshot(effectiveRoster) }),
      hasOriginalSnapshot: false,
      originalDays: [],
      notes: '',
      baseShifts: defaultBaseShifts,
      unavailPerShift: defaultUnavailPerShift,
      baseShiftsTurno2: defaultBaseShifts,
      unavailPerShiftTurno2: defaultUnavailPerShift,
      updatedBy: user.email || '',
    };

    const changesNote = usesHistory
      ? ' (efetivo resolvido via histórico temporal)'
      : resolvedMonth.appliedChanges.length > 0
      ? ` (efetivo congelado com ${resolvedMonth.appliedChanges.length} movimentação(ões) programada(s))`
      : ' (efetivo do mês congelado)';

    await handleSaveSchedule(
      created,
      {
        category: 'escala',
        message: `Criou a escala mensal de ${MONTH_NAMES_PT[newMonth - 1]}/${newYear}${changesNote}.`,
      },
      { isRawUnscoped: true }
    );
    navigateToTab('escala', created.monthKey);
  };

  const handleDeleteSchedule = async (
    target: MonthlySchedule,
    options: { clearCalendars: boolean; onProgress?: (msg: string) => void }
  ) => {
    const latest = months.length > 0 ? months[months.length - 1] : null;
    if (!latest || latest.monthKey !== target.monthKey) {
      throw new Error(
        'Somente a última competência criada pode ser excluída.'
      );
    }

    let calendarNote = '';
    if (options.clearCalendars) {
      let token = workspaceToken;
      if (!token) {
        options.onProgress?.('Solicitando autorização do Google Calendar...');
        token = await onRequestWorkspaceToken();
      }

      const runClear = (tok: string) =>
        clearMonthFromGoogleCalendar(
          settings,
          tok,
          target.year,
          target.month,
          options.onProgress
        );

      let result;
      try {
        result = await runClear(token);
      } catch (err: unknown) {
        if (err instanceof GoogleWorkspaceError && err.status === 401) {
          options.onProgress?.(
            'Sessão expirada. Renovando autorização do Google Calendar...'
          );
          const freshToken = await onRequestWorkspaceToken();
          result = await runClear(freshToken);
        } else {
          throw err;
        }
      }

      if (result.errors.length > 0) {
        throw new Error(
          `Erro ao limpar o Google Calendar (${result.errors
            .slice(0, 2)
            .join('; ')}). A escala não foi excluída; tente novamente ou desmarque a limpeza da agenda.`
        );
      }

      calendarNote = `; Google Calendar limpo (${result.deletedConvite} convite(s) e ${result.deletedEscala} evento(s) de escala removidos)`;
    }

    options.onProgress?.('Removendo escala do banco de dados...');
    await deleteMonthSchedule(target.monthKey);

    const remaining = months.filter((m) => m.monthKey !== target.monthKey);
    setMonths(remaining);
    const fallbackKey =
      remaining.length > 0 ? remaining[remaining.length - 1].monthKey : '';
    selectMonthKey(fallbackKey);

    const monthLabel = `${MONTH_NAMES_PT[target.month - 1]}/${target.year}`;
    const statusLabel = getScheduleDisplayStatus(target).label;
    await logChange(
      'escala',
      `Excluiu a escala mensal de ${monthLabel} (${statusLabel}${calendarNote}).`
    );
  };

  const handleCreateUnavailability = async (payload: {
    legenda: string;
    startDate: string;
    endDate: string;
    reason: UnavailabilityReason;
    situation: UnavailabilitySituation;
    details: string;
    createdByUid: string;
    createdByName: string;
  }) => {
    const upperLeg = payload.legenda.trim().toUpperCase();
    const preferredEfetivo =
      activeEfetivoScope !== 'all' ? activeEfetivoScope : undefined;
    const searchRoster =
      activeEfetivoScope !== 'all' ? scopedRosterPublic : rosterPublic;
    const resolvedIdAtDate =
      rosterHistory.length > 0
        ? findMemberIdByLegendaAtDate(
            upperLeg,
            payload.startDate,
            rosterPublic,
            rosterHistory,
            undefined,
            preferredEfetivo
          )
        : undefined;
    const matchedMember =
      (resolvedIdAtDate
        ? searchRoster.find((m) => m.id === resolvedIdAtDate) ||
          rosterPublic.find((m) => m.id === resolvedIdAtDate)
        : undefined) ||
      searchRoster.find(
        (m) =>
          isRosterMemberActive(m) &&
          m.legenda.trim().toUpperCase() === upperLeg
      ) ||
      searchRoster.find(
        (m) => !m.excluso && m.legenda.trim().toUpperCase() === upperLeg
      );
    const createdUnavailId = await createUnavailability({
      ...payload,
      memberId: matchedMember?.id,
      status: 'approved',
    });
    const periodText =
      payload.startDate === payload.endDate
        ? formatBrDate(payload.startDate)
        : `${formatBrDate(payload.startDate)} a ${formatBrDate(payload.endDate)}`;
    const situationText =
      payload.situation === 'confirmado' ? 'Confirmado' : 'Previsto';
    const situationSuffix =
      payload.situation === 'previsto' ? ' — prevista' : '';

    // Notificação de lançamento de indisponibilidade:
    // - Se lançada por admin/escalante -> avisa o militar afetado (se for outra pessoa)
    // - Se lançada por supervisor -> avisa os admins/escalantes do respectivo efetivo
    const isSelfUnavail =
      (matchedMember?.id &&
        effectiveViewerMember?.id &&
        matchedMember.id === effectiveViewerMember.id) ||
      (!matchedMember?.id &&
        upperLeg !== '' &&
        upperLeg === effectiveUserLegenda);
    if (viewIsAdmin) {
      if (!isSelfUnavail && (matchedMember?.id || upperLeg)) {
        const actorLabel = payload.createdByName || activeActorLabel || 'Escalante';
        await enqueueNotification({
          id: `unavail_new_${createdUnavailId}`,
          type: 'unavailability_created',
          targetLegendas: upperLeg ? [upperLeg] : [],
          targetMemberIds: matchedMember?.id ? [matchedMember.id] : undefined,
          title: 'Indisponibilidade registrada',
          body: `${actorLabel} registrou uma indisponibilidade para você (${payload.reason}, ${periodText}${situationSuffix}).`,
          url: '/?tab=indisponibilidades',
          tab: 'indisponibilidades',
          tag: `unavail-new-${createdUnavailId}`,
          createdByUid: user.uid,
        });
      }
    } else {
      const adminTargets = getTeamAdminNotificationTargets(
        matchedMember?.efetivo || effectiveViewerMember?.efetivo,
        effectiveViewerMember?.id
      );
      if (
        adminTargets.targetMemberIds.length > 0 ||
        adminTargets.targetLegendas.length > 0
      ) {
        const memberDisplay = matchedMember
          ? `${matchedMember.grad} ${matchedMember.nomeGuerra}`.trim()
          : payload.createdByName || upperLeg;
        await enqueueNotification({
          id: `unavail_new_${createdUnavailId}`,
          type: 'unavailability_created',
          targetLegendas: adminTargets.targetLegendas,
          targetMemberIds: adminTargets.targetMemberIds,
          title: 'Nova indisponibilidade lançada',
          body: `${memberDisplay} lançou indisponibilidade (${payload.reason}, ${periodText}${situationSuffix}).`,
          url: '/?tab=indisponibilidades',
          tab: 'indisponibilidades',
          tag: `unavail-new-${createdUnavailId}`,
          createdByUid: user.uid,
        });
      }
    }

    await logChange(
      'indisponibilidade',
      `Informou indisponibilidade de ${payload.legenda} (${periodText}) — ${
        payload.reason
      } [${situationText}]${payload.details ? `: ${payload.details}` : ''}.`
    );
    const refreshed = await fetchUnavailabilities(
      Boolean(roleInfo?.isAdmin),
      user.uid
    );
    setUnavailabilities(refreshed);
  };

  const handleConfirmUnavailability = async (item: UnavailabilityRecord) => {
    if (item.situation === 'confirmado') return;
    await confirmUnavailabilitySituation(item.id, currentUserLabel);
    const periodText =
      item.startDate === item.endDate
        ? formatBrDate(item.startDate)
        : `${formatBrDate(item.startDate)} a ${formatBrDate(item.endDate)}`;
    await logChange(
      'indisponibilidade',
      `Confirmou indisponibilidade de ${item.legenda} (${periodText} — ${item.reason}).`
    );
    const refreshed = await fetchUnavailabilities(
      Boolean(roleInfo?.isAdmin),
      user.uid
    );
    setUnavailabilities(refreshed);
  };

  const handleUpdateUnavailability = async (
    id: string,
    payload: {
      legenda: string;
      startDate: string;
      endDate: string;
      reason: UnavailabilityReason;
      situation: UnavailabilitySituation;
      details: string;
    }
  ) => {
    const prevItem = unavailabilities.find((u) => u.id === id);
    const enforcedSituation: UnavailabilitySituation =
      prevItem?.situation === 'confirmado' ? 'confirmado' : payload.situation;
    const upperLeg = payload.legenda.trim().toUpperCase();
    const searchRoster =
      activeEfetivoScope !== 'all' ? scopedRosterPublic : rosterPublic;
    const matchedMember =
      prevItem && prevItem.legenda.trim().toUpperCase() === upperLeg && prevItem.memberId
        ? undefined
        : searchRoster.find(
            (m) =>
              isRosterMemberActive(m) &&
              m.legenda.trim().toUpperCase() === upperLeg
          ) ||
          searchRoster.find(
            (m) => !m.excluso && m.legenda.trim().toUpperCase() === upperLeg
          );
    const resolvedMemberId =
      prevItem && prevItem.legenda.trim().toUpperCase() === upperLeg && prevItem.memberId
        ? prevItem.memberId
        : matchedMember?.id;
    await updateUnavailability(id, {
      ...payload,
      memberId: resolvedMemberId,
      situation: enforcedSituation,
      updatedByName: currentUserLabel,
    });
    const periodText =
      payload.startDate === payload.endDate
        ? formatBrDate(payload.startDate)
        : `${formatBrDate(payload.startDate)} a ${formatBrDate(payload.endDate)}`;
    const situationText =
      enforcedSituation === 'confirmado' ? 'Confirmado' : 'Previsto';
    const prevInfo = prevItem
      ? ` (antes: ${prevItem.legenda}, ${formatBrDate(prevItem.startDate)}${
          prevItem.endDate !== prevItem.startDate
            ? ` a ${formatBrDate(prevItem.endDate)}`
            : ''
        }, ${prevItem.reason}, ${
          prevItem.situation === 'confirmado' ? 'Confirmado' : 'Previsto'
        })`
      : '';
    const affectedMember = resolvedMemberId
      ? rosterPublic.find((m) => m.id === resolvedMemberId)
      : matchedMember;
    const isSelfEdit =
      (resolvedMemberId &&
        effectiveViewerMember?.id &&
        resolvedMemberId === effectiveViewerMember.id) ||
      (!resolvedMemberId &&
        upperLeg !== '' &&
        upperLeg === effectiveUserLegenda);
    const editNotifStamp = Date.now();
    if (viewIsAdmin) {
      if (!isSelfEdit && (resolvedMemberId || upperLeg)) {
        await enqueueNotification({
          id: `unavail_edit_${id}_${editNotifStamp}`,
          type: 'unavailability_updated',
          targetLegendas: upperLeg ? [upperLeg] : [],
          targetMemberIds: resolvedMemberId ? [resolvedMemberId] : undefined,
          title: 'Indisponibilidade atualizada',
          body: `${activeActorLabel} alterou sua indisponibilidade para ${payload.reason} (${periodText} — ${situationText}).`,
          url: '/?tab=indisponibilidades',
          tab: 'indisponibilidades',
          tag: `unavail-edit-${id}`,
          createdByUid: user.uid,
        });
      }
    } else {
      const adminTargets = getTeamAdminNotificationTargets(
        affectedMember?.efetivo || effectiveViewerMember?.efetivo,
        effectiveViewerMember?.id
      );
      if (
        adminTargets.targetMemberIds.length > 0 ||
        adminTargets.targetLegendas.length > 0
      ) {
        const memberDisplay = affectedMember
          ? `${affectedMember.grad} ${affectedMember.nomeGuerra}`.trim()
          : activeActorLabel || upperLeg;
        await enqueueNotification({
          id: `unavail_edit_${id}_${editNotifStamp}`,
          type: 'unavailability_updated',
          targetLegendas: adminTargets.targetLegendas,
          targetMemberIds: adminTargets.targetMemberIds,
          title: 'Indisponibilidade alterada',
          body: `${memberDisplay} atualizou sua indisponibilidade (${payload.reason}, ${periodText} — ${situationText}).`,
          url: '/?tab=indisponibilidades',
          tab: 'indisponibilidades',
          tag: `unavail-edit-${id}`,
          createdByUid: user.uid,
        });
      }
    }

    await logChange(
      'indisponibilidade',
      `Editou indisponibilidade de ${payload.legenda} (${periodText}) — ${
        payload.reason
      } [${situationText}]${
        payload.details ? `: ${payload.details}` : ''
      }${prevInfo}.`
    );
    const refreshed = await fetchUnavailabilities(
      Boolean(roleInfo?.isAdmin),
      user.uid
    );
    setUnavailabilities(refreshed);
  };

  const handleDeleteUnavailability = async (id: string) => {
    const target = unavailabilities.find((u) => u.id === id);
    await deleteUnavailability(id);
    if (target) {
      const periodText =
        target.startDate === target.endDate
          ? formatBrDate(target.startDate)
          : `${formatBrDate(target.startDate)} a ${formatBrDate(target.endDate)}`;
      const targetLeg = target.legenda.trim().toUpperCase();
      const targetMember = target.memberId
        ? rosterPublic.find((m) => m.id === target.memberId)
        : rosterPublic.find(
            (m) =>
              isRosterMemberActive(m) &&
              m.legenda.trim().toUpperCase() === targetLeg
          );
      const isSelfDelete =
        (targetMember?.id &&
          effectiveViewerMember?.id &&
          targetMember.id === effectiveViewerMember.id) ||
        (!targetMember?.id &&
          targetLeg !== '' &&
          targetLeg === effectiveUserLegenda);

      if (!isSelfDelete && (targetMember?.id || targetLeg)) {
        await enqueueNotification({
          id: `unavail_del_${id}_${Date.now()}`,
          type: 'unavailability_deleted',
          targetLegendas: targetLeg ? [targetLeg] : [],
          targetMemberIds: targetMember?.id ? [targetMember.id] : undefined,
          title: 'Indisponibilidade removida',
          body: `${activeActorLabel} excluiu sua indisponibilidade (${target.reason}, ${periodText}).`,
          url: '/?tab=indisponibilidades',
          tab: 'indisponibilidades',
          tag: `unavail-del-${id}`,
          createdByUid: user.uid,
        });
      }

      await logChange(
        'indisponibilidade',
        `Excluiu indisponibilidade de ${target.legenda} (${periodText} — ${target.reason}).`
      );
    } else {
      await logChange('indisponibilidade', `Excluiu indisponibilidade (${id}).`);
    }
    const refreshed = await fetchUnavailabilities(
      Boolean(roleInfo?.isAdmin),
      user.uid
    );
    setUnavailabilities(refreshed);
  };

  const syncPermutaDaysToCalendar = async (
    item: PermutaRecord,
    monthsSource: MonthlySchedule[],
    actionLabel = 'Permuta aceita'
  ): Promise<string> => {
    const affectedDates: Array<{ monthKey: string; day: number; isoDate: string }> = [
      { monthKey: item.fromMonthKey, day: item.fromDay, isoDate: item.fromDate },
    ];
    if (item.type === 'casada' && item.toMonthKey && item.toDay > 0 && item.toDate) {
      affectedDates.push({
        monthKey: item.toMonthKey,
        day: item.toDay,
        isoDate: item.toDate,
      });
    }

    const dayUpdates: Array<{
      isoDate: string;
      newEvent: ReturnType<typeof buildAgendaEvents>[number] | null;
    }> = [];

    const permutaEfetivoId =
      normalizeEfetivo(item.efetivo) ||
      (item.requesterMemberId
        ? normalizeEfetivo(
            rosterPublic.find((m) => m.id === item.requesterMemberId)?.efetivo
          )
        : '') ||
      (item.targetMemberId
        ? normalizeEfetivo(
            rosterPublic.find((m) => m.id === item.targetMemberId)?.efetivo
          )
        : '') ||
      (activeEfetivoScope !== 'all' ? activeEfetivoScope : '');
    const permutaSlot: 1 | 2 =
      permutaEfetivoId === efetivoSlots.turno2EfetivoId ||
      efetivoSlots.slotByEfetivoId.get(permutaEfetivoId) === 2
        ? 2
        : 1;
    const permutaTeamLabel =
      permutaSlot === 2 ? efetivoSlots.turno2Sigla : efetivoSlots.turno1Sigla;

    for (const target of affectedDates) {
      const monthObj = monthsSource.find((m) => m.monthKey === target.monthKey);
      if (!monthObj || monthObj.status !== 'published') continue;
      const monthResolvedRoster = enrichRosterWithPrivate(
        resolveRosterForMonthWithHistory(
          monthObj.monthKey,
          rosterPublic,
          rosterHistory,
          rosterChanges,
          monthObj
        ).roster
      );
      const monthEvents = buildAgendaEvents(
        monthObj,
        monthResolvedRoster,
        settings,
        {
          sourceMode: permutaSlot === 2 ? 'turno2' : 'turno1',
          turno1Label: efetivoSlots.turno1Sigla,
          turno2Label: efetivoSlots.turno2Sigla,
          turno1EfetivoId: efetivoSlots.turno1EfetivoId,
          turno2EfetivoId: efetivoSlots.turno2EfetivoId,
        }
      );
      const dayEvent =
        monthEvents.find((ev) => ev.day === target.day) || null;
      dayUpdates.push({ isoDate: target.isoDate, newEvent: dayEvent });
    }

    if (dayUpdates.length === 0) {
      await updatePermutaRecord(item.id, {
        calendarSyncStatus: 'not_needed',
        calendarSyncNote: '',
      });
      const refreshed = await fetchPermutas().catch(() => permutas);
      setPermutas(refreshed);
      return 'Nenhuma escala publicada afetada — atualização na agenda não necessária.';
    }

    const runSyncWithToken = async (token: string) =>
      syncSpecificDaysInGoogleCalendar(dayUpdates, settings, token, undefined, {
        slot: permutaSlot,
        teamLabel: permutaTeamLabel,
      });

    try {
      let token = workspaceToken;
      if (!token) {
        token = await onRequestWorkspaceToken();
      }
      let result = await runSyncWithToken(token);
      if (result.errors.length === 0) {
        await updatePermutaRecord(item.id, {
          calendarSyncStatus: 'synced',
          calendarSyncNote: '',
        });
        await logChange(
          'agenda',
          `Atualizou Google Calendar após permuta ${item.type} (${
            item.requesterLegenda
          } ${formatBrDate(item.fromDate)}${
            item.type === 'casada'
              ? ` ⇄ ${item.targetLegenda} ${formatBrDate(item.toDate)}`
              : ` → ${item.targetLegenda}`
          }).`
        );
        const refreshed = await fetchPermutas().catch(() => permutas);
        setPermutas(refreshed);
        return `${actionLabel}! Escala e Google Calendar atualizados com sucesso.`;
      }
      const errSummary = result.errors.slice(0, 2).join('; ').slice(0, 260);
      await updatePermutaRecord(item.id, {
        calendarSyncStatus: 'pending',
        calendarSyncNote: errSummary,
      });
      await logChange(
        'agenda',
        `Atualização do Google Calendar ficou pendente após permuta ${item.type} (${
          item.requesterLegenda
        } ${formatBrDate(item.fromDate)}${
          item.type === 'casada'
            ? ` ⇄ ${item.targetLegenda} ${formatBrDate(item.toDate)}`
            : ` → ${item.targetLegenda}`
        }): ${errSummary}.`
      );
      const refreshed = await fetchPermutas().catch(() => permutas);
      setPermutas(refreshed);
      return `Escala atualizada, mas a atualização no Google Calendar ficou pendente (${errSummary}).`;
    } catch (err: unknown) {
      if (err instanceof GoogleWorkspaceError && err.status === 401) {
        try {
          const freshToken = await onRequestWorkspaceToken();
          const retryResult = await runSyncWithToken(freshToken);
          if (retryResult.errors.length === 0) {
            await updatePermutaRecord(item.id, {
              calendarSyncStatus: 'synced',
              calendarSyncNote: '',
            });
            await logChange(
              'agenda',
              `Atualizou Google Calendar após permuta ${item.type} (${
                item.requesterLegenda
              } ${formatBrDate(item.fromDate)}${
                item.type === 'casada'
                  ? ` ⇄ ${item.targetLegenda} ${formatBrDate(item.toDate)}`
                  : ` → ${item.targetLegenda}`
              }).`
            );
            const refreshed = await fetchPermutas().catch(() => permutas);
            setPermutas(refreshed);
            return `${actionLabel}! Escala e Google Calendar atualizados com sucesso.`;
          }
        } catch {
          // Fall through to pending notice below
        }
      }
      const note =
        err instanceof Error
          ? err.message.slice(0, 200)
          : 'Sem autorização/permissão na agenda.';
      await updatePermutaRecord(item.id, {
        calendarSyncStatus: 'pending',
        calendarSyncNote: note,
      });
      await logChange(
        'agenda',
        `Falha ao atualizar Google Calendar após permuta ${item.type} (${
          item.requesterLegenda
        } ${formatBrDate(item.fromDate)}${
          item.type === 'casada'
            ? ` ⇄ ${item.targetLegenda} ${formatBrDate(item.toDate)}`
            : ` → ${item.targetLegenda}`
        }): ${note}.`
      );
      const refreshed = await fetchPermutas().catch(() => permutas);
      setPermutas(refreshed);
      return 'Escala atualizada! A atualização no Google Calendar ficou pendente — um administrador ou escalante pode clicar em "Atualizar Agenda".';
    }
  };

  const prepareSwapOnMonths = (params: {
    type: PermutaType;
    requesterLegenda: string;
    requesterMemberId?: string;
    requesterName: string;
    fromMonthKey: string;
    fromDay: number;
    fromDate: string;
    targetLegenda: string;
    targetMemberId?: string;
    targetName: string;
    toMonthKey: string;
    toDay: number;
    toDate: string;
    efetivo?: string;
  }) => {
    if (params.type === 'casada' && params.fromMonthKey !== params.toMonthKey) {
      throw new Error('A troca casada só pode ser feita dentro do mesmo mês.');
    }

    const fromMonth = hydratedMonths.find(
      (m) => m.monthKey === params.fromMonthKey
    );
    if (!fromMonth || fromMonth.status === 'archived') {
      throw new Error(
        'A escala do dia de saída não está disponível ou já foi arquivada.'
      );
    }

    const toMonth =
      params.type === 'casada'
        ? hydratedMonths.find((m) => m.monthKey === params.toMonthKey)
        : null;
    if (params.type === 'casada' && (!toMonth || toMonth.status === 'archived')) {
      throw new Error(
        'A escala do dia de troca não está disponível ou já foi arquivada.'
      );
    }

    const reqLeg = params.requesterLegenda.trim().toUpperCase();
    const tgtLeg = params.targetLegenda.trim().toUpperCase();

    const preferredEfetivoId = normalizeEfetivo(
      params.efetivo ||
        (activeEfetivoScope !== 'all' ? activeEfetivoScope : '')
    );
    const preferredSlot: 0 | 1 | 2 = preferredEfetivoId
      ? efetivoSlots.slotByEfetivoId.get(preferredEfetivoId) ||
        (preferredEfetivoId === efetivoSlots.turno2EfetivoId ? 2 : 1)
      : 0;

    const fromRowOriginal = fromMonth.days.find((d) => d.day === params.fromDay);
    if (!fromRowOriginal) {
      throw new Error('Dia de saída não encontrado na escala.');
    }
    const rawFromT1 =
      (params.requesterMemberId &&
        fromRowOriginal.turno1MemberId === params.requesterMemberId) ||
      fromRowOriginal.turno1.trim().toUpperCase() === reqLeg;
    const rawFromT2 =
      (params.requesterMemberId &&
        fromRowOriginal.turno2MemberId === params.requesterMemberId) ||
      fromRowOriginal.turno2.trim().toUpperCase() === reqLeg;
    const fromInT1 =
      preferredSlot === 2 ? false : preferredSlot === 1 ? rawFromT1 : rawFromT1;
    const fromInT2 =
      preferredSlot === 1
        ? false
        : preferredSlot === 2
        ? rawFromT2
        : !fromInT1 && rawFromT2;

    if (!fromInT1 && !fromInT2) {
      throw new Error(
        `${params.requesterName || reqLeg} não está mais escalado em ${formatBrDate(
          params.fromDate
        )}.`
      );
    }

    const resolvedSlot: 1 | 2 = fromInT2 ? 2 : 1;
    const slotEfetivoId =
      resolvedSlot === 2
        ? efetivoSlots.turno2EfetivoId
        : efetivoSlots.turno1EfetivoId;

    let toInT1 = false;
    let toInT2 = false;
    if (params.type === 'casada' && toMonth) {
      const toRowOriginal = toMonth.days.find((d) => d.day === params.toDay);
      if (!toRowOriginal) {
        throw new Error('Dia de destino não encontrado na escala.');
      }
      toInT1 =
        resolvedSlot === 1 &&
        ((params.targetMemberId &&
          toRowOriginal.turno1MemberId === params.targetMemberId) ||
          toRowOriginal.turno1.trim().toUpperCase() === tgtLeg);
      toInT2 =
        resolvedSlot === 2 &&
        ((params.targetMemberId &&
          toRowOriginal.turno2MemberId === params.targetMemberId) ||
          toRowOriginal.turno2.trim().toUpperCase() === tgtLeg);
      if (!toInT1 && !toInT2) {
        throw new Error(
          `${params.targetName || tgtLeg} não está mais escalado em ${formatBrDate(
            params.toDate
          )}.`
        );
      }
    }

    const resolvedTgtId =
      params.targetMemberId ||
      findMemberIdByLegendaAtDate(
        tgtLeg,
        params.fromDate,
        rosterPublic,
        rosterHistory,
        undefined,
        slotEfetivoId
      );
    const resolvedReqId =
      params.requesterMemberId ||
      (fromInT1 ? fromRowOriginal.turno1MemberId : fromRowOriginal.turno2MemberId) ||
      findMemberIdByLegendaAtDate(
        reqLeg,
        params.toDate || params.fromDate,
        rosterPublic,
        rosterHistory,
        undefined,
        slotEfetivoId
      );

    // Build updated month days cleanly in memory before writing to Firestore
    const updatedMonthsMap = new Map<string, MonthlySchedule>();

    const getEditableDays = (monthObj: MonthlySchedule) => {
      const existing = updatedMonthsMap.get(monthObj.monthKey);
      if (existing) return existing;
      const cloned: MonthlySchedule = {
        ...monthObj,
        days: monthObj.days.map((d) => ({ ...d })),
        updatedBy: user.email || currentUserLabel,
      };
      updatedMonthsMap.set(monthObj.monthKey, cloned);
      return cloned;
    };

    const editedFromMonth = getEditableDays(fromMonth);
    const editedFromRow = editedFromMonth.days.find(
      (d) => d.day === params.fromDay
    )!;
    if (fromInT1) {
      editedFromRow.turno1 = tgtLeg;
      if (resolvedTgtId) editedFromRow.turno1MemberId = resolvedTgtId;
      else delete editedFromRow.turno1MemberId;
    } else if (fromInT2) {
      editedFromRow.turno2 = tgtLeg;
      if (resolvedTgtId) editedFromRow.turno2MemberId = resolvedTgtId;
      else delete editedFromRow.turno2MemberId;
    }

    if (params.type === 'casada' && toMonth) {
      const editedToMonth = getEditableDays(toMonth);
      const editedToRow = editedToMonth.days.find((d) => d.day === params.toDay)!;
      if (toInT1) {
        editedToRow.turno1 = reqLeg;
        if (resolvedReqId) editedToRow.turno1MemberId = resolvedReqId;
        else delete editedToRow.turno1MemberId;
      } else if (toInT2) {
        editedToRow.turno2 = reqLeg;
        if (resolvedReqId) editedToRow.turno2MemberId = resolvedReqId;
        else delete editedToRow.turno2MemberId;
      }
    }

    const updatedList = Array.from(updatedMonthsMap.values());
    const nextMonths = months.map(
      (m) => updatedMonthsMap.get(m.monthKey) || m
    );
    // Só sincroniza Google Calendar se a escala afetada já estiver publicada
    const needsCalendarSync = updatedList.some((m) => m.status === 'published');

    return { updatedList, nextMonths, needsCalendarSync };
  };

  const commitSwapToMonths = async (prepared: {
    updatedList: MonthlySchedule[];
    nextMonths: MonthlySchedule[];
  }) => {
    await Promise.all(
      prepared.updatedList.map((m) =>
        applyPermutaToMonthDays(m.monthKey, m.days, user.email || currentUserLabel)
      )
    );
    setMonths(prepared.nextMonths);
  };

  const handleCreatePermuta = async (payload: {
    type: PermutaType;
    requesterLegenda: string;
    requesterMemberId?: string;
    fromMonthKey: string;
    fromDay: number;
    fromDate: string;
    targetLegenda: string;
    targetMemberId?: string;
    toMonthKey: string;
    toDay: number;
    toDate: string;
    reason: string;
    efetivo?: string;
  }): Promise<string | null> => {
    if (payload.type === 'casada' && payload.fromMonthKey !== payload.toMonthKey) {
      throw new Error('A troca casada só pode ser feita dentro do mesmo mês.');
    }

    const reqLeg = payload.requesterLegenda.trim().toUpperCase();
    const tgtLeg = payload.targetLegenda.trim().toUpperCase();
    const preferredEfetivo = normalizeEfetivo(
      payload.efetivo ||
        (activeEfetivoScope !== 'all' ? activeEfetivoScope : '')
    );
    const searchRosterFull = preferredEfetivo
      ? filterRosterByEfetivo(rosterFull, preferredEfetivo)
      : activeEfetivoScope !== 'all'
      ? scopedRosterFull
      : rosterFull;

    const reqMemberIdAtDate =
      payload.requesterMemberId ||
      (rosterHistory.length > 0
        ? findMemberIdByLegendaAtDate(
            reqLeg,
            payload.fromDate,
            rosterPublic,
            rosterHistory,
            undefined,
            preferredEfetivo || undefined
          )
        : undefined);
    const tgtMemberIdAtDate =
      payload.targetMemberId ||
      (rosterHistory.length > 0
        ? findMemberIdByLegendaAtDate(
            tgtLeg,
            payload.toDate || payload.fromDate,
            rosterPublic,
            rosterHistory,
            undefined,
            preferredEfetivo || undefined
          )
        : undefined);
    const reqMember =
      (reqMemberIdAtDate
        ? searchRosterFull.find((m) => m.id === reqMemberIdAtDate) ||
          rosterFull.find((m) => m.id === reqMemberIdAtDate)
        : undefined) ||
      searchRosterFull.find(
        (m) =>
          isRosterMemberActive(m) &&
          m.legenda.trim().toUpperCase() === reqLeg
      ) ||
      searchRosterFull.find((m) => m.legenda.trim().toUpperCase() === reqLeg);
    const tgtMember =
      (tgtMemberIdAtDate
        ? searchRosterFull.find((m) => m.id === tgtMemberIdAtDate) ||
          rosterFull.find((m) => m.id === tgtMemberIdAtDate)
        : undefined) ||
      searchRosterFull.find(
        (m) =>
          isRosterMemberActive(m) &&
          m.legenda.trim().toUpperCase() === tgtLeg
      ) ||
      searchRosterFull.find((m) => m.legenda.trim().toUpperCase() === tgtLeg);

    const resolvedPermutaEfetivo = normalizeEfetivo(
      preferredEfetivo || reqMember?.efetivo || tgtMember?.efetivo
    );
    const reqName = reqMember
      ? `${reqMember.grad} ${reqMember.nomeGuerra}`.trim()
      : reqLeg;
    const reqEmail = reqMember?.email || '';
    const tgtName = tgtMember
      ? `${tgtMember.grad} ${tgtMember.nomeGuerra}`.trim()
      : tgtLeg;
    const tgtEmail = tgtMember?.email || '';

    const solicitanteName = activeActorLabel;
    const solicitanteEmail = (
      simulatedMember?.email ||
      user.email ||
      ''
    )
      .trim()
      .toLowerCase();
    const solicitanteLegenda = effectiveUserLegenda.trim().toUpperCase();

    const summary =
      payload.type === 'casada'
        ? `permuta casada: ${reqName} (${reqLeg}, ${formatBrDate(
            payload.fromDate
          )}) ⇄ ${tgtName} (${tgtLeg}, ${formatBrDate(payload.toDate)})`
        : `permuta simples: ${reqName} (${reqLeg}, ${formatBrDate(
            payload.fromDate
          )}) → ${tgtName} (${tgtLeg})`;

    // Toda permuta é solicitada e vai para aprovação do respectivo admin e escalante
    const createdReqId = await createPermuta({
      type: payload.type,
      solicitanteUid: user.uid,
      solicitanteName,
      solicitanteEmail,
      solicitanteLegenda,
      requesterUid: user.uid,
      requesterEmail: reqEmail,
      requesterName: reqName,
      requesterLegenda: reqLeg,
      requesterMemberId: reqMember?.id,
      fromMonthKey: payload.fromMonthKey,
      fromDay: payload.fromDay,
      fromDate: payload.fromDate,
      targetLegenda: tgtLeg,
      targetMemberId: tgtMember?.id,
      targetName: tgtName,
      targetEmail: tgtEmail,
      toMonthKey: payload.toMonthKey,
      toDay: payload.toDay,
      toDate: payload.toDate,
      reason: payload.reason,
      status: 'pending',
      efetivo: resolvedPermutaEfetivo,
    });

    const swapDetail =
      payload.type === 'casada' && payload.toDate
        ? `troca casada: ${reqName} (${formatBrDate(
            payload.fromDate
          )}) ⇄ ${tgtName} (${formatBrDate(payload.toDate)})`
        : `troca simples: ${reqName} (${formatBrDate(
            payload.fromDate
          )}) → ${tgtName}`;

    // Notifica admin e escalante do respectivo efetivo (incluindo admins sem legenda, via targetMemberIds)
    const adminTargetsWithoutSelf = getTeamAdminNotificationTargets(
      resolvedPermutaEfetivo,
      effectiveViewerMember?.id
    );
    const adminTargetsAll =
      adminTargetsWithoutSelf.targetMemberIds.length > 0 ||
      adminTargetsWithoutSelf.targetLegendas.length > 0
        ? adminTargetsWithoutSelf
        : getTeamAdminNotificationTargets(resolvedPermutaEfetivo);

    if (
      adminTargetsAll.targetMemberIds.length > 0 ||
      adminTargetsAll.targetLegendas.length > 0
    ) {
      await enqueueNotification({
        id: `permuta_req_${createdReqId}`,
        type: 'permuta_request',
        targetLegendas: adminTargetsAll.targetLegendas,
        targetMemberIds: adminTargetsAll.targetMemberIds,
        title: 'Solicitação de permuta — Escala SATEC',
        body: `${solicitanteName} solicitou ${swapDetail}. Abra a Home para aprovar ou recusar.`,
        url: '/?tab=inicio',
        tab: 'inicio',
        tag: `permuta-req-${createdReqId}`,
        createdByUid: user.uid,
      });
    }

    await logChange(
      'permuta',
      `Solicitou ${summary} [Solicitante: ${solicitanteName}${
        solicitanteLegenda ? ` (${solicitanteLegenda})` : ''
      }]${payload.reason ? ` — ${payload.reason}` : ''}.`
    );

    const refreshed = await fetchPermutas();
    setPermutas(refreshed);
    return 'Solicitação de permuta enviada! Ela já aparece na Home do administrador e do escalante para aprovação.';
  };

  const handleAcceptPermuta = async (
    item: PermutaRecord
  ): Promise<string | null> => {
    if (!viewIsAdmin) {
      throw new Error(
        'Apenas administradores ou escalantes podem aprovar permutas.'
      );
    }
    if (item.status !== 'pending') {
      throw new Error('Esta permuta não está mais pendente.');
    }

    const reqLeg = item.requesterLegenda.trim().toUpperCase();
    const tgtLeg = item.targetLegenda.trim().toUpperCase();
    const solLeg = (item.solicitanteLegenda || '').trim().toUpperCase();
    const solName = item.solicitanteName || item.requesterName || reqLeg;

    const prepared = prepareSwapOnMonths({
      type: item.type,
      requesterLegenda: reqLeg,
      requesterMemberId: item.requesterMemberId,
      requesterName: item.requesterName,
      fromMonthKey: item.fromMonthKey,
      fromDay: item.fromDay,
      fromDate: item.fromDate,
      targetLegenda: tgtLeg,
      targetMemberId: item.targetMemberId,
      targetName: item.targetName,
      toMonthKey: item.toMonthKey,
      toDay: item.toDay,
      toDate: item.toDate,
      efetivo: item.efetivo,
    });
    const { nextMonths, needsCalendarSync } = prepared;

    const approverLeg = effectiveUserLegenda.trim().toUpperCase();
    const involvedLegendas = Array.from(
      new Set([reqLeg, tgtLeg, solLeg].filter(Boolean))
    );
    const initialAckLegs =
      approverLeg && involvedLegendas.includes(approverLeg)
        ? [approverLeg]
        : [];

    await updatePermutaRecord(item.id, {
      status: 'approved',
      respondedByUid: user.uid,
      respondedByName: activeActorLabel,
      respondedByRole: 'admin',
      calendarSyncStatus: needsCalendarSync ? 'pending' : 'not_needed',
      calendarSyncNote: '',
      acknowledgedByLegendas: initialAckLegs,
    });

    await commitSwapToMonths(prepared);

    const swapDesc =
      item.type === 'casada'
        ? `permuta casada (${item.requesterName || reqLeg} ${formatBrDate(
            item.fromDate
          )} ⇄ ${item.targetName || tgtLeg} ${formatBrDate(item.toDate)})`
        : `permuta simples (${item.requesterName || reqLeg} ${formatBrDate(
            item.fromDate
          )} → ${item.targetName || tgtLeg})`;

    const swapShortFrom = item.fromDate.split('-').slice(1).reverse().join('/');
    const swapShortTo = item.toDate
      ? item.toDate.split('-').slice(1).reverse().join('/')
      : '';
    const notifSummary =
      item.type === 'casada' && swapShortTo
        ? `${item.requesterName || reqLeg} (${swapShortFrom}) ⇄ ${
            item.targetName || tgtLeg
          } (${swapShortTo})`
        : `${item.requesterName || reqLeg} (${swapShortFrom}) → ${
            item.targetName || tgtLeg
          }`;

    const approveTargetsExclSelf = resolvePermutaPartyTargets(
      item,
      effectiveViewerMember?.id,
      approverLeg
    );
    const approveTargets =
      approveTargetsExclSelf.targetMemberIds.length > 0 ||
      approveTargetsExclSelf.targetLegendas.length > 0
        ? approveTargetsExclSelf
        : resolvePermutaPartyTargets(item);
    if (
      approveTargets.targetMemberIds.length > 0 ||
      approveTargets.targetLegendas.length > 0
    ) {
      await enqueueNotification({
        id: `permuta_res_${item.id}`,
        type: 'permuta_response',
        targetLegendas: approveTargets.targetLegendas,
        targetMemberIds: approveTargets.targetMemberIds,
        title: 'Permuta aprovada — Escala SATEC',
        body: `${activeActorLabel} aprovou a permuta (${notifSummary}). A escala foi atualizada.`,
        url: '/?tab=inicio',
        tab: 'inicio',
        tag: `permuta-res-${item.id}`,
        createdByUid: user.uid,
      });
    }

    await logChange(
      'permuta',
      `Aprovou ${swapDesc} [Solicitante: ${solName}] e aplicou a troca na escala.`
    );

    const refreshed = await fetchPermutas();
    setPermutas(refreshed);

    if (needsCalendarSync) {
      return await syncPermutaDaysToCalendar(
        item,
        nextMonths,
        'Permuta aprovada'
      );
    }

    return 'Permuta aprovada, escala atualizada e envolvidos notificados.';
  };

  const handleRejectPermuta = async (item: PermutaRecord) => {
    if (!viewIsAdmin) {
      throw new Error(
        'Apenas administradores ou escalantes podem recusar permutas.'
      );
    }
    if (item.status !== 'pending') {
      throw new Error('Esta permuta não está mais pendente.');
    }

    const reqLeg = item.requesterLegenda.trim().toUpperCase();
    const tgtLeg = item.targetLegenda.trim().toUpperCase();
    const solLeg = (item.solicitanteLegenda || '').trim().toUpperCase();
    const solName = item.solicitanteName || item.requesterName || reqLeg;

    const rejectorLeg = effectiveUserLegenda.trim().toUpperCase();
    const involvedLegendas = Array.from(
      new Set([reqLeg, tgtLeg, solLeg].filter(Boolean))
    );
    const initialAckLegs =
      rejectorLeg && involvedLegendas.includes(rejectorLeg)
        ? [rejectorLeg]
        : [];

    await updatePermutaRecord(item.id, {
      status: 'rejected',
      respondedByUid: user.uid,
      respondedByName: activeActorLabel,
      respondedByRole: 'admin',
      acknowledgedByLegendas: initialAckLegs,
    });

    const swapDesc =
      item.type === 'casada'
        ? `permuta casada (${item.requesterName || reqLeg} ${formatBrDate(
            item.fromDate
          )} ⇄ ${item.targetName || tgtLeg} ${formatBrDate(item.toDate)})`
        : `permuta simples (${item.requesterName || reqLeg} ${formatBrDate(
            item.fromDate
          )} → ${item.targetName || tgtLeg})`;

    const rejShortFrom = item.fromDate.split('-').slice(1).reverse().join('/');
    const rejShortTo = item.toDate
      ? item.toDate.split('-').slice(1).reverse().join('/')
      : '';
    const rejNotifSummary =
      item.type === 'casada' && rejShortTo
        ? `${item.requesterName || reqLeg} (${rejShortFrom}) ⇄ ${
            item.targetName || tgtLeg
          } (${rejShortTo})`
        : `${item.requesterName || reqLeg} (${rejShortFrom}) → ${
            item.targetName || tgtLeg
          }`;

    const rejectTargetsExclSelf = resolvePermutaPartyTargets(
      item,
      effectiveViewerMember?.id,
      rejectorLeg
    );
    const rejectTargets =
      rejectTargetsExclSelf.targetMemberIds.length > 0 ||
      rejectTargetsExclSelf.targetLegendas.length > 0
        ? rejectTargetsExclSelf
        : resolvePermutaPartyTargets(item);
    if (
      rejectTargets.targetMemberIds.length > 0 ||
      rejectTargets.targetLegendas.length > 0
    ) {
      await enqueueNotification({
        id: `permuta_res_${item.id}`,
        type: 'permuta_response',
        targetLegendas: rejectTargets.targetLegendas,
        targetMemberIds: rejectTargets.targetMemberIds,
        title: 'Permuta recusada — Escala SATEC',
        body: `${activeActorLabel} recusou a solicitação de permuta (${rejNotifSummary}).`,
        url: '/?tab=inicio',
        tab: 'inicio',
        tag: `permuta-res-${item.id}`,
        createdByUid: user.uid,
      });
    }

    await logChange(
      'permuta',
      `Recusou ${swapDesc} [Solicitante: ${solName}].`
    );

    const refreshed = await fetchPermutas();
    setPermutas(refreshed);
  };

  const handleAcknowledgePermuta = async (item: PermutaRecord) => {
    const ackLeg = effectiveUserLegenda.trim().toUpperCase();
    if (!ackLeg) {
      throw new Error('Sua conta não possui legenda vinculada para registrar ciência.');
    }
    await acknowledgePermuta(item.id, ackLeg, item.acknowledgedByLegendas);
    const swapDesc =
      item.type === 'casada'
        ? `permuta casada (${item.requesterLegenda} ${formatBrDate(
            item.fromDate
          )} ⇄ ${item.targetLegenda} ${formatBrDate(item.toDate)})`
        : `permuta simples (${item.requesterLegenda} ${formatBrDate(
            item.fromDate
          )} → ${item.targetLegenda})`;
    const statusText = item.status === 'rejected' ? 'recusada' : 'aprovada';
    await logChange(
      'permuta',
      `Registrou ciência da ${swapDesc} (${statusText}).`
    );
    const refreshed = await fetchPermutas();
    setPermutas(refreshed);
  };

  const handleCancelPermuta = async (item: PermutaRecord) => {
    const isSolicitante =
      (!simulatedMember &&
        (item.solicitanteUid === user.uid || item.requesterUid === user.uid)) ||
      (effectiveUserLegenda !== '' &&
        effectiveUserLegenda ===
          (item.solicitanteLegenda || item.requesterLegenda)
            .trim()
            .toUpperCase());
    const solName =
      item.solicitanteName || item.requesterName || item.requesterLegenda;

    await updatePermutaRecord(item.id, {
      status: 'cancelled',
      respondedByUid: user.uid,
      respondedByName: activeActorLabel,
      respondedByRole: isSolicitante ? '' : 'admin',
    });

    const swapDesc =
      item.type === 'casada'
        ? `permuta casada (${item.requesterLegenda} ${formatBrDate(
            item.fromDate
          )} ⇄ ${item.targetLegenda} ${formatBrDate(item.toDate)})`
        : `permuta simples (${item.requesterLegenda} ${formatBrDate(
            item.fromDate
          )} → ${item.targetLegenda})`;

    const cancelShortFrom = item.fromDate.split('-').slice(1).reverse().join('/');
    const cancelShortTo = item.toDate
      ? item.toDate.split('-').slice(1).reverse().join('/')
      : '';
    const cancelSummary =
      item.type === 'casada' && cancelShortTo
        ? `${item.requesterName || item.requesterLegenda} (${cancelShortFrom}) ⇄ ${
            item.targetName || item.targetLegenda
          } (${cancelShortTo})`
        : `${item.requesterName || item.requesterLegenda} (${cancelShortFrom}) → ${
            item.targetName || item.targetLegenda
          }`;

    const cancelTargets = isSolicitante
      ? getTeamAdminNotificationTargets(item.efetivo, effectiveViewerMember?.id)
      : resolvePermutaPartyTargets(
          item,
          effectiveViewerMember?.id,
          effectiveUserLegenda
        );
    if (
      cancelTargets.targetMemberIds.length > 0 ||
      cancelTargets.targetLegendas.length > 0
    ) {
      await enqueueNotification({
        id: `permuta_cancel_${item.id}`,
        type: isSolicitante ? 'permuta_request_cancelled' : 'permuta_cancelled',
        targetLegendas: cancelTargets.targetLegendas,
        targetMemberIds: cancelTargets.targetMemberIds,
        title: 'Solicitação de permuta cancelada',
        body: `${activeActorLabel} cancelou a solicitação de permuta (${cancelSummary}).`,
        url: '/?tab=permutas',
        tab: 'permutas',
        tag: `permuta-cancel-${item.id}`,
        createdByUid: user.uid,
      });
    }

    await logChange(
      'permuta',
      `Cancelou solicitação de ${swapDesc} [Solicitante: ${solName}].`
    );

    const refreshed = await fetchPermutas();
    setPermutas(refreshed);
  };

  const handleUndoPermuta = async (
    item: PermutaRecord
  ): Promise<string | null> => {
    if (!roleInfo?.isAdmin) {
      throw new Error('Apenas escalantes/administradores podem desfazer permutas.');
    }
    if (item.status !== 'approved') {
      throw new Error('Apenas permutas aceitas ou executadas podem ser desfeitas.');
    }

    const fromMonth = hydratedMonths.find(
      (m) => m.monthKey === item.fromMonthKey
    );
    if (!fromMonth || fromMonth.status === 'archived') {
      throw new Error(
        'Não é possível desfazer esta permuta porque a escala do mês não está disponível ou já foi arquivada.'
      );
    }

    const toMonth =
      item.type === 'casada'
        ? hydratedMonths.find((m) => m.monthKey === item.toMonthKey)
        : null;
    if (item.type === 'casada' && (!toMonth || toMonth.status === 'archived')) {
      throw new Error(
        'Não é possível desfazer esta permuta porque a escala do dia de troca não está disponível ou já foi arquivada.'
      );
    }

    const reqLeg = item.requesterLegenda.trim().toUpperCase();
    const tgtLeg = item.targetLegenda.trim().toUpperCase();

    const preferredUndoEfetivo = normalizeEfetivo(item.efetivo);
    const preferredUndoSlot: 0 | 1 | 2 = preferredUndoEfetivo
      ? efetivoSlots.slotByEfetivoId.get(preferredUndoEfetivo) ||
        (preferredUndoEfetivo === efetivoSlots.turno2EfetivoId ? 2 : 1)
      : 0;

    // Na escala atual (pós-permuta), tgtLeg está em fromDay; na casada, reqLeg está em toDay
    const fromRowOriginal = fromMonth.days.find((d) => d.day === item.fromDay);
    if (!fromRowOriginal) {
      throw new Error('Dia de saída não encontrado na escala.');
    }
    const rawTgtT1 =
      (item.targetMemberId &&
        fromRowOriginal.turno1MemberId === item.targetMemberId) ||
      fromRowOriginal.turno1.trim().toUpperCase() === tgtLeg;
    const rawTgtT2 =
      (item.targetMemberId &&
        fromRowOriginal.turno2MemberId === item.targetMemberId) ||
      fromRowOriginal.turno2.trim().toUpperCase() === tgtLeg;
    const tgtInFromT1 =
      preferredUndoSlot === 2 ? false : rawTgtT1;
    const tgtInFromT2 =
      preferredUndoSlot === 1
        ? false
        : preferredUndoSlot === 2
        ? rawTgtT2
        : !tgtInFromT1 && rawTgtT2;
    if (!tgtInFromT1 && !tgtInFromT2) {
      throw new Error(
        `Não foi possível desfazer automaticamente: ${
          item.targetName || tgtLeg
        } não está mais escalado em ${formatBrDate(item.fromDate)}.`
      );
    }

    const undoSlot: 1 | 2 = tgtInFromT2 ? 2 : 1;
    const undoEfetivoId =
      undoSlot === 2
        ? efetivoSlots.turno2EfetivoId
        : efetivoSlots.turno1EfetivoId;

    let reqInToT1 = false;
    let reqInToT2 = false;
    if (item.type === 'casada' && toMonth) {
      const toRowOriginal = toMonth.days.find((d) => d.day === item.toDay);
      if (!toRowOriginal) {
        throw new Error('Dia de destino não encontrado na escala.');
      }
      reqInToT1 =
        undoSlot === 1 &&
        ((item.requesterMemberId &&
          toRowOriginal.turno1MemberId === item.requesterMemberId) ||
          toRowOriginal.turno1.trim().toUpperCase() === reqLeg);
      reqInToT2 =
        undoSlot === 2 &&
        ((item.requesterMemberId &&
          toRowOriginal.turno2MemberId === item.requesterMemberId) ||
          toRowOriginal.turno2.trim().toUpperCase() === reqLeg);
      if (!reqInToT1 && !reqInToT2) {
        throw new Error(
          `Não foi possível desfazer automaticamente: ${
            item.requesterName || reqLeg
          } não está mais escalado em ${formatBrDate(item.toDate)}.`
        );
      }
    }

    const restoredReqId =
      item.requesterMemberId ||
      findMemberIdByLegendaAtDate(
        reqLeg,
        item.fromDate,
        rosterPublic,
        rosterHistory,
        undefined,
        undoEfetivoId
      );
    const restoredTgtId =
      item.targetMemberId ||
      (tgtInFromT1 ? fromRowOriginal.turno1MemberId : fromRowOriginal.turno2MemberId) ||
      findMemberIdByLegendaAtDate(
        tgtLeg,
        item.toDate || item.fromDate,
        rosterPublic,
        rosterHistory,
        undefined,
        undoEfetivoId
      );

    const updatedMonthsMap = new Map<string, MonthlySchedule>();
    const getEditableDays = (monthObj: MonthlySchedule) => {
      const existing = updatedMonthsMap.get(monthObj.monthKey);
      if (existing) return existing;
      const cloned: MonthlySchedule = {
        ...monthObj,
        days: monthObj.days.map((d) => ({ ...d })),
        updatedBy: user.email || currentUserLabel,
      };
      updatedMonthsMap.set(monthObj.monthKey, cloned);
      return cloned;
    };

    const editedFromMonth = getEditableDays(fromMonth);
    const editedFromRow = editedFromMonth.days.find(
      (d) => d.day === item.fromDay
    )!;
    if (tgtInFromT1) {
      editedFromRow.turno1 = reqLeg;
      if (restoredReqId) editedFromRow.turno1MemberId = restoredReqId;
      else delete editedFromRow.turno1MemberId;
    } else if (tgtInFromT2) {
      editedFromRow.turno2 = reqLeg;
      if (restoredReqId) editedFromRow.turno2MemberId = restoredReqId;
      else delete editedFromRow.turno2MemberId;
    }

    if (item.type === 'casada' && toMonth) {
      const editedToMonth = getEditableDays(toMonth);
      const editedToRow = editedToMonth.days.find((d) => d.day === item.toDay)!;
      if (reqInToT1) {
        editedToRow.turno1 = tgtLeg;
        if (restoredTgtId) editedToRow.turno1MemberId = restoredTgtId;
        else delete editedToRow.turno1MemberId;
      } else if (reqInToT2) {
        editedToRow.turno2 = tgtLeg;
        if (restoredTgtId) editedToRow.turno2MemberId = restoredTgtId;
        else delete editedToRow.turno2MemberId;
      }
    }

    const updatedList = Array.from(updatedMonthsMap.values());
    const nextMonths = months.map(
      (m) => updatedMonthsMap.get(m.monthKey) || m
    );
    const needsCalendarSync = updatedList.some((m) => m.status === 'published');

    // 1. Exclui o registro da coleção de permutas primeiro
    await deletePermutaRecord(item.id);

    // 2. Reverte a tabela da escala
    await commitSwapToMonths({ updatedList, nextMonths });

    const swapDesc =
      item.type === 'casada'
        ? `permuta casada (${item.requesterName || reqLeg} [${reqLeg}] ${formatBrDate(
            item.fromDate
          )} ⇄ ${item.targetName || tgtLeg} [${tgtLeg}] ${formatBrDate(
            item.toDate
          )})`
        : `permuta simples (${item.requesterName || reqLeg} [${reqLeg}] ${formatBrDate(
            item.fromDate
          )} → ${item.targetName || tgtLeg} [${tgtLeg}])`;

    const undoShortFrom = item.fromDate.split('-').slice(1).reverse().join('/');
    const undoShortTo = item.toDate
      ? item.toDate.split('-').slice(1).reverse().join('/')
      : '';
    const undoNotifSummary =
      item.type === 'casada' && undoShortTo
        ? `${item.requesterName || reqLeg} (${undoShortFrom}) ⇄ ${
            item.targetName || tgtLeg
          } (${undoShortTo})`
        : `${item.requesterName || reqLeg} (${undoShortFrom}) → ${
            item.targetName || tgtLeg
          }`;
    const undoTargetsExclSelf = resolvePermutaPartyTargets(
      item,
      effectiveViewerMember?.id,
      effectiveUserLegenda
    );
    const undoTargets =
      undoTargetsExclSelf.targetMemberIds.length > 0 ||
      undoTargetsExclSelf.targetLegendas.length > 0
        ? undoTargetsExclSelf
        : resolvePermutaPartyTargets(item);
    if (
      undoTargets.targetMemberIds.length > 0 ||
      undoTargets.targetLegendas.length > 0
    ) {
      await enqueueNotification({
        id: `permuta_undo_${item.id}_${Date.now()}`,
        type: 'permuta_undone',
        targetLegendas: undoTargets.targetLegendas,
        targetMemberIds: undoTargets.targetMemberIds,
        title: 'Permuta desfeita — Escala SATEC',
        body: `${activeActorLabel} desfez a permuta (${undoNotifSummary}) e restaurou a escala original.`,
        url: '/?tab=escala_geral',
        tab: 'escala_geral',
        tag: `permuta-undo-${item.id}`,
        createdByUid: user.uid,
      });
    }

    // 3. Registra tudo no log de auditoria
    await logChange(
      'permuta',
      `Desfez ${swapDesc} [como Escalante/Admin], restaurou a escala original e excluiu o registro de permutas${
        item.reason ? ` (motivo original: ${item.reason})` : ''
      }.`
    );

    const refreshed = await fetchPermutas();
    setPermutas(refreshed);

    // 4. Só atualiza o Google Calendar se a escala do mês já estiver publicada
    if (needsCalendarSync) {
      const affectedDates: Array<{
        monthKey: string;
        day: number;
        isoDate: string;
      }> = [
        {
          monthKey: item.fromMonthKey,
          day: item.fromDay,
          isoDate: item.fromDate,
        },
      ];
      if (item.type === 'casada' && item.toMonthKey && item.toDay > 0 && item.toDate) {
        affectedDates.push({
          monthKey: item.toMonthKey,
          day: item.toDay,
          isoDate: item.toDate,
        });
      }

      const dayUpdates: Array<{
        isoDate: string;
        newEvent: ReturnType<typeof buildAgendaEvents>[number] | null;
      }> = [];

      const undoEfetivoId =
        normalizeEfetivo(item.efetivo) ||
        (item.requesterMemberId
          ? normalizeEfetivo(
              rosterPublic.find((m) => m.id === item.requesterMemberId)?.efetivo
            )
          : '') ||
        (item.targetMemberId
          ? normalizeEfetivo(
              rosterPublic.find((m) => m.id === item.targetMemberId)?.efetivo
            )
          : '') ||
        (activeEfetivoScope !== 'all' ? activeEfetivoScope : '');
      const undoSlot: 1 | 2 =
        undoEfetivoId === efetivoSlots.turno2EfetivoId ||
        efetivoSlots.slotByEfetivoId.get(undoEfetivoId) === 2
          ? 2
          : 1;
      const undoTeamLabel =
        undoSlot === 2 ? efetivoSlots.turno2Sigla : efetivoSlots.turno1Sigla;

      for (const target of affectedDates) {
        const monthObj = nextMonths.find((m) => m.monthKey === target.monthKey);
        if (!monthObj || monthObj.status !== 'published') continue;
        const monthResolvedRoster = enrichRosterWithPrivate(
          resolveRosterForMonthWithHistory(
            monthObj.monthKey,
            rosterPublic,
            rosterHistory,
            rosterChanges,
            monthObj
          ).roster
        );
        const monthEvents = buildAgendaEvents(
          monthObj,
          monthResolvedRoster,
          settings,
          {
            sourceMode: undoSlot === 2 ? 'turno2' : 'turno1',
            turno1Label: efetivoSlots.turno1Sigla,
            turno2Label: efetivoSlots.turno2Sigla,
            turno1EfetivoId: efetivoSlots.turno1EfetivoId,
            turno2EfetivoId: efetivoSlots.turno2EfetivoId,
          }
        );
        const dayEvent =
          monthEvents.find((ev) => ev.day === target.day) || null;
        dayUpdates.push({ isoDate: target.isoDate, newEvent: dayEvent });
      }

      if (dayUpdates.length > 0) {
        try {
          let token = workspaceToken;
          if (!token) {
            token = await onRequestWorkspaceToken();
          }
          let result = await syncSpecificDaysInGoogleCalendar(
            dayUpdates,
            settings,
            token,
            undefined,
            { slot: undoSlot, teamLabel: undoTeamLabel }
          );
          if (result.errors.length === 0) {
            await logChange(
              'agenda',
              `Restaurou Google Calendar após desfazer ${swapDesc}.`
            );
            return 'Permuta desfeita, registro excluído e escala/Google Calendar restaurados.';
          }
          return `Permuta desfeita e escala restaurada, mas houve pendência ao atualizar o Google Calendar (${result.errors
            .slice(0, 2)
            .join('; ')
            .slice(0, 200)}).`;
        } catch (err: unknown) {
          if (err instanceof GoogleWorkspaceError && err.status === 401) {
            try {
              const freshToken = await onRequestWorkspaceToken();
              const retryResult = await syncSpecificDaysInGoogleCalendar(
                dayUpdates,
                settings,
                freshToken,
                undefined,
                { slot: undoSlot, teamLabel: undoTeamLabel }
              );
              if (retryResult.errors.length === 0) {
                await logChange(
                  'agenda',
                  `Restaurou Google Calendar após desfazer ${swapDesc}.`
                );
                return 'Permuta desfeita, registro excluído e escala/Google Calendar restaurados.';
              }
            } catch {
              // Fall through to warning notice below
            }
          }
          return 'Permuta desfeita e escala restaurada, mas a atualização no Google Calendar ficou pendente.';
        }
      }
    }

    return 'Permuta desfeita, registro excluído e escala restaurada com sucesso.';
  };

  const handleSyncPermutaCalendar = async (
    item: PermutaRecord
  ): Promise<string | null> => {
    return await syncPermutaDaysToCalendar(item, hydratedMonths);
  };

  const syncMemberFromHistoryToday = async (
    memberId: string,
    latestHistory: RosterHistoryEntry[]
  ) => {
    const member = rosterFull.find((m) => m.id === memberId);
    if (!member) return;
    const resolvedToday = resolveMemberAtDate(
      member,
      getTodayIsoDate(),
      latestHistory
    );
    const diff = diffRosterTrackedFields(member, resolvedToday);
    if (Object.keys(diff).length === 0) return;
    await saveRosterMemberFull({
      ...member,
      legenda: resolvedToday.legenda,
      grad: resolvedToday.grad,
      active: resolvedToday.active,
      excluso: resolvedToday.excluso,
      sup: resolvedToday.sup,
      fixo: resolvedToday.fixo,
      crtecCode: resolvedToday.crtecCode,
    });
  };

  const handleCreateHistoryEntry = async (payload: {
    memberId: string;
    effectiveDate: string;
    changes: RosterChangePatch;
    note: string;
  }) => {
    await createRosterHistoryEntry({
      memberId: payload.memberId,
      effectiveDate: payload.effectiveDate,
      changes: payload.changes,
      note: payload.note,
      createdByUid: user.uid,
      createdByName: currentUserLabel,
    });
    const latestHistory = await fetchRosterHistory().catch(() => rosterHistory);
    if (payload.effectiveDate <= getTodayIsoDate()) {
      await syncMemberFromHistoryToday(payload.memberId, latestHistory);
    }
    const member = rosterFull.find((m) => m.id === payload.memberId);
    const memberLabel = member
      ? `${member.grad} ${member.nomeGuerra}`.trim()
      : payload.memberId;
    await logChange(
      'usuario',
      `Registrou alteração temporal para ${memberLabel} a partir de ${formatBrDate(
        payload.effectiveDate
      )}: ${formatRosterChangeSummary(payload.changes)}${
        payload.note ? ` (${payload.note})` : ''
      }.`
    );
    await refreshRosterQuietly();
  };

  const handleDeleteHistoryEntry = async (entry: RosterHistoryEntry) => {
    await deleteRosterHistoryEntry(entry.id);
    const latestHistory = await fetchRosterHistory().catch(() =>
      rosterHistory.filter((h) => h.id !== entry.id)
    );
    if (entry.effectiveDate <= getTodayIsoDate()) {
      await syncMemberFromHistoryToday(entry.memberId, latestHistory);
    }
    const member = rosterFull.find((m) => m.id === entry.memberId);
    const memberLabel = member
      ? `${member.grad} ${member.nomeGuerra}`.trim()
      : entry.memberId;
    await logChange(
      'usuario',
      `Removeu registro do histórico temporal de ${memberLabel} (${formatBrDate(
        entry.effectiveDate
      )}: ${formatRosterChangeSummary(entry.changes)}).`
    );
    await refreshRosterQuietly();
  };

  if (isLoadingBoot) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
          <span>Carregando escalas e permissões...</span>
        </div>
      </div>
    );
  }

  if (bootError) {
    let readableError = bootError;
    try {
      const parsed = JSON.parse(bootError);
      if (parsed?.error) {
        readableError = `${parsed.error} (${parsed.path || 'Firestore'})`;
      }
    } catch {
      // keep raw message
    }
    const isOfflineBootError = /client is offline|unavailable/i.test(
      readableError
    );
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-red-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-red-700 font-semibold text-base">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <span>
              {isOfflineBootError
                ? 'Sem conexão com o servidor'
                : 'Erro ao acessar banco de dados'}
            </span>
          </div>
          <p className="text-sm text-slate-600 break-words">
            {isOfflineBootError
              ? 'Não foi possível conectar ao Firebase Firestore dentro do tempo limite. Verifique sua conexão de internet ou proxy da rede e clique em tentar novamente.'
              : readableError}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void loadWorkspaceData()}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Unauthorized Gmail screen
  if (!roleInfo?.isAuthorized) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-amber-700 font-semibold text-base">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <span>Acesso não cadastrado na equipe</span>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            A conta <strong className="font-mono">{user.email}</strong> ainda
            não está vinculada ao efetivo de Supervisores TIOP. Solicite ao
            escalante para cadastrar este endereço Gmail na aba{' '}
            <strong>Configurações</strong>.
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Trocar conta Google</span>
          </button>
        </div>
      </div>
    );
  }

  // First-time empty database bootstrap for Admin
  if (roleInfo.isAdmin && !hasSettingsDoc && rosterPublic.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-xl border border-slate-200 bg-white p-8 space-y-5">
          <div className="w-11 h-11 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700">
            <DatabaseZap className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Inicializar Escala SATEC (Base Limpa)
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              O novo banco de dados na nuvem está zerado e independente. Clique
              abaixo para criar os parâmetros iniciais vazios e acessar o
              sistema. Depois, você poderá cadastrar o efetivo manualmente ou
              importar um backup JSON em <strong>Configurações</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSeedInitial}
              disabled={isSeeding}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-60"
            >
              {isSeeding ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Inicializando base limpa...</span>
                </>
              ) : (
                <span>Iniciar com base limpa</span>
              )}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Sair
            </button>
          </div>
          {seedError && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 break-words">
              {seedError}
            </div>
          )}
        </div>
      </div>
    );
  }

  const userEmailLower = (user.email || '').trim().toLowerCase();
  const realUserMember =
    rosterFull.find((m) => m.email.trim().toLowerCase() === userEmailLower) ||
    null;
  const realUserLegenda = (
    roleInfo.legenda ||
    realUserMember?.legenda ||
    ''
  )
    .trim()
    .toUpperCase();

  const currentUserMember = simulatedMember || realUserMember;
  const effectiveUserLegenda = simulatedMember
    ? simulatedMember.legenda.trim().toUpperCase()
    : realUserLegenda;
  const viewIsSuperAdmin = simulatedMember
    ? Boolean(simulatedMember.admin)
    : roleInfo.isSuperAdmin;
  const viewIsAdmin = simulatedMember
    ? simulatedMember.role === 'admin' || Boolean(simulatedMember.admin)
    : roleInfo.isAdmin;
  const viewUserUid = simulatedMember ? `sim:${simulatedMember.id}` : user.uid;
  const viewDisplayName = simulatedMember
    ? simulatedLabel
    : user.displayName || '';
  const isDutySupervisor = Boolean(
    effectiveUserLegenda &&
      (currentUserMember ? currentUserMember.sup !== false : true)
  );

  const hasHomeTab = isDutySupervisor || viewIsAdmin;

  const pendingPermutasBadgeCount = scopedPermutas.filter((p) => {
    if (p.status === 'pending') {
      return Boolean(viewIsAdmin);
    }
    if (
      (p.status === 'approved' || p.status === 'rejected') &&
      effectiveUserLegenda !== '' &&
      (p.requesterLegenda === effectiveUserLegenda ||
        p.targetLegenda === effectiveUserLegenda ||
        p.solicitanteLegenda === effectiveUserLegenda) &&
      !(p.acknowledgedByLegendas || []).includes(effectiveUserLegenda)
    ) {
      return true;
    }
    if (
      p.status === 'approved' &&
      (p.calendarSyncStatus === 'pending' || p.calendarSyncStatus === 'failed') &&
      Boolean(viewIsAdmin)
    ) {
      return true;
    }
    return false;
  }).length;

  const navItems: Array<{
    id: SectionTab;
    label: string;
    icon: React.ReactNode;
    adminOnly?: boolean;
    superAdminOnly?: boolean;
    homeOnly?: boolean;
    badge?: number;
  }> = [
    {
      id: 'inicio',
      label: 'Home',
      icon: <Home className="w-4 h-4 shrink-0" />,
      homeOnly: true,
    },
    {
      id: 'escala_geral',
      label: 'Escala',
      icon: <Table2 className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'quantitativo',
      label: 'Quantitativo',
      icon: <SlidersHorizontal className="w-4 h-4 shrink-0" />,
      adminOnly: true,
    },
    {
      id: 'escala',
      label: 'Escalar',
      icon: <CalendarDays className="w-4 h-4 shrink-0" />,
      adminOnly: true,
    },
    {
      id: 'indisponibilidades',
      label: 'Indisponibilidades',
      icon: <CalendarOff className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'permutas',
      label: 'Permutas',
      icon: <ArrowLeftRight className="w-4 h-4 shrink-0" />,
      badge: pendingPermutasBadgeCount > 0 ? pendingPermutasBadgeCount : undefined,
    },
    {
      id: 'crtec_agenda',
      label: 'Publicar',
      icon: <Share2 className="w-4 h-4 shrink-0" />,
      adminOnly: true,
    },
    {
      id: 'imprimir',
      label: 'Impressão',
      icon: <Printer className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'previa',
      label: 'Prévia',
      icon: <CalendarRange className="w-4 h-4 shrink-0" />,
      adminOnly: true,
    },
    {
      id: 'dados',
      label: 'Configurações',
      icon: <Settings className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'notificacoes',
      label: 'Notificações',
      icon: <Bell className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'sobre',
      label: 'Sobre',
      icon: <Info className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'logs',
      label: 'Logs',
      icon: <ScrollText className="w-4 h-4 shrink-0" />,
      superAdminOnly: true,
    },
  ];

  const visibleNav = navItems.filter(
    (item) =>
      (!item.adminOnly || viewIsAdmin) &&
      (!item.superAdminOnly || viewIsSuperAdmin) &&
      (!item.homeOnly || hasHomeTab)
  );

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
        <div>
          <span className="text-base font-bold tracking-tight text-slate-900 block">
            Escala SATEC
          </span>
          <span className="text-[11px] text-slate-500">
            {viewIsSuperAdmin
              ? 'Perfil: Administrador'
              : viewIsAdmin
              ? 'Perfil: Escalante'
              : effectiveUserLegenda
              ? `Supervisor (${effectiveUserLegenda})`
              : 'Supervisor'}
            {activeEfetivoSigla ? ` · ${activeEfetivoSigla}` : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={closeOverlay}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
          aria-label="Fechar menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <nav className="space-y-1">
          {visibleNav.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateToTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="font-mono text-[11px] font-semibold text-amber-700 tabular-nums ml-2">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div>
          <div className="px-3 mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">
              Competências ({topSelectMonths.length})
            </span>
            {viewIsAdmin && (
              <button
                type="button"
                onClick={() => openOverlay('newMonth')}
                className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
              >
                + Mês
              </button>
            )}
          </div>
          <div className="space-y-0.5 max-h-64 overflow-y-auto">
            {topSelectMonths.map((m) => (
              <button
                key={m.monthKey}
                type="button"
                onClick={() => {
                  if (mobileMenuOpen) {
                    pendingMonthOnPopRef.current = m.monthKey;
                    closeOverlay();
                  } else {
                    selectMonthKey(m.monthKey);
                  }
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                  m.monthKey === selectedMonthKey
                    ? 'bg-slate-100 text-slate-900 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span>
                  {MONTH_NAMES_PT[m.month - 1]} / {m.year}
                </span>
                <span className="text-[10px] text-slate-400">
                  {getScheduleDisplayStatus(m).shortLabel}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-900 truncate">
            {user.displayName || 'Usuário'}
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            {user.email}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          title="Sair"
          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <aside className="no-print hidden lg:block shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={closeOverlay}
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => openOverlay('menu')}
              className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <h1 className="text-sm sm:text-base font-semibold tracking-tight text-slate-900 truncate">
              Escala SATEC
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canSwitchEfetivoScope &&
              efetivoSlots.switchableEfetivos.length > 0 && (
                <div
                  role="group"
                  aria-label="Filtrar visualização por efetivo"
                  className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedEfetivoScope('all')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      activeEfetivoScope === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Todos
                  </button>
                  {efetivoSlots.switchableEfetivos.map((ef) => {
                    const isSelected = activeEfetivoScope === ef.id;
                    return (
                      <button
                        key={ef.id}
                        type="button"
                        onClick={() => setSelectedEfetivoScope(ef.id)}
                        title={ef.nome || ef.sigla}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          isSelected
                            ? 'bg-teal-700 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {ef.sigla}
                      </button>
                    );
                  })}
                </div>
              )}

            {canSimulateUser && (
              <div className="flex items-center gap-1.5">
                <Eye
                  className="w-3.5 h-3.5 text-amber-600 shrink-0"
                  aria-hidden="true"
                />
                <select
                  value={simulatedMemberId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSimulatedMemberId(nextId);
                    if (nextId) {
                      const target = rosterFull.find((m) => m.id === nextId);
                      const targetIsAdmin = target
                        ? target.role === 'admin' || Boolean(target.admin)
                        : false;
                      if (
                        !targetIsAdmin &&
                        (activeTab === 'quantitativo' ||
                          activeTab === 'escala' ||
                          activeTab === 'crtec_agenda' ||
                          activeTab === 'previa' ||
                          activeTab === 'logs')
                      ) {
                        navigateToTab(
                          activeTab === 'escala' ? 'escala_geral' : 'inicio'
                        );
                      }
                    }
                  }}
                  aria-label="Ver como (somente console AI Studio)"
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                    simulatedMember
                      ? 'border-amber-400 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <option value="">Ver como: Minha conta</option>
                  {rosterFull
                    .filter((m) => m.active)
                    .sort((a, b) => a.ant - b.ant)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.legenda ? `${m.legenda} — ` : ''}
                        {`${m.grad} ${m.nomeGuerra}`.trim()}
                        {normalizeEfetivo(m.efetivo)
                          ? ` [${formatEfetivoLabel(m.efetivo, efetivos)}]`
                          : ''}
                        {m.admin && m.role === 'admin'
                          ? ' (Admin / Escalante)'
                          : m.admin
                          ? ' (Admin)'
                          : m.role === 'admin'
                          ? ' (Escalante)'
                          : ''}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <NotificationToggle
              uid={user.uid}
              email={user.email || ''}
              legenda={realUserLegenda}
              memberId={realUserMember?.id}
              userLabel={currentUserLabel}
              onNavigateTab={handleNotificationNavigateTab}
              onLogNotificationAction={(msg) => logChange('notificacoes', msg)}
              onOpenNotificationsTab={() => navigateToTab('notificacoes')}
            />
            <PWAInstallButton variant="toolbar" />
            {(topSelectMonths.length > 0 ||
              (currentSchedule &&
                visibleMonths.some(
                  (m) => m.monthKey === currentSchedule.monthKey
                ))) &&
              activeTab !== 'previa' &&
              activeTab !== 'notificacoes' &&
              activeTab !== 'sobre' && (
              <select
                value={selectedMonthKey}
                onChange={(e) => selectMonthKey(e.target.value)}
                aria-label="Selecionar mês"
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-800"
              >
                {currentSchedule &&
                  visibleMonths.some(
                    (m) => m.monthKey === currentSchedule.monthKey
                  ) &&
                  !topSelectMonths.some(
                    (m) => m.monthKey === currentSchedule.monthKey
                  ) && (
                    <option value={currentSchedule.monthKey} hidden>
                      {MONTH_NAMES_PT[currentSchedule.month - 1]} /{' '}
                      {currentSchedule.year}
                    </option>
                  )}
                {topSelectMonths.map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {MONTH_NAMES_PT[m.month - 1]} / {m.year}
                  </option>
                ))}
              </select>
            )}

            {viewIsAdmin && (
              <button
                type="button"
                onClick={() => openOverlay('newMonth')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Novo mês</span>
              </button>
            )}
          </div>
        </header>

        {simulatedMember && (
          <div className="no-print bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <div className="flex items-center gap-2 min-w-0">
              <Eye className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
              <span className="truncate">
                <strong>Simulação (AI Studio):</strong> visualizando como{' '}
                <strong>{simulatedLabel}</strong>
                {effectiveUserLegenda ? ` (${effectiveUserLegenda})` : ''} ·{' '}
                {viewIsSuperAdmin
                  ? 'Administrador'
                  : viewIsAdmin
                  ? 'Escalante'
                  : 'Supervisor'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSimulatedMemberId('')}
              className="px-2.5 py-1 text-[11px] font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md transition-colors cursor-pointer shrink-0"
            >
              Sair da simulação
            </button>
          </div>
        )}

        {viewIsSuperAdmin &&
          dueRosterChanges.length > 0 &&
          activeTab !== 'dados' && (
            <div className="no-print bg-indigo-50 border-b border-indigo-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-950">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarClock
                  className="w-4 h-4 text-indigo-700 shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  <strong>
                    {dueRosterChanges.length}{' '}
                    {dueRosterChanges.length === 1
                      ? 'movimentação programada pronta'
                      : 'movimentações programadas prontas'}{' '}
                    para efetivar no efetivo atual:
                  </strong>{' '}
                  {dueRosterChanges
                    .slice(0, 3)
                    .map(
                      (c) =>
                        `${c.memberLabel} (${formatRosterChangeSummary(c.changes)})`
                    )
                    .join('; ')}
                  {dueRosterChanges.length > 3
                    ? ` (+${dueRosterChanges.length - 3})`
                    : ''}
                  .
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigateToTab('dados')}
                className="px-2.5 py-1 text-[11px] font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors cursor-pointer shrink-0"
              >
                Revisar e efetivar
              </button>
            </div>
          )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto print:p-0 print:m-0 print:max-w-none">
          {activeTab === 'inicio' && isDutySupervisor ? (
            <SupervisorHomeView
              member={currentUserMember}
              roster={scopedRosterPublic}
              userDisplayName={viewDisplayName}
              userLegenda={effectiveUserLegenda}
              userUid={viewUserUid}
              months={visibleMonths}
              unavailabilities={scopedUnavailabilities}
              permutas={scopedPermutas}
              isAdmin={viewIsAdmin}
              settings={settings}
              accessLabel={accessTimestampLabel}
              onOpenScheduleMonth={(monthKey) =>
                navigateToTab(viewIsAdmin ? 'escala' : 'escala_geral', monthKey)
              }
              onOpenUnavailabilities={() => navigateToTab('indisponibilidades')}
              onOpenPermutas={() => navigateToTab('permutas')}
              onConfirmUnavailability={handleConfirmUnavailability}
              onAcceptPermuta={handleAcceptPermuta}
              onRejectPermuta={handleRejectPermuta}
              onAcknowledgePermuta={handleAcknowledgePermuta}
              onSyncPermutaCalendar={handleSyncPermutaCalendar}
            />
          ) : activeTab === 'inicio' && viewIsAdmin ? (
            <AdminHomeView
              member={currentUserMember}
              userDisplayName={viewDisplayName}
              roster={scopedRosterFull}
              months={scopedHydratedMonths}
              unavailabilities={scopedUnavailabilities}
              permutas={scopedPermutas}
              settings={settings}
              accessLabel={accessTimestampLabel}
              dualTeamMode={dualTeamMode}
              turno1Label={efetivoSlots.turno1Sigla}
              turno2Label={efetivoSlots.turno2Sigla}
              turno1EfetivoId={efetivoSlots.turno1EfetivoId}
              turno2EfetivoId={efetivoSlots.turno2EfetivoId}
              onOpenScheduleMonth={(monthKey) =>
                navigateToTab('escala', monthKey)
              }
              onOpenPublishMonth={(monthKey) =>
                navigateToTab('crtec_agenda', monthKey)
              }
              onOpenUnavailabilities={() => navigateToTab('indisponibilidades')}
              onOpenPermutas={() => navigateToTab('permutas')}
              onOpenRoster={() => navigateToTab('dados')}
              onOpenNewMonthModal={() => openOverlay('newMonth')}
              onConfirmUnavailability={handleConfirmUnavailability}
              onAcceptPermuta={handleAcceptPermuta}
              onRejectPermuta={handleRejectPermuta}
              onAcknowledgePermuta={handleAcknowledgePermuta}
              onSyncPermutaCalendar={handleSyncPermutaCalendar}
            />
          ) : activeTab === 'permutas' ? (
            <PermutasView
              key={`${simulatedMemberId || 'self'}-${activeEfetivoScope}`}
              months={visibleMonths}
              selectedMonthKey={selectedMonthKey}
              roster={scopedRosterFull}
              unavailabilities={scopedUnavailabilities}
              permutas={scopedPermutas}
              isAdmin={viewIsAdmin}
              userUid={viewUserUid}
              userLegenda={effectiveUserLegenda}
              userLabel={activeActorLabel}
              dualTeamMode={dualTeamMode}
              turno1Label={efetivoSlots.turno1Sigla}
              turno2Label={efetivoSlots.turno2Sigla}
              turno1EfetivoId={efetivoSlots.turno1EfetivoId}
              turno2EfetivoId={efetivoSlots.turno2EfetivoId}
              onCreatePermuta={handleCreatePermuta}
              onAcceptPermuta={handleAcceptPermuta}
              onRejectPermuta={handleRejectPermuta}
              onCancelPermuta={handleCancelPermuta}
              onAcknowledgePermuta={handleAcknowledgePermuta}
              onUndoPermuta={handleUndoPermuta}
              onSyncPermutaCalendar={handleSyncPermutaCalendar}
            />
          ) : activeTab === 'dados' ? (
            <SettingsAndRosterView
              settings={settings}
              roster={scopedRosterFull}
              rosterHistory={scopedRosterHistory}
              service24hConfig={service24hConfig}
              efetivos={efetivos}
              activeTurnoSlot={activeTurnoSlot}
              unlinkedDbAccounts={unlinkedDbAccounts}
              isAdmin={viewIsAdmin}
              canManageUsers={viewIsSuperAdmin}
              isMasterUser={isBootstrapAdminEmail(user.email)}
              isConsoleEnv={isAiStudioConsoleEnv}
              maintenanceMode={maintenanceMode}
              onToggleMaintenanceMode={
                onToggleMaintenanceMode
                  ? async (enabled: boolean) => {
                      await onToggleMaintenanceMode(enabled);
                      await logChange(
                        'sistema',
                        enabled
                          ? 'Ativou o modo manutenção do sistema (acesso restrito à conta master via console).'
                          : 'Desativou o modo manutenção do sistema (acesso liberado aos usuários).'
                      );
                    }
                  : undefined
              }
              userEmail={user.email || ''}
              onBackupExported={async ({ totalDocs, filename }) => {
                await logChange(
                  'sistema',
                  `Exportou backup completo da base de dados (${totalDocs} documentos — ${filename}).`
                );
              }}
              onBackupRestored={async ({ result, collections }) => {
                await logChange(
                  'sistema',
                  `Restaurou backup da base de dados (${result.restoredCount} documentos em: ${collections.join(
                    ', '
                  )}${
                    result.errorCount > 0
                      ? `; ${result.errorCount} pendência(s)`
                      : ''
                  }).`
                );
                await loadWorkspaceData();
              }}
              onSaveService24h={async (updated) => {
                await saveService24hConfig(updated);
                setService24hConfig(updated);
                const seg = updated.chSeg ?? updated.chSegQui;
                const ter = updated.chTer ?? updated.chSegQui;
                const qua = updated.chQua ?? updated.chSegQui;
                const qui = updated.chQui ?? updated.chSegQui;
                await logChange(
                  'servico24h',
                  `Atualizou parâmetros do Serviço 24h / Expediente (Seg: ${seg}h, Ter: ${ter}h, Qua: ${qua}h, Qui: ${qui}h, Sex: ${updated.chSex}h, Máx. serviços: ${updated.maxSvc}, Folga mínima: ${updated.minRestShifts} turno(s)).`
                );
              }}
              onSaveSettings={async (updated) => {
                const prev = settings;
                await saveGlobalSettings(updated);
                setSettings(updated);
                const changedFields: string[] = [];
                if (prev.escalante !== updated.escalante) changedFields.push('Escalante');
                if ((prev.chTcst || '') !== (updated.chTcst || '')) changedFields.push('Ch TCST');
                if (prev.chTiop !== updated.chTiop) changedFields.push('Ch TIOP');
                if (prev.chSti !== updated.chSti) changedFields.push('Ch STI');
                if ((prev.chCtr || '') !== (updated.chCtr || '')) changedFields.push('Ch CTR');
                if (prev.chDt !== updated.chDt) changedFields.push('Ch DT');
                if (prev.cmte !== updated.cmte) changedFields.push('Cmte');
                if ((prev.omSetor || '') !== (updated.omSetor || '')) changedFields.push('OM ou Setor');
                if ((prev.ramal || '') !== (updated.ramal || '')) changedFields.push('Ramal');
                if ((prev.tipoEtapa || '') !== (updated.tipoEtapa || '')) changedFields.push('Tipo de Etapa');
                if ((prev.graduacoes || '') !== (updated.graduacoes || '')) changedFields.push('Graduações');
                if (prev.turnoInicio !== updated.turnoInicio) changedFields.push('Início do turno');
                if (prev.turnoDuracaoHrs !== updated.turnoDuracaoHrs) changedFields.push('Duração do turno');
                if ((prev.adicNoturnoInicio || '22:00') !== (updated.adicNoturnoInicio || '22:00')) changedFields.push('Início Adic. Noturno');
                if ((prev.adicNoturnoFim || '05:00') !== (updated.adicNoturnoFim || '05:00')) changedFields.push('Término Adic. Noturno');
                if (prev.chInst !== updated.chInst) changedFields.push('CH Instrução');
                if (prev.efetivoTiop !== updated.efetivoTiop) changedFields.push('Efetivo TIOP');
                if (prev.calLocal !== updated.calLocal) changedFields.push('Local / OM');
                if (prev.calDescricao !== updated.calDescricao) changedFields.push('Descrição Agenda');
                if (prev.agendaConviteId !== updated.agendaConviteId) changedFields.push('Agenda Convite');
                if (prev.agendaEscalaId !== updated.agendaEscalaId) changedFields.push(`Agenda Escala ${efetivoSlots.turno1Sigla}`);
                if ((prev.agendaEscalaTurno2Id || '') !== (updated.agendaEscalaTurno2Id || '')) changedFields.push(`Agenda Escala ${efetivoSlots.turno2Sigla}`);
                await logChange(
                  'parametros',
                  `Atualizou parâmetros do sistema/unidade${
                    changedFields.length > 0
                      ? ` (${changedFields.join(', ')})`
                      : ''
                  }.`
                );
              }}
              onSaveMember={async (member) => {
                const prevMember = rosterFull.find((r) => r.id === member.id);
                const isNew = !prevMember;
                await saveRosterMemberFull(member);
                const displayName = `${member.grad} ${member.nomeGuerra}`.trim();
                const legPart = member.legenda ? ` (${member.legenda})` : '';
                if (isNew) {
                  await logChange(
                    'usuario',
                    `Cadastrou usuário ${displayName}${legPart} (Efetivo: ${formatEfetivoLabel(
                      member.efetivo,
                      efetivos
                    )}${member.email ? `, ${member.email}` : ''}${
                      member.admin && member.role === 'admin'
                        ? ', Admin, Escalante'
                        : member.admin
                        ? ', Admin'
                        : member.role === 'admin'
                        ? ', Escalante'
                        : ''
                    }).`
                  );
                } else if (prevMember) {
                  const changes: string[] = [];
                  if (prevMember.nomeGuerra !== member.nomeGuerra) {
                    changes.push(`Nome: ${prevMember.nomeGuerra} → ${member.nomeGuerra}`);
                  }
                  if (prevMember.legenda !== member.legenda) {
                    changes.push(`Legenda: ${prevMember.legenda || '—'} → ${member.legenda || '—'}`);
                  }
                  if (prevMember.grad !== member.grad || prevMember.esp !== member.esp) {
                    changes.push(`Posto/Esp: ${prevMember.grad} ${prevMember.esp} → ${member.grad} ${member.esp}`);
                  }
                  if (
                    normalizeEfetivo(prevMember.efetivo) !==
                    normalizeEfetivo(member.efetivo)
                  ) {
                    changes.push(
                      `Efetivo: ${formatEfetivoLabel(
                        prevMember.efetivo,
                        efetivos
                      )} → ${formatEfetivoLabel(member.efetivo, efetivos)}`
                    );
                  }
                  if (prevMember.ant !== member.ant) {
                    changes.push(`Ant: ${prevMember.ant} → ${member.ant}`);
                  }
                  if (prevMember.email !== member.email) {
                    changes.push(`E-mail: ${prevMember.email || '—'} → ${member.email || '—'}`);
                  }
                  if (Boolean(prevMember.admin) !== Boolean(member.admin)) {
                    changes.push(`Admin: ${member.admin ? 'Sim' : 'Não'}`);
                  }
                  if (prevMember.role !== member.role) {
                    changes.push(`Escalante: ${member.role === 'admin' ? 'Sim' : 'Não'}`);
                  }
                  if ((prevMember.sup !== false) !== (member.sup !== false)) {
                    changes.push(`Supervisor: ${member.sup !== false ? 'Sim' : 'Não'}`);
                  }
                  if ((prevMember.fixo !== false) !== (member.fixo !== false)) {
                    changes.push(`Fixo: ${member.fixo !== false ? 'Sim' : 'Não'}`);
                  }
                  if (prevMember.active !== member.active) {
                    changes.push(`Ativo: ${member.active ? 'Sim' : 'Não'}`);
                  }
                  if ((prevMember.nomeCompleto || '') !== (member.nomeCompleto || '')) {
                    changes.push('Nome completo atualizado');
                  }
                  if (prevMember.saram !== member.saram) {
                    changes.push('SARAM atualizado');
                  }
                  if (prevMember.contato !== member.contato) {
                    changes.push('Contato atualizado');
                  }
                  await logChange(
                    'usuario',
                    `Editou usuário ${displayName}${legPart}${
                      changes.length > 0 ? `: ${changes.join(', ')}` : ''
                    }.`
                  );
                }
                // Espelha automaticamente alterações rastreadas no histórico temporal (quando ativo)
                if (rosterHistory.length > 0) {
                  const todayIso = getTodayIsoDate();
                  if (isNew) {
                    await createRosterHistoryEntry({
                      id: `baseline_${member.id}`,
                      memberId: member.id,
                      effectiveDate: todayIso,
                      isBaseline: true,
                      changes: {
                        legenda: member.legenda,
                        grad: member.grad,
                        active: Boolean(member.active),
                        excluso: Boolean(member.excluso),
                        sup: member.sup !== false,
                        fixo: member.fixo !== false,
                        ...(member.crtecCode ? { crtecCode: member.crtecCode } : {}),
                      },
                      note: 'Cadastro inicial do militar',
                      createdByUid: user.uid,
                      createdByName: currentUserLabel,
                    }).catch((err) =>
                      console.warn('Falha ao gravar baseline em roster_history:', err)
                    );
                  } else if (prevMember) {
                    const trackedPatch = diffRosterTrackedFields(prevMember, member);
                    if (Object.keys(trackedPatch).length > 0) {
                      await createRosterHistoryEntry({
                        memberId: member.id,
                        effectiveDate: todayIso,
                        changes: trackedPatch,
                        note: 'Alteração direta no cadastro',
                        createdByUid: user.uid,
                        createdByName: currentUserLabel,
                      }).catch((err) =>
                        console.warn('Falha ao registrar alteração em roster_history:', err)
                      );
                    }
                  }
                }
                await refreshRosterQuietly();
              }}
              onArchiveMember={async (member) => {
                await archiveRosterMember(member);
                if (rosterHistory.length > 0) {
                  await createRosterHistoryEntry({
                    memberId: member.id,
                    effectiveDate: getTodayIsoDate(),
                    changes: { active: false, excluso: true },
                    note: 'Exclusão lógica do efetivo',
                    createdByUid: user.uid,
                    createdByName: currentUserLabel,
                  }).catch((err) =>
                    console.warn('Falha ao registrar exclusão em roster_history:', err)
                  );
                }
                const label =
                  `${member.grad} ${member.nomeGuerra}`.trim() +
                  (member.legenda ? ` (${member.legenda})` : '');
                await logChange(
                  'usuario',
                  `Marcou usuário ${label}${
                    member.email ? ` (${member.email})` : ''
                  } como excluso (acesso revogado e histórico preservado).`
                );
                await refreshRosterQuietly();
              }}
              onCreateHistoryEntry={handleCreateHistoryEntry}
              onDeleteHistoryEntry={handleDeleteHistoryEntry}
              onDeleteMember={async (id, email) => {
                const target = rosterFull.find((r) => r.id === id);
                await deleteRosterMemberFull(id, email);
                const label = target
                  ? `${target.grad} ${target.nomeGuerra}`.trim() +
                    (target.legenda ? ` (${target.legenda})` : '')
                  : id;
                await logChange(
                  'usuario',
                  `Removeu usuário ${label}${email ? ` (${email})` : ''}.`
                );
                await refreshRosterQuietly();
              }}
              onReorderRoster={async (ordered) => {
                const prevRosterFull = rosterFull;
                const prevRosterPublic = rosterPublic;
                const prevAntById = new Map(
                  prevRosterFull.map((m) => [m.id, Number(m.ant)])
                );
                const sortedGlobal = [...prevRosterFull].sort(
                  (a, b) => a.ant - b.ant
                );
                const orderedIds = new Set(ordered.map((m) => m.id));
                let cursor = 0;
                const mergedOrdered = sortedGlobal
                  .map((m) => (orderedIds.has(m.id) ? ordered[cursor++] : m))
                  .concat(ordered.slice(cursor))
                  .map((m, idx) => ({
                    ...m,
                    ant: idx + 1,
                  }));

                const changedItems = mergedOrdered
                  .filter((m) => prevAntById.get(m.id) !== m.ant)
                  .map((m) => ({ id: m.id, ant: m.ant }));

                setRosterFull(mergedOrdered);
                setRosterPublic(
                  mergedOrdered.map(
                    ({ saram: _s, contato: _c, email: _e, ...pub }) => pub
                  )
                );

                try {
                  if (changedItems.length > 0) {
                    await saveRosterOrder(changedItems);
                  }
                  await logChange(
                    'usuario',
                    `Reordenou a antiguidade do efetivo${
                      activeEfetivoSigla ? ` (${activeEfetivoSigla})` : ''
                    } (${ordered
                      .map((m) => m.legenda || m.nomeGuerra)
                      .join(' > ')}).`
                  );
                } catch (err) {
                  setRosterFull(prevRosterFull);
                  setRosterPublic(prevRosterPublic);
                  throw err;
                }
              }}
            />
          ) : activeTab === 'notificacoes' ? (
            <NotificationsView
              uid={user.uid}
              email={user.email || ''}
              legenda={realUserLegenda}
              memberId={realUserMember?.id}
              userLabel={currentUserLabel}
              isAdmin={viewIsAdmin}
              isSimulated={Boolean(simulatedMember)}
              preferences={notificationPrefs}
              isLoadingPreferences={notificationPrefsLoading}
              onUpdatePreferences={handleUpdateNotificationPrefs}
              onLogDeviceChange={(msg) => logChange('notificacoes', msg)}
            />
          ) : activeTab === 'sobre' ? (
            <AboutView
              service24hConfig={service24hConfig}
              isAdmin={viewIsAdmin}
              isSuperAdmin={viewIsSuperAdmin}
            />
          ) : activeTab === 'logs' && viewIsSuperAdmin ? (
            <LogsView
              logs={auditLogs}
              isLoading={logsLoading}
              error={logsError}
              prunedCount={prunedLogsCount}
              onRefresh={loadAuditLogs}
            />
          ) : activeTab === 'previa' && viewIsAdmin ? (
            <PreviewProjectionView
              months={scopedHydratedMonths}
              roster={scopedRosterPublic}
              rosterHistory={scopedRosterHistory}
              rosterChanges={scopedRosterChanges}
              unavailabilities={scopedUnavailabilities}
              maxSvc={service24hConfig.maxSvc}
              minRestShifts={service24hConfig.minRestShifts}
            />
          ) : activeTab === 'indisponibilidades' ? (
            <UnavailabilitiesView
              schedule={currentSchedule}
              roster={scopedRosterPublic}
              unavailabilities={scopedUnavailabilities}
              isAdmin={viewIsAdmin}
              userUid={viewUserUid}
              userLegenda={effectiveUserLegenda}
              currentUserLabel={activeActorLabel}
              onCreate={handleCreateUnavailability}
              onUpdate={handleUpdateUnavailability}
              onConfirmSituation={handleConfirmUnavailability}
              onDelete={handleDeleteUnavailability}
            />
          ) : activeTab === 'escala_geral' ? (
            !currentRawSchedule ||
            (!viewIsAdmin &&
              getScheduleDisplayStatus(currentRawSchedule).status === 'open') ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  Nenhuma competência mensal disponível ainda.
                </p>
                {viewIsAdmin && (
                  <button
                    type="button"
                    onClick={() => openOverlay('newMonth')}
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                  >
                    Criar primeiro mês
                  </button>
                )}
              </div>
            ) : (
              <MonthlyScheduleBoardView
                key={currentRawSchedule.monthKey}
                schedule={currentRawSchedule}
                roster={currentRawMonthRoster}
                turno1Label={efetivoSlots.turno1Sigla}
                turno2Label={efetivoSlots.turno2Sigla}
                turno1EfetivoId={efetivoSlots.turno1EfetivoId}
                turno2EfetivoId={efetivoSlots.turno2EfetivoId}
                currentMemberId={currentUserMember?.id}
                userLegenda={effectiveUserLegenda}
                userEfetivoId={currentUserMember?.efetivo}
              />
            )
          ) : activeTab === 'imprimir' ? (
            !currentRawSchedule ||
            (!viewIsAdmin &&
              getScheduleDisplayStatus(currentRawSchedule).status === 'open') ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  Nenhuma competência mensal disponível ainda.
                </p>
                {viewIsAdmin && (
                  <button
                    type="button"
                    onClick={() => openOverlay('newMonth')}
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                  >
                    Criar primeiro mês
                  </button>
                )}
              </div>
            ) : (
              <PrintView
                schedule={currentRawSchedule}
                roster={currentRawMonthRosterFull}
                settings={settings}
                service24hConfig={service24hConfig}
                unavailabilities={unavailabilities}
                turno1Label={efetivoSlots.turno1Sigla}
                turno2Label={efetivoSlots.turno2Sigla}
                turno1EfetivoId={efetivoSlots.turno1EfetivoId}
                turno2EfetivoId={efetivoSlots.turno2EfetivoId}
              />
            )
          ) : !currentSchedule ||
            (!viewIsAdmin &&
              getScheduleDisplayStatus(currentSchedule).status === 'open') ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                Nenhuma competência mensal disponível ainda.
              </p>
              {viewIsAdmin && (
                <button
                  type="button"
                  onClick={() => openOverlay('newMonth')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Criar primeiro mês
                </button>
              )}
            </div>
          ) : (
            <>
              {activeTab === 'escala' && viewIsAdmin && (
                <ScheduleEditorView
                  key={`${currentSchedule.monthKey}-${activeEfetivoScope}`}
                  schedule={currentSchedule}
                  prevMonthSchedule={prevMonthSchedule}
                  isLatestMonth={
                    months.length > 0 &&
                    months[months.length - 1].monthKey ===
                      currentSchedule.monthKey
                  }
                  latestMonthLabel={
                    months.length > 0
                      ? `${
                          MONTH_NAMES_PT[
                            months[months.length - 1].month - 1
                          ]
                        }/${months[months.length - 1].year}`
                      : undefined
                  }
                  roster={currentMonthRoster}
                  settings={settings}
                  unavailabilities={scopedUnavailabilities}
                  minRestShifts={service24hConfig.minRestShifts}
                  isAdmin={viewIsAdmin}
                  userLegenda={effectiveUserLegenda}
                  dualTeamMode={dualTeamMode}
                  activeTeamLabel={activeEfetivoSigla}
                  turno1Label={efetivoSlots.turno1Sigla}
                  turno2Label={efetivoSlots.turno2Sigla}
                  turno1EfetivoId={efetivoSlots.turno1EfetivoId}
                  turno2EfetivoId={efetivoSlots.turno2EfetivoId}
                  onSaveSchedule={handleSaveSchedule}
                  onDeleteSchedule={handleDeleteSchedule}
                  onOpenQuantitative={() => navigateToTab('quantitativo')}
                />
              )}

              {activeTab === 'quantitativo' && viewIsAdmin && (
                <QuantitativeView
                  key={`${currentSchedule.monthKey}-${activeEfetivoScope}`}
                  schedule={currentSchedule}
                  roster={currentMonthRoster}
                  baseRoster={scopedRosterPublic}
                  rosterChanges={scopedRosterChanges}
                  hasHistory={rosterHistory.length > 0}
                  unavailabilities={scopedUnavailabilities}
                  maxSvc={service24hConfig.maxSvc}
                  minRestShifts={service24hConfig.minRestShifts}
                  isAdmin={viewIsAdmin}
                  onSaveSchedule={handleSaveSchedule}
                />
              )}

              {activeTab === 'crtec_agenda' && viewIsAdmin && (
                <CrtecAndAgendaView
                  schedule={currentSchedule}
                  roster={currentMonthRosterFull}
                  settings={settings}
                  auditLogs={auditLogs}
                  currentUserLabel={activeActorLabel}
                  isAdmin={viewIsAdmin}
                  activeTurnoSlot={activeTurnoSlot}
                  turno1Label={efetivoSlots.turno1Sigla}
                  turno2Label={efetivoSlots.turno2Sigla}
                  turno1EfetivoId={efetivoSlots.turno1EfetivoId}
                  turno2EfetivoId={efetivoSlots.turno2EfetivoId}
                  workspaceToken={workspaceToken}
                  onRequestWorkspaceToken={onRequestWorkspaceToken}
                  onSaveSchedule={handleSaveSchedule}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Create New Month Modal */}
      {newMonthModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateMonth}
            className="bg-white rounded-xl border border-slate-200 max-w-sm w-full p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-slate-900">
              Criar nova escala mensal
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Mês
                </label>
                <select
                  value={newMonth}
                  onChange={(e) => setNewMonth(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                >
                  {MONTH_NAMES_PT.map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Ano
                </label>
                <input
                  type="number"
                  min={2020}
                  max={2050}
                  value={newYear}
                  onChange={(e) => setNewYear(Number(e.target.value) || 2027)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={closeOverlay}
                className="px-4 py-2 font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                Criar mês
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

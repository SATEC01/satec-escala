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
} from 'lucide-react';
import type {
  AuditLogCategory,
  AuditLogEntry,
  GlobalSettings,
  MonthlySchedule,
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
} from '../types/escala';
import { formatEfetivoLabel, normalizeEfetivo } from '../types/escala';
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
  backfillMissingEfetivoToIop,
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
  fetchGlobalSettings,
  fetchPermutas,
  fetchRosterChanges,
  fetchRosterHistory,
  fetchRosterPrivateAll,
  fetchRosterPublic,
  fetchService24hConfig,
  fetchTeamMembersRoles,
  fetchUnavailabilities,
  getLastMissingEfetivoIds,
  pruneExpiredAuditLogs,
  recordAuditLog,
  resolveUserRole,
  saveGlobalSettings,
  saveMonthlySchedule,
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

type SectionTab =
  | 'inicio'
  | 'escala'
  | 'quantitativo'
  | 'previa'
  | 'indisponibilidades'
  | 'permutas'
  | 'crtec_agenda'
  | 'imprimir'
  | 'dados'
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

  const [activeTab, setActiveTab] = useState<SectionTab>('escala');
  const hasSetInitialTabRef = useRef(false);
  const rootTabRef = useRef<SectionTab>('escala');
  const historyDepthRef = useRef(0);
  const currentOverlayRef = useRef<WorkspaceOverlay>(null);
  const activeTabRef = useRef<SectionTab>('escala');
  const selectedMonthKeyRef = useRef<string>('');
  const pendingMonthOnPopRef = useRef<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [simulatedMemberId, setSimulatedMemberId] = useState<string>('');

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [prunedLogsCount, setPrunedLogsCount] = useState(0);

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
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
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
        loadedRoster,
        loadedMonths,
        loadedUnavailabilities,
        loadedService24h,
        loadedPermutas,
        loadedRosterChanges,
        loadedRosterHistory,
      ] = await Promise.all([
        fetchGlobalSettings(),
        fetchRosterPublic(),
        fetchAllMonths(),
        fetchUnavailabilities(resolved.isAdmin, user.uid),
        fetchService24hConfig(),
        fetchPermutas().catch(() => [] as PermutaRecord[]),
        fetchRosterChanges().catch(() => [] as RosterChangeRecord[]),
        fetchRosterHistory().catch(() => [] as RosterHistoryEntry[]),
      ]);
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
          efetivo: normalizeEfetivo(m.efetivo, 'iop'),
        };
      });

      if (resolved.isSuperAdmin) {
        const missingEfetivoIds = getLastMissingEfetivoIds();
        if (missingEfetivoIds.length > 0) {
          void backfillMissingEfetivoToIop(missingEfetivoIds);
        }
      }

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
            ant: resolvedToday.ant,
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
          pullsDuty || resolved.isAdmin ? 'inicio' : 'escala';
        rootTabRef.current = defaultRootTab;

        const rawRequestedTab = new URLSearchParams(window.location.search).get(
          'tab'
        );
        const requestedTab =
          rawRequestedTab === 'servico24h' ? 'dados' : rawRequestedTab;
        const allowedDeepLinks: SectionTab[] = [
          'inicio',
          'escala',
          'indisponibilidades',
          'permutas',
          'crtec_agenda',
          'imprimir',
          'dados',
          'sobre',
        ];
        if (
          requestedTab &&
          allowedDeepLinks.includes(requestedTab as SectionTab) &&
          (requestedTab !== 'inicio' || defaultRootTab === 'inicio')
        ) {
          initialTabForBoot = requestedTab as SectionTab;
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
      if (silent) {
        console.warn('Falha na atualização automática em segundo plano:', err);
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erro ao carregar dados do Firestore.';
        setBootError(msg);
      }
    } finally {
      isRefreshingRef.current = false;
      if (!silent) {
        setIsLoadingBoot(false);
      }
    }
  }, [user.uid, user.email, user.displayName]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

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
        efetivo: normalizeEfetivo(m.efetivo, 'iop'),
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

  const hydratedMonths = useMemo(
    () =>
      rosterHistory.length > 0
        ? months.map((m) =>
            hydrateScheduleWithHistory(m, rosterPublic, rosterHistory)
          )
        : months,
    [months, rosterPublic, rosterHistory]
  );

  const currentSchedule = useMemo(
    () => hydratedMonths.find((m) => m.monthKey === selectedMonthKey) || null,
    [hydratedMonths, selectedMonthKey]
  );

  const prevMonthSchedule = useMemo(() => {
    if (!currentSchedule) return null;
    const prevKey = getAdjacentMonthKey(currentSchedule.monthKey, -1);
    return hydratedMonths.find((m) => m.monthKey === prevKey) || null;
  }, [hydratedMonths, currentSchedule]);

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
            'iop'
          ),
        };
      });
    },
    [rosterFull]
  );

  const currentMonthRoster = useMemo(() => {
    if (!currentSchedule) return rosterPublic;
    return resolveRosterForMonthWithHistory(
      currentSchedule.monthKey,
      rosterPublic,
      rosterHistory,
      rosterChanges,
      currentSchedule
    ).roster;
  }, [currentSchedule, rosterPublic, rosterHistory, rosterChanges]);

  const currentMonthRosterFull = useMemo<RosterFull[]>(
    () => enrichRosterWithPrivate(currentMonthRoster),
    [currentMonthRoster, enrichRosterWithPrivate]
  );

  const dueRosterChanges = useMemo(() => {
    if (rosterHistory.length > 0) return [];
    const now = new Date();
    const todayKey = formatMonthKey(now.getFullYear(), now.getMonth() + 1);
    return rosterChanges.filter(
      (c) => !c.applied && c.effectiveMonth <= todayKey
    );
  }, [rosterChanges, rosterHistory.length]);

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
        ? hydratedMonths
        : hydratedMonths.filter(
            (m) => getScheduleDisplayStatus(m).status !== 'open'
          ),
    [hydratedMonths, effectiveViewIsAdmin]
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
        'escala',
        'indisponibilidades',
        'permutas',
        'crtec_agenda',
        'imprimir',
        'dados',
        'sobre',
      ];
      if (!validTabs.includes(tab as SectionTab)) return;
      if (tab === 'inicio' && rootTabRef.current !== 'inicio') {
        navigateToTab('escala');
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

  const formatBrDate = (iso: string) => {
    const p = iso.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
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
    auditInfo?: { category: AuditLogCategory; message: string }
  ) => {
    const prevMonth =
      hydratedMonths.find((m) => m.monthKey === updated.monthKey) || null;
    const monthFallbackRoster = resolveRosterForMonthWithHistory(
      updated.monthKey,
      rosterPublic,
      rosterHistory,
      rosterChanges,
      updated
    ).roster;
    const normalizedToSave = attachMemberIdsToSchedule(
      updated,
      rosterPublic,
      rosterHistory,
      monthFallbackRoster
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
        url: '/?tab=escala',
        tab: 'escala',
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
        url: '/?tab=escala',
        tab: 'escala',
        tag: `schedule-published-${savedLocal.monthKey}`,
        createdByUid: user.uid,
      });
    }

    // 3. Alteração manual em escala já publicada (avisa somente os supervisores afetados)
    if (
      prevMonth &&
      prevMonth.status === 'published' &&
      savedLocal.status === 'published'
    ) {
      const prevDayMap = new Map<number, string>();
      for (const row of prevMonth.days || []) {
        prevDayMap.set(row.day, (row.turno1 || '').trim().toUpperCase());
      }
      const changesByLeg = new Map<
        string,
        { added: string[]; removed: string[] }
      >();
      const ensureEntry = (leg: string) => {
        let entry = changesByLeg.get(leg);
        if (!entry) {
          entry = { added: [], removed: [] };
          changesByLeg.set(leg, entry);
        }
        return entry;
      };

      const monthPad = String(savedLocal.month).padStart(2, '0');
      for (const row of savedLocal.days || []) {
        const prevLeg = prevDayMap.get(row.day) || '';
        const nextLeg = (row.turno1 || '').trim().toUpperCase();
        if (prevLeg === nextLeg) continue;
        const ddMm = `${String(row.day).padStart(2, '0')}/${monthPad}`;
        if (prevLeg) ensureEntry(prevLeg).removed.push(ddMm);
        if (nextLeg) ensureEntry(nextLeg).added.push(ddMm);
      }

      const editStamp = Date.now();
      for (const [leg, { added, removed }] of changesByLeg.entries()) {
        const parts: string[] = [];
        if (added.length > 0) {
          parts.push(`entrou em ${added.join(', ')}`);
        }
        if (removed.length > 0) {
          parts.push(`saiu de ${removed.join(', ')}`);
        }
        if (parts.length === 0) continue;

        await enqueueNotification({
          id: `schedule_edit_${savedLocal.monthKey}_${leg}_${editStamp}`,
          type: 'schedule_published_edit',
          targetLegendas: [leg],
          title: 'Alteração na escala publicada',
          body: `A escala de ${monthShortYy} foi alterada: você ${parts.join(
            ' e '
          )}.`,
          url: '/?tab=escala',
          tab: 'escala',
          tag: `schedule-edit-${savedLocal.monthKey}-${leg}`,
          createdByUid: user.uid,
        });
      }
    }

    await logChange(
      auditInfo?.category || 'escala',
      auditInfo?.message ||
        `Atualizou a escala de ${MONTH_NAMES_PT[savedLocal.month - 1]}/${savedLocal.year}.`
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

    const initialQuotas = computeFixedDistributionQuotas({
      year: newYear,
      month: newMonth,
      daysInMonth,
      roster: effectiveRoster,
      unavailabilities,
      baseShifts: defaultBaseShifts,
      unavailPerShift: defaultUnavailPerShift,
      minRestShifts: defaultMinRest,
    });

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
      updatedBy: user.email || '',
    };

    const changesNote = usesHistory
      ? ' (efetivo resolvido via histórico temporal)'
      : resolvedMonth.appliedChanges.length > 0
      ? ` (efetivo congelado com ${resolvedMonth.appliedChanges.length} movimentação(ões) programada(s))`
      : ' (efetivo do mês congelado)';

    await handleSaveSchedule(created, {
      category: 'escala',
      message: `Criou a escala mensal de ${MONTH_NAMES_PT[newMonth - 1]}/${newYear}${changesNote}.`,
    });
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
    const resolvedIdAtDate =
      rosterHistory.length > 0
        ? findMemberIdByLegendaAtDate(
            upperLeg,
            payload.startDate,
            rosterPublic,
            rosterHistory
          )
        : undefined;
    const matchedMember =
      (resolvedIdAtDate
        ? rosterPublic.find((m) => m.id === resolvedIdAtDate)
        : undefined) ||
      rosterPublic.find(
        (m) =>
          isRosterMemberActive(m) &&
          m.legenda.trim().toUpperCase() === upperLeg
      ) ||
      rosterPublic.find(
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

    // Notificação somente no lançamento (não na confirmação):
    // - Se lançada por admin/escalante -> avisa apenas o militar afetado (se for outra pessoa)
    // - Se lançada por supervisor -> avisa os admins/escalantes
    if (viewIsAdmin) {
      if (upperLeg && upperLeg !== effectiveUserLegenda) {
        const actorLabel = payload.createdByName || currentUserLabel || 'Escalante';
        await enqueueNotification({
          id: `unavail_new_${createdUnavailId}`,
          type: 'unavailability_created',
          targetLegendas: [upperLeg],
          title: 'Indisponibilidade registrada',
          body: `${actorLabel} registrou uma indisponibilidade para você (${payload.reason}, ${periodText}${situationSuffix}).`,
          url: '/?tab=indisponibilidades',
          tab: 'indisponibilidades',
          tag: `unavail-new-${createdUnavailId}`,
          createdByUid: user.uid,
        });
      }
    } else {
      const adminLegendas = Array.from(
        new Set(
          rosterPublic
            .filter(
              (m) =>
                isRosterMemberActive(m) &&
                (m.role === 'admin' || Boolean(m.admin)) &&
                (m.legenda || '').trim() !== ''
            )
            .map((m) => m.legenda.trim().toUpperCase())
            .filter((leg) => leg !== upperLeg)
        )
      );
      if (adminLegendas.length > 0) {
        const memberDisplay = matchedMember
          ? `${matchedMember.grad} ${matchedMember.nomeGuerra}`.trim()
          : payload.createdByName || upperLeg;
        await enqueueNotification({
          id: `unavail_new_${createdUnavailId}`,
          type: 'unavailability_created',
          targetLegendas: adminLegendas,
          title: 'Nova indisponibilidade lançada',
          body: `${memberDisplay} (${upperLeg}) lançou indisponibilidade (${payload.reason}, ${periodText}${situationSuffix}).`,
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
    const matchedMember =
      prevItem && prevItem.legenda.trim().toUpperCase() === upperLeg && prevItem.memberId
        ? undefined
        : rosterPublic.find(
            (m) =>
              isRosterMemberActive(m) &&
              m.legenda.trim().toUpperCase() === upperLeg
          ) ||
          rosterPublic.find(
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
        settings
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
      syncSpecificDaysInGoogleCalendar(dayUpdates, settings, token);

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
      const refreshed = await fetchPermutas().catch(() => permutas);
      setPermutas(refreshed);
      return 'Escala atualizada! A atualização no Google Calendar ficou pendente — um escalante pode clicar em "Atualizar Agenda".';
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

    const fromRowOriginal = fromMonth.days.find((d) => d.day === params.fromDay);
    if (!fromRowOriginal) {
      throw new Error('Dia de saída não encontrado na escala.');
    }
    const fromInT1 = fromRowOriginal.turno1.trim().toUpperCase() === reqLeg;
    const fromInT2 = fromRowOriginal.turno2.trim().toUpperCase() === reqLeg;
    if (!fromInT1 && !fromInT2) {
      throw new Error(
        `${params.requesterName || reqLeg} não está mais escalado em ${formatBrDate(
          params.fromDate
        )}.`
      );
    }

    let toInT1 = false;
    let toInT2 = false;
    if (params.type === 'casada' && toMonth) {
      const toRowOriginal = toMonth.days.find((d) => d.day === params.toDay);
      if (!toRowOriginal) {
        throw new Error('Dia de destino não encontrado na escala.');
      }
      toInT1 = toRowOriginal.turno1.trim().toUpperCase() === tgtLeg;
      toInT2 = toRowOriginal.turno2.trim().toUpperCase() === tgtLeg;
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
        rosterHistory
      );
    const resolvedReqId =
      params.requesterMemberId ||
      (fromInT1 ? fromRowOriginal.turno1MemberId : fromRowOriginal.turno2MemberId) ||
      findMemberIdByLegendaAtDate(
        reqLeg,
        params.toDate || params.fromDate,
        rosterPublic,
        rosterHistory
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
    mode: 'request' | 'execute';
    type: PermutaType;
    requesterLegenda: string;
    fromMonthKey: string;
    fromDay: number;
    fromDate: string;
    targetLegenda: string;
    toMonthKey: string;
    toDay: number;
    toDate: string;
    reason: string;
  }): Promise<string | null> => {
    if (payload.type === 'casada' && payload.fromMonthKey !== payload.toMonthKey) {
      throw new Error('A troca casada só pode ser feita dentro do mesmo mês.');
    }

    const isAdminExec = Boolean(viewIsAdmin) && payload.mode === 'execute';
    const reqLeg = isAdminExec
      ? payload.requesterLegenda.trim().toUpperCase()
      : (effectiveUserLegenda || payload.requesterLegenda).trim().toUpperCase();
    const tgtLeg = payload.targetLegenda.trim().toUpperCase();
    const reqMemberIdAtDate =
      rosterHistory.length > 0
        ? findMemberIdByLegendaAtDate(
            reqLeg,
            payload.fromDate,
            rosterPublic,
            rosterHistory
          )
        : undefined;
    const tgtMemberIdAtDate =
      rosterHistory.length > 0
        ? findMemberIdByLegendaAtDate(
            tgtLeg,
            payload.toDate || payload.fromDate,
            rosterPublic,
            rosterHistory
          )
        : undefined;
    const reqMember =
      (reqMemberIdAtDate
        ? rosterFull.find((m) => m.id === reqMemberIdAtDate)
        : undefined) ||
      rosterFull.find(
        (m) =>
          isRosterMemberActive(m) &&
          m.legenda.trim().toUpperCase() === reqLeg
      ) ||
      rosterFull.find((m) => m.legenda.trim().toUpperCase() === reqLeg);
    const tgtMember =
      (tgtMemberIdAtDate
        ? rosterFull.find((m) => m.id === tgtMemberIdAtDate)
        : undefined) ||
      rosterFull.find(
        (m) =>
          isRosterMemberActive(m) &&
          m.legenda.trim().toUpperCase() === tgtLeg
      ) ||
      rosterFull.find((m) => m.legenda.trim().toUpperCase() === tgtLeg);
    const reqName = reqMember
      ? `${reqMember.grad} ${reqMember.nomeGuerra}`.trim()
      : activeActorLabel;
    const reqEmail = reqMember?.email || (isAdminExec ? '' : user.email || '');
    const tgtName = tgtMember
      ? `${tgtMember.grad} ${tgtMember.nomeGuerra}`.trim()
      : tgtLeg;
    const tgtEmail = tgtMember?.email || '';

    const summary =
      payload.type === 'casada'
        ? `permuta casada: ${reqName} (${reqLeg}, ${formatBrDate(
            payload.fromDate
          )}) ⇄ ${tgtName} (${tgtLeg}, ${formatBrDate(payload.toDate)})`
        : `permuta simples: ${reqName} (${reqLeg}, ${formatBrDate(
            payload.fromDate
          )}) → ${tgtName} (${tgtLeg})`;

    // Admin/Escalante não solicita — executa imediatamente e alerta os envolvidos
    if (isAdminExec) {
      // 1. Valida e prepara o ajuste na tabela em memória antes de qualquer gravação
      const prepared = prepareSwapOnMonths({
        type: payload.type,
        requesterLegenda: reqLeg,
        requesterMemberId: reqMember?.id,
        requesterName: reqName,
        fromMonthKey: payload.fromMonthKey,
        fromDay: payload.fromDay,
        fromDate: payload.fromDate,
        targetLegenda: tgtLeg,
        targetMemberId: tgtMember?.id,
        targetName: tgtName,
        toMonthKey: payload.toMonthKey,
        toDay: payload.toDay,
        toDate: payload.toDate,
      });

      const initialAckLegs =
        effectiveUserLegenda &&
        (effectiveUserLegenda === reqLeg || effectiveUserLegenda === tgtLeg)
          ? [effectiveUserLegenda]
          : [];

      // 2. Registra a permuta primeiro (evita alterar a tabela caso falhe permissão/gravação)
      const createdId = await createPermuta({
        type: payload.type,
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
        status: 'approved',
        respondedByUid: user.uid,
        respondedByName: currentUserLabel,
        respondedByRole: 'admin',
        calendarSyncStatus: prepared.needsCalendarSync ? 'pending' : 'not_needed',
        acknowledgedByLegendas: initialAckLegs,
      });

      // 3. Aplica o ajuste na tabela da escala
      await commitSwapToMonths(prepared);

      const execShortFrom = payload.fromDate.split('-').slice(1).reverse().join('/');
      const execShortTo = payload.toDate
        ? payload.toDate.split('-').slice(1).reverse().join('/')
        : '';
      const execSummary =
        payload.type === 'casada' && execShortTo
          ? `${reqName} (${execShortFrom}) ⇄ ${tgtName} (${execShortTo})`
          : `${reqName} (${execShortFrom}) → ${tgtName}`;

      await enqueueNotification({
        id: `permuta_exec_${createdId}`,
        type: 'permuta_executed',
        targetLegendas: tgtLeg !== reqLeg ? [reqLeg, tgtLeg] : [reqLeg],
        title: 'Permuta executada — Escala SATEC',
        body: `${currentUserLabel} executou uma permuta ${payload.type} (${execSummary}). A escala já foi atualizada.`,
        url: '/?tab=permutas',
        tab: 'permutas',
        tag: `permuta-exec-${createdId}`,
        createdByUid: user.uid,
      });

      await logChange(
        'permuta',
        `Executou ${summary} [como Escalante/Admin] e aplicou a troca na escala${
          payload.reason ? ` — ${payload.reason}` : ''
        }.`
      );

      const refreshed = await fetchPermutas();
      setPermutas(refreshed);

      // 4. Só atualiza a agenda se a escala do mês já tiver sido publicada
      if (prepared.needsCalendarSync) {
        const createdRecord: PermutaRecord = {
          id: createdId,
          type: payload.type,
          status: 'approved',
          requesterUid: user.uid,
          requesterEmail: reqEmail,
          requesterName: reqName,
          requesterLegenda: reqLeg,
          fromMonthKey: payload.fromMonthKey,
          fromDay: payload.fromDay,
          fromDate: payload.fromDate,
          targetLegenda: tgtLeg,
          targetName: tgtName,
          targetEmail: tgtEmail,
          toMonthKey: payload.toMonthKey,
          toDay: payload.toDay,
          toDate: payload.toDate,
          reason: payload.reason,
          respondedByUid: user.uid,
          respondedByName: currentUserLabel,
          respondedByRole: 'admin',
          responseNote: '',
          calendarSyncStatus: 'pending',
          calendarSyncNote: '',
        };
        return await syncPermutaDaysToCalendar(
          createdRecord,
          prepared.nextMonths,
          'Permuta executada'
        );
      }

      return 'Permuta executada e escala atualizada! Os envolvidos serão alertados.';
    }

    // Supervisor solicita -> vai para aceite do substituto
    const createdReqId = await createPermuta({
      type: payload.type,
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
    });

    const swapDetail =
      payload.type === 'casada' && payload.toDate
        ? `troca casada: sair do dia ${formatBrDate(
            payload.fromDate
          )} e assumir o seu serviço de ${formatBrDate(payload.toDate)}`
        : `troca simples: passar para você o serviço do dia ${formatBrDate(
            payload.fromDate
          )}`;

    await enqueueNotification({
      id: `permuta_req_${createdReqId}`,
      type: 'permuta_request',
      targetLegendas: [tgtLeg],
      title: 'Solicitação de permuta — Escala SATEC',
      body: `${reqName} solicitou ${swapDetail}. Abra o app para aceitar ou recusar.`,
      url: '/?tab=inicio',
      tab: 'inicio',
      tag: `permuta-req-${createdReqId}`,
      createdByUid: user.uid,
    });

    await logChange(
      'permuta',
      `Solicitou ${summary}${payload.reason ? ` — ${payload.reason}` : ''}.`
    );

    const refreshed = await fetchPermutas();
    setPermutas(refreshed);
    return 'Solicitação de permuta registrada! Ela já aparece na Home do substituto para aceite.';
  };

  const handleAcceptPermuta = async (
    item: PermutaRecord
  ): Promise<string | null> => {
    if (item.status !== 'pending') {
      throw new Error('Esta permuta não está mais pendente.');
    }

    const reqLeg = item.requesterLegenda.trim().toUpperCase();
    const tgtLeg = item.targetLegenda.trim().toUpperCase();

    const prepared = prepareSwapOnMonths({
      type: item.type,
      requesterLegenda: reqLeg,
      requesterName: item.requesterName,
      fromMonthKey: item.fromMonthKey,
      fromDay: item.fromDay,
      fromDate: item.fromDate,
      targetLegenda: tgtLeg,
      targetName: item.targetName,
      toMonthKey: item.toMonthKey,
      toDay: item.toDay,
      toDate: item.toDate,
    });
    const { nextMonths, needsCalendarSync } = prepared;

    const isTargetUser =
      effectiveUserLegenda !== '' && effectiveUserLegenda === tgtLeg;
    const respondedByRole: 'target' | 'admin' = isTargetUser
      ? 'target'
      : 'admin';

    await updatePermutaRecord(item.id, {
      status: 'approved',
      respondedByUid: user.uid,
      respondedByName: activeActorLabel,
      respondedByRole,
      calendarSyncStatus: needsCalendarSync ? 'pending' : 'not_needed',
      calendarSyncNote: '',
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

    await enqueueNotification({
      id: `permuta_res_${item.id}`,
      type: 'permuta_response',
      targetLegendas:
        respondedByRole === 'admin' && tgtLeg !== reqLeg
          ? [reqLeg, tgtLeg]
          : [reqLeg],
      title: 'Permuta aceita — Escala SATEC',
      body: `${activeActorLabel} aceitou a permuta (${notifSummary}). A escala já foi atualizada.`,
      url: '/?tab=permutas',
      tab: 'permutas',
      tag: `permuta-res-${item.id}`,
      createdByUid: user.uid,
    });

    await logChange(
      'permuta',
      `Aceitou ${swapDesc}${
        respondedByRole === 'admin' ? ' [como Escalante/Admin]' : ''
      } e aplicou a troca na escala.`
    );

    const refreshed = await fetchPermutas();
    setPermutas(refreshed);

    if (needsCalendarSync) {
      return await syncPermutaDaysToCalendar(item, nextMonths);
    }

    return 'Permuta aceita e escala atualizada com sucesso.';
  };

  const handleRejectPermuta = async (item: PermutaRecord) => {
    const tgtLeg = item.targetLegenda.trim().toUpperCase();
    const isTargetUser =
      effectiveUserLegenda !== '' && effectiveUserLegenda === tgtLeg;
    const respondedByRole: 'target' | 'admin' = isTargetUser
      ? 'target'
      : 'admin';

    await updatePermutaRecord(item.id, {
      status: 'rejected',
      respondedByUid: user.uid,
      respondedByName: activeActorLabel,
      respondedByRole,
    });

    const swapDesc =
      item.type === 'casada'
        ? `permuta casada (${item.requesterLegenda} ${formatBrDate(
            item.fromDate
          )} ⇄ ${item.targetLegenda} ${formatBrDate(item.toDate)})`
        : `permuta simples (${item.requesterLegenda} ${formatBrDate(
            item.fromDate
          )} → ${item.targetLegenda})`;

    const rejReqLeg = item.requesterLegenda.trim().toUpperCase();
    const rejShortFrom = item.fromDate.split('-').slice(1).reverse().join('/');
    const rejShortTo = item.toDate
      ? item.toDate.split('-').slice(1).reverse().join('/')
      : '';
    const rejNotifSummary =
      item.type === 'casada' && rejShortTo
        ? `${item.requesterName || rejReqLeg} (${rejShortFrom}) ⇄ ${
            item.targetName || tgtLeg
          } (${rejShortTo})`
        : `${item.requesterName || rejReqLeg} (${rejShortFrom}) → ${
            item.targetName || tgtLeg
          }`;

    await enqueueNotification({
      id: `permuta_res_${item.id}`,
      type: 'permuta_response',
      targetLegendas: [rejReqLeg],
      title: 'Permuta recusada — Escala SATEC',
      body: `${activeActorLabel} recusou a solicitação de permuta (${rejNotifSummary}).`,
      url: '/?tab=permutas',
      tab: 'permutas',
      tag: `permuta-res-${item.id}`,
      createdByUid: user.uid,
    });

    await logChange(
      'permuta',
      `Recusou ${swapDesc}${
        respondedByRole === 'admin' ? ' [como Escalante/Admin]' : ''
      }.`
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
    await logChange('permuta', `Registrou ciência da ${swapDesc}.`);
    const refreshed = await fetchPermutas();
    setPermutas(refreshed);
  };

  const handleCancelPermuta = async (item: PermutaRecord) => {
    const isRequester =
      (!simulatedMember && item.requesterUid === user.uid) ||
      (effectiveUserLegenda !== '' &&
        effectiveUserLegenda === item.requesterLegenda.trim().toUpperCase());

    await updatePermutaRecord(item.id, {
      status: 'cancelled',
      respondedByUid: user.uid,
      respondedByName: activeActorLabel,
      respondedByRole: isRequester ? '' : 'admin',
    });

    const swapDesc =
      item.type === 'casada'
        ? `permuta casada (${item.requesterLegenda} ${formatBrDate(
            item.fromDate
          )} ⇄ ${item.targetLegenda} ${formatBrDate(item.toDate)})`
        : `permuta simples (${item.requesterLegenda} ${formatBrDate(
            item.fromDate
          )} → ${item.targetLegenda})`;

    await logChange('permuta', `Cancelou ${swapDesc}.`);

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

    // Na escala atual (pós-permuta), tgtLeg está em fromDay; na casada, reqLeg está em toDay
    const fromRowOriginal = fromMonth.days.find((d) => d.day === item.fromDay);
    if (!fromRowOriginal) {
      throw new Error('Dia de saída não encontrado na escala.');
    }
    const tgtInFromT1 = fromRowOriginal.turno1.trim().toUpperCase() === tgtLeg;
    const tgtInFromT2 = fromRowOriginal.turno2.trim().toUpperCase() === tgtLeg;
    if (!tgtInFromT1 && !tgtInFromT2) {
      throw new Error(
        `Não foi possível desfazer automaticamente: ${
          item.targetName || tgtLeg
        } não está mais escalado em ${formatBrDate(item.fromDate)}.`
      );
    }

    let reqInToT1 = false;
    let reqInToT2 = false;
    if (item.type === 'casada' && toMonth) {
      const toRowOriginal = toMonth.days.find((d) => d.day === item.toDay);
      if (!toRowOriginal) {
        throw new Error('Dia de destino não encontrado na escala.');
      }
      reqInToT1 = toRowOriginal.turno1.trim().toUpperCase() === reqLeg;
      reqInToT2 = toRowOriginal.turno2.trim().toUpperCase() === reqLeg;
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
        rosterHistory
      );
    const restoredTgtId =
      item.targetMemberId ||
      (tgtInFromT1 ? fromRowOriginal.turno1MemberId : fromRowOriginal.turno2MemberId) ||
      findMemberIdByLegendaAtDate(
        tgtLeg,
        item.toDate || item.fromDate,
        rosterPublic,
        rosterHistory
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
          settings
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
            token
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
                freshToken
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
      ant: resolvedToday.ant,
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
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-red-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-red-700 font-semibold text-base">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <span>Erro ao acessar banco de dados</span>
          </div>
          <p className="text-sm text-slate-600 break-words">{readableError}</p>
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

  const pendingPermutasBadgeCount = permutas.filter((p) => {
    if (p.status === 'pending') {
      if (viewIsAdmin) return true;
      return effectiveUserLegenda !== '' && p.targetLegenda === effectiveUserLegenda;
    }
    if (
      p.status === 'approved' &&
      p.respondedByRole === 'admin' &&
      effectiveUserLegenda !== '' &&
      (p.requesterLegenda === effectiveUserLegenda ||
        p.targetLegenda === effectiveUserLegenda) &&
      !(p.acknowledgedByLegendas || []).includes(effectiveUserLegenda)
    ) {
      return true;
    }
    if (
      p.status === 'approved' &&
      (p.calendarSyncStatus === 'pending' || p.calendarSyncStatus === 'failed') &&
      (viewIsAdmin || p.respondedByUid === viewUserUid)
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
      id: 'quantitativo',
      label: 'Quantitativo',
      icon: <SlidersHorizontal className="w-4 h-4 shrink-0" />,
      adminOnly: true,
    },
    {
      id: 'escala',
      label: 'Escala Mensal',
      icon: <CalendarDays className="w-4 h-4 shrink-0" />,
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
                          activeTab === 'previa' ||
                          activeTab === 'logs')
                      ) {
                        navigateToTab('inicio');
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
            />
            <PWAInstallButton variant="toolbar" />
            {(topSelectMonths.length > 0 ||
              (currentSchedule &&
                visibleMonths.some(
                  (m) => m.monthKey === currentSchedule.monthKey
                ))) &&
              activeTab !== 'previa' &&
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
              roster={rosterPublic}
              userDisplayName={viewDisplayName}
              userLegenda={effectiveUserLegenda}
              userUid={viewUserUid}
              months={visibleMonths}
              unavailabilities={unavailabilities}
              permutas={permutas}
              isAdmin={viewIsAdmin}
              settings={settings}
              accessLabel={accessTimestampLabel}
              onOpenScheduleMonth={(monthKey) =>
                navigateToTab('escala', monthKey)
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
              roster={rosterFull}
              months={hydratedMonths}
              unavailabilities={unavailabilities}
              permutas={permutas}
              settings={settings}
              accessLabel={accessTimestampLabel}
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
              key={simulatedMemberId || 'self'}
              months={visibleMonths}
              selectedMonthKey={selectedMonthKey}
              roster={rosterFull}
              unavailabilities={unavailabilities}
              permutas={permutas}
              isAdmin={viewIsAdmin}
              isDutySupervisor={isDutySupervisor}
              userUid={viewUserUid}
              userLegenda={effectiveUserLegenda}
              userLabel={activeActorLabel}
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
              roster={rosterFull}
              rosterHistory={rosterHistory}
              service24hConfig={service24hConfig}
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
                if (prev.agendaEscalaId !== updated.agendaEscalaId) changedFields.push('Agenda Escala');
                if (JSON.stringify(prev.crtecMap) !== JSON.stringify(updated.crtecMap)) {
                  changedFields.push('Mapa CRTEC');
                }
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
                let shiftedCount = 0;
                if (isNew) {
                  const targetAnt = Number(member.ant);
                  const toShift = rosterFull
                    .filter((m) => m.ant >= targetAnt)
                    .map((m) => ({
                      id: m.id,
                      ant: Math.min(999, m.ant + 1),
                    }));
                  if (toShift.length > 0) {
                    shiftedCount = toShift.length;
                    await saveRosterOrder(toShift);
                  }
                }
                const displayName = `${member.grad} ${member.nomeGuerra}`.trim();
                const legPart = member.legenda ? ` (${member.legenda})` : '';
                if (isNew) {
                  await logChange(
                    'usuario',
                    `Cadastrou usuário ${displayName}${legPart} (Efetivo: ${formatEfetivoLabel(
                      member.efetivo
                    )}, Ant: ${
                      member.ant
                    }${member.email ? `, ${member.email}` : ''}${
                      member.admin && member.role === 'admin'
                        ? ', Admin, Escalante'
                        : member.admin
                        ? ', Admin'
                        : member.role === 'admin'
                        ? ', Escalante'
                        : ''
                    }${
                      shiftedCount > 0
                        ? `, antiguidade de ${shiftedCount} usuário(s) incrementada`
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
                        prevMember.efetivo
                      )} → ${formatEfetivoLabel(member.efetivo)}`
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
                        ant: member.ant,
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
                const withUpdatedAnt = ordered.map((m, idx) => ({
                  ...m,
                  ant: idx + 1,
                }));
                setRosterFull(withUpdatedAnt);
                setRosterPublic(
                  withUpdatedAnt.map(
                    ({ saram: _s, contato: _c, email: _e, ...pub }) => pub
                  )
                );
                await saveRosterOrder(
                  withUpdatedAnt.map((m) => ({ id: m.id, ant: m.ant }))
                );
                await logChange(
                  'usuario',
                  `Reordenou a antiguidade do efetivo (${withUpdatedAnt
                    .map((m) => m.legenda || m.nomeGuerra)
                    .join(' > ')}).`
                );
              }}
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
              months={hydratedMonths}
              roster={rosterPublic}
              rosterHistory={rosterHistory}
              rosterChanges={rosterChanges}
              unavailabilities={unavailabilities}
              maxSvc={service24hConfig.maxSvc}
              minRestShifts={service24hConfig.minRestShifts}
            />
          ) : activeTab === 'indisponibilidades' ? (
            <UnavailabilitiesView
              schedule={currentSchedule}
              roster={rosterPublic}
              unavailabilities={unavailabilities}
              isAdmin={viewIsAdmin}
              userUid={viewUserUid}
              userLegenda={effectiveUserLegenda}
              currentUserLabel={activeActorLabel}
              onCreate={handleCreateUnavailability}
              onUpdate={handleUpdateUnavailability}
              onConfirmSituation={handleConfirmUnavailability}
              onDelete={handleDeleteUnavailability}
            />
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
              {activeTab === 'escala' && (
                <ScheduleEditorView
                  key={currentSchedule.monthKey}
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
                  unavailabilities={unavailabilities}
                  minRestShifts={service24hConfig.minRestShifts}
                  isAdmin={viewIsAdmin}
                  userLegenda={effectiveUserLegenda}
                  onSaveSchedule={handleSaveSchedule}
                  onDeleteSchedule={handleDeleteSchedule}
                  onOpenQuantitative={() => navigateToTab('quantitativo')}
                />
              )}

              {activeTab === 'quantitativo' && viewIsAdmin && (
                <QuantitativeView
                  key={currentSchedule.monthKey}
                  schedule={currentSchedule}
                  roster={currentMonthRoster}
                  baseRoster={rosterPublic}
                  rosterChanges={rosterChanges}
                  hasHistory={rosterHistory.length > 0}
                  unavailabilities={unavailabilities}
                  maxSvc={service24hConfig.maxSvc}
                  minRestShifts={service24hConfig.minRestShifts}
                  isAdmin={viewIsAdmin}
                  onSaveSchedule={handleSaveSchedule}
                />
              )}

              {activeTab === 'crtec_agenda' && (
                <CrtecAndAgendaView
                  schedule={currentSchedule}
                  roster={currentMonthRosterFull}
                  settings={settings}
                  unavailabilities={unavailabilities}
                  auditLogs={auditLogs}
                  currentUserLabel={activeActorLabel}
                  isAdmin={viewIsAdmin}
                  workspaceToken={workspaceToken}
                  onRequestWorkspaceToken={onRequestWorkspaceToken}
                  onSaveSchedule={handleSaveSchedule}
                />
              )}

              {activeTab === 'imprimir' && (
                <PrintView
                  schedule={currentSchedule}
                  roster={currentMonthRosterFull}
                  settings={settings}
                  service24hConfig={service24hConfig}
                  unavailabilities={unavailabilities}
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

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Loader2, LogOut, Wrench } from 'lucide-react';
import {
  getAccessToken,
  googleSignIn,
  initFirebaseAuth,
  isAiStudioConsoleEnvironment,
  isBootstrapAdminEmail,
  logout,
  MAINTENANCE_MODE,
  requestWorkspaceAccessToken,
  testConnection,
} from './lib/auth';
import {
  fetchMaintenanceMode,
  setMaintenanceMode,
} from './lib/firestoreService';
import { SignedOutLanding } from './components/SignedOutLanding';
import { EscalaWorkspace } from './components/EscalaWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';

function MaintenanceScreen({
  userEmail,
  onLogout,
}: {
  userEmail?: string | null;
  onLogout?: () => void;
}) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center px-6 py-12">
      <main className="w-full max-w-[380px]">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-8 sm:p-9 shadow-[0_1px_3px_rgba(15,23,42,0.04)] text-center">
          <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-5">
            <Wrench className="w-5 h-5" aria-hidden="true" />
          </div>

          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Sistema em manutenção
          </h1>
          <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
            Estamos realizando atualizações no sistema. Por favor, tente
            novamente mais tarde.
          </p>

          {onLogout && (
            <>
              <div className="my-6 border-t border-slate-100" />
              <div className="space-y-3">
                {userEmail && (
                  <p className="text-xs text-slate-500 font-mono truncate">
                    {userEmail}
                  </p>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sair</span>
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function AppContent() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isCheckingMaintenance, setIsCheckingMaintenance] = useState(true);
  const [remoteMaintenance, setRemoteMaintenance] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(
    getAccessToken()
  );
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const isConsoleEnv = isAiStudioConsoleEnvironment();
  const maintenanceActive = MAINTENANCE_MODE || remoteMaintenance;

  useEffect(() => {
    let active = true;
    let lastCheckedAt = 0;

    testConnection();
    const unsubscribeAuth = initFirebaseAuth((signedInUser) => {
      setUser(signedInUser);
      setWorkspaceToken(getAccessToken());
      setIsCheckingAuth(false);
    });

    const checkMaintenance = async () => {
      lastCheckedAt = Date.now();
      const enabled = await fetchMaintenanceMode();
      if (!active) return;
      setRemoteMaintenance(enabled);
      setIsCheckingMaintenance(false);
    };

    const maintenanceFallbackTimer = window.setTimeout(() => {
      if (active) setIsCheckingMaintenance(false);
    }, 4000);

    void checkMaintenance().finally(() => {
      window.clearTimeout(maintenanceFallbackTimer);
    });

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastCheckedAt > 60_000
      ) {
        void checkMaintenance();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearTimeout(maintenanceFallbackTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unsubscribeAuth();
    };
  }, []);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setWorkspaceToken(result.accessToken);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setAuthNotice(
          'A janela de login do Google foi fechada antes da conclusão. Clique novamente para entrar.'
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthNotice(
          'O navegador bloqueou a janela pop-up de login. Permita pop-ups para este site e tente novamente.'
        );
      } else {
        console.error('Login failed:', err);
        setAuthNotice(
          code
            ? `Não foi possível concluir o login (${code}). Tente novamente.`
            : 'Não foi possível concluir o login com o Google. Tente novamente.'
        );
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRequestWorkspaceToken = async (): Promise<string> => {
    const token = await requestWorkspaceAccessToken();
    setWorkspaceToken(token);
    return token;
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setWorkspaceToken(null);
  };

  const handleToggleMaintenanceMode = useCallback(
    async (enabled: boolean) => {
      if (!user || !isBootstrapAdminEmail(user.email) || !isConsoleEnv) {
        throw new Error(
          'Somente o usuário master via console pode alterar o modo manutenção.'
        );
      }
      await setMaintenanceMode(enabled, user.email || '');
      setRemoteMaintenance(enabled);
    },
    [user, isConsoleEnv]
  );

  if (isCheckingAuth || isCheckingMaintenance) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
          <span>Verificando sessão Google...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    if (maintenanceActive && !isConsoleEnv) {
      return <MaintenanceScreen />;
    }
    return (
      <SignedOutLanding
        onSignIn={handleLogin}
        isSigningIn={isLoggingIn}
        notice={authNotice}
        maintenanceMode={maintenanceActive}
      />
    );
  }

  const isMasterUser = isBootstrapAdminEmail(user.email);
  const canBypassMaintenance = isMasterUser && isConsoleEnv;

  if (maintenanceActive && !canBypassMaintenance) {
    return (
      <MaintenanceScreen userEmail={user.email} onLogout={handleLogout} />
    );
  }

  return (
    <>
      {maintenanceActive && canBypassMaintenance && (
        <div
          role="status"
          className="bg-amber-500 text-slate-950 text-xs font-semibold px-4 py-1.5 text-center flex items-center justify-center gap-2 print:hidden"
        >
          <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            Modo manutenção ativo — acesso restrito à conta master via console
          </span>
        </div>
      )}
      <EscalaWorkspace
        user={user}
        workspaceToken={workspaceToken}
        onRequestWorkspaceToken={handleRequestWorkspaceToken}
        onLogout={handleLogout}
        maintenanceMode={maintenanceActive}
        isConsoleEnv={isConsoleEnv}
        onToggleMaintenanceMode={handleToggleMaintenanceMode}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}

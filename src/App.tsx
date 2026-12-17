/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import {
  getAccessToken,
  googleSignIn,
  initFirebaseAuth,
  logout,
  requestWorkspaceAccessToken,
  testConnection,
} from './lib/auth';
import { SignedOutLanding } from './components/SignedOutLanding';
import { EscalaWorkspace } from './components/EscalaWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';

function AppContent() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(
    getAccessToken()
  );
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    testConnection();
    const unsubscribe = initFirebaseAuth((signedInUser) => {
      setUser(signedInUser);
      setWorkspaceToken(getAccessToken());
      setIsCheckingAuth(false);
    });
    return unsubscribe;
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

  if (isCheckingAuth) {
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
    return (
      <SignedOutLanding
        onSignIn={handleLogin}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  return (
    <EscalaWorkspace
      user={user}
      workspaceToken={workspaceToken}
      onRequestWorkspaceToken={handleRequestWorkspaceToken}
      onLogout={handleLogout}
    />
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

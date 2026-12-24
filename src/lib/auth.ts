import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
];

export const ADMIN_BOOTSTRAP_EMAIL = 'satec.tel.dt@gmail.com';
export const ADMIN_BOOTSTRAP_EMAILS = ['satec.tel.dt@gmail.com'] as const;

/**
 * Trava estática de emergência (desativada por padrão; o controle dinâmico
 * fica em Firestore em system/maintenance, acionável pelo usuário master via console).
 */
export const MAINTENANCE_MODE = false;

export function isBootstrapAdminEmail(
  email: string | null | undefined
): boolean {
  const lower = (email || '').trim().toLowerCase();
  return (ADMIN_BOOTSTRAP_EMAILS as readonly string[]).includes(lower);
}

/**
 * Retorna true apenas quando o app está rodando no console do AI Studio
 * (ais-dev-*.run.app) ou em ambiente local de desenvolvimento.
 */
export function isAiStudioConsoleEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return (
    Boolean(import.meta.env.DEV) ||
    /^ais-dev-.+\.run\.app$/i.test(host) ||
    host === 'localhost' ||
    host === '127.0.0.1'
  );
}

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export { firebaseConfig };

const basicProvider = new GoogleAuthProvider();
basicProvider.setCustomParameters({
  prompt: 'select_account',
});

const calendarProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  calendarProvider.addScope(scope);
}
calendarProvider.setCustomParameters({
  prompt: 'select_account',
});

let cachedAccessToken: string | null = null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Verifique a configuração do Firebase Firestore.');
    }
  }
}

export const initFirebaseAuth = (
  onUserChange: (user: User | null) => void
) => {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
    }
    onUserChange(user);
  });
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string | null;
}> => {
  const result = await signInWithPopup(auth, basicProvider);
  return { user: result.user, accessToken: cachedAccessToken };
};

export const requestWorkspaceAccessToken = async (): Promise<string> => {
  const result = await signInWithPopup(auth, calendarProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Não foi possível obter autorização da conta Google.');
  }
  cachedAccessToken = credential.accessToken;
  return cachedAccessToken;
};

export const getAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const clearAccessToken = () => {
  cachedAccessToken = null;
};

export const logout = async () => {
  await auth.signOut();
  cachedAccessToken = null;
};

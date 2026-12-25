import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported as isMessagingSupported,
  onMessage,
  type Messaging,
} from 'firebase/messaging';
import { app, firebaseConfig } from './auth';
import { deletePushToken, upsertPushToken } from './firestoreService';

const STORAGE_ENABLED_KEY = 'escala_tiop_push_enabled';
const STORAGE_TOKEN_ID_KEY = 'escala_tiop_push_token_id';
const PUSH_STATE_EVENT = 'escala-push-state-changed';

export function notifyPushStateChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PUSH_STATE_EVENT));
  }
}

export function subscribePushStateChanged(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(PUSH_STATE_EVENT, cb);
  return () => window.removeEventListener(PUSH_STATE_EVENT, cb);
}

export type PushPermissionState =
  | 'default'
  | 'granted'
  | 'denied'
  | 'unsupported';

export interface PushEnvironmentInfo {
  isBrowserSupported: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  needsIOSInstall: boolean;
  hasVapidKey: boolean;
  permission: PushPermissionState;
  isEnabledLocally: boolean;
}

export interface PushRegistrationUser {
  uid: string;
  email: string;
  legenda: string;
  memberId?: string;
  userLabel: string;
}

export interface ForegroundPushMessage {
  title: string;
  body: string;
  url: string;
  tab: string;
}

let cachedMessaging: Messaging | null = null;

export function getConfiguredVapidKey(): string {
  const fromEnv = (
    (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined) || ''
  ).trim();
  if (fromEnv) return fromEnv;

  const fromConfig = (
    (firebaseConfig as { vapidKey?: string }).vapidKey || ''
  ).trim();
  return fromConfig;
}

function detectPlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return 'ios-pwa';
  if (/Android/i.test(ua)) return 'android-web';
  if (/Mac/i.test(ua)) return 'macos-web';
  if (/Windows/i.test(ua)) return 'windows-web';
  if (/Linux/i.test(ua)) return 'linux-web';
  return 'web';
}

export function getPushEnvironment(): PushEnvironmentInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isBrowserSupported: false,
      isIOS: false,
      isStandalone: false,
      needsIOSInstall: false,
      hasVapidKey: false,
      permission: 'unsupported',
      isEnabledLocally: false,
    };
  }

  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  const hasApis =
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  const permission: PushPermissionState =
    'Notification' in window ? Notification.permission : 'unsupported';

  let isEnabledLocally = false;
  try {
    isEnabledLocally =
      localStorage.getItem(STORAGE_ENABLED_KEY) === '1' &&
      permission === 'granted';
  } catch {
    isEnabledLocally = false;
  }

  return {
    isBrowserSupported: hasApis,
    isIOS,
    isStandalone,
    needsIOSInstall: isIOS && !isStandalone,
    hasVapidKey: getConfiguredVapidKey().length > 0,
    permission,
    isEnabledLocally,
  };
}

async function hashShortHex(input: string, maxLen = 24): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      const bytes = Array.from(new Uint8Array(digest));
      return bytes
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, maxLen);
    }
  } catch {
    // Fallback to deterministic non-crypto hash below
  }

  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.slice(
    0,
    maxLen
  );
}

async function buildTokenDocId(uid: string, token: string): Promise<string> {
  const uidPart = await hashShortHex(uid, 16);
  const tokPart = await hashShortHex(token, 28);
  return `tok_${uidPart}_${tokPart}`;
}

async function getMessagingInstance(): Promise<Messaging | null> {
  if (cachedMessaging) return cachedMessaging;
  const supported = await isMessagingSupported().catch(() => false);
  if (!supported) return null;
  cachedMessaging = getMessaging(app);
  return cachedMessaging;
}

async function resolveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Service Worker indisponível neste navegador.');
  }

  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) {
    return await navigator.serviceWorker.ready;
  }

  const ready = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
  ]);

  if (ready) return ready;

  throw new Error(
    'O Service Worker do aplicativo ainda não foi ativado. Recarregue a página e tente novamente.'
  );
}

export async function enablePushNotifications(
  user: PushRegistrationUser
): Promise<{ tokenId: string }> {
  const env = getPushEnvironment();
  if (env.needsIOSInstall) {
    throw new Error(
      'No iPhone/iPad, adicione o Escala SATEC à Tela de Início primeiro para ativar notificações.'
    );
  }
  if (!env.isBrowserSupported) {
    throw new Error(
      'Este navegador não oferece suporte a notificações push.'
    );
  }

  const vapidKey = getConfiguredVapidKey();
  if (!vapidKey) {
    throw new Error(
      'A chave pública VAPID (VITE_FIREBASE_VAPID_KEY) ainda não foi configurada no deploy.'
    );
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error(
      'Permissão de notificações não concedida. Libere nas configurações do navegador para ativar.'
    );
  }

  const messaging = await getMessagingInstance();
  if (!messaging) {
    throw new Error(
      'Firebase Cloud Messaging não é suportado neste navegador.'
    );
  }

  const swRegistration = await resolveServiceWorkerRegistration();
  const token = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: swRegistration,
  });

  if (!token) {
    throw new Error('Não foi possível registrar o token de notificação.');
  }

  const tokenId = await buildTokenDocId(user.uid, token);
  const previousTokenId = (() => {
    try {
      return localStorage.getItem(STORAGE_TOKEN_ID_KEY) || '';
    } catch {
      return '';
    }
  })();

  await upsertPushToken({
    tokenId,
    uid: user.uid,
    emailLower: user.email.trim().toLowerCase(),
    legenda: user.legenda,
    memberId: user.memberId,
    userLabel: user.userLabel,
    token,
    platform: detectPlatformLabel(),
  });

  if (previousTokenId && previousTokenId !== tokenId) {
    await deletePushToken(previousTokenId).catch(() => {});
  }

  try {
    localStorage.setItem(STORAGE_ENABLED_KEY, '1');
    localStorage.setItem(STORAGE_TOKEN_ID_KEY, tokenId);
  } catch {
    // Ignore storage errors in restricted modes
  }

  notifyPushStateChanged();
  return { tokenId };
}

export async function syncPushTokenIfEnabled(
  user: PushRegistrationUser
): Promise<boolean> {
  const env = getPushEnvironment();
  if (
    !env.isBrowserSupported ||
    !env.hasVapidKey ||
    env.permission !== 'granted' ||
    !env.isEnabledLocally
  ) {
    return false;
  }

  try {
    await enablePushNotifications(user);
    return true;
  } catch (err) {
    console.warn('Falha ao sincronizar token de notificação:', err);
    return false;
  }
}

export async function disablePushNotifications(): Promise<void> {
  let tokenId = '';
  try {
    tokenId = localStorage.getItem(STORAGE_TOKEN_ID_KEY) || '';
  } catch {
    tokenId = '';
  }

  try {
    const messaging = await getMessagingInstance();
    if (messaging) {
      await deleteToken(messaging).catch(() => {});
    }
  } catch {
    // Best effort token revocation
  }

  if (tokenId) {
    await deletePushToken(tokenId).catch(() => {});
  }

  try {
    localStorage.setItem(STORAGE_ENABLED_KEY, '0');
    localStorage.removeItem(STORAGE_TOKEN_ID_KEY);
  } catch {
    // Ignore storage errors
  }

  notifyPushStateChanged();
}

export function subscribeNotificationEvents(handlers: {
  onForegroundPush?: (msg: ForegroundPushMessage) => void;
  onNavigateTab?: (tab: string) => void;
}): () => void {
  const cleanups: Array<() => void> = [];

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const swListener = (event: MessageEvent) => {
      const msg = event.data as
        | {
            type?: string;
            tab?: string;
            payload?: Partial<ForegroundPushMessage>;
          }
        | undefined;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'NOTIFICATION_NAVIGATE' && msg.tab) {
        handlers.onNavigateTab?.(msg.tab);
      } else if (msg.type === 'PUSH_RECEIVED' && msg.payload) {
        handlers.onForegroundPush?.({
          title: msg.payload.title || 'Escala SATEC',
          body: msg.payload.body || '',
          url: msg.payload.url || '/',
          tab: msg.payload.tab || '',
        });
      }
    };
    navigator.serviceWorker.addEventListener('message', swListener);
    cleanups.push(() =>
      navigator.serviceWorker.removeEventListener('message', swListener)
    );
  }

  let unsubFcm: (() => void) | null = null;
  let cancelled = false;
  void getMessagingInstance().then((messaging) => {
    if (cancelled || !messaging) return;
    unsubFcm = onMessage(messaging, (payload) => {
      const data = payload.data || {};
      const notif = payload.notification || {};
      const title = data.title || notif.title || 'Escala SATEC';
      const body = data.body || notif.body || '';
      if (!body) return;
      handlers.onForegroundPush?.({
        title,
        body,
        url: data.url || '/',
        tab: data.tab || '',
      });
    });
  });

  cleanups.push(() => {
    cancelled = true;
    unsubFcm?.();
  });

  return () => {
    for (const fn of cleanups) {
      fn();
    }
  };
}

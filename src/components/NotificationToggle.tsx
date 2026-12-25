import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  Loader2,
  Share,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  enablePushNotifications,
  getPushEnvironment,
  subscribeNotificationEvents,
  subscribePushStateChanged,
  syncPushTokenIfEnabled,
  type ForegroundPushMessage,
  type PushEnvironmentInfo,
} from '../lib/notifications';

interface NotificationToggleProps {
  uid: string;
  email: string;
  legenda: string;
  memberId?: string;
  userLabel: string;
  onNavigateTab?: (tab: string) => void;
  onLogNotificationAction?: (message: string) => Promise<void>;
  onOpenNotificationsTab?: () => void;
}

export const NotificationToggle: React.FC<NotificationToggleProps> = ({
  uid,
  email,
  legenda,
  memberId,
  userLabel,
  onNavigateTab,
  onLogNotificationAction,
  onOpenNotificationsTab,
}) => {
  const [env, setEnv] = useState<PushEnvironmentInfo>(() =>
    getPushEnvironment()
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [toast, setToast] = useState<ForegroundPushMessage | null>(null);
  const syncedKeyRef = useRef<string>('');

  const refreshEnv = () => {
    setEnv(getPushEnvironment());
  };

  // Silently refresh token, memberId & legenda in Firestore if notifications are already enabled
  useEffect(() => {
    if (!uid || !email) return;
    const syncKey = `${uid}|${email}|${legenda}|${memberId || ''}|${userLabel}`;
    if (syncedKeyRef.current === syncKey) return;
    syncedKeyRef.current = syncKey;

    void syncPushTokenIfEnabled({ uid, email, legenda, memberId, userLabel }).then(() => {
      refreshEnv();
    });
  }, [uid, email, legenda, memberId, userLabel]);

  // Listen for notification clicks and foreground pushes
  useEffect(() => {
    let toastTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeNotificationEvents({
      onNavigateTab: (tab) => {
        onNavigateTab?.(tab);
      },
      onForegroundPush: (msg) => {
        setToast(msg);
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => setToast(null), 9000);
      },
    });
    return () => {
      if (toastTimer) clearTimeout(toastTimer);
      unsub();
    };
  }, [onNavigateTab]);

  // Keep permission and local activation state synced across the app and browser settings
  useEffect(() => {
    const unsubPush = subscribePushStateChanged(refreshEnv);
    const onFocus = () => refreshEnv();
    window.addEventListener('focus', onFocus);
    return () => {
      unsubPush();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const isActive = env.isEnabledLocally && env.permission === 'granted';
  const isDenied = env.permission === 'denied';

  useEffect(() => {
    if (isActive && modalOpen) {
      setModalOpen(false);
    }
  }, [isActive, modalOpen]);

  const handleEnable = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await enablePushNotifications({ uid, email, legenda, memberId, userLabel });
      refreshEnv();
      await onLogNotificationAction?.(
        'Ativou notificações push neste dispositivo.'
      );
      setModalOpen(false);
    } catch (err: unknown) {
      refreshEnv();
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível ativar as notificações.',
      });
    } finally {
      setBusy(false);
    }
  };

  const canShowPromptButton =
    !isActive && (env.isBrowserSupported || env.needsIOSInstall);

  return (
    <>
      {canShowPromptButton && (
        <button
          type="button"
          onClick={() => {
            refreshEnv();
            setFeedback(null);
            setModalOpen(true);
          }}
          title={
            isDenied
              ? 'Notificações bloqueadas no navegador — clique para ver como liberar'
              : 'Ative as notificações para registrar este dispositivo no sistema'
          }
          aria-label={
            isDenied ? 'Avisos bloqueados' : 'Ativar notificações'
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 ${
            isDenied
              ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
              : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
          }`}
        >
          {isDenied ? (
            <BellOff className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
          ) : (
            <Bell className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">
            {isDenied ? 'Avisos bloqueados' : 'Ativar notificações'}
          </span>
        </button>
      )}

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] rounded-xl border border-teal-200 bg-white shadow-lg p-4 flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0 mt-0.5">
            <BellRing className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-900">
              {toast.title}
            </div>
            <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
              {toast.body}
            </p>
            {toast.tab && onNavigateTab && (
              <button
                type="button"
                onClick={() => {
                  onNavigateTab(toast.tab);
                  setToast(null);
                }}
                className="mt-2 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
              >
                Abrir agora
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {modalOpen && !isActive && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="push-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                    isDenied
                      ? 'bg-rose-50 border-rose-200 text-rose-700'
                      : 'bg-amber-50 border-amber-200 text-amber-700'
                  }`}
                >
                  {isDenied ? (
                    <BellOff className="w-4 h-4" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3
                    id="push-modal-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    Ativar notificações
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isDenied
                      ? 'Bloqueadas nas configurações do navegador'
                      : 'Dispositivo ainda não registrado no sistema'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Ative para registrar este dispositivo no Escala SATEC e receber
              avisos de serviços, escalas e permutas. Depois de ativado, todo o
              controle e escolha de quais avisos receber fica na aba{' '}
              <strong>Notificações</strong>.
            </p>

            {env.needsIOSInstall ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-2 leading-relaxed">
                <div className="font-semibold">
                  Instale o app no iPhone/iPad primeiro
                </div>
                <p>
                  No iOS, as notificações só funcionam quando o Escala SATEC é
                  aberto pela Tela de Início: toque em{' '}
                  <strong className="inline-flex items-center gap-1">
                    Compartilhar
                    <Share className="w-3 h-3 inline" />
                  </strong>{' '}
                  no Safari e selecione{' '}
                  <strong>Adicionar à Tela de Início</strong>.
                </p>
              </div>
            ) : !env.hasVapidKey ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 leading-relaxed">
                A chave pública de Web Push (
                <code className="font-mono">VITE_FIREBASE_VAPID_KEY</code>) ainda
                não está configurada neste ambiente. Assim que for adicionada ao
                deploy, você poderá ativar os avisos por aqui.
              </div>
            ) : isDenied ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 leading-relaxed">
                As notificações estão bloqueadas pelo navegador. Para reativar,
                abra as permissões deste site na barra de endereço ou nas
                configurações do celular, libere <strong>Notificações</strong> e
                tente novamente.
              </div>
            ) : null}

            {feedback && (
              <div
                className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                  feedback.type === 'success'
                    ? 'border-teal-200 bg-teal-50 text-teal-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {feedback.message}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {onOpenNotificationsTab ? (
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    onOpenNotificationsTab();
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-lg cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Ir para aba Notificações</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  Fechar
                </button>

                {!env.needsIOSInstall && env.hasVapidKey && !isDenied && (
                  <button
                    type="button"
                    onClick={handleEnable}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Ativar notificações</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

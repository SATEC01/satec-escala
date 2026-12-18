import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  Loader2,
  Share,
  X,
} from 'lucide-react';
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushEnvironment,
  subscribeNotificationEvents,
  syncPushTokenIfEnabled,
  type ForegroundPushMessage,
  type PushEnvironmentInfo,
} from '../lib/notifications';

interface NotificationToggleProps {
  uid: string;
  email: string;
  legenda: string;
  userLabel: string;
  onNavigateTab?: (tab: string) => void;
}

export const NotificationToggle: React.FC<NotificationToggleProps> = ({
  uid,
  email,
  legenda,
  userLabel,
  onNavigateTab,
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

  // Silently refresh token & legenda in Firestore if notifications are already enabled
  useEffect(() => {
    if (!uid || !email) return;
    const syncKey = `${uid}|${email}|${legenda}|${userLabel}`;
    if (syncedKeyRef.current === syncKey) return;
    syncedKeyRef.current = syncKey;

    void syncPushTokenIfEnabled({ uid, email, legenda, userLabel }).then(() => {
      refreshEnv();
    });
  }, [uid, email, legenda, userLabel]);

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

  // Keep permission state fresh when returning from browser settings
  useEffect(() => {
    const onFocus = () => refreshEnv();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  if (!env.isBrowserSupported && !env.needsIOSInstall) {
    return null;
  }

  const handleEnable = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await enablePushNotifications({ uid, email, legenda, userLabel });
      refreshEnv();
      setFeedback({
        type: 'success',
        message: 'Notificações ativadas neste dispositivo.',
      });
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

  const handleDisable = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await disablePushNotifications();
      refreshEnv();
      setFeedback({
        type: 'success',
        message: 'Notificações desativadas neste dispositivo.',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível desativar as notificações.',
      });
    } finally {
      setBusy(false);
    }
  };

  const isActive = env.isEnabledLocally && env.permission === 'granted';
  const isDenied = env.permission === 'denied';

  return (
    <>
      <button
        type="button"
        onClick={() => {
          refreshEnv();
          setFeedback(null);
          setModalOpen(true);
        }}
        title={
          isActive
            ? 'Notificações ativas neste dispositivo'
            : 'Configurar notificações'
        }
        aria-label={
          isActive ? 'Notificações ativas' : 'Configurar notificações'
        }
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 ${
          isActive
            ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
            : isDenied
            ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
        }`}
      >
        {isActive ? (
          <BellRing className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
        ) : isDenied ? (
          <BellOff className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
        ) : (
          <Bell className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
        )}
        <span className="hidden sm:inline">
          {isActive ? 'Avisos ativos' : 'Notificações'}
        </span>
      </button>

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

      {modalOpen && (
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
                    isActive
                      ? 'bg-teal-50 border-teal-200 text-teal-700'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  {isActive ? (
                    <BellRing className="w-4 h-4" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3
                    id="push-modal-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    Notificações do Escala TIOP
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isActive
                      ? 'Ativadas neste dispositivo'
                      : isDenied
                      ? 'Bloqueadas nas configurações do navegador'
                      : 'Desativadas neste dispositivo'}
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

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs text-slate-700">
              <div className="font-semibold text-slate-800">
                Avisos automáticos enviados por volta das 12h (Brasília):
              </div>
              <ul className="space-y-1.5 text-slate-600 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono text-teal-700 font-semibold">
                    •
                  </span>
                  <span>
                    <strong className="text-slate-800 font-medium">
                      Véspera de serviço:
                    </strong>{' '}
                    lembrete quando você estiver escalado na SUP no dia seguinte.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono text-teal-700 font-semibold">
                    •
                  </span>
                  <span>
                    <strong className="text-slate-800 font-medium">
                      Indisponibilidade prevista:
                    </strong>{' '}
                    alerta a 60 dias do início caso ainda não tenha sido
                    confirmada.
                  </span>
                </li>
              </ul>
            </div>

            {env.needsIOSInstall ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-2 leading-relaxed">
                <div className="font-semibold">
                  Instale o app no iPhone/iPad primeiro
                </div>
                <p>
                  No iOS, as notificações só funcionam quando o Escala TIOP é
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

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Fechar
              </button>

              {!env.needsIOSInstall && env.hasVapidKey && !isDenied && (
                isActive ? (
                  <button
                    type="button"
                    onClick={handleDisable}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5" />
                    )}
                    <span>Desativar neste dispositivo</span>
                  </button>
                ) : (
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
                )
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

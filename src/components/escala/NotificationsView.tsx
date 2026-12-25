import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCircle2,
  Loader2,
  Share,
  Smartphone,
} from 'lucide-react';
import type {
  NotificationPreferenceKey,
  NotificationPreferencesMap,
} from '../../types/escala';
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushEnvironment,
  subscribePushStateChanged,
  type PushEnvironmentInfo,
} from '../../lib/notifications';

interface NotificationsViewProps {
  uid: string;
  email: string;
  legenda: string;
  memberId?: string;
  userLabel: string;
  isAdmin: boolean;
  isSimulated: boolean;
  preferences: NotificationPreferencesMap;
  isLoadingPreferences: boolean;
  onUpdatePreferences: (
    next: NotificationPreferencesMap,
    logMessage: string
  ) => Promise<void>;
  onLogDeviceChange: (logMessage: string) => Promise<void>;
}

interface PreferenceItemMeta {
  key: NotificationPreferenceKey;
  label: string;
  description: string;
  adminOnly?: boolean;
}

const PREFERENCE_ITEMS: PreferenceItemMeta[] = [
  {
    key: 'duty_tomorrow',
    label: 'Serviço no dia seguinte',
    description:
      'Lembrete na véspera (a partir das 07h) quando você estiver escalado para serviço 24h.',
  },
  {
    key: 'schedule_draft',
    label: 'Nova escala em rascunho',
    description:
      'Aviso quando uma nova competência mensal entra em fase de montagem (rascunho).',
  },
  {
    key: 'schedule_published',
    label: 'Escala publicada',
    description:
      'Aviso quando a escala mensal do seu efetivo é oficialmente publicada.',
  },
  {
    key: 'schedule_published_edit',
    label: 'Alteração manual em escala publicada',
    description:
      'Aviso quando um serviço seu for incluído ou removido manualmente após a publicação.',
  },
  {
    key: 'permuta_decision',
    label: 'Permutas (decisão, cancelamento e reversão)',
    description:
      'Aviso quando uma permuta em que você está envolvido for aprovada, recusada, cancelada ou desfeita.',
  },
  {
    key: 'permuta_request',
    label: 'Solicitações de permuta da equipe',
    description:
      'Aviso quando um supervisor do seu efetivo solicita ou cancela uma permuta pendente de análise.',
    adminOnly: true,
  },
  {
    key: 'unavailability_60d',
    label: 'Indisponibilidade prevista sem confirmação (60 dias)',
    description:
      'Lembrete quando uma indisponibilidade sua ainda estiver como Prevista faltando 60 dias ou menos.',
  },
  {
    key: 'unavailability_updates',
    label: 'Indisponibilidades (lançamento, alteração e exclusão)',
    description:
      'Aviso quando sua indisponibilidade for alterada pela chefia ou (para escalantes/admins) quando um supervisor lançar ou editar uma indisponibilidade.',
  },
];

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  uid,
  email,
  legenda,
  memberId,
  userLabel,
  isAdmin,
  isSimulated,
  preferences,
  isLoadingPreferences,
  onUpdatePreferences,
  onLogDeviceChange,
}) => {
  const [env, setEnv] = useState<PushEnvironmentInfo>(() =>
    getPushEnvironment()
  );
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceFeedback, setDeviceFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [prefsFeedback, setPrefsFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const refreshEnv = () => {
    setEnv(getPushEnvironment());
  };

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
  const canToggleDevice =
    !isSimulated &&
    env.isBrowserSupported &&
    !env.needsIOSInstall &&
    env.hasVapidKey &&
    !isDenied;

  const visibleItems = PREFERENCE_ITEMS.filter(
    (item) => !item.adminOnly || isAdmin
  );

  const enabledCount = visibleItems.filter(
    (item) => preferences[item.key] !== false
  ).length;
  const allEnabled = enabledCount === visibleItems.length;
  const noneEnabled = enabledCount === 0;

  const handleEnableDevice = async () => {
    if (isSimulated) return;
    setDeviceBusy(true);
    setDeviceFeedback(null);
    try {
      await enablePushNotifications({ uid, email, legenda, memberId, userLabel });
      refreshEnv();
      await onLogDeviceChange('Ativou notificações push neste dispositivo.');
      setDeviceFeedback({
        type: 'success',
        message: 'Notificações ativadas neste dispositivo.',
      });
    } catch (err: unknown) {
      refreshEnv();
      setDeviceFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível ativar as notificações neste dispositivo.',
      });
    } finally {
      setDeviceBusy(false);
    }
  };

  const handleDisableDevice = async () => {
    if (isSimulated) return;
    setDeviceBusy(true);
    setDeviceFeedback(null);
    try {
      await disablePushNotifications();
      refreshEnv();
      await onLogDeviceChange('Desativou notificações push neste dispositivo.');
      setDeviceFeedback({
        type: 'success',
        message: 'Notificações desativadas neste dispositivo.',
      });
    } catch (err: unknown) {
      refreshEnv();
      setDeviceFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível desativar as notificações neste dispositivo.',
      });
    } finally {
      setDeviceBusy(false);
    }
  };

  const handleTogglePreference = async (item: PreferenceItemMeta) => {
    if (isSimulated || savingKey || isLoadingPreferences) return;
    const currentVal = preferences[item.key] !== false;
    const nextVal = !currentVal;
    const nextPrefs: NotificationPreferencesMap = {
      ...preferences,
      [item.key]: nextVal,
    };
    const logMessage = `${
      nextVal ? 'Ativou' : 'Desativou'
    } a notificação "${item.label}".`;

    setSavingKey(item.key);
    setPrefsFeedback(null);
    try {
      await onUpdatePreferences(nextPrefs, logMessage);
    } catch (err: unknown) {
      setPrefsFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível salvar a preferência de notificação.',
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handleBulkToggle = async (enableAll: boolean) => {
    if (isSimulated || savingKey || isLoadingPreferences) return;
    const nextPrefs: NotificationPreferencesMap = { ...preferences };
    for (const item of visibleItems) {
      nextPrefs[item.key] = enableAll;
    }
    const logMessage = enableAll
      ? 'Ativou todas as preferências de notificações.'
      : 'Desativou todas as preferências de notificações.';

    setSavingKey(enableAll ? '__all_on__' : '__all_off__');
    setPrefsFeedback(null);
    try {
      await onUpdatePreferences(nextPrefs, logMessage);
      setPrefsFeedback({
        type: 'success',
        message: enableAll
          ? 'Todas as notificações foram ativadas.'
          : 'Todas as notificações foram desativadas.',
      });
    } catch (err: unknown) {
      setPrefsFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível atualizar as preferências.',
      });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              Notificações
            </h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed max-w-2xl">
              Gerencie o recebimento de avisos neste dispositivo e escolha
              quais eventos do Escala SATEC você deseja receber.
            </p>
          </div>
        </div>
      </div>

      {isSimulated && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Você está em modo de simulação. As configurações de notificações são
            vinculadas à sua conta autenticada e ficam bloqueadas para edição
            enquanto visualiza como outro usuário.
          </p>
        </div>
      )}

      {/* Card 1: Dispositivo Atual */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-4 h-4 text-teal-700 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Notificações neste dispositivo
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Registre este aparelho ou navegador para receber avisos push do
                sistema.
              </p>
            </div>
          </div>
          <span
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
              isActive
                ? 'bg-teal-50 border-teal-200 text-teal-800'
                : isDenied
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {isActive
              ? 'Ativo neste dispositivo'
              : isDenied
              ? 'Bloqueado no navegador'
              : 'Não ativado'}
          </span>
        </div>

        <div className="p-6 space-y-4 text-xs text-slate-600">
          {env.needsIOSInstall ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900 space-y-1.5 leading-relaxed">
              <div className="font-semibold">
                Instale o app no iPhone/iPad primeiro
              </div>
              <p>
                No iOS, as notificações push só funcionam quando o Escala SATEC
                é aberto pela Tela de Início: toque em{' '}
                <strong className="inline-flex items-center gap-1">
                  Compartilhar
                  <Share className="w-3 h-3 inline" />
                </strong>{' '}
                no Safari e selecione{' '}
                <strong>Adicionar à Tela de Início</strong>.
              </p>
            </div>
          ) : !env.isBrowserSupported ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-slate-700 leading-relaxed">
              Este navegador não oferece suporte a notificações push (Web Push).
              Acesse por um navegador compatível ou instale o aplicativo no
              celular para ativar.
            </div>
          ) : !env.hasVapidKey ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900 leading-relaxed">
              A chave pública de Web Push (
              <code className="font-mono">VITE_FIREBASE_VAPID_KEY</code>) ainda
              não está configurada neste ambiente. Assim que for adicionada ao
              deploy, você poderá ativar os avisos por aqui.
            </div>
          ) : isDenied ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-800 leading-relaxed">
              As notificações estão bloqueadas pelo navegador. Para liberar,
              abra as permissões deste site na barra de endereço ou nas
              configurações do aparelho, permita <strong>Notificações</strong> e
              retorne a esta tela.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 leading-relaxed max-w-xl">
                {isActive ? (
                  <>
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                      <span>Este dispositivo está registrado no sistema.</span>
                    </div>
                    <p>
                      Você receberá os avisos habilitados na lista abaixo. Caso
                      não queira mais receber notificações neste aparelho, você
                      pode desativá-lo a qualquer momento.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Dispositivo ainda não registrado.</span>
                    </div>
                    <p>
                      Ative para registrar este navegador ou celular no Escala
                      SATEC e receber lembretes de serviço, escalas e permutas.
                    </p>
                  </>
                )}
              </div>

              <div className="shrink-0">
                {isActive ? (
                  <button
                    type="button"
                    onClick={handleDisableDevice}
                    disabled={deviceBusy || !canToggleDevice}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {deviceBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5" />
                    )}
                    <span>Desativar neste dispositivo</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleEnableDevice}
                    disabled={deviceBusy || !canToggleDevice}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {deviceBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Ativar notificações neste dispositivo</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {deviceFeedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                deviceFeedback.type === 'success'
                  ? 'border-teal-200 bg-teal-50 text-teal-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {deviceFeedback.message}
            </div>
          )}
        </div>
      </section>

      {/* Card 2: Preferências de Avisos */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Preferências de avisos
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Por padrão, todas vêm ativadas e valem para todos os seus
              dispositivos. Desligue as que não quiser receber.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleBulkToggle(true)}
              disabled={
                isSimulated ||
                isLoadingPreferences ||
                Boolean(savingKey) ||
                allEnabled
              }
              className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Ativar todas
            </button>
            <button
              type="button"
              onClick={() => handleBulkToggle(false)}
              disabled={
                isSimulated ||
                isLoadingPreferences ||
                Boolean(savingKey) ||
                noneEnabled
              }
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Desativar todas
            </button>
          </div>
        </div>

        {prefsFeedback && (
          <div className="px-6 pt-4">
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                prefsFeedback.type === 'success'
                  ? 'border-teal-200 bg-teal-50 text-teal-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {prefsFeedback.message}
            </div>
          </div>
        )}

        {isLoadingPreferences ? (
          <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
            <span>Carregando suas preferências...</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleItems.map((item) => {
              const checked = preferences[item.key] !== false;
              const isItemSaving =
                savingKey === item.key ||
                savingKey === '__all_on__' ||
                savingKey === '__all_off__';
              return (
                <div
                  key={item.key}
                  className="px-6 py-4 flex items-start justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {item.label}
                      </span>
                      {item.adminOnly && (
                        <span className="text-[10px] font-medium text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                          Chefia / Escalante
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
                    <span
                      className={`text-[11px] font-medium tabular-nums w-12 text-right ${
                        checked ? 'text-teal-700' : 'text-slate-400'
                      }`}
                    >
                      {checked ? 'Ativa' : 'Deslig.'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={item.label}
                      disabled={isSimulated || Boolean(savingKey)}
                      onClick={() => handleTogglePreference(item)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                        checked ? 'bg-teal-700' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          checked ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                    {isItemSaving && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="px-6 py-3.5 bg-slate-50/70 border-t border-slate-200 text-[11px] text-slate-500 leading-relaxed">
          Os envios automáticos são processados a cada 30 minutos (das 07h às
          23h, horário de Brasília). Todas as alterações nas suas configurações
          de notificações ficam registradas em log.
        </div>
      </section>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  CalendarDays,
  Printer,
  ShieldCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PWAInstallButton } from './PWAInstallButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
  maintenanceMode?: boolean;
}

export const SignedOutLanding: React.FC<SignedOutLandingProps> = ({
  onSignIn,
  isSigningIn,
  notice,
  maintenanceMode = false,
}) => {
  const [showAbout, setShowAbout] = useState(false);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as { landingView?: string } | null;
      setShowAbout(state?.landingView === 'about');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleOpenAbout = () => {
    window.history.pushState({ landingView: 'about' }, '');
    setShowAbout(true);
  };

  const handleCloseAbout = () => {
    const state = window.history.state as { landingView?: string } | null;
    if (state?.landingView === 'about') {
      window.history.back();
    } else {
      setShowAbout(false);
    }
  };

  if (showAbout) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
        <header className="border-b border-slate-200 bg-white">
          <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-6">
            <button
              type="button"
              onClick={handleCloseAbout}
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 rounded-md"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Voltar para o login</span>
            </button>

            <span className="text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Escala SATEC
            </span>

            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
            >
              {isSigningIn ? 'Conectando...' : 'Entrar com Google'}
            </button>
          </div>
        </header>

        <main className="flex-1">
          <section className="max-w-5xl mx-auto px-6 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
              <div className="lg:col-span-7">
                <p className="text-xs font-medium text-teal-700 mb-3">
                  SATEC · Gestão Multi-Mês de Escala de Serviço
                </p>

                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]">
                  Gestão completa da escala de serviço em um único sistema web
                </h1>

                <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
                  Substitua planilhas mensais isoladas por um painel único para
                  planejar cotas no Quantitativo, montar a escala com detecção
                  automática de conflitos e virada de mês, gerar saída CRTEC,
                  imprimir e publicar turnos direto no Google Calendar.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <GoogleSignInButton
                    onClick={onSignIn}
                    disabled={isSigningIn}
                    label={
                      isSigningIn ? 'Conectando...' : 'Entrar com Google'
                    }
                  />
                  <span className="text-xs text-slate-500">
                    Use o Gmail cadastrado na equipe para acessar
                  </span>
                </div>

                {notice && (
                  <div
                    role="alert"
                    className="mt-5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-red-800 text-sm flex items-start gap-2.5 max-w-xl"
                  >
                    <AlertCircle
                      className="w-4 h-4 mt-0.5 shrink-0 text-red-600"
                      aria-hidden="true"
                    />
                    <span>{notice}</span>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5">
                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
                    <span className="text-sm font-semibold text-slate-900">
                      Fluxo operacional integrado
                    </span>
                    <span className="text-xs text-slate-500">
                      Visão geral
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    <div className="flex items-start gap-3 pb-4">
                      <CalendarDays
                        className="w-4 h-4 text-teal-700 mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <div className="text-sm font-medium text-slate-900">
                          Multi-mês com virada automática
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                          Verifica folgas e dobras nos últimos dias do mês
                          anterior automaticamente.
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 py-4">
                      <ArrowLeftRight
                        className="w-4 h-4 text-teal-700 mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <div className="text-sm font-medium text-slate-900">
                          Indisponibilidades (Previsto / Confirmado)
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                          Supervisores informam seus períodos diretamente como
                          previstos ou confirmados, com reflexo imediato na
                          escala.
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 pt-4">
                      <Printer
                        className="w-4 h-4 text-teal-700 mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <div className="text-sm font-medium text-slate-900">
                          CRTEC, Impressão e Google Calendar
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                          Traduz legendas para o CRTEC, gera PDF oficial e cria
                          eventos nas agendas da equipe.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="border-t border-slate-200 bg-white py-12">
            <div className="max-w-5xl mx-auto px-6 grid grid-cols-1 md:grid-cols-3 gap-8">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  01. Auditoria em tempo real
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Alertas imediatos para dobra, conflito com Missão (MIS),
                  Indisponibilidade (IND) e Expediente/Instrução, além de
                  snapshot congelado da versão Original.
                </p>
              </div>

              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Users
                    className="w-4 h-4 text-teal-700 shrink-0"
                    aria-hidden="true"
                  />
                  <span>02. Portal para os supervisores</span>
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Cada militar autorizado acessa com seu próprio Gmail para ver
                  seus turnos, carga horária e enviar pedidos de troca ou
                  indisponibilidade.
                </p>
              </div>

              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <ShieldCheck
                    className="w-4 h-4 text-teal-700 shrink-0"
                    aria-hidden="true"
                  />
                  <span>03. Controle de acesso seguro</span>
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Apenas o escalante altera a escala oficial, parâmetros e
                  efetivo. Dados pessoais como telefone e SARAM ficam isolados
                  por perfil.
                </p>
              </div>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center px-6 py-12">
      <main className="w-full max-w-[380px]">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-8 sm:p-9 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="flex flex-col items-center text-center">
            <div className="w-11 h-11 rounded-xl bg-blue-700 text-white flex items-center justify-center mb-5">
              <CalendarDays className="w-5 h-5" aria-hidden="true" />
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Escala SATEC
            </h1>
            <p className="mt-1.5 text-xs text-slate-500">
              SATEC · Gestão de Escala de Serviço
            </p>
          </div>

          <div className="my-7 border-t border-slate-100" />

          <div className="space-y-4">
            {maintenanceMode && (
              <div
                role="status"
                className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-xs leading-relaxed flex items-start gap-2.5"
              >
                <Wrench
                  className="w-4 h-4 mt-0.5 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <span>
                  <strong>Sistema em manutenção.</strong> Acesso temporariamente
                  restrito à administração.
                </span>
              </div>
            )}

            <p className="text-sm text-slate-600 text-center leading-relaxed">
              Entre com sua conta Google autorizada para acessar o sistema.
            </p>

            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isSigningIn}
              label={isSigningIn ? 'Conectando...' : 'Entrar com Google'}
              className="w-full"
            />

            {notice && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-800 text-xs leading-relaxed flex items-start gap-2"
              >
                <AlertCircle
                  className="w-4 h-4 mt-0.5 shrink-0 text-red-600"
                  aria-hidden="true"
                />
                <span>{notice}</span>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-xs text-slate-400">
          <span>Acesso restrito ao efetivo cadastrado</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={handleOpenAbout}
            className="text-teal-700 hover:text-teal-800 hover:underline font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 rounded"
          >
            Saiba mais
          </button>
        </div>

        <div className="mt-3 flex justify-center">
          <PWAInstallButton variant="subtle" />
        </div>
      </main>
    </div>
  );
};

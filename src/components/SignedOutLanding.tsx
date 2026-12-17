import React from 'react';
import {
  CalendarDays,
  ShieldCheck,
  AlertCircle,
  Users,
  Printer,
  ArrowLeftRight,
} from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export const SignedOutLanding: React.FC<SignedOutLandingProps> = ({
  onSignIn,
  isSigningIn,
  notice,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Three-Zone Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Escala TIOP
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#recursos"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Recursos
            </a>
            <a
              href="#regras"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Auditoria
            </a>
            <a
              href="#acesso"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Acesso da equipe
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {isSigningIn ? 'Conectando...' : 'Entrar com Google'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        <section className="max-w-6xl mx-auto px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-xs font-medium text-teal-700 mb-3">
                Supervisão TIOP · CINDACTA I · Gestão Multi-Mês
              </p>

              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]">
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
                    isSigningIn ? 'Abrindo login Google...' : 'Entrar com Google'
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
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                  <span>{notice}</span>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 flex">
              <div className="w-full rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
                    <span className="text-sm font-semibold text-slate-900">
                      Fluxo operacional integrado
                    </span>
                    <span className="text-xs text-slate-500">
                      Arquitetura do sistema
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    <div className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                      <CalendarDays className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-slate-900">
                          Multi-mês com virada automática
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          Verifica folgas e dobras nos últimos dias do mês
                          anterior automaticamente.
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                      <ArrowLeftRight className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-slate-900">
                          Indisponibilidades e trocas
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          Supervisores enviam pedidos pelo sistema e o escalante
                          aprova com um clique.
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                      <Printer className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-slate-900">
                          CRTEC, Impressão e Google Calendar
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          Traduz legendas para o CRTEC, gera PDF oficial e cria
                          eventos nas agendas da equipe.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 text-xs text-slate-500">
                  Faça login com sua conta Google para abrir o painel da escala.
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          id="recursos"
          className="border-t border-slate-200 bg-white py-12"
        >
          <div className="max-w-6xl mx-auto px-6 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div id="regras">
              <h2 className="text-base font-semibold text-slate-900">
                01. Auditoria em tempo real
              </h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Alertas imediatos para dobra, conflito com Missão (MIS),
                Indisponibilidade (IND) e Expediente/Instrução, além de snapshot
                congelado da versão Original.
              </p>
            </div>

            <div id="acesso">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-700 shrink-0" />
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
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                <span>03. Controle de acesso seguro</span>
              </h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Apenas o escalante altera a escala oficial, parâmetros e
                efetivo. Dados pessoais como telefone e SARAM ficam isolados por
                perfil.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};

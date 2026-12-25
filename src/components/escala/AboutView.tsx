import React from 'react';
import {
  ArrowLeftRight,
  Bell,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CalendarRange,
  CheckCircle2,
  DatabaseBackup,
  ExternalLink,
  Info,
  Lock,
  Printer,
  Server,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Users,
} from 'lucide-react';
import firebaseConfig from '../../../firebase-applet-config.json';
import packageJson from '../../../package.json';
import type { Service24hConfig } from '../../types/escala';

interface AboutViewProps {
  service24hConfig: Service24hConfig;
  isAdmin: boolean;
  isSuperAdmin: boolean;
}

export const AboutView: React.FC<AboutViewProps> = ({
  service24hConfig,
  isAdmin,
  isSuperAdmin,
}) => {
  const maxSvc = Math.max(1, Math.round(service24hConfig.maxSvc || 7));
  const minRest = Math.max(1, Math.round(service24hConfig.minRestShifts || 2));
  const currentRoleLabel = isSuperAdmin
    ? 'Administrador'
    : isAdmin
    ? 'Escalante'
    : 'Supervisor';

  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const hostingUrl = `https://${projectId}.web.app`;
  const firestoreBaseUrl = `https://console.firebase.google.com/project/${projectId}/firestore/databases/${encodeURIComponent(
    databaseId
  )}`;

  const sections = [
    { id: 'perfis', label: 'Perfis de acesso' },
    { id: 'fluxo', label: 'Fluxo mensal' },
    { id: 'regras', label: 'Regras e cálculos' },
    { id: 'permutas', label: 'Permutas' },
    { id: 'efetivo', label: 'Efetivo e histórico' },
    { id: 'impressao', label: 'Impressão' },
    { id: 'notificacoes', label: 'Notificações' },
    { id: 'dicas', label: 'App e backup' },
    ...(isSuperAdmin
      ? [{ id: 'tecnica', label: 'Informações técnicas' }]
      : []),
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
              <Info className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                Sobre o Escala SATEC
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Versão:{' '}
                <span className="font-mono font-semibold text-slate-700 tabular-nums">
                  {packageJson.version}
                </span>
              </p>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed max-w-2xl">
                Guia de referência rápida sobre o funcionamento, regras de
                cálculo e rotinas operacionais da escala de serviço 24h de
                Supervisor de Dia à TCST (efetivos <strong>SUP COM</strong> e{' '}
                <strong>SUP IOP</strong>).
              </p>
            </div>
          </div>

          <div className="text-right text-xs">
            <span className="text-slate-500 block">Seu perfil atual</span>
            <span className="font-semibold text-teal-800">
              {currentRoleLabel}
            </span>
          </div>
        </div>

        {/* Quick Anchor Index */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-slate-500 mr-1">
            Ir para:
          </span>
          {sections.map((sec) => (
            <a
              key={sec.id}
              href={`#sobre-${sec.id}`}
              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-teal-50 hover:text-teal-800 border border-slate-200 hover:border-teal-200 rounded-md transition-colors"
            >
              {sec.label}
            </a>
          ))}
        </div>
      </div>

      {/* 1. Perfis de Acesso */}
      <section
        id="sobre-perfis"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Perfis de acesso e permissões
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              O acesso é feito via conta Google (Gmail) previamente cadastrada no
              efetivo.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-5 w-40">Perfil</th>
                <th className="py-2.5 px-5">O que pode fazer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className={!isAdmin ? 'bg-teal-50/40' : ''}>
                <td className="py-3 px-5 font-semibold text-slate-900 align-top whitespace-nowrap">
                  Supervisor
                  {!isAdmin && (
                    <span className="block text-[10px] font-medium text-teal-700 mt-0.5">
                      (seu perfil)
                    </span>
                  )}
                </td>
                <td className="py-3 px-5 text-slate-600 leading-relaxed">
                  Consulta seus serviços na <strong>Home</strong> e na{' '}
                  <strong>Escala</strong>, informa e edita suas próprias{' '}
                  <strong>Indisponibilidades</strong>, solicita{' '}
                  <strong>Permutas</strong> (para análise da chefia), registra{' '}
                  <strong>ciência</strong> de permutas aprovadas ou recusadas,
                  gerencia suas preferências em <strong>Notificações</strong> e
                  visualiza as abas <strong>Impressão</strong> e{' '}
                  <strong>Configurações</strong> (somente leitura).
                </td>
              </tr>
              <tr className={isAdmin && !isSuperAdmin ? 'bg-teal-50/40' : ''}>
                <td className="py-3 px-5 font-semibold text-slate-900 align-top whitespace-nowrap">
                  Escalante
                  {isAdmin && !isSuperAdmin && (
                    <span className="block text-[10px] font-medium text-teal-700 mt-0.5">
                      (seu perfil)
                    </span>
                  )}
                </td>
                <td className="py-3 px-5 text-slate-600 leading-relaxed">
                  Possui todas as funções do Supervisor para o seu efetivo (
                  <strong>SUP COM</strong> ou <strong>SUP IOP</strong>), além de
                  usar a <strong>Prévia</strong> (planejamento de 12 meses),
                  criar ou excluir a última competência mensal, definir cotas no{' '}
                  <strong>Quantitativo</strong>, montar e editar a escala em{' '}
                  <strong>Escalar</strong>, gerenciar indisponibilidades da
                  equipe, <strong>aprovar, recusar ou desfazer permutas</strong>{' '}
                  solicitadas, publicar no <strong>Google Agenda</strong> e
                  ajustar parâmetros da unidade e do Serviço 24h.
                </td>
              </tr>
              <tr className={isSuperAdmin ? 'bg-teal-50/40' : ''}>
                <td className="py-3 px-5 font-semibold text-slate-900 align-top whitespace-nowrap">
                  Administrador
                  {isSuperAdmin && (
                    <span className="block text-[10px] font-medium text-teal-700 mt-0.5">
                      (seu perfil)
                    </span>
                  )}
                </td>
                <td className="py-3 px-5 text-slate-600 leading-relaxed">
                  Acesso integral ao sistema: tudo do Escalante, mais cadastro,
                  edição, ordenação de antiguidade e exclusão lógica de usuários,
                  gestão de <strong>Alterações Programadas</strong> do efetivo,{' '}
                  <strong>Backup / Restauração</strong> da base de dados e
                  auditoria completa na aba <strong>Logs</strong>.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Fluxo Mensal da Escala */}
      <section
        id="sobre-fluxo"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <CalendarDays className="w-4 h-4 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Fluxo mensal de elaboração da escala
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sequência recomendada desde o planejamento antecipado até a
              publicação oficial.
            </p>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <CalendarRange className="w-4 h-4 text-teal-700 shrink-0" />
              <span>1. Prévia (Horizonte de 12 meses)</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Permite antecipar buracos nos meses futuros considerando apenas os
              supervisores <strong>Fixos</strong>, indisponibilidades já
              lançadas e eventuais movimentações programadas. Possui simulador
              temporário de cursos, férias e missões (sem alterar o banco) e
              exibe a disponibilidade do pessoal de Expediente para apoio.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <SlidersHorizontal className="w-4 h-4 text-teal-700 shrink-0" />
              <span>2. Criar mês e fechar o Quantitativo</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Ao clicar em <strong>+ Novo mês</strong>, o sistema congela a foto
              do efetivo daquele mês e calcula automaticamente as cotas dos{' '}
              <strong>Fixos</strong>, deixando o <strong>Expediente</strong>{' '}
              zerado. No <strong>Quantitativo</strong>, o escalante distribui os
              eventuais buracos no expediente até zerar o saldo de cobertura.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
              <span>3. Montar a Escala Mensal</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              A grade de montagem libera assim que o quantitativo do rascunho
              estiver fechado (saldo <strong>0</strong>). O botão{' '}
              <strong>Distribuir</strong> preenche automaticamente os dias em
              aberto preservando o que já foi escolhido, respeitando
              indisponibilidades, vésperas, folga mínima (inclusive nos
              primeiros dias após a virada do mês) e equilíbrio de fins de
              semana. Na aba <strong>Escala</strong> e no cartão de supervisão
              da Home, <strong>SUP COM</strong> aparece primeiro (em azul) e{' '}
              <strong>SUP IOP</strong> em seguida (em verde).
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Share2 className="w-4 h-4 text-teal-700 shrink-0" />
              <span>4. Publicar (Google Agenda)</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Na aba <strong>Publicar</strong>, o escalante envia os turnos do
              seu efetivo para as respectivas agendas do Google Calendar (
              <strong>Convite</strong> e <strong>Escala</strong>), gera arquivo{' '}
              <strong>.ICS</strong> e marca a competência como{' '}
              <strong>Publicada</strong>. Na virada do mês, escalas anteriores
              ao mês imediatamente anterior são arquivadas automaticamente e
              deixam de aparecer nos seletores de mês (mantendo visível a partir
              do mês anterior).
            </p>
          </div>
        </div>
      </section>

      {/* 3. Regras de Cálculo e Bloqueios */}
      <section
        id="sobre-regras"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <CalendarOff className="w-4 h-4 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Regras de cálculo, indisponibilidades e bloqueios
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Critérios aplicados automaticamente no Quantitativo, na Prévia e na
              validação de conflitos.
            </p>
          </div>
        </div>

        <div className="p-6 space-y-4 text-xs text-slate-600">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-2">
              <div className="font-semibold text-slate-900">
                Cálculo das cotas dos Fixos
              </div>
              <ul className="space-y-1.5 list-disc list-inside leading-relaxed">
                <li>
                  Cada supervisor <strong>Fixo</strong> parte da quantidade base
                  configurada (atualmente{' '}
                  <strong className="font-mono text-slate-900">{maxSvc}</strong>{' '}
                  serviços/mês).
                </li>
                <li>
                  Desconta <strong>1 serviço a cada 4 dias</strong> de
                  afastamento no mês (opção de alternar para 5 dias no
                  Quantitativo/Prévia).
                </li>
                <li>
                  Respeita o máximo físico de turnos possíveis no calendário com
                  folga mínima de{' '}
                  <strong className="font-mono text-slate-900">
                    {minRest} {minRest === 1 ? 'turno' : 'turnos'}
                  </strong>{' '}
                  ({minRest * 24}h).
                </li>
                <li>
                  O pessoal de <strong>Expediente</strong> inicia sempre com{' '}
                  <strong className="font-mono text-slate-900">0</strong> para
                  alocação manual de buracos.
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-2">
              <div className="font-semibold text-slate-900">
                Motivos de indisponibilidade
              </div>
              <div className="space-y-2 leading-relaxed">
                <div>
                  <span className="font-semibold text-emerald-800">
                    Contam como afastamento (geram desconto):
                  </span>{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    C
                  </span>{' '}
                  (Curso),{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    F
                  </span>{' '}
                  (Férias),{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    M
                  </span>{' '}
                  (Missão) e{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    A
                  </span>{' '}
                  (Atestado).
                </div>
                <div>
                  <span className="font-semibold text-slate-800">
                    Apenas bloqueiam a data (sem desconto na meta):
                  </span>{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    T
                  </span>{' '}
                  (TACF),{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    I
                  </span>{' '}
                  (Insp Sau),{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    P
                  </span>{' '}
                  (Pessoal) e{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    O
                  </span>{' '}
                  (Outro).
                </div>
                <div>
                  <span className="font-semibold text-amber-800">
                    Bloqueio de véspera (V):
                  </span>{' '}
                  <strong>Férias</strong>, <strong>Curso</strong> e{' '}
                  <strong>Missão</strong> bloqueiam também o dia imediatamente
                  anterior ao início do período.
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5 leading-relaxed">
            <div className="font-semibold text-slate-900">
              Situação dos lançamentos e exclusão de competência
            </div>
            <p>
              <strong>Previsto vs. Confirmado:</strong> lançamentos marcados como{' '}
              <em>Previsto</em> podem ser editados ou promovidos a{' '}
              <em>Confirmado</em> posteriormente; uma vez confirmados, não podem
              voltar para previsto.
            </p>
            <p>
              <strong>Exclusão de mês:</strong> na aba{' '}
              <strong>Escala Mensal</strong>, apenas a{' '}
              <strong>última competência criada</strong> pode ser excluída (para
              evitar quebrar a continuidade de virada entre meses). Se a escala
              já estiver publicada, exige confirmação digitando{' '}
              <span className="font-mono font-semibold text-slate-900">
                EXCLUIR
              </span>{' '}
              e oferece remoção automática dos eventos nas agendas do Google
              Calendar.
            </p>
          </div>
        </div>
      </section>

      {/* 4. Permutas */}
      <section
        id="sobre-permutas"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <ArrowLeftRight className="w-4 h-4 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Permutas (Simples e Casada)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Trocas de serviço com atualização automática da tabela e da agenda.
            </p>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 leading-relaxed">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">
              Solicitação e modalidades aceitas
            </div>
            <p>
              <strong>Simples:</strong> transfere um serviço de um supervisor
              escalado para outro supervisor disponível do mesmo efetivo naquela
              data.
            </p>
            <p>
              <strong>Casada:</strong> troca mútua de dois serviços entre dois
              supervisores do mesmo efetivo dentro do <strong>mesmo mês</strong>
              .
            </p>
            <p>
              Toda permuta é registrada como <strong>solicitação</strong> com o
              campo <strong>Solicitante</strong>. Ao solicitar, a chefia entende
              que as partes envolvidas já estão cientes e de acordo com a troca.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">
              Aprovação da chefia, ciência e Google Agenda
            </div>
            <p>
              O pedido aparece na <strong>Home</strong> e na aba{' '}
              <strong>Permutas</strong> para o respectivo{' '}
              <strong>Administrador e Escalante</strong> do efetivo aprovar ou
              recusar.
            </p>
            <p>
              <strong>Se aprovada:</strong> aplica a troca na escala, atualiza
              os dias alterados no <strong>Google Agenda</strong> (em escalas já
              publicadas) e notifica todos os envolvidos para confirmação de{' '}
              <strong>ciência</strong>. <strong>Se recusada:</strong> notifica
              os envolvidos para ciência. Todas as etapas ficam registradas em{' '}
              <strong>Logs</strong>.
            </p>
          </div>
        </div>
      </section>

      {/* 5. Efetivo, Movimentações e Histórico */}
      <section
        id="sobre-efetivo"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <Users className="w-4 h-4 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Efetivo por mês, movimentações programadas e exclusão lógica
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Integridade histórica mesmo com mudanças de legenda, graduação ou
              saída de militares.
            </p>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 leading-relaxed">
          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Lock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>Foto congelada do mês</span>
            </div>
            <p>
              Cada escala mensal guarda a foto exata do efetivo daquela
              competência (legenda, graduação, nome e se era Fixo ou
              Expediente). Alterações futuras não distorcem escalas anteriores.
              Em rascunhos, é possível atualizar a foto se houver mudança antes
              da publicação.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <CalendarClock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>Histórico e Alterações Programadas</span>
            </div>
            <p>
              Permite agendar saídas, entrada/saída de Fixo, mudança de legenda,
              efetivo ou promoção para datas futuras. A <strong>Prévia</strong>{' '}
              e a criação de novos meses já consideram esses agendamentos; o
              card <strong>Histórico</strong> em <strong>Configurações</strong>{' '}
              lista apenas as alterações <strong>agendadas</strong> (ocultando
              as já executadas).
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Users className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>Exclusão lógica (Excluso)</span>
            </div>
            <p>
              Excluir um usuário marca o registro como <em>Excluso</em>,
              revogando imediatamente o acesso ao sistema e ocultando-o da lista
              ativa, sem apagar o histórico de escalas, indisponibilidades ou
              permutas. Se necessário, pode ser reativado em{' '}
              <strong>Configurações</strong>.
            </p>
          </div>
        </div>
      </section>

      {/* 6. Impressão Oficial Unificada */}
      <section
        id="sobre-impressao"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <Printer className="w-4 h-4 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Impressão oficial (efetivos unificados)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              A aba Impressão consolida automaticamente os dados de ambos os
              efetivos (COM e IOP).
            </p>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 leading-relaxed">
          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="font-semibold text-slate-900">
              Folha de Escala (Supervisor de Dia à TCST)
            </div>
            <p>
              Exibe lado a lado as colunas de <strong>COM</strong> e{' '}
              <strong>IOP</strong>, separa <strong>EXP</strong> (expediente) e{' '}
              <strong>FORA</strong> (indisponíveis), preenche o escalante com o
              militar mais antigo e inclui as assinaturas do{' '}
              <strong>Chefe da TCST</strong>, <strong>Chefe da TIOP</strong> e{' '}
              <strong>Chefe da CTR</strong>.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="font-semibold text-slate-900">
              Relação de Etapas
            </div>
            <p>
              Consolida os serviços dos dois efetivos em uma única folha,
              ordenados por <strong>antiguidade</strong>, com o quantitativo de
              etapas de alimentação do período.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-4 space-y-1.5">
            <div className="font-semibold text-slate-900">
              Adicional Noturno
            </div>
            <p>
              Lista automaticamente supervisores civis (graduação{' '}
              <strong>CV</strong> ou <strong>SC</strong>) de ambos os efetivos
              que cumpriram serviço no mês selecionado.
            </p>
          </div>
        </div>
      </section>

      {/* 6. Notificações Automáticas */}
      <section
        id="sobre-notificacoes"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <Bell className="w-4 h-4 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Notificações automáticas
            </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Gerencie o registro do dispositivo e escolha quais avisos deseja
                receber na aba <strong>Notificações</strong>.
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4 text-xs text-slate-600 leading-relaxed">
            <p>
              Quando o dispositivo ainda não está registrado, o alerta{' '}
              <strong>Ativar notificações</strong> aparece na barra superior;
              assim que ativado, o botão some e todo o controle passa para a aba{' '}
              <strong>Notificações</strong>. Por padrão, todos os avisos vêm
              ligados e podem ser desativados individualmente pelo usuário. A
              central verifica e envia alertas automaticamente{' '}
              <strong>a cada 30 minutos, das 07h às 23h</strong> (horário de
              Brasília):
            </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-1">
              <div className="font-semibold text-slate-900">
                Serviço no dia seguinte
              </div>
              <p>
                Lembrete enviado na véspera (a partir das 07h) ao supervisor
                escalado para o serviço 24h na SUP.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-1">
              <div className="font-semibold text-slate-900">
                Indisponibilidade prevista sem confirmação
              </div>
              <p>
                Lembrete ao supervisor quando há uma indisponibilidade ainda
                marcada como <strong>Prevista</strong> faltando 60 dias ou menos
                para começar.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-1">
              <div className="font-semibold text-slate-900">
                Permutas (solicitação, resposta e reversão)
              </div>
              <p>
                Avisa o respectivo admin e escalante do efetivo sobre novas
                solicitações ou cancelamentos, e notifica todos os envolvidos
                quando a troca é aprovada, recusada, cancelada ou desfeita.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-1">
              <div className="font-semibold text-slate-900">
                Nova escala em rascunho
              </div>
              <p>
                Avisa toda a equipe quando uma competência recém-criada entra em
                fase de montagem (passa de <strong>Aberta</strong> para{' '}
                <strong>Rascunho</strong>).
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-1">
              <div className="font-semibold text-slate-900">
                Escala publicada
              </div>
              <p>
                Avisa toda a equipe no momento em que a escala mensal é
                oficialmente publicada.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-1">
              <div className="font-semibold text-slate-900">
                Alteração manual em escala publicada
              </div>
              <p>
                Caso o escalante altere diretamente algum dia em uma escala já
                publicada, avisa apenas os supervisores que entraram ou saíram
                daqueles serviços.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-1 md:col-span-2">
              <div className="font-semibold text-slate-900">
                Indisponibilidades (lançamento, alteração e exclusão)
              </div>
              <p>
                Quando lançada ou alterada por um supervisor, avisa o
                escalante/admin do respectivo efetivo; quando lançada, alterada
                ou removida por um escalante/admin, avisa o militar afetado.
              </p>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            No iPhone/iPad, o iOS exige que o app seja adicionado à{' '}
            <strong>Tela de Início</strong> pelo Safari antes de ativar as
            notificações.
          </p>
        </div>
      </section>

      {/* 7. App instalável e Backup */}
      <section
        id="sobre-dicas"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <Smartphone className="w-4 h-4 text-teal-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Aplicativo instalável e backup
            </h3>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 leading-relaxed">
          <div className="flex items-start gap-3">
            <Smartphone className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-slate-900">
                Instalação no celular ou computador
              </div>
              <p className="mt-1">
                Você pode instalar o <strong>Escala SATEC</strong> na tela
                inicial do celular ou computador pelo botão na barra superior
                para acesso rápido como aplicativo.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <DatabaseBackup className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-slate-900">
                Backup de segurança e auditoria
              </div>
              <p className="mt-1">
                Todas as alterações relevantes ficam registradas na aba{' '}
                <strong>Logs</strong>. Administradores também dispõem da
                ferramenta de <strong>Backup da Base de Dados</strong> (em{' '}
                <strong>Configurações</strong>) para exportar e restaurar um
                arquivo JSON completo da base.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Informações Técnicas (somente Administrador) */}
      {isSuperAdmin && (
        <section
          id="sobre-tecnica"
          className="rounded-xl border border-slate-200 bg-white overflow-hidden scroll-mt-20"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Server className="w-4 h-4 text-teal-700 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Informações técnicas
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Hospedagem, banco de dados, cotas gratuitas, estimativa de
                  custo e atalhos de monitoramento.
                </p>
              </div>
            </div>
            <span className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-md">
              Visível apenas para Administrador
            </span>
          </div>

          <div className="p-6 space-y-5 text-xs text-slate-600">
            {/* Identificação do ambiente */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
                <span className="text-[11px] font-medium text-slate-500 block">
                  Publicação (Firebase Hosting)
                </span>
                <a
                  href={hostingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-xs font-semibold text-teal-800 hover:underline inline-flex items-center gap-1 break-all"
                >
                  <span>{hostingUrl}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
                <p className="text-[11px] text-slate-500">
                  Deploy automático via GitHub Actions ao enviar alterações para
                  a branch <span className="font-mono">main</span>.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
                <span className="text-[11px] font-medium text-slate-500 block">
                  Projeto Firebase / Google Cloud
                </span>
                <div className="font-mono text-xs font-semibold text-slate-900 break-all">
                  {projectId}
                </div>
                <p className="text-[11px] text-slate-500">
                  Hospeda o frontend, autenticação Google, Firestore e
                  notificações push (FCM).
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
                <span className="text-[11px] font-medium text-slate-500 block">
                  Banco de Dados (Cloud Firestore — ID)
                </span>
                <div className="font-mono text-[11px] font-semibold text-slate-900 break-all">
                  {databaseId}
                </div>
                <p className="text-[11px] text-slate-500">
                  Coleções: <span className="font-mono">settings</span>,{' '}
                  <span className="font-mono">service_24h</span>,{' '}
                  <span className="font-mono">efetivos</span>,{' '}
                  <span className="font-mono">roster</span>,{' '}
                  <span className="font-mono">roster_private</span>,{' '}
                  <span className="font-mono">roster_history</span>,{' '}
                  <span className="font-mono">team_members</span>,{' '}
                  <span className="font-mono">months</span>,{' '}
                  <span className="font-mono">unavailabilities</span>,{' '}
                  <span className="font-mono">permutas</span>,{' '}
                  <span className="font-mono">audit_logs</span>,{' '}
                  <span className="font-mono">push_tokens</span>,{' '}
                  <span className="font-mono">notification_preferences</span>,{' '}
                  <span className="font-mono">notifications_queue</span> e{' '}
                  <span className="font-mono">system</span>.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
                <span className="text-[11px] font-medium text-slate-500 block">
                  Automações (GitHub Actions)
                </span>
                <div className="text-xs font-semibold text-slate-900">
                  2 workflows configurados
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Deploy do Hosting e central única de notificações a cada 30
                  min entre 07h e 23h (Brasília), processando a fila pendente e
                  os lembretes do dia.
                </p>
              </div>
            </div>

            {/* Tabela de cotas e valores */}
            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-semibold text-slate-800">
                Cotas gratuitas e estimativa de custo
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-white">
                      <th className="py-2 px-4">Serviço</th>
                      <th className="py-2 px-4">Franquia gratuita</th>
                      <th className="py-2 px-4">Custo esperado / excedente</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        Firebase Hosting
                      </td>
                      <td className="py-2.5 px-4">
                        10 GB armazenamento · 360 MB/dia (~10 GB/mês) de
                        transferência
                      </td>
                      <td className="py-2.5 px-4">
                        <strong className="text-emerald-700">R$ 0,00</strong>{' '}
                        (PWA em cache consome poucos MB/mês)
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        Cloud Firestore
                      </td>
                      <td className="py-2.5 px-4">
                        50.000 leituras/dia · 20.000 gravações/dia · 20.000
                        exclusões/dia · 1 GiB armazenamento · 10 GiB/mês saída
                      </td>
                      <td className="py-2.5 px-4">
                        <strong className="text-emerald-700">R$ 0,00</strong>{' '}
                        (uso típico &lt; 5% da cota; excedente no Blaze: US$
                        0,06 / 100k leituras e US$ 0,18 / 100k gravações)
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        Firebase Auth e FCM
                      </td>
                      <td className="py-2.5 px-4">
                        Até 50.000 usuários ativos/mês (Auth) · notificações
                        push ilimitadas (FCM)
                      </td>
                      <td className="py-2.5 px-4">
                        <strong className="text-emerald-700">R$ 0,00</strong>
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        Google Calendar API
                      </td>
                      <td className="py-2.5 px-4">
                        1.000.000 requisições/dia
                      </td>
                      <td className="py-2.5 px-4">
                        <strong className="text-emerald-700">R$ 0,00</strong>
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        GitHub Actions
                      </td>
                      <td className="py-2.5 px-4">
                        Ilimitado (repo público) · 2.000 min/mês grátis em
                        repositório privado (Linux)
                      </td>
                      <td className="py-2.5 px-4">
                        <strong className="text-emerald-700">R$ 0,00</strong>{' '}
                        (os crons atuais consomem ~1.050–1.150 min/mês;
                        acompanhar em <em>Settings → Billing</em> no GitHub se o
                        repositório for privado)
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Observação sobre plano Blaze e segurança */}
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-amber-950 leading-relaxed space-y-1.5">
              <div className="font-semibold">
                Boas práticas de controle de custos e publicação de regras
              </div>
              <p>
                Mesmo no plano <strong>Blaze (pré-pago por uso)</strong>, toda a
                franquia gratuita diária do Firestore e do Hosting continua
                ativa — só há cobrança se o consumo ultrapassar esses limites.
                Recomenda-se manter um{' '}
                <strong>alerta de orçamento (Budget Alert)</strong> de US$ 1 a
                US$ 5/mês no Google Cloud Billing para aviso imediato por
                e-mail.
              </p>
              <p>
                Alterações nas regras de segurança (
                <span className="font-mono font-semibold">firestore.rules</span>
                ) são publicadas diretamente pela integração Firebase e podem
                ser auditadas a qualquer momento na aba <em>Regras</em> do
                Console Firebase.
              </p>
            </div>

            {/* Onde acompanhar */}
            <div className="space-y-2">
              <div className="font-semibold text-slate-900">
                Onde acompanhar consumo, banco e faturamento
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {[
                  {
                    label: 'Uso e faturamento (Firebase)',
                    href: `https://console.firebase.google.com/project/${projectId}/usage`,
                  },
                  {
                    label: 'Dados do Firestore',
                    href: `${firestoreBaseUrl}/data`,
                  },
                  {
                    label: 'Consumo do Firestore (Usage)',
                    href: `${firestoreBaseUrl}/usage`,
                  },
                  {
                    label: 'Regras de segurança (Rules)',
                    href: `${firestoreBaseUrl}/rules`,
                  },
                  {
                    label: 'Firebase Hosting (Releases)',
                    href: `https://console.firebase.google.com/project/${projectId}/hosting/sites`,
                  },
                  {
                    label: 'Alertas de orçamento (GCP Billing)',
                    href: `https://console.cloud.google.com/billing?project=${projectId}`,
                  },
                ].map((link) => (
                  <a
                    key={link.label}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-teal-50 hover:border-teal-200 text-slate-700 hover:text-teal-900 font-medium transition-colors"
                  >
                    <span className="truncate">{link.label}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};

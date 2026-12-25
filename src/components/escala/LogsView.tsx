import React, { useMemo, useState } from 'react';
import { RefreshCw, Search, ScrollText } from 'lucide-react';
import type { AuditLogCategory, AuditLogEntry } from '../../types/escala';

interface LogsViewProps {
  logs: AuditLogEntry[];
  isLoading: boolean;
  error: string | null;
  prunedCount: number;
  onRefresh: () => Promise<void>;
}

const CATEGORY_LABELS: Record<AuditLogCategory, string> = {
  escala: 'Escala',
  quantitativo: 'Quantitativo',
  indisponibilidade: 'Indisponibilidade',
  permuta: 'Permuta',
  usuario: 'Usuário',
  parametros: 'Parâmetros',
  servico24h: 'Serviço 24h',
  agenda: 'Google Agenda',
  notificacoes: 'Notificações',
  sistema: 'Sistema',
};

function formatLogTimestamp(val: unknown): string {
  if (!val) return '—';
  let date: Date | null = null;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    date = (val as { toDate: () => Date }).toDate();
  } else if (typeof (val as { seconds?: number }).seconds === 'number') {
    date = new Date((val as { seconds: number }).seconds * 1000);
  } else if (val instanceof Date) {
    date = val;
  } else if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}:${ss}`;
}

export const LogsView: React.FC<LogsViewProps> = ({
  logs,
  isLoading,
  error,
  prunedCount,
  onRefresh,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.userName.toLowerCase().includes(q) ||
        entry.userEmail.toLowerCase().includes(q) ||
        entry.message.toLowerCase().includes(q) ||
        (CATEGORY_LABELS[entry.category] || '').toLowerCase().includes(q)
      );
    });
  }, [logs, searchQuery, categoryFilter]);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ScrollText className="w-4 h-4 text-teal-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Logs de alterações
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {filteredLogs.length} registro(s) · Retenção de 3 meses (registros
              mais antigos são descartados automaticamente)
              {prunedCount > 0
                ? ` · ${prunedCount} expirado(s) removido(s)`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar usuário ou ação..."
                aria-label="Buscar nos logs"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none w-52"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filtrar categoria de log"
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:border-teal-600 focus:outline-none"
            >
              <option value="all">Todas as categorias</option>
              {(Object.keys(CATEGORY_LABELS) as AuditLogCategory[]).map(
                (cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                )
              )}
            </select>

            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`}
              />
              <span>{isLoading ? 'Atualizando...' : 'Atualizar'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs">
            {error}
          </div>
        )}

        {isLoading && logs.length === 0 ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-9 rounded bg-slate-100 animate-pulse"
              />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhum log registrado nos últimos 3 meses para os filtros
            selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="py-2.5 px-4 whitespace-nowrap w-40">
                    Data / Hora
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap w-44">
                    Usuário
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap w-32">
                    Categoria
                  </th>
                  <th className="py-2.5 px-4">O que foi feito</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap align-top">
                      {formatLogTimestamp(entry.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 align-top">
                      <div className="font-medium text-slate-900">
                        {entry.userName}
                      </div>
                      {entry.userEmail && (
                        <div className="text-[11px] font-mono text-slate-400 truncate max-w-[180px]">
                          {entry.userEmail}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 font-medium whitespace-nowrap align-top">
                      {CATEGORY_LABELS[entry.category] || entry.category}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 leading-relaxed align-top">
                      {entry.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

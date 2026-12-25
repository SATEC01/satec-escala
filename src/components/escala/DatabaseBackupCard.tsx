import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  Loader2,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  exportFullDatabaseBackup,
  restoreDatabaseBackup,
  type DatabaseBackupPayload,
  type DatabaseRestoreResult,
  type RestorableCollectionName,
} from '../../lib/firestoreService';

interface DatabaseBackupCardProps {
  userEmail: string;
  onExported?: (info: { totalDocs: number; filename: string }) => Promise<void>;
  onRestored?: (info: {
    result: DatabaseRestoreResult;
    collections: RestorableCollectionName[];
  }) => Promise<void>;
}

interface RestoreGroupOption {
  id: string;
  label: string;
  description: string;
  collections: RestorableCollectionName[];
}

const RESTORE_GROUPS: RestoreGroupOption[] = [
  {
    id: 'config',
    label: 'Parâmetros, Agenda e Serviço 24h',
    description: 'settings, service_24h',
    collections: ['settings', 'service_24h'],
  },
  {
    id: 'roster',
    label: 'Usuários, Efetivo, Histórico e Acessos',
    description: 'efetivos, roster, roster_private, roster_history, roster_changes, team_members',
    collections: ['efetivos', 'roster', 'roster_private', 'roster_history', 'roster_changes', 'team_members'],
  },
  {
    id: 'months',
    label: 'Escalas Mensais',
    description: 'months',
    collections: ['months'],
  },
  {
    id: 'unavailabilities',
    label: 'Indisponibilidades',
    description: 'unavailabilities',
    collections: ['unavailabilities'],
  },
];

const COLLECTION_LABELS: Record<string, string> = {
  settings: 'Configurações',
  service_24h: 'Serviço 24h',
  efetivos: 'Tabela de Efetivos',
  roster: 'Usuários',
  roster_private: 'Dados privados',
  roster_history: 'Histórico do efetivo',
  roster_changes: 'Movimentações legadas',
  team_members: 'Acessos',
  admins: 'Admins legados',
  months: 'Escalas mensais',
  unavailabilities: 'Indisponibilidades',
  permutas: 'Permutas',
  requests: 'Solicitações',
  audit_logs: 'Logs',
  push_tokens: 'Notificações',
  notification_log: 'Histórico notif.',
  notifications_queue: 'Fila de notificações',
};

function formatBackupFilename(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `escala-tiop-backup-${date.getFullYear()}-${pad(
    date.getMonth() + 1
  )}-${pad(date.getDate())}-${pad(date.getHours())}${pad(
    date.getMinutes()
  )}.json`;
}

function formatBrDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function validateBackupPayload(raw: unknown): DatabaseBackupPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    obj.formatVersion !== 1 ||
    !obj.collections ||
    typeof obj.collections !== 'object'
  ) {
    return null;
  }
  const collections = obj.collections as Record<
    string,
    Record<string, Record<string, unknown>>
  >;
  const counts: Record<string, number> = {};
  for (const [col, docs] of Object.entries(collections)) {
    counts[col] = docs && typeof docs === 'object' ? Object.keys(docs).length : 0;
  }
  return {
    formatVersion: 1,
    app: 'escala-tiop-bsb',
    projectId: typeof obj.projectId === 'string' ? obj.projectId : '',
    databaseId: typeof obj.databaseId === 'string' ? obj.databaseId : '',
    exportedAt:
      typeof obj.exportedAt === 'string'
        ? obj.exportedAt
        : new Date().toISOString(),
    exportedBy: typeof obj.exportedBy === 'string' ? obj.exportedBy : '',
    counts,
    collections,
  };
}

export const DatabaseBackupCard: React.FC<DatabaseBackupCardProps> = ({
  userEmail,
  onExported,
  onRestored,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<{
    filename: string;
    totalDocs: number;
    counts: Record<string, number>;
    exportedAt: string;
  } | null>(null);

  const [loadedBackup, setLoadedBackup] = useState<{
    filename: string;
    payload: DatabaseBackupPayload;
  } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [selectedGroups, setSelectedGroups] = useState<Record<string, boolean>>({
    config: true,
    roster: true,
    months: true,
    unavailabilities: true,
  });
  const [confirmWord, setConfirmWord] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreResult, setRestoreResult] =
    useState<DatabaseRestoreResult | null>(null);

  const handleExport = async () => {
    setIsExporting(true);
    setExportError(null);
    try {
      const payload = await exportFullDatabaseBackup(userEmail);
      const filename = formatBackupFilename(new Date());
      const jsonText = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonText], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const totalDocs = Object.values(payload.counts).reduce(
        (acc, n) => acc + n,
        0
      );
      setLastExport({
        filename,
        totalDocs,
        counts: payload.counts,
        exportedAt: payload.exportedAt,
      });

      if (onExported) {
        await onExported({ totalDocs, filename });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao gerar backup da base.';
      setExportError(msg);
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParseError(null);
    setRestoreResult(null);
    setConfirmWord('');

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validated = validateBackupPayload(parsed);
      if (!validated) {
        setLoadedBackup(null);
        setParseError(
          'Arquivo inválido. Selecione um arquivo .json gerado pelo backup do Escala SATEC (ou Escala TIOP).'
        );
        return;
      }
      setLoadedBackup({ filename: file.name, payload: validated });
    } catch {
      setLoadedBackup(null);
      setParseError(
        'Não foi possível ler o arquivo JSON. Verifique se o arquivo não está corrompido.'
      );
    }
  };

  const selectedCollections: RestorableCollectionName[] = RESTORE_GROUPS.filter(
    (g) => selectedGroups[g.id]
  ).flatMap((g) => g.collections);

  const canRunRestore =
    Boolean(loadedBackup) &&
    selectedCollections.length > 0 &&
    confirmWord.trim().toUpperCase() === 'RESTAURAR' &&
    !isRestoring;

  const handleRestore = async () => {
    if (!loadedBackup || !canRunRestore) return;
    setIsRestoring(true);
    setRestoreResult(null);
    try {
      const result = await restoreDatabaseBackup(
        loadedBackup.payload,
        selectedCollections
      );
      setRestoreResult(result);
      setConfirmWord('');
      if (onRestored) {
        await onRestored({ result, collections: selectedCollections });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Falha ao restaurar backup.';
      setRestoreResult({
        restoredCount: 0,
        errorCount: 1,
        perCollection: {},
        errors: [msg],
      });
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Database className="w-4 h-4 text-teal-700 mt-1 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Backup da Base de Dados
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Exporte uma cópia completa (dump JSON) de todas as coleções do
              Firestore ou restaure dados operacionais a partir de um backup.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={isExporting || isRestoring}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-50"
        >
          {isExporting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Exportando...</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5" />
              <span>Baixar backup (.json)</span>
            </>
          )}
        </button>
      </div>

      <div className="p-6 space-y-5 text-xs">
        {exportError && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-800">
            {exportError}
          </div>
        )}

        {lastExport && (
          <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50/70 space-y-2">
            <div className="flex items-center gap-2 text-emerald-900 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Backup baixado com sucesso ({lastExport.totalDocs} documentos)
              </span>
            </div>
            <div className="text-[11px] text-emerald-800 font-mono break-all">
              {lastExport.filename}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-emerald-900/90 tabular-nums">
              {Object.entries(lastExport.counts)
                .filter(([, count]) => count > 0)
                .map(([col, count]) => (
                  <span key={col}>
                    <strong>{COLLECTION_LABELS[col] || col}:</strong> {count}
                  </span>
                ))}
            </div>
          </div>
        )}

        {/* Restore Section */}
        <div className="pt-2 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-800">
                Restaurar a partir de um arquivo de backup
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Sobrescreve os registros correspondentes nas coleções
                selecionadas. Permutas e logs permanecem preservados no arquivo
                para auditoria.
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isRestoring || isExporting}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Selecionar arquivo .json</span>
              </button>
            </div>
          </div>

          {parseError && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-800">
              {parseError}
            </div>
          )}

          {loadedBackup && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <FileJson className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-900 font-mono">
                      {loadedBackup.filename}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Gerado em{' '}
                      <strong>
                        {formatBrDateTime(loadedBackup.payload.exportedAt)}
                      </strong>
                      {loadedBackup.payload.exportedBy
                        ? ` por ${loadedBackup.payload.exportedBy}`
                        : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLoadedBackup(null);
                    setConfirmWord('');
                    setRestoreResult(null);
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Fechar arquivo
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-slate-700">
                  Selecione o que deseja restaurar:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {RESTORE_GROUPS.map((group) => {
                    const groupCount = group.collections.reduce(
                      (acc, col) =>
                        acc + (loadedBackup.payload.counts[col] || 0),
                      0
                    );
                    return (
                      <label
                        key={group.id}
                        className="flex items-start gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(selectedGroups[group.id])}
                          onChange={(e) =>
                            setSelectedGroups((prev) => ({
                              ...prev,
                              [group.id]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-slate-800">
                            {group.label}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {groupCount}{' '}
                            {groupCount === 1 ? 'documento' : 'documentos'} no
                            backup
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 flex items-start gap-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <strong>Atenção:</strong> os registros existentes com o mesmo
                  ID serão sobrescritos pelos dados do backup. Recomenda-se
                  baixar um backup atual antes de restaurar. A conta master
                  permanece protegida.
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Digite <strong className="font-mono">RESTAURAR</strong> para
                    confirmar
                  </label>
                  <input
                    type="text"
                    value={confirmWord}
                    onChange={(e) => setConfirmWord(e.target.value)}
                    placeholder="RESTAURAR"
                    className="w-full px-3 py-2 font-mono text-xs rounded-lg border border-slate-300 bg-white text-slate-900"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleRestore}
                  disabled={!canRunRestore}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer disabled:opacity-40"
                >
                  {isRestoring ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Restaurando...</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restaurar selecionados</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {restoreResult && (
            <div
              className={`p-3.5 rounded-lg border space-y-1.5 ${
                restoreResult.errorCount === 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <div className="font-semibold">
                Restauração concluída: {restoreResult.restoredCount}{' '}
                {restoreResult.restoredCount === 1
                  ? 'documento restaurado'
                  : 'documentos restaurados'}
                {restoreResult.errorCount > 0
                  ? ` · ${restoreResult.errorCount} pendência(s)`
                  : ''}
                .
              </div>
              {restoreResult.errors.length > 0 && (
                <ul className="list-disc pl-4 text-[11px] space-y-0.5 font-mono break-all">
                  {restoreResult.errors.slice(0, 5).map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

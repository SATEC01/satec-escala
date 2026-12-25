import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const BRAZIL_TZ = 'America/Sao_Paulo';
const DRY_RUN = String(process.env.DRY_RUN || '').toLowerCase() === 'true';
const TARGET_DATE_ENV = (process.env.TARGET_DATE || '').trim();
const TEST_LEGENDA = (process.env.TEST_LEGENDA || '').trim().toUpperCase();

const STALE_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

// Tipos que gravam marquinha mínima em notification_log para evitar reenvio após exclusão da fila
const DEDUP_LOG_TYPES = new Set([
  'duty_tomorrow',
  'unavailability_60d',
  'schedule_draft',
  'schedule_published',
]);

const LOG_RETENTION_DAYS = 90;

function loadFirebaseAppletConfig() {
  const configPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  return JSON.parse(raw);
}

function getTodayIsoInBrazil() {
  if (TARGET_DATE_ENV) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(TARGET_DATE_ENV)) {
      throw new Error(
        `TARGET_DATE inválida ("${TARGET_DATE_ENV}"). Use YYYY-MM-DD.`
      );
    }
    return TARGET_DATE_ENV;
  }

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BRAZIL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

function addDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function diffDaysIso(targetIso, baseIso) {
  const [ty, tm, td] = targetIso.split('-').map(Number);
  const [by, bm, bd] = baseIso.split('-').map(Number);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const baseMs = Date.UTC(by, bm - 1, bd);
  return Math.round((targetMs - baseMs) / 86400000);
}

function formatBrShort(isoDate) {
  const [, m, d] = isoDate.split('-');
  return `${d}/${m}`;
}

function formatBrFull(isoDate) {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function getEntrySortMillis(entry) {
  const ts = entry.createdAt;
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts._seconds === 'number') return ts._seconds * 1000;
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function groupHistoryByMember(historySnap) {
  const map = new Map();
  if (!historySnap || !Array.isArray(historySnap.docs)) return map;
  for (const d of historySnap.docs) {
    const data = d.data() || {};
    const memberId = String(data.memberId || '').trim();
    const effectiveDate = String(data.effectiveDate || '').trim();
    if (!memberId || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) continue;
    if (!map.has(memberId)) map.set(memberId, []);
    map.get(memberId).push({
      id: d.id,
      memberId,
      effectiveDate,
      isBaseline: Boolean(data.isBaseline),
      changes: data.changes && typeof data.changes === 'object' ? data.changes : {},
      createdAt: data.createdAt || null,
    });
  }
  for (const list of map.values()) {
    list.sort((a, b) => {
      if (a.effectiveDate !== b.effectiveDate) {
        return a.effectiveDate.localeCompare(b.effectiveDate);
      }
      if (Boolean(a.isBaseline) !== Boolean(b.isBaseline)) {
        return a.isBaseline ? -1 : 1;
      }
      const diff = getEntrySortMillis(a) - getEntrySortMillis(b);
      if (diff !== 0) return diff;
      return a.id.localeCompare(b.id);
    });
  }
  return map;
}

function resolveMemberLegendaAtDate(
  memberId,
  dateIso,
  rosterLegById,
  historyByMember
) {
  const baseLeg = (rosterLegById.get(memberId) || '').trim().toUpperCase();
  const entries = historyByMember.get(memberId);
  if (!entries || entries.length === 0) return baseLeg;

  let resolved = baseLeg;
  for (const entry of entries) {
    if (entry.effectiveDate > dateIso) break;
    if (entry.changes && typeof entry.changes.legenda === 'string') {
      resolved = entry.changes.legenda.trim().toUpperCase();
    }
  }
  return resolved;
}

function mapNotificationTypeToPreferenceKey(type) {
  switch (String(type || '').trim()) {
    case 'duty_tomorrow':
      return 'duty_tomorrow';
    case 'schedule_draft':
      return 'schedule_draft';
    case 'schedule_published':
      return 'schedule_published';
    case 'schedule_published_edit':
      return 'schedule_published_edit';
    case 'permuta_request':
    case 'permuta_request_cancelled':
      return 'permuta_request';
    case 'permuta_response':
    case 'permuta_undone':
    case 'permuta_cancelled':
      return 'permuta_decision';
    case 'unavailability_60d':
      return 'unavailability_60d';
    case 'unavailability_created':
    case 'unavailability_updated':
    case 'unavailability_deleted':
      return 'unavailability_updates';
    default:
      return null;
  }
}

async function loadActiveTokensByLegenda(db, todayIso) {
  const [
    tokensSnap,
    teamSnap,
    rosterSnap,
    rosterPrivSnap,
    historySnap,
    prefsSnap,
  ] = await Promise.all([
    db.collection('push_tokens').where('enabled', '==', true).get(),
    db.collection('team_members').get(),
    db.collection('roster').get(),
    db.collection('roster_private').get(),
    db
      .collection('roster_history')
      .get()
      .catch(() => ({ docs: [] })),
    db
      .collection('notification_preferences')
      .get()
      .catch(() => ({ docs: [] })),
  ]);

  const prefsByUid = new Map();
  const prefsByMemberId = new Map();
  const prefsByEmail = new Map();
  for (const d of prefsSnap.docs || []) {
    const data = d.data() || {};
    const prefs =
      data.preferences && typeof data.preferences === 'object'
        ? data.preferences
        : null;
    if (!prefs) continue;
    const uidKey = String(data.uid || d.id || '').trim();
    const memberIdKey = String(data.memberId || '').trim();
    const emailKey = String(data.emailLower || '')
      .trim()
      .toLowerCase();
    if (uidKey) prefsByUid.set(uidKey, prefs);
    if (memberIdKey) prefsByMemberId.set(memberIdKey, prefs);
    if (emailKey) prefsByEmail.set(emailKey, prefs);
  }

  const historyByMember = groupHistoryByMember(historySnap);
  const emailToLegenda = new Map();
  const emailToMemberId = new Map();

  const rosterLegById = new Map();
  for (const d of rosterSnap.docs) {
    const leg = String(d.data().legenda || '')
      .trim()
      .toUpperCase();
    rosterLegById.set(d.id, leg);
  }

  for (const d of rosterPrivSnap.docs) {
    const data = d.data() || {};
    const emailLower = String(data.emailLower || data.email || '')
      .trim()
      .toLowerCase();
    if (emailLower) {
      emailToMemberId.set(emailLower, d.id);
      const legAtToday = resolveMemberLegendaAtDate(
        d.id,
        todayIso,
        rosterLegById,
        historyByMember
      );
      if (legAtToday) {
        emailToLegenda.set(emailLower, legAtToday);
      }
    }
  }

  for (const d of teamSnap.docs) {
    const data = d.data() || {};
    const emailLower = String(data.emailLower || d.id)
      .trim()
      .toLowerCase();
    const leg = String(data.legenda || '')
      .trim()
      .toUpperCase();
    if (emailLower && leg && !emailToLegenda.has(emailLower)) {
      emailToLegenda.set(emailLower, leg);
    }
  }

  const tokensByLegenda = new Map();
  const tokensByMemberId = new Map();
  const allTokens = [];

  for (const d of tokensSnap.docs) {
    const data = d.data() || {};
    const token = String(data.token || '').trim();
    if (!token) continue;

    const emailLower = String(data.emailLower || '')
      .trim()
      .toLowerCase();
    const resolvedMemberId =
      String(data.memberId || '').trim() ||
      emailToMemberId.get(emailLower) ||
      '';
    const resolvedLegenda =
      (resolvedMemberId
        ? resolveMemberLegendaAtDate(
            resolvedMemberId,
            todayIso,
            rosterLegById,
            historyByMember
          )
        : '') ||
      emailToLegenda.get(emailLower) ||
      String(data.legenda || '')
        .trim()
        .toUpperCase();

    const tokenEntry = {
      id: d.id,
      token,
      uid: String(data.uid || ''),
      emailLower,
      memberId: resolvedMemberId,
      legenda: resolvedLegenda,
    };
    allTokens.push(tokenEntry);

    if (resolvedMemberId) {
      if (!tokensByMemberId.has(resolvedMemberId)) {
        tokensByMemberId.set(resolvedMemberId, []);
      }
      tokensByMemberId.get(resolvedMemberId).push(tokenEntry);
    }

    if (resolvedLegenda) {
      if (!tokensByLegenda.has(resolvedLegenda)) {
        tokensByLegenda.set(resolvedLegenda, []);
      }
      tokensByLegenda.get(resolvedLegenda).push(tokenEntry);
    }
  }

  return {
    tokensByLegenda,
    tokensByMemberId,
    allTokens,
    prefsByUid,
    prefsByMemberId,
    prefsByEmail,
  };
}

async function sendToTokens({
  db,
  messaging,
  tokens,
  title,
  body,
  url,
  tab,
  tag,
  logLabel,
}) {
  if (tokens.length === 0) {
    return { sent: 0, failed: 0, skippedNoToken: true };
  }

  if (DRY_RUN) {
    console.log(
      `[DRY-RUN] Enviaria push (${logLabel}) para ${tokens.length} dispositivo(s): "${title}" — "${body}"`
    );
    return { sent: tokens.length, failed: 0, skippedNoToken: false };
  }

  let sent = 0;
  let failed = 0;

  for (const item of tokens) {
    try {
      await messaging.send({
        token: item.token,
        data: {
          title,
          body,
          url,
          tab,
          tag,
        },
        webpush: {
          headers: {
            Urgency: 'high',
            TTL: '43200',
          },
        },
      });
      sent++;
    } catch (err) {
      failed++;
      const code = err?.code || err?.errorInfo?.code || '';
      console.warn(
        `Falha ao enviar para tokenId=${item.id} (${code || err?.message || 'erro desconhecido'}).`
      );
      if (STALE_TOKEN_ERROR_CODES.has(code)) {
        await db
          .collection('push_tokens')
          .doc(item.id)
          .delete()
          .catch(() => {});
        console.log(`Token expirado removido: ${item.id}`);
      }
    }
  }

  return { sent, failed, skippedNoToken: false };
}

/**
 * Gera na fila única (notifications_queue) os lembretes diários de calendário
 * (serviço de amanhã + indisponibilidade prevista a <= 60 dias).
 * Executa 1x por dia na primeira rodada (07h BRT), sem horário específico.
 */
async function enqueueDailyCalendarReminders(db, todayIso) {
  const isManualTargetDate = TARGET_DATE_ENV !== '';
  const dailyMarkerId = `daily_check_${todayIso}`;

  if (!isManualTargetDate) {
    const markerSnap = await db
      .collection('notification_log')
      .doc(dailyMarkerId)
      .get();
    if (markerSnap.exists) {
      return { checked: false, enqueued: 0, dryRunItems: [] };
    }
  }

  const tomorrowIso = addDaysIso(todayIso, 1);
  const tomorrowMonthKey = tomorrowIso.slice(0, 7);
  const tomorrowDay = Number(tomorrowIso.slice(8, 10));

  const [settingsSnap, monthSnap, unavailSnap, rosterSnap, historySnap] =
    await Promise.all([
      db.collection('settings').doc('global').get(),
      db.collection('months').doc(tomorrowMonthKey).get(),
      db.collection('unavailabilities').get(),
      db.collection('roster').get(),
      db
        .collection('roster_history')
        .get()
        .catch(() => ({ docs: [] })),
    ]);

  const historyByMember = groupHistoryByMember(historySnap);
  const rosterLegById = new Map();
  for (const d of rosterSnap.docs) {
    rosterLegById.set(
      d.id,
      String(d.data()?.legenda || '')
        .trim()
        .toUpperCase()
    );
  }

  const turnoInicio =
    (settingsSnap.exists &&
      String(settingsSnap.data()?.turnoInicio || '').trim()) ||
    '06:30';

  const candidates = [];

  // 1. Lembrete de serviço amanhã na SUP
  if (!monthSnap.exists) {
    console.log(
      `Check diário (${todayIso}): escala ${tomorrowMonthKey} não encontrada para verificar serviço de amanhã (${tomorrowIso}).`
    );
  } else {
    const monthData = monthSnap.data();
    if (monthData.status !== 'archived' && Array.isArray(monthData.days)) {
      const tomorrowRow = monthData.days.find(
        (row) => Number(row?.day) === tomorrowDay
      );
      if (tomorrowRow) {
        const rawSlots = [
          {
            memberId: String(tomorrowRow.turno1MemberId || '').trim(),
            leg: String(tomorrowRow.turno1 || '').trim().toUpperCase(),
          },
          {
            memberId: String(tomorrowRow.turno2MemberId || '').trim(),
            leg: String(tomorrowRow.turno2 || '').trim().toUpperCase(),
          },
        ];

        const dedupedTargets = new Map();
        for (const slot of rawSlots) {
          const resolvedLeg =
            (slot.memberId
              ? resolveMemberLegendaAtDate(
                  slot.memberId,
                  todayIso,
                  rosterLegById,
                  historyByMember
                ) ||
                resolveMemberLegendaAtDate(
                  slot.memberId,
                  tomorrowIso,
                  rosterLegById,
                  historyByMember
                )
              : '') || slot.leg;
          if (!slot.memberId && !resolvedLeg) continue;
          const key = slot.memberId ? `id:${slot.memberId}` : `leg:${resolvedLeg}`;
          if (!dedupedTargets.has(key)) {
            dedupedTargets.set(key, {
              memberId: slot.memberId,
              leg: resolvedLeg,
            });
          }
        }

        const targetsList = Array.from(dedupedTargets.values());
        console.log(
          `Check diário (${todayIso}): serviço de amanhã (${tomorrowIso}) -> [${
            targetsList
              .map((t) => (t.memberId ? `${t.leg || '?'}#${t.memberId}` : t.leg))
              .join(', ') || 'nenhum'
          }].`
        );
        for (const target of targetsList) {
          const suffix = target.memberId || target.leg;
          candidates.push({
            id: `duty_${tomorrowIso}_${suffix}`,
            type: 'duty_tomorrow',
            targetLegendas: target.leg ? [target.leg] : [],
            targetMemberIds: target.memberId ? [target.memberId] : [],
            title: 'Serviço amanhã — Escala SATEC',
            body: `Não esqueça que amanhã (${formatBrShort(
              tomorrowIso
            )}) você está de serviço na SUP (início às ${turnoInicio}).`,
            url: '/?tab=inicio',
            tab: 'inicio',
            tag: `duty-${tomorrowIso}-${suffix}`,
          });
        }
      }
    }
  }

  // 2. Lembrete de indisponibilidade prevista a <= 60 dias do início
  for (const d of unavailSnap.docs) {
    const data = d.data();
    const status = String(data.status || '');
    if (status === 'rejected' || status === 'cancelled') continue;

    const situation =
      data.situation === 'previsto' ? 'previsto' : 'confirmado';
    if (situation !== 'previsto') continue;

    const startDate = String(data.startDate || '').trim();
    const endDate = String(data.endDate || startDate).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) continue;

    const daysUntilStart = diffDaysIso(startDate, todayIso);
    if (daysUntilStart < 1 || daysUntilStart > 60) continue;

    const memberId = String(data.memberId || '').trim();
    const leg =
      (memberId
        ? resolveMemberLegendaAtDate(
            memberId,
            todayIso,
            rosterLegById,
            historyByMember
          )
        : '') ||
      String(data.legenda || '')
        .trim()
        .toUpperCase();
    if (!memberId && !leg) continue;

    const reason = String(data.reason || 'Indisponibilidade').trim();
    const periodText =
      endDate && endDate !== startDate
        ? `${formatBrFull(startDate)} a ${formatBrFull(endDate)}`
        : formatBrFull(startDate);
    const daysLabel =
      daysUntilStart === 1 ? 'amanhã' : `em ${daysUntilStart} dias`;

    candidates.push({
      id: `unavail_60d_${d.id}`,
      type: 'unavailability_60d',
      targetLegendas: leg ? [leg] : [],
      targetMemberIds: memberId ? [memberId] : [],
      title: 'Indisponibilidade sem confirmação — Escala SATEC',
      body: `Você ainda não confirmou uma indisponibilidade prevista (${reason}, ${periodText} — inicia ${daysLabel}).`,
      url: '/?tab=indisponibilidades',
      tab: 'indisponibilidades',
      tag: `unavail-60d-${d.id}`,
    });
  }

  let enqueued = 0;
  const dryRunItems = [];

  for (const item of candidates) {
    const [existingQueueSnap, legacyLogSnap] = await Promise.all([
      db.collection('notifications_queue').doc(item.id).get(),
      db.collection('notification_log').doc(item.id).get(),
    ]);

    if (existingQueueSnap.exists || legacyLogSnap.exists) {
      if (!DRY_RUN) continue;
    }

    if (DRY_RUN) {
      dryRunItems.push(item);
      continue;
    }

    await db.collection('notifications_queue').doc(item.id).set({
      type: item.type,
      targetLegendas: item.targetLegendas,
      ...(item.targetMemberIds && item.targetMemberIds.length > 0
        ? { targetMemberIds: item.targetMemberIds }
        : {}),
      title: item.title,
      body: item.body,
      url: item.url,
      tab: item.tab,
      tag: item.tag,
      status: 'pending',
      createdByUid: 'system_cron',
      createdAt: FieldValue.serverTimestamp(),
    });
    enqueued++;
  }

  if (!DRY_RUN && !isManualTargetDate) {
    await db.collection('notification_log').doc(dailyMarkerId).set({
      type: 'daily_calendar_check',
      dateIso: todayIso,
      enqueuedCount: enqueued,
      checkedAt: FieldValue.serverTimestamp(),
    });

    // Limpeza diária automática: remove sobras já processadas da fila e logs com mais de 90 dias
    await pruneExpiredNotificationRecords(db);
  }

  return { checked: true, enqueued, dryRunItems };
}

async function pruneExpiredNotificationRecords(db) {
  let prunedQueue = 0;
  let prunedLogs = 0;

  // 1. Remove qualquer documento antigo não-pendente que ainda esteja em notifications_queue
  const staleQueueSnap = await db
    .collection('notifications_queue')
    .where('status', 'in', ['sent', 'skipped', 'failed'])
    .limit(200)
    .get()
    .catch(() => null);

  if (staleQueueSnap && !staleQueueSnap.empty) {
    const batch = db.batch();
    for (const d of staleQueueSnap.docs) {
      batch.delete(d.ref);
      prunedQueue++;
    }
    await batch.commit();
  }

  // 2. Remove registros de controle em notification_log com mais de 90 dias
  const cutoffMs = Date.now() - LOG_RETENTION_DAYS * 86400000;
  const cutoffTs = Timestamp.fromMillis(cutoffMs);
  const [oldSentSnap, oldCheckedSnap] = await Promise.all([
    db
      .collection('notification_log')
      .where('sentAt', '<', cutoffTs)
      .limit(200)
      .get()
      .catch(() => null),
    db
      .collection('notification_log')
      .where('checkedAt', '<', cutoffTs)
      .limit(200)
      .get()
      .catch(() => null),
  ]);

  const toDelete = new Map();
  for (const snap of [oldSentSnap, oldCheckedSnap]) {
    if (!snap) continue;
    for (const d of snap.docs) {
      toDelete.set(d.id, d.ref);
    }
  }

  if (toDelete.size > 0) {
    const batch = db.batch();
    for (const ref of toDelete.values()) {
      batch.delete(ref);
      prunedLogs++;
    }
    await batch.commit();
  }

  if (prunedQueue > 0 || prunedLogs > 0) {
    console.log(
      `Limpeza automática: ${prunedQueue} sobra(s) removida(s) da fila e ${prunedLogs} log(s) antigo(s) (> ${LOG_RETENTION_DAYS}d) removido(s).`
    );
  }
}

async function main() {
  const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!serviceAccountRaw) {
    throw new Error(
      'Secret FIREBASE_SERVICE_ACCOUNT não definido no ambiente.'
    );
  }

  const serviceAccount = JSON.parse(serviceAccountRaw);
  const appletConfig = loadFirebaseAppletConfig();
  const databaseId = appletConfig.firestoreDatabaseId || '(default)';

  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          credential: cert(serviceAccount),
          projectId: appletConfig.projectId || serviceAccount.project_id,
        });

  const db =
    databaseId === '(default)'
      ? getFirestore(app)
      : getFirestore(app, databaseId);
  const messaging = getMessaging(app);

  const todayIso = getTodayIsoInBrazil();
  console.log(
    `Escala SATEC — Central de Notificações | Data (BRT): ${todayIso} | Modo: ${
      DRY_RUN ? 'DRY-RUN' : 'PRODUÇÃO'
    }`
  );

  // 1. Modo de teste direto para uma legenda específica (disparado manualmente no Actions)
  if (TEST_LEGENDA) {
    const { tokensByLegenda, allTokens } = await loadActiveTokensByLegenda(
      db,
      todayIso
    );
    console.log(
      `Dispositivos ativos: ${allTokens.length} (${tokensByLegenda.size} supervisor(es) com legenda).`
    );
    const targets = tokensByLegenda.get(TEST_LEGENDA) || [];
    if (targets.length === 0) {
      console.log(
        `[TESTE] Nenhum dispositivo ativo encontrado para a legenda "${TEST_LEGENDA}". Legendas com token ativo: [${Array.from(
          tokensByLegenda.keys()
        ).join(', ')}].`
      );
      return;
    }

    const testRes = await sendToTokens({
      db,
      messaging,
      tokens: targets,
      title: 'Teste de notificação — Escala SATEC',
      body: `Notificação de teste enviada para a legenda ${TEST_LEGENDA}. Seu aparelho está pronto para receber avisos da Escala SATEC.`,
      url: '/?tab=inicio',
      tab: 'inicio',
      tag: `test-${Date.now()}`,
      logLabel: `test_${TEST_LEGENDA}`,
    });

    console.log(
      `[TESTE] Concluído para ${TEST_LEGENDA}! Enviados: ${testRes.sent} | Falhas: ${testRes.failed}.`
    );
    return;
  }

  // 2. Gera lembretes diários de calendário na fila única (1x por dia, na 1ª rodada às 07h)
  const dailyCheck = await enqueueDailyCalendarReminders(db, todayIso);
  if (dailyCheck.checked) {
    console.log(
      `Check diário concluído: ${dailyCheck.enqueued} lembrete(s) enfileirado(s).`
    );
  }

  // 3. Processa a fila única (notifications_queue onde status == 'pending')
  const pendingSnap = await db
    .collection('notifications_queue')
    .where('status', '==', 'pending')
    .limit(100)
    .get();

  const pendingItems = pendingSnap.docs.map((d) => ({
    id: d.id,
    ref: d.ref,
    ...d.data(),
  }));

  if (DRY_RUN && dailyCheck.dryRunItems.length > 0) {
    for (const item of dailyCheck.dryRunItems) {
      if (!pendingItems.some((p) => p.id === item.id)) {
        pendingItems.push({ ...item, ref: null });
      }
    }
  }

  if (pendingItems.length === 0) {
    console.log('Fila vazia (0 notificações pendentes). Encerrando.');
    return;
  }

  // Só carrega push_tokens, preferências e cadastro quando realmente há notificações pendentes
  const {
    tokensByLegenda,
    tokensByMemberId,
    allTokens,
    prefsByUid,
    prefsByMemberId,
    prefsByEmail,
  } = await loadActiveTokensByLegenda(db, todayIso);
  console.log(
    `Processando ${pendingItems.length} notificação(ões) pendente(s) | Dispositivos ativos: ${allTokens.length}.`
  );

  let sentDocs = 0;
  let skippedDocs = 0;
  let failedDocs = 0;
  let totalPushDelivered = 0;

  for (const item of pendingItems) {
    const targetLegendas = Array.isArray(item.targetLegendas)
      ? item.targetLegendas
          .map((l) => String(l || '').trim().toUpperCase())
          .filter(Boolean)
      : [];
    const targetMemberIds = Array.isArray(item.targetMemberIds)
      ? item.targetMemberIds
          .map((id) => String(id || '').trim())
          .filter(Boolean)
      : [];

    const title = String(item.title || 'Escala SATEC').trim();
    const body = String(item.body || '').trim();
    const url = String(item.url || '/?tab=inicio').trim();
    const tab = String(item.tab || 'inicio').trim();
    const tag = String(item.tag || item.id).trim();

    // Evita reenviar algo já entregue anteriormente (notification_log) e limpa da fila
    if (item.ref && !DRY_RUN) {
      const legacySnap = await db
        .collection('notification_log')
        .doc(item.id)
        .get();
      if (legacySnap.exists) {
        await item.ref.delete();
        skippedDocs++;
        continue;
      }
    }

    // Resolve dispositivos destinatários (suporta '*', memberId prioritário, ou legenda)
    let recipientTokens = [];
    if (targetLegendas.includes('*')) {
      recipientTokens = allTokens;
    } else {
      const seenTokenIds = new Set();
      if (targetMemberIds.length > 0) {
        for (const memberId of targetMemberIds) {
          for (const tok of tokensByMemberId.get(memberId) || []) {
            if (!seenTokenIds.has(tok.id)) {
              seenTokenIds.add(tok.id);
              recipientTokens.push(tok);
            }
          }
        }
      } else {
        for (const leg of targetLegendas) {
          for (const tok of tokensByLegenda.get(leg) || []) {
            if (!seenTokenIds.has(tok.id)) {
              seenTokenIds.add(tok.id);
              recipientTokens.push(tok);
            }
          }
        }
      }
    }

    // Filtra por preferências individuais do usuário (por padrão todas ativas)
    const prefKey = mapNotificationTypeToPreferenceKey(item.type);
    if (prefKey && recipientTokens.length > 0) {
      recipientTokens = recipientTokens.filter((tok) => {
        const userPrefs =
          (tok.uid && prefsByUid.get(tok.uid)) ||
          (tok.memberId && prefsByMemberId.get(tok.memberId)) ||
          (tok.emailLower && prefsByEmail.get(tok.emailLower)) ||
          null;
        if (!userPrefs) return true;
        return userPrefs[prefKey] !== false;
      });
    }

    const res = await sendToTokens({
      db,
      messaging,
      tokens: recipientTokens,
      title,
      body,
      url,
      tab,
      tag,
      logLabel: `${item.id} -> [${
        targetMemberIds.length > 0
          ? targetMemberIds.join(',')
          : targetLegendas.join(',')
      }]`,
    });

    totalPushDelivered += res.sent;

    const finalStatus = res.skippedNoToken
      ? 'skipped'
      : res.sent > 0
      ? 'sent'
      : 'failed';

    if (finalStatus === 'sent') sentDocs++;
    else if (finalStatus === 'skipped') skippedDocs++;
    else failedDocs++;

    if (!DRY_RUN && item.ref) {
      const itemType = String(item.type || '').trim();
      if (DEDUP_LOG_TYPES.has(itemType) && res.sent > 0) {
        await db.collection('notification_log').doc(item.id).set({
          type: itemType,
          sentCount: res.sent,
          sentAt: FieldValue.serverTimestamp(),
        });
      }
      // Exclui imediatamente da fila após o processamento para não acumular lixo
      await item.ref.delete();
    }
  }

  console.log(
    `Concluído! Fila processada e limpa: ${pendingItems.length} (enviadas: ${sentDocs}, sem aparelho/ignoradas: ${skippedDocs}, falhas: ${failedDocs}) | Push entregues: ${totalPushDelivered}.`
  );
}

main().catch((err) => {
  console.error('Erro ao executar central de notificações:', err);
  process.exit(1);
});

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const BRAZIL_TZ = 'America/Sao_Paulo';
const DRY_RUN = String(process.env.DRY_RUN || '').toLowerCase() === 'true';
const TARGET_DATE_ENV = (process.env.TARGET_DATE || '').trim();

const STALE_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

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
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}`;
}

function formatBrFull(isoDate) {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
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
  dedupKey,
  meta,
}) {
  if (tokens.length === 0) {
    return { sent: 0, failed: 0, skippedNoToken: true };
  }

  if (DRY_RUN) {
    console.log(
      `[DRY-RUN] Enviaria (${dedupKey}) para ${tokens.length} dispositivo(s): "${title}" — "${body}"`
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

  if (sent > 0) {
    await db
      .collection('notification_log')
      .doc(dedupKey)
      .set({
        dedupKey,
        title,
        sentCount: sent,
        failedCount: failed,
        ...meta,
        sentAt: FieldValue.serverTimestamp(),
      });
  }

  return { sent, failed, skippedNoToken: false };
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
  const tomorrowIso = addDaysIso(todayIso, 1);
  const tomorrowMonthKey = tomorrowIso.slice(0, 7);
  const tomorrowDay = Number(tomorrowIso.slice(8, 10));

  console.log(
    `Escala TIOP — Verificação diária de notificações | Hoje (BRT): ${todayIso} | Amanhã: ${tomorrowIso} | Modo: ${
      DRY_RUN ? 'DRY-RUN' : 'PRODUÇÃO'
    }`
  );

  // 1. Load tokens, team_members, settings, tomorrow's schedule, and unavailabilities
  const [
    tokensSnap,
    teamSnap,
    rosterSnap,
    rosterPrivSnap,
    settingsSnap,
    monthSnap,
    unavailSnap,
  ] = await Promise.all([
    db.collection('push_tokens').where('enabled', '==', true).get(),
    db.collection('team_members').get(),
    db.collection('roster').get(),
    db.collection('roster_private').get(),
    db.collection('settings').doc('global').get(),
    db.collection('months').doc(tomorrowMonthKey).get(),
    db.collection('unavailabilities').get(),
  ]);

  // Build email -> legenda lookup so legenda changes stay synced automatically
  const emailToLegenda = new Map();
  for (const d of teamSnap.docs) {
    const data = d.data();
    const emailLower = String(data.emailLower || d.id)
      .trim()
      .toLowerCase();
    const leg = String(data.legenda || '')
      .trim()
      .toUpperCase();
    if (emailLower && leg) {
      emailToLegenda.set(emailLower, leg);
    }
  }

  const rosterLegById = new Map();
  for (const d of rosterSnap.docs) {
    const leg = String(d.data().legenda || '')
      .trim()
      .toUpperCase();
    if (leg) rosterLegById.set(d.id, leg);
  }
  for (const d of rosterPrivSnap.docs) {
    const emailLower = String(d.data().emailLower || d.data().email || '')
      .trim()
      .toLowerCase();
    const leg = rosterLegById.get(d.id);
    if (emailLower && leg && !emailToLegenda.has(emailLower)) {
      emailToLegenda.set(emailLower, leg);
    }
  }

  // Group active tokens by legenda
  const tokensByLegenda = new Map();
  let totalTokens = 0;

  for (const d of tokensSnap.docs) {
    const data = d.data();
    const token = String(data.token || '').trim();
    if (!token) continue;
    totalTokens++;

    const emailLower = String(data.emailLower || '')
      .trim()
      .toLowerCase();
    const resolvedLegenda =
      emailToLegenda.get(emailLower) ||
      String(data.legenda || '')
        .trim()
        .toUpperCase();

    if (!resolvedLegenda) continue;
    if (!tokensByLegenda.has(resolvedLegenda)) {
      tokensByLegenda.set(resolvedLegenda, []);
    }
    tokensByLegenda.get(resolvedLegenda).push({
      id: d.id,
      token,
      uid: String(data.uid || ''),
      emailLower,
      legenda: resolvedLegenda,
    });
  }

  console.log(
    `Dispositivos ativos encontrados: ${totalTokens} (${tokensByLegenda.size} supervisor(es) com legenda).`
  );

  if (totalTokens === 0) {
    console.log('Nenhum dispositivo inscrito para notificações. Encerrando.');
    return;
  }

  const turnoInicio =
    (settingsSnap.exists && String(settingsSnap.data()?.turnoInicio || '').trim()) ||
    '06:30';

  let dutySentTotal = 0;
  let unavailSentTotal = 0;

  // ---------------------------------------------------------------------------
  // REGRA 1: Lembrete de serviço amanhã na SUP
  // ---------------------------------------------------------------------------
  if (monthSnap.exists) {
    const monthData = monthSnap.data();
    if (monthData.status !== 'archived' && Array.isArray(monthData.days)) {
      const tomorrowRow = monthData.days.find(
        (row) => Number(row?.day) === tomorrowDay
      );

      if (tomorrowRow) {
        const scheduledLegendas = Array.from(
          new Set(
            [tomorrowRow.turno1, tomorrowRow.turno2]
              .map((v) => String(v || '').trim().toUpperCase())
              .filter(Boolean)
          )
        );

        for (const leg of scheduledLegendas) {
          const dedupKey = `duty_${tomorrowIso}_${leg}`;
          const alreadyLogged = await db
            .collection('notification_log')
            .doc(dedupKey)
            .get();

          if (alreadyLogged.exists && !DRY_RUN) {
            console.log(`Aviso de serviço já enviado anteriormente: ${dedupKey}`);
            continue;
          }

          const targets = tokensByLegenda.get(leg) || [];
          if (targets.length === 0) {
            console.log(
              `Supervisor ${leg} escalado em ${tomorrowIso}, mas sem dispositivo cadastrado.`
            );
            continue;
          }

          const result = await sendToTokens({
            db,
            messaging,
            tokens: targets,
            title: 'Serviço amanhã — Escala TIOP',
            body: `Não esqueça que amanhã (${formatBrShort(
              tomorrowIso
            )}) você está de serviço na SUP (início às ${turnoInicio}).`,
            url: '/?tab=inicio',
            tab: 'inicio',
            tag: `duty-${tomorrowIso}-${leg}`,
            dedupKey,
            meta: {
              type: 'duty_tomorrow',
              legenda: leg,
              dutyDate: tomorrowIso,
            },
          });

          dutySentTotal += result.sent;
        }
      }
    }
  } else {
    console.log(
      `Escala de ${tomorrowMonthKey} não encontrada no Firestore; nenhum aviso de serviço enviado.`
    );
  }

  // ---------------------------------------------------------------------------
  // REGRA 2: Lembrete de indisponibilidade prevista a <= 60 dias do início
  // ---------------------------------------------------------------------------
  for (const d of unavailSnap.docs) {
    const data = d.data();
    const status = String(data.status || '');
    if (status === 'rejected' || status === 'cancelled') continue;

    const situation = data.situation === 'previsto' ? 'previsto' : 'confirmado';
    if (situation !== 'previsto') continue;

    const startDate = String(data.startDate || '').trim();
    const endDate = String(data.endDate || startDate).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) continue;

    const daysUntilStart = diffDaysIso(startDate, todayIso);
    if (daysUntilStart < 1 || daysUntilStart > 60) continue;

    const leg = String(data.legenda || '')
      .trim()
      .toUpperCase();
    if (!leg) continue;

    const dedupKey = `unavail_60d_${d.id}`;
    const alreadyLogged = await db
      .collection('notification_log')
      .doc(dedupKey)
      .get();

    if (alreadyLogged.exists && !DRY_RUN) {
      continue;
    }

    const targets = tokensByLegenda.get(leg) || [];
    if (targets.length === 0) {
      console.log(
        `Indisponibilidade prevista (${d.id}, ${leg}, início ${startDate}) sem dispositivo cadastrado.`
      );
      continue;
    }

    const reason = String(data.reason || 'Indisponibilidade').trim();
    const periodText =
      endDate && endDate !== startDate
        ? `${formatBrFull(startDate)} a ${formatBrFull(endDate)}`
        : formatBrFull(startDate);
    const daysLabel =
      daysUntilStart === 1 ? 'amanhã' : `em ${daysUntilStart} dias`;

    const result = await sendToTokens({
      db,
      messaging,
      tokens: targets,
      title: 'Indisponibilidade sem confirmação — Escala TIOP',
      body: `Você ainda não confirmou uma indisponibilidade prevista (${reason}, ${periodText} — inicia ${daysLabel}).`,
      url: '/?tab=indisponibilidades',
      tab: 'indisponibilidades',
      tag: `unavail-60d-${d.id}`,
      dedupKey,
      meta: {
        type: 'unavailability_60d',
        legenda: leg,
        unavailabilityId: d.id,
        startDate,
        daysUntilStart,
      },
    });

    unavailSentTotal += result.sent;
  }

  console.log(
    `Concluído! Envios de serviço: ${dutySentTotal} | Envios de indisponibilidade prevista: ${unavailSentTotal}.`
  );
}

main().catch((err) => {
  console.error('Erro ao executar rotina de notificações:', err);
  process.exit(1);
});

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
const MODE = (process.env.NOTIFY_MODE || 'all').trim().toLowerCase(); // 'all' | 'permutas'
const APP_PUBLIC_URL =
  (process.env.APP_PUBLIC_URL || 'https://gen-lang-client-0816919895.web.app').replace(
    /\/+$/,
    ''
  );

const SMTP_USER = (process.env.SMTP_USER || '').trim();
const SMTP_PASS = (process.env.SMTP_PASS || '').trim();
const SMTP_FROM = (process.env.SMTP_FROM || SMTP_USER).trim();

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
  const [, m, d] = isoDate.split('-');
  return `${d}/${m}`;
}

function formatBrFull(isoDate) {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

async function createMailTransporter() {
  if (!SMTP_USER || !SMTP_PASS) return null;
  try {
    const mod = await import('nodemailer');
    const nodemailer = mod.default || mod;
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });
  } catch (err) {
    console.warn(
      'Nodemailer indisponível; envios de e-mail serão ignorados:',
      err?.message || err
    );
    return null;
  }
}

async function sendEmailIfConfigured(transporter, { to, subject, text }) {
  if (!transporter || !to) return false;
  if (DRY_RUN) {
    console.log(`[DRY-RUN] Enviaria e-mail para ${to}: "${subject}"`);
    return true;
  }
  try {
    await transporter.sendMail({
      from: `Escala TIOP BSB <${SMTP_FROM}>`,
      to,
      subject,
      text,
    });
    return true;
  } catch (err) {
    console.warn(
      `Falha ao enviar e-mail para ${to}:`,
      err?.message || 'erro desconhecido'
    );
    return false;
  }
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
  skipDedupWrite = false,
}) {
  if (tokens.length === 0) {
    return { sent: 0, failed: 0, skippedNoToken: true };
  }

  if (DRY_RUN) {
    console.log(
      `[DRY-RUN] Enviaria push (${dedupKey}) para ${tokens.length} dispositivo(s): "${title}" — "${body}"`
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

  if (sent > 0 && !skipDedupWrite) {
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
  const mailTransporter = await createMailTransporter();

  const todayIso = getTodayIsoInBrazil();
  const tomorrowIso = addDaysIso(todayIso, 1);
  const tomorrowMonthKey = tomorrowIso.slice(0, 7);
  const tomorrowDay = Number(tomorrowIso.slice(8, 10));

  console.log(
    `Escala TIOP — Rotina de notificações (${MODE}) | Hoje (BRT): ${todayIso} | E-mail SMTP: ${
      mailTransporter ? 'ATIVO' : 'NÃO CONFIGURADO'
    } | Modo: ${DRY_RUN ? 'DRY-RUN' : 'PRODUÇÃO'}`
  );

  const [tokensSnap, teamSnap, rosterSnap, rosterPrivSnap, permutasSnap] =
    await Promise.all([
      db.collection('push_tokens').where('enabled', '==', true).get(),
      db.collection('team_members').get(),
      db.collection('roster').get(),
      db.collection('roster_private').get(),
      db.collection('permutas').orderBy('createdAt', 'desc').limit(100).get(),
    ]);

  // Build email <-> legenda maps
  const emailToLegenda = new Map();
  const legendaToEmail = new Map();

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
      if (!legendaToEmail.has(leg)) legendaToEmail.set(leg, emailLower);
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
    if (emailLower && leg) {
      if (!emailToLegenda.has(emailLower)) emailToLegenda.set(emailLower, leg);
      if (!legendaToEmail.has(leg)) legendaToEmail.set(leg, emailLower);
    }
  }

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
    `Dispositivos ativos: ${totalTokens} (${tokensByLegenda.size} supervisor(es) com legenda).`
  );

  let dutySentTotal = 0;
  let unavailSentTotal = 0;
  let permutaSentTotal = 0;
  let emailSentTotal = 0;

  // ---------------------------------------------------------------------------
  // REGRAS DIÁRIAS (somente quando MODE === 'all')
  // ---------------------------------------------------------------------------
  if (MODE === 'all' && totalTokens > 0) {
    const [settingsSnap, monthSnap, unavailSnap] = await Promise.all([
      db.collection('settings').doc('global').get(),
      db.collection('months').doc(tomorrowMonthKey).get(),
      db.collection('unavailabilities').get(),
    ]);

    const turnoInicio =
      (settingsSnap.exists &&
        String(settingsSnap.data()?.turnoInicio || '').trim()) ||
      '06:30';

    // REGRA 1: Lembrete de serviço amanhã na SUP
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

            if (alreadyLogged.exists && !DRY_RUN) continue;

            const targets = tokensByLegenda.get(leg) || [];
            if (targets.length === 0) continue;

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
    }

    // REGRA 2: Lembrete de indisponibilidade prevista a <= 60 dias do início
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

      const leg = String(data.legenda || '')
        .trim()
        .toUpperCase();
      if (!leg) continue;

      const dedupKey = `unavail_60d_${d.id}`;
      const alreadyLogged = await db
        .collection('notification_log')
        .doc(dedupKey)
        .get();

      if (alreadyLogged.exists && !DRY_RUN) continue;

      const targets = tokensByLegenda.get(leg) || [];
      if (targets.length === 0) continue;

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
  }

  // ---------------------------------------------------------------------------
  // REGRA 3 & 4: Notificações de Permutas (Push + E-mail SMTP se configurado)
  // ---------------------------------------------------------------------------
  for (const d of permutasSnap.docs) {
    const data = d.data();
    const status = String(data.status || '');
    const type = data.type === 'simples' ? 'simples' : 'casada';
    const reqLeg = String(data.requesterLegenda || '').trim().toUpperCase();
    const tgtLeg = String(data.targetLegenda || '').trim().toUpperCase();
    const reqName = String(data.requesterName || reqLeg).trim();
    const tgtName = String(data.targetName || tgtLeg).trim();
    const fromDate = String(data.fromDate || '').trim();
    const toDate = String(data.toDate || '').trim();
    const reason = String(data.reason || '').trim();

    if (!reqLeg || !tgtLeg || !fromDate) continue;

    // 3A: Nova permuta pendente -> avisar Supervisor B
    if (status === 'pending') {
      const dedupKey = `permuta_req_${d.id}`;
      const alreadyLogged = await db
        .collection('notification_log')
        .doc(dedupKey)
        .get();
      if (alreadyLogged.exists && !DRY_RUN) continue;

      const swapDetail =
        type === 'casada' && toDate
          ? `troca casada: sair do dia ${formatBrFull(
              fromDate
            )} e assumir o seu serviço de ${formatBrFull(toDate)}`
          : `troca simples: passar para você o serviço do dia ${formatBrFull(
              fromDate
            )}`;

      const title = 'Solicitação de permuta — Escala TIOP';
      const body = `${reqName} solicitou ${swapDetail}. Abra o app para aceitar ou recusar.`;

      const targets = tokensByLegenda.get(tgtLeg) || [];
      const pushRes = await sendToTokens({
        db,
        messaging,
        tokens: targets,
        title,
        body,
        url: '/?tab=inicio',
        tab: 'inicio',
        tag: `permuta-req-${d.id}`,
        dedupKey,
        meta: {
          type: 'permuta_request',
          permutaId: d.id,
          targetLegenda: tgtLeg,
        },
        skipDedupWrite: true,
      });

      const targetEmail =
        String(data.targetEmail || '').trim().toLowerCase() ||
        legendaToEmail.get(tgtLeg) ||
        '';
      const emailSent = await sendEmailIfConfigured(mailTransporter, {
        to: targetEmail,
        subject: title,
        text: [
          `Olá, ${tgtName}!`,
          '',
          `${reqName} solicitou uma ${swapDetail}.`,
          reason ? `Observação: ${reason}` : '',
          '',
          `Acesse o Escala TIOP BSB para aceitar ou recusar:`,
          `${APP_PUBLIC_URL}/?tab=inicio`,
        ]
          .filter(Boolean)
          .join('\n'),
      });

      permutaSentTotal += pushRes.sent;
      if (emailSent) emailSentTotal++;

      if (!DRY_RUN && (pushRes.sent > 0 || emailSent)) {
        await db
          .collection('notification_log')
          .doc(dedupKey)
          .set({
            dedupKey,
            title,
            type: 'permuta_request',
            permutaId: d.id,
            targetLegenda: tgtLeg,
            sentCount: pushRes.sent,
            emailSent,
            sentAt: FieldValue.serverTimestamp(),
          });
      }
    }

    // 3B: Permuta executada pelo admin/escalante ou aceita/recusada
    if (status === 'approved' || status === 'rejected') {
      const responderRole = String(data.respondedByRole || '').trim();
      const responderUid = String(data.respondedByUid || '').trim();
      const requesterUid = String(data.requesterUid || '').trim();
      const isDirectAdminExec =
        status === 'approved' &&
        responderRole === 'admin' &&
        responderUid !== '' &&
        responderUid === requesterUid;

      const dedupKey = isDirectAdminExec
        ? `permuta_exec_${d.id}`
        : `permuta_res_${d.id}`;
      const alreadyLogged = await db
        .collection('notification_log')
        .doc(dedupKey)
        .get();
      if (alreadyLogged.exists && !DRY_RUN) continue;

      const responderName = String(data.respondedByName || tgtName).trim();
      const accepted = status === 'approved';
      const summary =
        type === 'casada' && toDate
          ? `${reqName} (${formatBrShort(fromDate)}) ⇄ ${tgtName} (${formatBrShort(
              toDate
            )})`
          : `${reqName} (${formatBrShort(fromDate)}) → ${tgtName}`;

      const title = isDirectAdminExec
        ? 'Permuta executada — Escala TIOP'
        : accepted
          ? 'Permuta aceita — Escala TIOP'
          : 'Permuta recusada — Escala TIOP';

      const body = isDirectAdminExec
        ? `${responderName} executou uma permuta ${type} (${summary}). A escala já foi atualizada.`
        : accepted
          ? `${responderName} aceitou a permuta (${summary}). A escala já foi atualizada.`
          : `${responderName} recusou a solicitação de permuta (${summary}).`;

      const requesterEmail =
        String(data.requesterEmail || '').trim().toLowerCase() ||
        legendaToEmail.get(reqLeg) ||
        '';
      const targetEmail =
        String(data.targetEmail || '').trim().toLowerCase() ||
        legendaToEmail.get(tgtLeg) ||
        '';

      // Quando o admin executa diretamente ou aceita em nome dos envolvidos,
      // ambos os supervisores (A e B) são alertados.
      const notifyBoth =
        isDirectAdminExec || (accepted && responderRole === 'admin');
      const recipients = [
        { legenda: reqLeg, name: reqName, email: requesterEmail },
        ...(notifyBoth && tgtLeg !== reqLeg
          ? [{ legenda: tgtLeg, name: tgtName, email: targetEmail }]
          : []),
      ];

      let totalPushForRecord = 0;
      let anyEmailSent = false;

      for (const rec of recipients) {
        const targets = tokensByLegenda.get(rec.legenda) || [];
        const pushRes = await sendToTokens({
          db,
          messaging,
          tokens: targets,
          title,
          body,
          url: '/?tab=permutas',
          tab: 'permutas',
          tag: `${isDirectAdminExec ? 'permuta-exec' : 'permuta-res'}-${d.id}-${rec.legenda}`,
          dedupKey,
          meta: {
            type: isDirectAdminExec ? 'permuta_executed' : 'permuta_response',
            permutaId: d.id,
            legenda: rec.legenda,
          },
          skipDedupWrite: true,
        });

        const emailSent = await sendEmailIfConfigured(mailTransporter, {
          to: rec.email,
          subject: title,
          text: [
            `Olá, ${rec.name}!`,
            '',
            body,
            reason ? `Observação: ${reason}` : '',
            '',
            `Confira em:`,
            `${APP_PUBLIC_URL}/?tab=permutas`,
          ]
            .filter(Boolean)
            .join('\n'),
        });

        totalPushForRecord += pushRes.sent;
        permutaSentTotal += pushRes.sent;
        if (emailSent) {
          emailSentTotal++;
          anyEmailSent = true;
        }
      }

      if (!DRY_RUN && (totalPushForRecord > 0 || anyEmailSent)) {
        await db
          .collection('notification_log')
          .doc(dedupKey)
          .set({
            dedupKey,
            title,
            type: isDirectAdminExec ? 'permuta_executed' : 'permuta_response',
            permutaId: d.id,
            requesterLegenda: reqLeg,
            targetLegenda: tgtLeg,
            notifiedBoth: notifyBoth,
            sentCount: totalPushForRecord,
            emailSent: anyEmailSent,
            sentAt: FieldValue.serverTimestamp(),
          });
      }
    }
  }

  console.log(
    `Concluído! Serviço: ${dutySentTotal} | Indisponibilidade: ${unavailSentTotal} | Permutas (push): ${permutaSentTotal} | E-mails: ${emailSentTotal}.`
  );
}

main().catch((err) => {
  console.error('Erro ao executar rotina de notificações:', err);
  process.exit(1);
});

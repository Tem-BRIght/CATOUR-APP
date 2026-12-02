/**
 * Cloud Functions entrypoint for the CATOUR app.
 *
 * This file defines the callable `groqChat` proxy and the push notification
 * helpers used by the app. It is the actual deploy target for `firebase deploy`
 * under the `functions` source directory.
 */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import * as logger from 'firebase-functions/logger';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { getStorage } from 'firebase-admin/storage';

const GROQ_API_KEY = defineSecret('GROQ_API_KEY');
const GROQ_API_ENDPOINT = process.env.GROQ_API_ENDPOINT?.trim() || 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_API_ENDPOINT_SOURCE = process.env.GROQ_API_ENDPOINT ? 'env' : 'default';
const DEFAULT_MODEL = process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b';
const FALLBACK_MODELS = [
  'openai/gpt-oss-120b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama3-8b-8192',
  'gemma2-9b-it',
  'qwen/qwen3-32b',
];
const MAX_TOKENS_CAP = 1024;
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);

if (getApps().length === 0) {
  initializeApp();
}

const firestore = getFirestore();
const messaging = getMessaging();

// ── Shared admin permission helpers ─────────────────────────────────────────
// DRY: reused by setEmailVerified, deleteUserAccount, getUserAuth, and
// the new createUserByAdmin callable.

type AdminRole = 'admin' | 'super-admin';

/**
 * Verify that the caller has an admin or super-admin role in the `admins`
 * collection.  Returns the role string on success.
 *
 * Lookup order:
 *   1. UID-based document  (`admins/{callerUid}`)
 *   2. Email-based query   (for legacy docs created without UID key)
 */
async function requireAdminRole(
  callerUid: string,
  callerEmail: string,
): Promise<AdminRole> {
  let role = '';
  const adminDocRef = firestore.collection('admins').doc(callerUid);
  const adminSnap = await adminDocRef.get();
  if (adminSnap.exists) {
    role = (adminSnap.data() as any)?.role || '';
  } else if (callerEmail) {
    const q = await firestore
      .collection('admins')
      .where('email', '==', callerEmail)
      .limit(1)
      .get();
    if (!q.empty) {
      role = (q.docs[0].data() as any)?.role || '';
    }
  }

  if (!role) {
    throw new HttpsError('permission-denied', 'No admin role found for this account.');
  }
  return role as AdminRole;
}

/** Shorthand for functions that only allow super-admins. */
async function requireSuperAdmin(callerUid: string, callerEmail: string): Promise<void> {
  const role = await requireAdminRole(callerUid, callerEmail);
  if (role !== 'super-admin') {
    throw new HttpsError('permission-denied', 'Only super-admins may perform this action.');
  }
}

/** Shorthand for functions that allow admins and super-admins. */
async function requireAdmin(callerUid: string, callerEmail: string): Promise<void> {
  const role = await requireAdminRole(callerUid, callerEmail);
  if (role !== 'admin' && role !== 'super-admin') {
    throw new HttpsError('permission-denied', 'Only admins may perform this action.');
  }
}

async function deleteUserOwnedData(uid: string): Promise<void> {
  const bucket = getStorage().bucket();
  await Promise.all([
    bucket.file(`profilePics/${uid}.jpg`).delete({ ignoreNotFound: true }),
  ]);

  for (const collectionName of ['users', 'admins', 'tourGuides', 'favorites', 'notifications', 'aiGuideHistory']) {
    await firestore.recursiveDelete(firestore.collection(collectionName).doc(uid));
  }

  const tickets = await firestore.collection('supportTickets').where('userId', '==', uid).get();

  await Promise.all([
    ...tickets.docs.map(ticket => firestore.recursiveDelete(ticket.ref)),
  ]);
}


interface SendPushRequest {
  recipientUid: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

interface SendPushResponse {
  sent: number;
}

export const sendPushNotification = onCall<SendPushRequest, Promise<SendPushResponse>>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in to send notifications.');
    }

    const { recipientUid, title, body, data } = request.data || {};
    if (!recipientUid || typeof recipientUid !== 'string') {
      throw new HttpsError('invalid-argument', 'recipientUid is required.');
    }
    if (!title?.trim() || !body?.trim()) {
      throw new HttpsError('invalid-argument', 'title and body are required.');
    }

    const tokensRef = firestore
      .collection('users').doc(recipientUid).collection('fcmTokens');
    const tokensSnap = await tokensRef.get();

    if (tokensSnap.empty) {
      logger.info('[sendPushNotification] no registered tokens', { recipientUid });
      return { sent: 0 };
    }

    const tokens = tokensSnap.docs.map((d) => d.id);

    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title: title.trim(), body: body.trim() },
      data: data || {},
      webpush: {
        notification: { icon: '/assets/icon/catour.png' },
        fcmOptions: { link: '/notifications' },
      },
    });

    const staleTokens: string[] = [];
    response.responses.forEach((r, i) => {
      if (!r.success) {
        const code = r.error?.code;
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-argument'
        ) {
          staleTokens.push(tokens[i]);
        }
      }
    });

    if (staleTokens.length) {
      const batch = firestore.batch();
      staleTokens.forEach((t) => batch.delete(tokensRef.doc(t)));
      await batch.commit();
      logger.info('[sendPushNotification] pruned stale tokens', { count: staleTokens.length });
    }

    return { sent: response.successCount };
  }
);

interface CreateTourSessionSetRequest {
  guideId: string;
  guideName: string;
  tourTypeId: string;
  tourTypeName: string;
  destinationIds: string[];
  destinationNames: string[];
  slots: Array<{
    date: string;
    startTime: string;
    endTime: string;
    maxSpots: number;
  }>;
}

export const createTourSessionSet = onCall<
  CreateTourSessionSetRequest,
  Promise<{ setId: string }>
>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }

    await requireAdminRole(request.auth.uid, request.auth.token.email || '');

    const data = request.data;
    if (!data?.guideId || !data.tourTypeId || !Array.isArray(data.slots) || data.slots.length === 0) {
      throw new HttpsError('invalid-argument', 'Guide, tour type, and at least one slot are required.');
    }

    const invalidSlot = data.slots.find((slot) =>
      !slot.date || !slot.startTime || !slot.endTime ||
      !Number.isInteger(slot.maxSpots) || slot.maxSpots < 1
    );
    if (invalidSlot) {
      throw new HttpsError('invalid-argument', 'Every slot must have a date, time, and positive capacity.');
    }

    const setRef = firestore.collection('tourSessionSets').doc();
    const guideRef = firestore.collection('tourGuides').doc(data.guideId);
    const guideSnap = await guideRef.get();
    const guideData = guideSnap.exists ? guideSnap.data() || {} : {};
    const guidePhotoUrl = guideData.photoUrl || guideData.img || guideData.photoURL || '';
    const batch = firestore.batch();
    const now = FieldValue.serverTimestamp();

    batch.set(guideRef, {
      tourTypeIds: [data.tourTypeId],
      assignedDestinationIds: Array.isArray(data.destinationIds) ? data.destinationIds : [],
      assignedDestId: data.destinationIds?.[0] || '',
      assignedDestName: data.destinationNames?.[0] || '',
      updatedAt: now,
    }, { merge: true });

    batch.set(setRef, {
      guideId: data.guideId,
      guideName: data.guideName || 'Tour Guide',
      guidePhotoUrl,
      tourTypeId: data.tourTypeId,
      tourTypeName: data.tourTypeName || 'Tour',
      destinationIds: Array.isArray(data.destinationIds) ? data.destinationIds : [],
      destinationNames: Array.isArray(data.destinationNames) ? data.destinationNames : [],
      status: 'published',
      createdBy: request.auth.uid,
      createdAt: now,
      updatedAt: now,
    });

    data.slots.forEach((slot) => {
      const slotRef = setRef.collection('slots').doc();
      batch.set(slotRef, {
        date: slot.date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        maxSpots: slot.maxSpots,
        bookedCount: 0,
        status: 'open',
        setId: setRef.id,
        createdAt: now,
        updatedAt: now,
      });
    });

    await batch.commit();
    logger.info('[createTourSessionSet] created', { setId: setRef.id, guideId: data.guideId });
    return { setId: setRef.id };
  },
);

interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface GroqChatRequest {
  messages: ChatMessageInput[];
  model?: string;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
}

interface GroqChatResponse {
  reply: string;
}

function getGroqModelCandidates(requestedModel?: string): string[] {
  const candidates = [DEFAULT_MODEL, ...FALLBACK_MODELS, requestedModel?.trim()]
    .filter((model): model is string => Boolean(model));
  return [...new Set(candidates)];
}

export const groqChat = onCall<GroqChatRequest, Promise<GroqChatResponse>>(
  {
    secrets: [GROQ_API_KEY],
    region: 'us-central1',
    cors: true,
    timeoutSeconds: 30,
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in to use ALI.');
    }

    // ── Per-user rate limiting ────────────────────────────────────────────────
    // Max 30 requests per hour per user. Uses a Firestore counter doc.
    const uid = request.auth.uid;
    const hourKey = new Date().toISOString().slice(0, 13); // e.g. "2026-09-02T04"
    const rateLimitRef = firestore
      .collection('aiRateLimits').doc(`${uid}_${hourKey}`);
    try {
      await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(rateLimitRef);
        const count = snap.exists ? (snap.data()?.count || 0) : 0;
        if (count >= 30) {
          throw new HttpsError(
            'resource-exhausted',
            'You have reached the hourly limit for AI messages. Please try again later.',
          );
        }
        tx.set(rateLimitRef, { count: count + 1, uid, hourKey }, { merge: true });
      });
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      // If Firestore is unreachable, allow the request (fail open)
      logger.warn('[groqChat] rate-limit check failed, allowing request', { err, uid });
    }

    const data = request.data;
    if (!data || !Array.isArray(data.messages) || data.messages.length === 0) {
      throw new HttpsError('invalid-argument', 'A non-empty "messages" array is required.');
    }
    if (data.messages.length > 20) {
      throw new HttpsError('invalid-argument', 'Too many messages in one request.');
    }
    for (const m of data.messages) {
      if (!m || !ALLOWED_ROLES.has(m.role) || typeof m.content !== 'string') {
        throw new HttpsError('invalid-argument', 'Each message needs a valid role and string content.');
      }
      if (m.content.length > 6000) {
        throw new HttpsError('invalid-argument', 'A message is too long.');
      }
    }

    const apiKey = GROQ_API_KEY.value();
    if (!apiKey?.trim()) {
      throw new HttpsError('failed-precondition', 'Groq API key is not configured on this Firebase Function.');
    }

    const modelCandidates = getGroqModelCandidates(data.model);
    let lastError: Error | null = null;
    for (const model of modelCandidates) {
      const body = {
        model,
        messages: data.messages,
        temperature: typeof data.temperature === 'number'
          ? Math.min(Math.max(data.temperature, 0), 2)
          : 0.7,
        max_tokens: Math.min(data.max_tokens || 300, MAX_TOKENS_CAP),
        top_p: typeof data.top_p === 'number' ? data.top_p : 0.9,
        stream: false,
      };

      logger.info('[groqChat] request', {
        uid: request.auth.uid,
        model,
        max_tokens: body.max_tokens,
        top_p: body.top_p,
        endpoint: GROQ_API_ENDPOINT,
        endpointSource: GROQ_API_ENDPOINT_SOURCE,
      });

      try {
        const response = await fetch(GROQ_API_ENDPOINT, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => '');
          const isModelIssue = response.status === 400 || response.status === 404 || /model|unsupported|not found/i.test(errText);
          logger.warn('[groqChat] Groq API non-OK response', {
            status: response.status,
            model,
            errText: errText.slice(0, 500),
            uid: request.auth.uid,
          });
          if (response.status === 401 || response.status === 403) {
            throw new HttpsError('failed-precondition', 'Groq API rejected the configured API key. Update the GROQ_API_KEY secret and redeploy functions.');
          }
          if (isModelIssue && model !== modelCandidates[modelCandidates.length - 1]) {
            lastError = new Error(`Groq model ${model} rejected the request (${response.status}).`);
            continue;
          }
          throw new HttpsError('internal', `AI service returned an error (${response.status}).`);
        }

        const json = await response.json();
        const reply: string = json.choices?.[0]?.message?.content || '';
        if (!reply.trim()) {
          throw new HttpsError('internal', 'AI service returned an empty response.');
        }
        return { reply };
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (err instanceof HttpsError && err.code === 'internal') {
          if (model !== modelCandidates[modelCandidates.length - 1] && /model|unsupported|not found|empty response/i.test(err.message)) {
            continue;
          }
          throw err;
        }
        if (err instanceof HttpsError) throw err;
        logger.error('[groqChat] request failed', { model, err, uid: request.auth.uid });
        if (model === modelCandidates[modelCandidates.length - 1]) {
          throw new HttpsError('internal', 'Failed to reach the AI service.');
        }
      }
    }

    logger.error('[groqChat] all Groq models failed', { uid: request.auth.uid, lastError: lastError?.message });
    throw new HttpsError('internal', 'Failed to reach the AI service.');
  }
);

export const onNewChatMessage = onDocumentCreated(
  { document: 'chats/{chatId}/messages/{messageId}', region: 'us-central1' },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const message = snap.data();
    const chatId = event.params.chatId as string;
    const senderId: string | undefined = message.senderId;
    const senderName: string = message.senderName || 'Someone';
    const text: string = message.text || '';
    if (!senderId || !text.trim()) return;

    const chatSnap = await firestore.collection('chats').doc(chatId).get();
    if (!chatSnap.exists) {
      logger.warn('[onNewChatMessage] parent chat doc missing', { chatId });
      return;
    }

    const chat = chatSnap.data() || {};
    const participants: string[] = Array.isArray(chat.participants) ? chat.participants : [];
    const recipientId = participants.find((uid) => uid !== senderId);
    if (!recipientId) {
      logger.warn('[onNewChatMessage] no recipient found for chat', { chatId, participants });
      return;
    }

    const snippet = text.length > 80 ? `${text.slice(0, 77)}...` : text;
    await firestore
      .collection('notifications').doc(recipientId).collection('items')
      .add({
        type: 'reply',
        title: `New message from ${senderName}`,
        message: snippet,
        unread: true,
        createdAt: FieldValue.serverTimestamp(),
        chatId,
      })
      .catch((err) => logger.warn('[onNewChatMessage] in-app notification write failed:', err));

    const tokensRef = firestore.collection('users').doc(recipientId).collection('fcmTokens');
    const tokensSnap = await tokensRef.get();
    if (tokensSnap.empty) {
      logger.info('[onNewChatMessage] recipient has no registered tokens', { recipientId });
      return;
    }

    const tokens = tokensSnap.docs.map((d) => d.id);
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title: `New message from ${senderName}`, body: snippet },
      data: { type: 'chat', chatId },
      webpush: {
        notification: { icon: '/assets/icon/catour.png' },
        fcmOptions: { link: '/notifications' },
      },
    });

    const staleTokens: string[] = [];
    response.responses.forEach((r, i) => {
      if (!r.success) {
        const code = r.error?.code;
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-argument'
        ) {
          staleTokens.push(tokens[i]);
        }
      }
    });

    if (staleTokens.length) {
      const batch = firestore.batch();
      staleTokens.forEach((t) => batch.delete(tokensRef.doc(t)));
      await batch.commit();
      logger.info('[onNewChatMessage] pruned stale tokens', { count: staleTokens.length });
    }
  }
);

export const autoResolveStaleTickets = onSchedule(
  { schedule: 'every 5 minutes', region: 'us-central1' },
  async () => {
    const cutoff = new Date(Date.now() - 30 * 60 * 1000);
    const staleSnap = await firestore
      .collection('supportTickets')
      .where('lastMessageBySenderRole', '==', 'admin')
      .where('status', 'in', ['open', 'assigned', 'in-progress'])
      .where('lastMessageAt', '<=', cutoff)
      .get();

    if (staleSnap.empty) return;

    const batch = firestore.batch();
    staleSnap.docs.forEach((ticketDoc) => {
      batch.update(ticketDoc.ref, {
        status: 'resolved',
        autoResolvedAt: FieldValue.serverTimestamp(),
      });
    });
    await batch.commit();
  }
);

export const setEmailVerified = onCall<{ targetUid: string; verified: boolean }, Promise<{ success: boolean }>>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }

    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    await requireSuperAdmin(request.auth.uid, callerEmail);

    const data = request.data as any || {};
    const targetUid = data.targetUid;
    const verified = !!data.verified;

    if (!targetUid || typeof targetUid !== 'string') {
      throw new HttpsError('invalid-argument', 'targetUid is required.');
    }

    try {
      await getAuth().updateUser(targetUid, { emailVerified: verified });
      // Mirror the change in Firestore profile for consistency
      await firestore.collection('users').doc(targetUid).update({ emailVerified: verified });
      return { success: true };
    } catch (err: any) {
      logger.error('[setEmailVerified] update failed', { err, targetUid, verified });
      if (err.code === 'auth/user-not-found' || err.message?.includes('user-not-found')) {
        throw new HttpsError('not-found', 'Target user not found.');
      }
      throw new HttpsError('internal', 'Failed to update email verification status.');
    }
  }
);

export const deleteUserAccount = onCall<{ targetUid: string }, Promise<{ success: boolean }>>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }

    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    await requireAdmin(request.auth.uid, callerEmail);

    const targetUid = request.data?.targetUid?.trim();
    if (!targetUid) {
      throw new HttpsError('invalid-argument', 'targetUid is required.');
    }
      if (targetUid === request.auth.uid) {
        throw new HttpsError('failed-precondition', 'You cannot delete your own admin account.');
      }

    try {
      const adminSnap = await firestore.collection('admins').doc(targetUid).get();

      if (adminSnap.exists) {
        await requireSuperAdmin(request.auth.uid, callerEmail);
      }

      await deleteUserOwnedData(targetUid);

      await getAuth().deleteUser(targetUid).catch((err: any) => {
        if (err?.code !== 'auth/user-not-found') throw err;
      });
      return { success: true };
    } catch (err: any) {
      logger.error('[deleteUserAccount] delete failed', { err, targetUid });
      if (err?.code === 'auth/user-not-found') {
        return { success: true };
      }
      throw new HttpsError('internal', 'Failed to delete the user account.');
    }
  }
);

export const deleteSupportTicket = onCall<{ ticketId: string }, Promise<{ success: boolean }>>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }

    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    await requireAdmin(request.auth.uid, callerEmail);

    const ticketId = request.data?.ticketId?.trim();
    if (!ticketId) {
      throw new HttpsError('invalid-argument', 'ticketId is required.');
    }

    try {
      await firestore.recursiveDelete(firestore.collection('supportTickets').doc(ticketId));
      return { success: true };
    } catch (err) {
      logger.error('[deleteSupportTicket] delete failed', { err, ticketId });
      throw new HttpsError('internal', 'Failed to delete the support ticket.');
    }
  }
);

export const cancelSessionByAdmin = onCall<
  { sessionId: string; reason?: string },
  Promise<{ success: boolean }>
>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }
    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    await requireAdmin(request.auth.uid, callerEmail);

    const sessionId = request.data?.sessionId?.trim();
    const reason = request.data?.reason?.trim() || 'Cancelled by admin';
    if (!sessionId) throw new HttpsError('invalid-argument', 'sessionId is required.');

    try {
      const sessionRef = firestore.collection('sessions').doc(sessionId);
      let destinationName = 'Tour';
      let guideName = 'Tour Guide';
      await firestore.runTransaction(async transaction => {
        const sessionSnap = await transaction.get(sessionRef);
        if (!sessionSnap.exists) throw new HttpsError('not-found', 'Session not found.');
        const session = sessionSnap.data() as any;
        if (session.status !== 'pending' && session.status !== 'active') {
          throw new HttpsError('failed-precondition', `Cannot cancel a ${session.status} session.`);
        }
        destinationName = session.destinationName || destinationName;
        guideName = session.guideName || guideName;
        const now = new Date().toISOString();
        transaction.update(sessionRef, {
          status: 'Cancelled',
          cancelReason: reason,
          cancelledAt: now,
          endTime: now,
          updatedAt: now,
        });
      });

      await firestore.collection('activityLog').add({
        type: 'cancelled',
        title: `Tour Cancelled: ${destinationName}`,
        sessionId,
        timestamp: FieldValue.serverTimestamp(),
        extra: { destinationName, guideName, status: 'Cancelled', reason },
      });
      return { success: true };
    } catch (err: any) {
      if (err instanceof HttpsError) throw err;
      logger.error('[cancelSessionByAdmin] cancellation failed', { err, sessionId });
      throw new HttpsError('internal', 'Failed to cancel the session.');
    }
  }
);

export const deleteDestinationReview = onCall<
  { destinationId: string; reviewId: string },
  Promise<{ success: boolean }>
>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }
    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    const callerRole = await requireAdminRole(request.auth.uid, callerEmail).catch(() => null);

    const destinationId = request.data?.destinationId?.trim();
    const reviewId = request.data?.reviewId?.trim();
    if (!destinationId || !reviewId) {
      throw new HttpsError('invalid-argument', 'destinationId and reviewId are required.');
    }

    try {
      const destinationRef = firestore.collection('destinations').doc(destinationId);
      const reviewRef = destinationRef.collection('reviews').doc(reviewId);
      await firestore.runTransaction(async transaction => {
        const reviewSnap = await transaction.get(reviewRef);
        if (!reviewSnap.exists) return;
        if (callerRole === null && reviewSnap.data()?.userId !== request.auth?.uid) {
          throw new HttpsError('permission-denied', 'You can only delete your own review.');
        }

        const destinationSnap = await transaction.get(destinationRef);
        const reviewsSnap = await transaction.get(destinationRef.collection('reviews'));
        const remaining = reviewsSnap.docs.filter(review => review.id !== reviewId);
        const ratingTotal = remaining.reduce((sum, review) => {
          const value = Number(review.data().overallRating || 0);
          return sum + (Number.isFinite(value) ? value : 0);
        }, 0);

        transaction.delete(reviewRef);
        if (destinationSnap.exists) {
          transaction.update(destinationRef, {
            reviewCount: remaining.length,
            rating: remaining.length ? Number((ratingTotal / remaining.length).toFixed(1)) : 0,
          });
        }

        const userId = reviewSnap.data()?.userId;
        if (typeof userId === 'string' && userId) {
          transaction.delete(firestore.collection('users').doc(userId).collection('reviews').doc(destinationId));
        }
      });
      return { success: true };
    } catch (err) {
      logger.error('[deleteDestinationReview] delete failed', { err, destinationId, reviewId });
      throw new HttpsError('internal', 'Failed to delete the destination review.');
    }
  }
);

export const checkEmailRegistered = onCall<{ email: string }, Promise<{ registered: boolean }>>(
  { region: 'us-central1', cors: true },
  async (request) => {
    const email = request.data?.email?.trim().toLowerCase();
    if (!email) {
      throw new HttpsError('invalid-argument', 'A valid email is required.');
    }

    try {
      await getAuth().getUserByEmail(email);
      return { registered: true };
    } catch (err: any) {
      const errorCode = String(err?.code || '').replace(/^auth\//, '');
      if (errorCode === 'user-not-found') {
        return { registered: false };
      }
      logger.error('[checkEmailRegistered] lookup failed', { err });
      throw new HttpsError('internal', 'Unable to check the email address.');
    }
  }
);

// ── Admin: create user (Firebase Auth + Firestore doc) ────────────────────
// The admin panel's "Add User" button previously only wrote a Firestore doc
// with addDoc(), giving it a random ID instead of the Firebase Auth UID.
// This callable creates BOTH the Auth user and the Firestore document keyed
// by the Auth UID so the user can actually log in.

interface CreateUserByAdminRequest {
  email: string;
  password: string;
  firstname: string;
  surname: string;
  suffix?: string;
  nickname?: string;
  address?: string;
  gender?: string;
  dateOfBirth?: string;
  nationality?: string;
  religion?: string;
  emailVerified?: boolean;
}

export const createUserByAdmin = onCall<
  CreateUserByAdminRequest,
  Promise<{ uid: string }>
>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }

    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    await requireSuperAdmin(request.auth.uid, callerEmail);

    const d = request.data || {};
    const email = d.email?.trim();
    const password = d.password?.trim();
    const firstname = d.firstname?.trim();
    const surname = d.surname?.trim();

    if (!email) throw new HttpsError('invalid-argument', 'Email is required.');
    if (!password || password.length < 6) {
      throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');
    }
    if (!firstname) throw new HttpsError('invalid-argument', 'First name is required.');
    if (!surname) throw new HttpsError('invalid-argument', 'Surname is required.');

    // 1. Create Firebase Auth user
    let uid: string;
    try {
      const userRecord = await getAuth().createUser({
        email,
        password,
        emailVerified: !!d.emailVerified,
        displayName: `${firstname} ${surname}`,
      });
      uid = userRecord.uid;
    } catch (err: any) {
      if (err.code === 'auth/email-already-exists') {
        throw new HttpsError('already-exists', 'A user with this email already exists.');
      }
      logger.error('[createUserByAdmin] Auth creation failed', { err, email });
      throw new HttpsError('internal', 'Failed to create Firebase Auth user.');
    }

    // 2. Create Firestore document keyed by Auth UID
    try {
      const isFullyRegistered = !!(
        firstname && surname && email && d.address?.trim() &&
        d.gender?.trim() && d.dateOfBirth?.trim() &&
        d.nationality?.trim() && d.religion?.trim()
      );

      await firestore.collection('users').doc(uid).set({
        name: { firstname, surname, suffix: d.suffix || '' },
        nickname: d.nickname || firstname,
        email,
        address: d.address?.trim() || '',
        gender: d.gender || '',
        dateOfBirth: d.dateOfBirth || '',
        nationality: d.nationality || '',
        religion: d.religion || '',
        img: null,
        isFullyRegistered,
        isGoogleUser: false,
        emailVerified: !!d.emailVerified,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      // Auth user was created but Firestore write failed — clean up
      logger.error('[createUserByAdmin] Firestore write failed', { err, uid });
      await getAuth().deleteUser(uid).catch(() => undefined);
      throw new HttpsError('internal', 'Failed to create user profile. Auth user was rolled back.');
    }

    logger.info('[createUserByAdmin] created', { uid, email });
    return { uid };
  }
);

interface UpdateUserByAdminRequest {
  targetUid: string;
  email: string;
  firstname: string;
  surname: string;
  suffix?: string;
  nickname?: string;
  address?: string;
  gender?: string;
  dateOfBirth?: string;
  nationality?: string;
  religion?: string;
  emailVerified?: boolean;
}

export const updateUserByAdmin = onCall<
  UpdateUserByAdminRequest,
  Promise<{ success: boolean }>
>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }

    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    await requireSuperAdmin(request.auth.uid, callerEmail);

    const data = request.data || {};
    const targetUid = data.targetUid?.trim();
    const email = data.email?.trim().toLowerCase();
    const firstname = data.firstname?.trim();
    const surname = data.surname?.trim();
    if (!targetUid || !email || !firstname || !surname) {
      throw new HttpsError('invalid-argument', 'User ID, email, first name, and surname are required.');
    }

    try {
      await getAuth().updateUser(targetUid, {
        email,
        displayName: `${firstname} ${surname}`,
        emailVerified: !!data.emailVerified,
      });

      const isFullyRegistered = !!(
        firstname && surname && email && data.address?.trim() &&
        data.gender?.trim() && data.dateOfBirth?.trim() &&
        data.nationality?.trim() && data.religion?.trim()
      );
      await firestore.collection('users').doc(targetUid).set({
        name: { firstname, surname, suffix: data.suffix || '' },
        nickname: data.nickname || firstname,
        email,
        address: data.address?.trim() || '',
        gender: data.gender || '',
        dateOfBirth: data.dateOfBirth || '',
        nationality: data.nationality || '',
        religion: data.religion || '',
        emailVerified: !!data.emailVerified,
        isFullyRegistered,
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      return { success: true };
    } catch (err: any) {
      logger.error('[updateUserByAdmin] update failed', { err, targetUid });
      if (err?.code === 'auth/user-not-found') {
        throw new HttpsError('not-found', 'Target user not found.');
      }
      if (err?.code === 'auth/email-already-exists') {
        throw new HttpsError('already-exists', 'A user with this email already exists.');
      }
      throw new HttpsError('internal', 'Failed to update the user account.');
    }
  }
);

export const updateGuideByAdmin = onCall<
  { targetUid: string; email: string; firstName: string; lastName: string },
  Promise<{ success: boolean }>
>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }

    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    await requireSuperAdmin(request.auth.uid, callerEmail);

    const data = request.data || {};
    const targetUid = data.targetUid?.trim();
    const email = data.email?.trim().toLowerCase();
    const firstName = data.firstName?.trim();
    const lastName = data.lastName?.trim();
    if (!targetUid || !email || !firstName || !lastName) {
      throw new HttpsError('invalid-argument', 'Guide ID, email, first name, and last name are required.');
    }

    try {
      await getAuth().updateUser(targetUid, {
        email,
        displayName: `${firstName} ${lastName}`,
      });
      return { success: true };
    } catch (err: any) {
      logger.error('[updateGuideByAdmin] update failed', { err, targetUid });
      if (err?.code === 'auth/user-not-found') {
        throw new HttpsError('not-found', 'Target guide account not found.');
      }
      if (err?.code === 'auth/email-already-exists') {
        throw new HttpsError('already-exists', 'A user with this email already exists.');
      }
      throw new HttpsError('internal', 'Failed to update the guide account.');
    }
  }
);

export const getUserAuth = onCall<{ targetUid: string }, Promise<{ emailVerified: boolean }>>(
  { region: 'us-central1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'You must be signed in.');
    }

    const callerEmail = (request.auth.token && (request.auth.token as any).email) || '';
    await requireAdmin(request.auth.uid, callerEmail);

    const data = request.data as any || {};
    const targetUid = data.targetUid;
    if (!targetUid || typeof targetUid !== 'string') {
      throw new HttpsError('invalid-argument', 'targetUid is required.');
    }

    try {
      const userRecord = await getAuth().getUser(targetUid);
      return { emailVerified: !!userRecord.emailVerified };
    } catch (err: any) {
      logger.error('[getUserAuth] failed', { err, targetUid });
      if (err.code === 'auth/user-not-found' || err.message?.includes('user-not-found')) {
        throw new HttpsError('not-found', 'Target user not found.');
      }
      throw new HttpsError('internal', 'Failed to fetch user Auth status.');
    }
  }
);

export const permanentlyDeleteScheduledUsers = onSchedule(
  { schedule: 'every 1 minutes', timeZone: 'Asia/Manila', region: 'us-central1' },
  async () => {
    const now = new Date();
    const due = await firestore.collection('users')
      .where('deletionStatus', '==', 'scheduled')
      .where('deletionAt', '<=', now)
      .limit(100)
      .get();

    for (const userDoc of due.docs) {
      const uid = userDoc.id;
      try {
        await deleteUserOwnedData(uid);
        await getAuth().deleteUser(uid);
        logger.info('[permanentlyDeleteScheduledUsers] deleted account', { uid });
      } catch (err: any) {
        logger.error('[permanentlyDeleteScheduledUsers] failed', { uid, err });
      }
    }
  }
);

// ── Cleanup stale sessionSlotLocks (> 7 days old) ─────────────────────────
export const cleanupStaleSlotLocks = onSchedule(
  'every 24 hours',
  async () => {
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const stale = await firestore.collection('sessionSlotLocks')
      .where('createdAt', '<=', cutoff)
      .limit(100)
      .get();

    if (stale.empty) {
      logger.info('[cleanupStaleSlotLocks] no stale locks found');
      return;
    }

    const batch = firestore.batch();
    stale.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    logger.info('[cleanupStaleSlotLocks] deleted', { count: stale.size });
  }
);

// ── Cleanup old activity log entries (> 90 days old) ───────────────────────
export const cleanupOldActivityLogs = onSchedule(
  'every 24 hours',
  async () => {
    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const old = await firestore.collection('activityLog')
      .where('timestamp', '<=', cutoff)
      .limit(100)
      .get();

    if (old.empty) return;

    const batch = firestore.batch();
    old.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    logger.info('[cleanupOldActivityLogs] deleted', { count: old.size });
  }
);

// ── FCM Push: send push when a notification doc is created ─────────────────
export const sendPushOnNotification = onDocumentCreated(
  'notifications/{userId}/{notificationId}',
  async (event) => {
    const { userId, notificationId } = event.params;
    const notif = event.data?.data();
    if (!notif) return;

    try {
      // Fetch FCM tokens for this user
      const tokensSnap = await firestore
        .collection('users').doc(userId)
        .collection('fcmTokens').get();

      if (tokensSnap.empty) {
        logger.info('[sendPushOnNotification] no FCM tokens for user', { userId });
        return;
      }

      const tokens = tokensSnap.docs.map((d) => d.id);

      const message = {
        notification: {
          title: notif.title || 'CATOur',
          body: notif.message || '',
        },
        data: {
          type: notif.type || '',
          sessionId: notif.sessionId || '',
          link: notif.link || '',
          notificationId,
        },
        tokens,
      };

      const response = await getMessaging().sendEachForMulticast(message);
      logger.info('[sendPushOnNotification] sent', {
        userId,
        notificationId,
        successCount: response.successCount,
        failureCount: response.failureCount,
      });

      // Clean up invalid tokens
      if (response.failureCount > 0) {
        const batch = firestore.batch();
        response.responses.forEach((resp, idx) => {
          if (!resp.success && resp.error?.code === 'messaging/invalid-registration-token') {
            batch.delete(tokensSnap.docs[idx].ref);
          }
        });
        await batch.commit();
      }
    } catch (err) {
      logger.error('[sendPushOnNotification] failed', { userId, notificationId, err });
    }
  }
);

// ── FCM Push: notify tourists when session status changes ──────────────────
export const sendPushOnSessionStatusChange = onDocumentUpdated(
  'sessions/{sessionId}',
  async (event) => {
    const { sessionId } = event.params;
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    const prevStatus = before.status;
    const newStatus = after.status;
    if (prevStatus === newStatus) return;

    // Only notify on active and ended transitions
    if (newStatus !== 'active' && newStatus !== 'ended') return;

    const touristUids: string[] = Array.isArray(after.touristUids) ? after.touristUids : [];
    if (touristUids.length === 0) return;

    const destinationName = after.destinationName || 'Tour';
    const title = newStatus === 'active' ? 'Tour Started' : 'Tour Ended';
    const body = newStatus === 'active'
      ? `The tour "${destinationName}" has started!`
      : `The tour "${destinationName}" has ended.`;

    try {
      // Collect all FCM tokens for all tourists in the session
      const tokenPromises = touristUids.map((uid) =>
        firestore.collection('users').doc(uid).collection('fcmTokens').get()
      );
      const tokenSnaps = await Promise.all(tokenPromises);

      const allTokens: string[] = [];
      tokenSnaps.forEach((snap) => {
        snap.docs.forEach((d) => allTokens.push(d.id));
      });

      if (allTokens.length === 0) return;

      const message = {
        notification: { title, body },
        data: {
          type: newStatus === 'active' ? 'session_started' : 'session_ended',
          sessionId,
          destinationName,
        },
        tokens: allTokens,
      };

      const response = await getMessaging().sendEachForMulticast(message);
      logger.info('[sendPushOnSessionStatusChange] sent', {
        sessionId,
        newStatus,
        touristCount: touristUids.length,
        tokenCount: allTokens.length,
        successCount: response.successCount,
        failureCount: response.failureCount,
      });
    } catch (err) {
      logger.error('[sendPushOnSessionStatusChange] failed', { sessionId, err });
    }
  }
);

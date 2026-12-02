import { beforeEach, describe, expect, it, vi } from 'vitest';

const { runTransactionMock, setDocMock, addDocMock, getDocMock, onSnapshotMock } = vi.hoisted(() => ({
  runTransactionMock: vi.fn(),
  setDocMock: vi.fn(),
  addDocMock: vi.fn(),
  getDocMock: vi.fn(),
  onSnapshotMock: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((db: unknown, path: string) => ({ db, path })),
  doc: vi.fn((db: unknown, path: string, id?: string) => ({ db, path, id })),
  getFirestore: vi.fn(() => ({ type: 'fake-db' })),
  getDoc: getDocMock,
  setDoc: setDocMock,
  addDoc: addDocMock,
  runTransaction: runTransactionMock,
  onSnapshot: onSnapshotMock,
  serverTimestamp: vi.fn(() => 'server-ts'),
  query: vi.fn((...args: unknown[]) => ({ type: 'query', args })),
  orderBy: vi.fn((field: string, dir?: string) => ({ field, dir })),
  limit: vi.fn((n: number) => ({ limit: n })),
  Timestamp: class Timestamp {},
}));

vi.mock('../firebase', () => ({
  firestore: { type: 'fake-firestore' },
}));

import {
  buildChatId,
  getOrCreateChat,
  sendMessage,
  subscribeMessages,
  getChatThread,
} from './chatService';

const isoNow = '2026-09-04T12:00:00.000Z';

const makeTx = (existing: boolean) => {
  const tx = {
    get: vi.fn().mockResolvedValue({ exists: () => existing }),
    set: vi.fn(),
  };
  runTransactionMock.mockImplementation(
    async (_db: unknown, cb: (t: typeof tx) => Promise<void>) => cb(tx),
  );
  return tx;
};

beforeEach(() => {
  runTransactionMock.mockReset();
  setDocMock.mockReset();
  addDocMock.mockReset();
  getDocMock.mockReset();
  onSnapshotMock.mockReset();
});

describe('buildChatId', () => {
  it('builds a deterministic id from session and tourist', () => {
    expect(buildChatId('set-abc-1', 'user-9')).toBe('set-abc-1_user-9');
  });
});

describe('getOrCreateChat', () => {
  const params = {
    sessionId: 'set-abc-1',
    guideId: 'guide-1',
    guideName: 'Gina',
    touristId: 'user-9',
    touristName: 'Tina',
  };

  it('creates the chat doc when it does not exist (create path)', async () => {
    const tx = makeTx(false);
    const chatId = await getOrCreateChat(params);

    expect(chatId).toBe('set-abc-1_user-9');
    expect(tx.get).toHaveBeenCalledTimes(1);
    expect(tx.set).toHaveBeenCalledTimes(1);
    const payload = tx.set.mock.calls[0][1];
    expect(payload).toMatchObject({
      sessionId: 'set-abc-1',
      guideId: 'guide-1',
      guideName: 'Gina',
      touristId: 'user-9',
      touristName: 'Tina',
      participants: ['guide-1', 'user-9'],
      createdAt: 'server-ts',
    });
    // No plain setDoc — the write happens inside the transaction only.
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it('does NOT write when the chat doc already exists (no-op on second opener)', async () => {
    const tx = makeTx(true);
    const chatId = await getOrCreateChat(params);

    expect(chatId).toBe('set-abc-1_user-9');
    expect(tx.get).toHaveBeenCalledTimes(1);
    // The second opener must never update an existing doc — that was the
    // permission-denied bug that killed the realtime subscription.
    expect(tx.set).not.toHaveBeenCalled();
    expect(setDocMock).not.toHaveBeenCalled();
  });
});

describe('sendMessage', () => {
  it('adds the message doc and updates the thread preview fields', async () => {
    addDocMock.mockResolvedValue({ id: 'msg-1' });
    setDocMock.mockResolvedValue(undefined);

    await sendMessage({
      chatId: 'set-abc-1_user-9',
      senderId: 'guide-1',
      senderName: 'Gina',
      text: '  Hello there  ',
    });

    expect(addDocMock).toHaveBeenCalledTimes(1);
    expect(addDocMock.mock.calls[0][1]).toMatchObject({
      senderId: 'guide-1',
      senderName: 'Gina',
      text: 'Hello there',
      read: false,
      createdAt: 'server-ts',
    });
    expect(setDocMock).toHaveBeenCalledTimes(1);
    expect(setDocMock.mock.calls[0][1]).toMatchObject({
      lastMessage: 'Hello there',
      lastMessageSenderId: 'guide-1',
      lastMessageAt: 'server-ts',
    });
    expect(setDocMock.mock.calls[0][2]).toEqual({ merge: true });
  });

  it('ignores blank messages', async () => {
    await sendMessage({
      chatId: 'set-abc-1_user-9',
      senderId: 'guide-1',
      senderName: 'Gina',
      text: '   ',
    });
    expect(addDocMock).not.toHaveBeenCalled();
    expect(setDocMock).not.toHaveBeenCalled();
  });
});

describe('subscribeMessages', () => {
  it('maps the snapshot to ChatMessage[] and delivers updates in realtime', () => {
    const onChange = vi.fn();
    let handler: (snap: unknown) => void = () => undefined;

    onSnapshotMock.mockImplementation(
      (_q: unknown, next: (snap: unknown) => void) => {
        handler = next;
        return () => undefined;
      },
    );

    subscribeMessages('set-abc-1_user-9', onChange);

    // First snapshot (initial load)
    handler({
      docs: [
        {
          id: 'm1',
          data: () => ({
            senderId: 'user-9',
            senderName: 'Tina',
            text: 'Hi guide!',
            createdAt: { toDate: () => new Date(isoNow) },
            read: false,
          }),
        },
      ],
    });

    // Second snapshot (realtime update — new message from the guide)
    handler({
      docs: [
        {
          id: 'm1',
          data: () => ({
            senderId: 'user-9',
            senderName: 'Tina',
            text: 'Hi guide!',
            createdAt: { toDate: () => new Date(isoNow) },
            read: false,
          }),
        },
        {
          id: 'm2',
          data: () => ({
            senderId: 'guide-1',
            senderName: 'Gina',
            text: 'Welcome aboard!',
            createdAt: { toDate: () => new Date('2026-09-04T12:01:00.000Z') },
            read: false,
          }),
        },
      ],
    });

    expect(onChange).toHaveBeenCalledTimes(2);
    const latest = onChange.mock.calls[1][0] as Array<{ id: string; text: string; createdAt: string }>;
    expect(latest).toHaveLength(2);
    expect(latest[1]).toMatchObject({
      id: 'm2',
      senderId: 'guide-1',
      senderName: 'Gina',
      text: 'Welcome aboard!',
      read: false,
    });
    expect(latest[1].createdAt).toBe('2026-09-04T12:01:00.000Z');
  });
});

describe('getChatThread', () => {
  it('returns null when the chat doc is missing', async () => {
    getDocMock.mockResolvedValue({ exists: () => false });
    await expect(getChatThread('set-abc-1_user-9')).resolves.toBeNull();
  });

  it('maps an existing chat doc to a ChatThread', async () => {
    getDocMock.mockResolvedValue({
      exists: () => true,
      id: 'set-abc-1_user-9',
      data: () => ({
        sessionId: 'set-abc-1',
        guideId: 'guide-1',
        guideName: 'Gina',
        touristId: 'user-9',
        touristName: 'Tina',
        lastMessage: 'See you!',
        lastMessageSenderId: 'user-9',
        lastMessageAt: { toDate: () => new Date(isoNow) },
      }),
    });

    const thread = await getChatThread('set-abc-1_user-9');
    expect(thread).toMatchObject({
      id: 'set-abc-1_user-9',
      sessionId: 'set-abc-1',
      guideId: 'guide-1',
      guideName: 'Gina',
      touristId: 'user-9',
      touristName: 'Tina',
      lastMessage: 'See you!',
      lastMessageSenderId: 'user-9',
      lastMessageAt: isoNow,
    });
  });
});
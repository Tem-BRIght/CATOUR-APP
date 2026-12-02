// src/pages/TourSession/TouristChat.tsx
// ─────────────────────────────────────────────────────────────────────────────
// Tourist-side 1:1 chat with the tour guide for a specific session.
//
// Route: /tour-chat/:sessionId  (protected for the `user` role)
//
// The thread is deterministic — chats/{sessionId}_{touristId} — the same id
// the guide opens from TouristList.tsx, so both sides always land in the
// same conversation for a tour. Opening this page is idempotent: it calls
// getOrCreateChat() (setDoc merge) before subscribing, so it never wipes or
// duplicates history.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useEffect, useRef, useState } from 'react';
import { useHistory, useParams } from 'react-router-dom';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonFooter,
  IonButtons,
  IonBackButton,
  IonIcon,
  IonButton,
  IonSpinner,
  IonToast,
} from '@ionic/react';
import { chatbubblesOutline, sendOutline } from 'ionicons/icons';
import { useAuth } from '../../context/AuthContext';
import { getSession, TourSession } from '../../services/sessionService';
import {
  getOrCreateChat,
  sendMessage,
  subscribeMessages,
  ChatMessage,
} from '../../services/chatService';
import { getUserProfile } from '../../services/userProfileService';
import './TouristChat.css';

interface RouteParams {
  sessionId: string;
}

const formatTime = (iso: string): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

const TouristChat: React.FC = () => {
  const { sessionId } = useParams<RouteParams>();
  const history = useHistory();
  const { currentUser, authLoading } = useAuth();

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [session, setSession] = useState<TourSession | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [sending, setSending] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [guideName, setGuideName] = useState('Tour Guide');
  const [myName, setMyName] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // ── Resolve the session + thread once ──────────────────────────────────
  useEffect(() => {
    if (authLoading) return;
    if (!currentUser?.uid) {
      setLoading(false);
      setErrorMsg('Please log in to chat with your guide.');
      return;
    }
    if (!sessionId) {
      setLoading(false);
      setErrorMsg('This chat link isn\u2019t valid.');
      return;
    }

    let cancelled = false;

    // Reset any state left over from a previously opened thread before
    // loading the new one (react-router may keep the component mounted).
    setMessages([]);
    setChatId(null);
    setErrorMsg('');
    setGuideName('Tour Guide');
    setMyName('');
    setLoading(true);

    const load = async () => {
      try {
        const data = await getSession(sessionId);
        if (cancelled) return;
        if (!data) {
          setLoading(false);
          setErrorMsg('We couldn\u2019t find this tour session.');
          return;
        }

        const isParticipant =
          data.guideId === currentUser.uid ||
          (Array.isArray(data.touristUids) && data.touristUids.includes(currentUser.uid));
        if (!isParticipant) {
          setLoading(false);
          setErrorMsg('You can only chat about tours you have joined.');
          return;
        }

        setSession(data);
        setGuideName(data.guideName || 'Tour Guide');

        // Best display name: the snapshot stored on the session when the
        // tourist joined, then the users profile, then the Auth displayName.
        const touristSnapshotName = (data.tourists || [])
          .find((tourist) => tourist.uid === currentUser.uid)?.name?.trim();

        let touristName = touristSnapshotName || '';
        if (!touristName) {
          try {
            const profile = await getUserProfile(currentUser.uid);
            const firstName = profile?.name?.firstname?.trim() || '';
            const surname = profile?.name?.surname?.trim() || '';
            touristName = [firstName, surname].filter(Boolean).join(' ').trim();
          } catch {
            touristName = '';
          }
        }
        touristName = touristName || currentUser.displayName?.trim() || 'Tourist';
        setMyName(touristName);

        const threadId = await getOrCreateChat({
          sessionId,
          guideId: data.guideId || '',
          guideName: data.guideName || 'Tour Guide',
          touristId: currentUser.uid,
          touristName,
        });
        if (cancelled) return;
        setChatId(threadId);
      } catch (err) {
        console.error('[TouristChat] Failed to open chat:', err);
        if (!cancelled) {
          setErrorMsg(
            (err as { code?: string })?.code === 'permission-denied'
              ? 'You can only chat about tours you have joined.'
              : 'Could not open this chat. Please try again.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => { cancelled = true; };
  }, [sessionId, currentUser, authLoading]);

  // ── Subscribe to the thread's messages ──────────────────────────────────
  useEffect(() => {
    if (!chatId) return;
    const unsubscribe = subscribeMessages(chatId, setMessages);
    return () => unsubscribe();
  }, [chatId]);

  // ── Auto-scroll to the newest message ───────────────────────────────────
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, chatId]);

  const handleSend = async () => {
    if (!chatId || !currentUser || !chatText.trim() || sending) return;
    setSending(true);
    try {
      await sendMessage({
        chatId,
        senderId: currentUser.uid,
        senderName: myName || currentUser.displayName?.trim() || 'Tourist',
        text: chatText,
      });
      setChatText('');
    } catch (err) {
      console.error('[TouristChat] Failed to send message:', err);
      setToastMsg('Could not send your message. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const myUid = currentUser?.uid;

  return (
    <IonPage>
      <IonHeader className="ion-no-border">
        <IonToolbar className="tc-header">
          <IonButtons slot="start">
            <IonBackButton defaultHref="/home" />
          </IonButtons>
          <IonTitle className="tc-title">
            <span className="tc-guide-name">{guideName}</span>
            <span className="tc-subtitle">
              {session?.destinationName || session?.tourTypeName || 'Tour chat'}
            </span>
          </IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="tc-content">
        {loading ? (
          <div className="tc-loading">
            <IonSpinner name="crescent" />
            <p>Loading chat…</p>
          </div>
        ) : errorMsg ? (
          <div className="tc-empty">
            <div className="tc-empty-icon">
              <IonIcon icon={chatbubblesOutline} />
            </div>
            <p>{errorMsg}</p>
            <span>Return to your tours to pick another session.</span>
            <IonButton className="tc-home-btn" onClick={() => history.push('/tour')}>
              Back to My Tours
            </IonButton>
          </div>
        ) : (
          <>
            {messages.length === 0 ? (
              <div className="tc-empty">
                <div className="tc-empty-icon">
                  <IonIcon icon={chatbubblesOutline} />
                </div>
                <p>No messages yet</p>
                <span>Say hello to {guideName}!</span>
              </div>
            ) : (
              <div className="tc-list">
                {messages.map((msg) => {
                  const mine = msg.senderId === myUid;
                  return (
                    <div
                      key={msg.id}
                      className={`tc-bubble ${mine ? 'tc-bubble--mine' : 'tc-bubble--theirs'}`}
                    >
                      {!mine && msg.senderName && (
                        <span className="tc-sender">{msg.senderName}</span>
                      )}
                      <span className="tc-text">{msg.text}</span>
                      <span className="tc-time">{formatTime(msg.createdAt)}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <div ref={bottomRef} />
          </>
        )}
      </IonContent>

      <IonFooter className="ion-no-border tc-footer">
        <div className="tc-input-bar">
          <input
            className="tc-input"
            type="text"
            placeholder={`Message ${guideName}…`}
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            maxLength={500}
            aria-label={`Message ${guideName}`}
          />
          <button
            type="button"
            className="tc-send-btn"
            onClick={handleSend}
            disabled={!chatText.trim() || sending || !chatId || !!errorMsg}
            aria-label="Send message"
          >
            <IonIcon icon={sendOutline} />
          </button>
        </div>
      </IonFooter>

      <IonToast
        isOpen={!!toastMsg}
        message={toastMsg}
        duration={3000}
        position="bottom"
        onDidDismiss={() => setToastMsg('')}
      />
    </IonPage>
  );
};

export default TouristChat;

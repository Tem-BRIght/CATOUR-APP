import React, { useEffect, useState } from 'react';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonBackButton,
  IonList,
  IonItem,
  IonLabel,
  IonIcon,
  IonButton,
  IonTextarea,
  IonToast,
} from '@ionic/react';
import {
  headsetOutline,
  callOutline,
  mailOutline,
  locationOutline,
  chatbubblesOutline,
  logoFacebook,
  logoInstagram,
  timeOutline,
  sendOutline,
  checkmarkCircleOutline,
  imageOutline,
  closeCircleOutline,
} from 'ionicons/icons';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  collection, doc, onSnapshot, serverTimestamp, setDoc, updateDoc,
  query, where,
} from 'firebase/firestore';
import { useHistory } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { firestore, storage } from '../../../firebase';

import './ContactSupport.css';

const SUPPORT_CATEGORIES = [
  { id: 'General Inquiry', label: 'General Inquiry', priority: 'Low', icon: '❓' },
  { id: 'Tour Booking',    label: 'Tour Booking',    priority: 'Medium', icon: '🗺️' },
  { id: 'Payment',         label: 'Payment & Fees',  priority: 'High', icon: '💳' },
  { id: 'Technical Bug',   label: 'Technical Issue', priority: 'Medium', icon: '🛠️' },
  { id: 'Safety Concern',  label: 'Safety Concern',  priority: 'Urgent', icon: '⚠️' },
  { id: 'Feedback',        label: 'Feedback',        priority: 'Low', icon: '⭐' },
];

const ContactSupport: React.FC = () => {
  const [selectedCategory, setSelectedCategory] = useState('General Inquiry');
  const [message, setMessage] = useState('');
  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [ticketStatus, setTicketStatus] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null);
  const { user } = useAuth();
  const history = useHistory();

  const now = new Date();
  const hour = now.getHours();
  const isOpen = hour >= 9 && hour < 17; // 9 AM – 5 PM

  // Keep the latest ticket id so a resolved conversation can be reopened.
  useEffect(() => {
    if (!user?.uid) return;

    const unsubscribe = onSnapshot(
      query(
        collection(firestore, 'supportTickets'),
        where('userId', '==', user.uid),
      ),
      (snapshot) => {
        if (snapshot.empty) {
          setTicketId(null);
          return;
        }
        const latest = [...snapshot.docs].sort((a, b) => {
          const aTime = a.data().lastMessageAt?.toMillis?.() ?? 0;
          const bTime = b.data().lastMessageAt?.toMillis?.() ?? 0;
          return bTime - aTime;
        })[0];
        setTicketId(latest.id);
      },
      (error) => console.error('[ContactSupport] ticket listener failed:', error),
    );

    return () => unsubscribe();
  }, [user?.uid]);

  useEffect(() => {
    if (!ticketId) return;
    const ticketRef = doc(firestore, 'supportTickets', ticketId);
    return onSnapshot(ticketRef, snap => {
      if (!snap.exists()) {
        setTicketId(null);
        setTicketStatus(null);
        return;
      }
      const data = snap.data();
      setTicketStatus(data.status ?? null);
    });
  }, [ticketId]);

  const handleSendMessage = async () => {
    if (!message.trim() && !attachment) {
      setToastMsg('Enter a message or attach a photo before sending.');
      setShowToast(true);
      return;
    }

    try {
      if (!user?.uid) throw new Error('You must be signed in to contact support.');
      setSending(true);

      const text = message.trim();
      const lastMessage = text || 'Photo attachment';
      const catObj = SUPPORT_CATEGORIES.find(c => c.id === selectedCategory) || SUPPORT_CATEGORIES[0];
      const useExistingTicket = !!ticketId && ticketStatus !== 'resolved';
      const ticketRef = useExistingTicket
        ? doc(firestore, 'supportTickets', ticketId)
        : doc(collection(firestore, 'supportTickets'));
      const messageRef = doc(collection(ticketRef, 'messages'));

      if (useExistingTicket) {
        await updateDoc(ticketRef, {
          category: catObj.id,
          priority: catObj.priority,
          lastMessage,
          lastMessageAt: serverTimestamp(),
          lastMessageBySenderRole: 'user',
          status: 'open',
          unreadByAdmin: true,
          unreadByUser: false,
        });
      } else {
        await setDoc(ticketRef, {
          uid: user.uid,
          userId: user.uid,
          userEmail: user.email || null,
          email: user.email || null,
          userName: user.displayName || user.email?.split('@')[0] || 'Tourist',
          category: catObj.id,
          priority: catObj.priority,
          subject: `${catObj.label}: ${lastMessage.slice(0, 50)}${lastMessage.length > 50 ? '…' : ''}`,
          message: lastMessage,
          lastMessage,
          lastMessageAt: serverTimestamp(),
          lastMessageBySenderRole: 'user',
          assignedAdminId: null,
          status: 'open',
          unreadByAdmin: true,
          unreadByUser: false,
          createdAt: serverTimestamp(),
        });
      }
      let imageUrl: string | null = null;
      if (attachment) {
        const imageRef = storageRef(storage, `supportAttachments/${user.uid}/${ticketRef.id}/${Date.now()}-${attachment.name}`);
        await uploadBytes(imageRef, attachment, { contentType: attachment.type });
        imageUrl = await getDownloadURL(imageRef);
      }

      await setDoc(messageRef, {
        senderId: user.uid,
        senderRole: 'user',
        text,
        ...(imageUrl ? { imageUrl } : {}),
        createdAt: serverTimestamp(),
        readAt: null,
      });

      setMessage('');
      setAttachment(null);
      setAttachmentPreview(null);
      history.push(`/support-chat/${ticketRef.id}`);
    } catch (err) {
      console.error('[ContactSupport] failed to send message', err);
      setToastMsg('Unable to send your message right now. Please try again later.');
      setShowToast(true);
    } finally {
      setSending(false);
    }
  };

  const handleAttachment = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setToastMsg('Please choose an image file.');
      setShowToast(true);
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setToastMsg('Photos must be 20 MB or smaller.');
      setShowToast(true);
      return;
    }
    setAttachment(file);
    setAttachmentPreview(URL.createObjectURL(file));
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/settings" />
          </IonButtons>
          <IonTitle>Contact Support</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent>

        {/* Hero */}
        <div className="contact-hero">
          <IonIcon icon={headsetOutline} className="contact-hero-icon" />
          <h2>We're here to help</h2>
          <p>Our support team is ready to assist you with any questions or concerns.</p>
        </div>

        {/* Direct contact channels */}
        <IonList inset>
          <IonItem lines="none">
            <IonIcon icon={chatbubblesOutline} slot="start" />
            <IonLabel><strong>Direct Contact</strong></IonLabel>
          </IonItem>

          <IonItem button onClick={() => window.open('tel:6436431111')}>
            <IonIcon icon={callOutline} slot="start" />
            <IonLabel>
              <h2>Call CATO Office</h2>
              <p>643-1111 loc 1156</p>
            </IonLabel>
          </IonItem>

          <IonItem button onClick={() => window.open('mailto:support@catour.app')}>
            <IonIcon icon={mailOutline} slot="start" />
            <IonLabel>
              <h2>Email Support</h2>
              <p>support@catour.app</p>
            </IonLabel>
          </IonItem>

          <IonItem button onClick={() => window.open('https://maps.google.com/?q=Pasig+City+CATO+Office')}>
            <IonIcon icon={locationOutline} slot="start" />
            <IonLabel>
              <h2>Visit Us</h2>
              <p>Pasig City CATO Office, Pasig City</p>
            </IonLabel>
          </IonItem>
        </IonList>

        {/* Office hours */}
        <IonList inset>
          <IonItem lines="none">
            <IonIcon icon={timeOutline} slot="start" />
            <IonLabel>
              <strong>Office Hours</strong>
            </IonLabel>
            <span
              className={`status-badge${isOpen ? '' : ' status-badge--closed'}`}
              slot="end"
            >
              {isOpen ? '● Open' : '● Closed'}
            </span>
          </IonItem>

          <IonItem>
            <IonLabel>
              <div className="hours-row">
                <span>Monday – Friday</span>
                <span>9:00 AM – 5:00 PM</span>
              </div>
            </IonLabel>
          </IonItem>

          <IonItem>
            <IonLabel>
              <div className="hours-row">
                <span>Saturday</span>
                <span>9:00 AM – 12:00 PM</span>
              </div>
            </IonLabel>
          </IonItem>

          <IonItem>
            <IonLabel>
              <div className="hours-row">
                <span>Sunday & Holidays</span>
                <span>Closed</span>
              </div>
            </IonLabel>
          </IonItem>
        </IonList>

        {/* Social media */}
        <IonList inset>
          <IonItem lines="none">
            <IonIcon icon={chatbubblesOutline} slot="start" />
            <IonLabel><strong>Social Media</strong></IonLabel>
          </IonItem>

          <IonItem lines="none">
            <div className="social-row">
              <button
                className="social-btn social-btn--fb"
                onClick={() => window.open('https://facebook.com/pasigcitycato')}
              >
                <IonIcon icon={logoFacebook} />
                Facebook
              </button>
              <button
                className="social-btn social-btn--ig"
                onClick={() => window.open('https://instagram.com/pasigcitycato')}
              >
                <IonIcon icon={logoInstagram} />
                Instagram
              </button>
            </div>
          </IonItem>
        </IonList>

        {/* Send a message or return to the active conversation */}
        <IonList inset>
          <IonItem lines="none">
            <IonIcon icon={sendOutline} slot="start" />
            <IonLabel><strong>{ticketId ? 'Send a Message' : 'Send a Message'}</strong></IonLabel>
          </IonItem>
        </IonList>

        {ticketId && ticketStatus !== 'resolved' ? (
          <div className="contact-message-area">
            <IonButton
              expand="block"
              type="button"
              className="contact-send-btn"
              onClick={() => history.push(`/support-chat/${ticketId}`)}
            >
              <IonIcon icon={chatbubblesOutline} slot="start" />
              Back to Virtual Conversation
            </IonButton>
          </div>
        ) : (
          <div className="contact-message-area">
            <div className="support-category-label">Select Topic:</div>
            <div className="support-category-chips" role="radiogroup" aria-label="Support Topic">
              {SUPPORT_CATEGORIES.map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  className={`support-category-chip${selectedCategory === cat.id ? ' active' : ''}`}
                  onClick={() => setSelectedCategory(cat.id)}
                  aria-pressed={selectedCategory === cat.id}
                >
                  <span className="support-category-icon">{cat.icon}</span>
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>

            <IonTextarea
              placeholder="Describe your question or concern in detail…"
              rows={5}
              value={message}
              onIonInput={e => setMessage(e.detail.value ?? '')}
            />
            {attachmentPreview && (
              <div className="support-attachment-preview">
                <img src={attachmentPreview} alt="Selected support attachment" />
                <button type="button" aria-label="Remove photo" onClick={() => { setAttachment(null); setAttachmentPreview(null); }}>
                  <IonIcon icon={closeCircleOutline} />
                </button>
              </div>
            )}
            <label className="support-attachment-button">
              <IonIcon icon={imageOutline} />
              Add photo
              <input type="file" accept="image/*" onChange={handleAttachment} hidden />
            </label>
            <IonButton
              expand="block"
              type="button"
              className="contact-send-btn"
              disabled={sending || (!message.trim() && !attachment)}
              onClick={handleSendMessage}
            >
              <IonIcon icon={checkmarkCircleOutline} slot="start" />
              Send Message
            </IonButton>
          </div>
        )}

        <IonToast
          isOpen={showToast}
          message={toastMsg}
          duration={2800}
          position="bottom"
          onDidDismiss={() => setShowToast(false)}
        />

      </IonContent>
    </IonPage>
  );
};

export default ContactSupport;
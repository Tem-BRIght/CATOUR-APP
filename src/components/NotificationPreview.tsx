// src/components/NotificationPreview.tsx
import React, { useState } from 'react';
import {
  IonIcon,
  IonButton,
  IonToast,
} from '@ionic/react';
import {
  notificationsOutline,
  chatbubblesOutline,
  starOutline,
  locationOutline,
  informationCircleOutline,
  mapOutline,
} from 'ionicons/icons';
import './NotificationPreview.css';

interface SampleNotification {
  icon: string;
  iconBg: string;
  iconColor: string;
  title: string;
  body: string;
  time: string;
}

const sampleNotifications: SampleNotification[] = [
  {
    icon: chatbubblesOutline,
    iconBg: '#dbeafe',
    iconColor: '#2563eb',
    title: 'Tour Guide',
    body: 'Your guide is heading to the next stop. Please follow the marked path.',
    time: '2m ago',
  },
  {
    icon: starOutline,
    iconBg: '#fef3c7',
    iconColor: '#d97706',
    title: 'New Review Reply',
    body: 'Maria replied to your review at Catanauan Beach: "Thank you for visiting!"',
    time: '15m ago',
  },
  {
    icon: locationOutline,
    iconBg: '#dcfce7',
    iconColor: '#16a34a',
    title: 'Visit Recorded',
    body: 'Your visit to San Roque Church has been recorded successfully.',
    time: '1h ago',
  },
  {
    icon: mapOutline,
    iconBg: '#ede9fe',
    iconColor: '#7c3aed',
    title: '📍 New Destination',
    body: 'Malinao Falls is now available to explore! Check it out.',
    time: '3h ago',
  },
  {
    icon: informationCircleOutline,
    iconBg: '#f1f5f9',
    iconColor: '#64748b',
    title: 'System Update',
    body: 'App version 1.1.0 is now available with improved offline support.',
    time: '1d ago',
  },
];

const NotificationPreview: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [showToast, setShowToast] = useState(false);

  const handleClick = (index: number) => {
    setActiveIndex(activeIndex === index ? null : index);
  };

  const handleTestNotification = () => {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('CATOur Preview', {
        body: 'This is how push notifications will appear on your device.',
        icon: '/assets/icon/favicon.png',
      });
    } else {
      setShowToast(true);
    }
  };

  return (
    <div className="notification-preview">
      <div className="notification-preview-header">
        <h4>Notification Previews</h4>
        <IonButton
          fill="clear"
          size="small"
          className="test-notif-btn"
          onClick={handleTestNotification}
        >
          Test Push
        </IonButton>
      </div>

      <div className="notification-preview-list">
        {sampleNotifications.map((notif, idx) => (
          <div
            key={idx}
            className={`notification-preview-item${activeIndex === idx ? ' notification-preview-item--expanded' : ''}`}
            onClick={() => handleClick(idx)}
          >
            <div className="notif-preview-icon" style={{ background: notif.iconBg }}>
              <IonIcon icon={notif.icon} style={{ color: notif.iconColor }} />
            </div>
            <div className="notif-preview-content">
              <div className="notif-preview-top">
                <span className="notif-preview-title">{notif.title}</span>
                <span className="notif-preview-time">{notif.time}</span>
              </div>
              <p className="notif-preview-body">{notif.body}</p>
            </div>
          </div>
        ))}
      </div>

      <IonToast
        isOpen={showToast}
        message="Push notifications require browser permission or a native device."
        duration={3000}
        position="bottom"
        onDidDismiss={() => setShowToast(false)}
      />
    </div>
  );
};

export default NotificationPreview;

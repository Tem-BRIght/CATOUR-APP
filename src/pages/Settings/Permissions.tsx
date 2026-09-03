import React from 'react';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonBackButton,
  IonContent,
  IonItem,
  IonLabel,
  IonToggle,
  IonIcon,
} from '@ionic/react';
import {
  notificationsOutline,
  mapOutline,
  micOutline,
  cameraOutline,
  shieldCheckmarkOutline,
  checkmarkOutline,
} from 'ionicons/icons';
import { usePermissions, PermissionKey } from '../../context/PermissionsContext';
import './Permissions.css';



const permissionRows = [
  {
    key: 'notifications',
    label: 'Notifications',
    description: 'Receive trip alerts, reminders, and updates.',
    icon: notificationsOutline,
    color: 'blue',
  },
  {
    key: 'maps',
    label: 'Maps',
    description: 'Use navigation and location-based directions.',
    icon: mapOutline,
    color: 'green',
  },
  {
    key: 'voice',
    label: 'Voice',
    description: 'Enable voice guidance and voice search.',
    icon: micOutline,
    color: 'purple',
  },
  {
    key: 'camera',
    label: 'Camera',
    description: 'Scan tickets, capture photos, and verify visits.',
    icon: cameraOutline,
    color: 'orange',
  },
] as const;





const Permissions: React.FC = () => {
  const { permissions, ready, toggle, request } = usePermissions();

  const handleToggle = async (key: PermissionKey, nextValue: boolean) => {
    if (nextValue) {
      // Request actual OS permission
      const granted = await request(key);
      toggle(key, granted);
    } else {
      // Turn off — we can't revoke OS permissions, but we stop the app from using them
      toggle(key, false);
    }
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/settings" />
          </IonButtons>
          <IonTitle>Permissions</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent className="permissions-page">
        <div className="permissions-header">
          <div className="permissions-header__icon">
            <IonIcon icon={checkmarkOutline} />
          </div>
          <div>
            <h2>App permissions</h2>
            <p>Control the access CATOur can request on your device.</p>
          </div>
        </div>

        <div className="permissions-list">
          {permissionRows.map(({ key, label, description, icon, color }) => (
            <IonItem key={key} lines="full" className="permission-item">
              <div className={`permission-item__icon ${color}`} aria-hidden="true">
                <IonIcon icon={icon} />
              </div>
              <IonLabel className="permission-item__content">
                <h3>{label}</h3>
                <p>{description}</p>
              </IonLabel>
              <IonToggle
                slot="end"
                checked={permissions[key]}
                onIonChange={event => void handleToggle(key, event.detail.checked)}
                aria-label={label}
              />
            </IonItem>
          ))}
        </div>
      </IonContent>
    </IonPage>
  );
};

export default Permissions;

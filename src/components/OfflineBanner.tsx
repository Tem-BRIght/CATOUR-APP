import React from 'react';
import { IonIcon } from '@ionic/react';
import { cloud } from 'ionicons/icons';
import { useOffline } from '../context/OfflineContext';

/**
 * OfflineBanner
 * Shows a persistent banner at the top of the page when the device is offline.
 * Drop this into any page or layout to communicate connectivity status.
 */
const OfflineBanner: React.FC = () => {
  const { isOffline, wentOfflineAt } = useOffline();

  if (!isOffline) return null;

  const durationText = wentOfflineAt
    ? `since ${wentOfflineAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : '';

  return (
    <div className="offline-banner" role="status" aria-live="polite">
      <IonIcon icon={cloud} />
      <span>
        You're offline {durationText} — showing saved content. Some info may be out of date.
      </span>
    </div>
  );
};

export default OfflineBanner;

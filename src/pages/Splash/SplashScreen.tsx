import React, { useEffect } from 'react';
import { useHistory } from 'react-router-dom';
import { IonPage, IonContent } from '@ionic/react';
import { useAuth } from '../../context/AuthContext';
import { useOffline } from '../../context/OfflineContext';
import './SplashScreen.css';

const SplashScreen: React.FC = () => {
  const history = useHistory();
  const { isAuthenticated, authLoading, authError, role, mustChangePassword } = useAuth();
  const { isOffline } = useOffline();

  const roleLabel = role === 'tourguide' ? 'Tour Guide' : role === 'user' ? 'User' : null;
  const statusLabel = authLoading
    ? 'Checking session'
    : isOffline
      ? `Offline mode${roleLabel ? ` · ${roleLabel}` : ''}`
      : `Online${roleLabel ? ` · ${roleLabel}` : ''}`;

  useEffect(() => {
    // Do not make a routing decision until the authenticated user's role has
    // been loaded from Firestore.
    if (authLoading) return;

    const destination = !isAuthenticated || authError || !role
      ? '/login'
      : role === 'tourguide'
        ? (mustChangePassword ? '/tourguide/change-password' : '/tourguide/home')
        : '/home';

    history.replace(destination);
  }, [authError, authLoading, history, isAuthenticated, mustChangePassword, role]);

  return (
  <IonPage>
    <IonContent fullscreen>
      <div className="splash-content">

        {/* Decorative background circles */}
        <div className="splash-bg-circle c1" />
        <div className="splash-bg-circle c2" />
        <div className="splash-bg-circle c3" />

        {/* Center content */}
        <div className="splash-center">
          <div className="splash-logo-wrap">
            <img
              src='/assets/icon/catour.png'
              alt="Catour"
              className="splash-logo"
            />
          </div>

          <p className="splash-subtitle">Discover Pasig with AI Guidance</p>


          <div
            className={`splash-progress-wrap ${authLoading ? 'loading' : 'ready'}`}
            role="progressbar"
            aria-label={authLoading ? 'Loading app' : 'App ready'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={authLoading ? undefined : 100}
          >
            <div className="splash-progress-bar" />
          </div>
        </div>

        <p className="splash-powered">Powered by Pasig City Government</p>

      </div>
    </IonContent>
  </IonPage>
);
}

export default SplashScreen;

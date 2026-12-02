// App.tsx

import { Redirect, Route } from 'react-router-dom';
import {
  IonApp,
  IonRouterOutlet,
  setupIonicReact
} from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { AuthProvider } from './context/AuthContext';
import { useAuth, UserRole } from './context/AuthContext';
import { SignupProvider } from './context/SignupContext';
import { OfflineProvider } from './context/OfflineContext';
import { ThemeProvider } from './context/ThemeContext';
import { OnboardingProvider, useOnboarding } from './context/OnboardingContext';
import { PermissionsProvider } from './context/PermissionsContext';
// ── Splash ────────────────────────────────────────────────────────────────────
import SplashScreen      from './pages/Splash/SplashScreen';
import Onboarding        from './pages/Onboarding/Onboarding';

// ── Auth pages ────────────────────────────────────────────────────────────────
import Login             from './pages/Login/Login';
import SignUP1           from './pages/SignUp/signup1';
import SignUP2           from './pages/SignUp/signup2';
import SignUP3           from './pages/SignUp/signup3';
import ResetPassword     from './pages/ResetPassword/ResetPassword';
import TermsSignup       from './pages/SignUp/Terms';
import GoogleUserProfile from './pages/SignUp/googleUser/googleUser';

// ── Main app pages ────────────────────────────────────────────────────────────
import Home              from './pages/Home/home';
import PushNotificationsBootstrap from './components/PushNotificationsBootstrap';
import { ProximityAIProvider } from './context/Proximityaicontext'
import { stop as stopAIGuideTts } from './services/ttsService';
// FIX: this used to point at './pages/AI/Proximityaioverlay', which is the
// OLD/duplicate file that only re-exports the ProximityAIProvider (no UI).
// The actual visual "AI Talking" card lives in ProximityAITalkingOverlay.tsx —
// import that one instead, or the overlay will never appear on screen.
// If your project actually saved this file somewhere else (e.g. inside
// './pages/AI/'), change ONLY the path below to match — keep the component
// name ProximityAITalkingOverlay as-is.
import ProximityAITalkingOverlay from './pages/AI/ProximityAITalkingOverlay';
import PopularAll        from './pages/Home/PopularAll/PopularAll';
import RecommendedAll    from './pages/Home/RecommendedAll/RecommendedAll';
import DestinationDetail from './pages/Home/DestinationDetail/DestinationDetail';
import Notifications     from './pages/Home/Notifications/Notifications';

// ── Settings / Profile ────────────────────────────────────────────────────────
import Settings          from './pages/Settings/Settings';
import Profile           from './pages/Settings/Profile/profile';
import Favorites         from './pages/Settings/favorites/Favorites';
import MyReviews         from './pages/Settings/myReviews/MyReviews';
import BookingHistory    from './pages/Settings/Tour/Tour';
import Scan              from './pages/Settings/Scan/Scan';
import Tourguidefeedback from './pages/TourSession/Tourguidefeedback/TourGuideFeedback';
import About             from './pages/Settings/About';
import Permissions       from './pages/Settings/Permissions';
import Help              from './pages/Settings/Help';
import ContactSupport    from './pages/Settings/ContactSupport/ContactSupport';
import SupportChat       from './pages/Settings/ContactSupport/SupportChat';
import Terms             from './pages/Settings/Terms/Terms';
import VerifyEmail        from './pages/Settings/VerifyEmail/VerifyEmail';
import VerifyPhone        from './pages/Settings/VerifyPhone/VerifyPhone';
import ChangePassword     from './pages/Settings/ChangePassword/ChangePassword';

// ── Other ─────────────────────────────────────────────────────────────────────
import AIGuide           from './pages/AI/AIGuide';
import MapPage           from './pages/Map/maps';

// ── TourGuide ──────────────────────────────────────────────────────────────────
import TourGuideHome         from './pages/tourGuide/Home';
import TourGuideProfile      from './pages/tourGuide/Profile';
import TourGuideHistory      from './pages/tourGuide/History';
import TourGuideList         from './pages/tourGuide/TouristList';
import FeedbackQR            from './pages/tourGuide/Feedbackqr';
import Reviews               from './pages/tourGuide/Reviews';
import GenerateQR            from './pages/tourGuide/GenerateQR';
import TouristChangepass     from './pages/tourGuide/ChangePassword';
import TourGuideAnalytics    from './pages/tourGuide/Analytics';
// ── Tour Session (tourist view) ───────────────────────────────────────────────
import TourSession           from './pages/TourSession/TourSession';
import TouristChat           from './pages/TourSession/TouristChat';

/* Core CSS required for Ionic components to work properly */
import '@ionic/react/css/core.css';

/* Basic CSS for apps built with Ionic */
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';

/* Optional CSS utils */
import '@ionic/react/css/padding.css';
import '@ionic/react/css/float-elements.css';
import '@ionic/react/css/text-alignment.css';
import '@ionic/react/css/text-transformation.css';
import '@ionic/react/css/flex-utils.css';
import '@ionic/react/css/display.css';

/* Dark mode - using custom theme system instead of Ionic's dark.system.css */
/* import '@ionic/react/css/palettes/dark.system.css'; */

/* Theme variables */
import './theme/variables.css';
import './theme/animations.css';
import { Capacitor } from '@capacitor/core';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import React, { useEffect } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import OfflineBanner from './components/OfflineBanner';

setupIonicReact();

interface ProtectedRouteProps {
  component: React.ComponentType<any>;
  allowedRole: Exclude<UserRole, null>;
  [key: string]: any;
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  component: Component,
  allowedRole,
  ...routeProps
}) => {
  const { authLoading, authError, isAuthenticated, mustChangePassword, role } = useAuth();

  return (
    <Route
      {...routeProps}
      render={props => {
        if (authLoading) return <Redirect to="/splash" />;
        if (!isAuthenticated || authError || !role) return <Redirect to="/login" />;
        if (role !== allowedRole) {
          return <Redirect to={role === 'tourguide'
            ? (mustChangePassword ? '/tourguide/change-password' : '/tourguide/home')
            : '/home'} />;
        }
        return <Component {...props} />;
      }}
    />
  );
};

const App: React.FC = () => {
  useEffect(() => {
    try {
      const isNative = Capacitor.isNativePlatform?.() ?? Capacitor.getPlatform() !== 'web';
      if (!isNative) return;
      const nativeClientId = import.meta.env.VITE_GOOGLE_ANDROID_CLIENT_ID || import.meta.env.VITE_GOOGLE_CLIENT_ID;
      GoogleAuth.initialize({
        scopes: ['profile', 'email'],
        grantOfflineAccess: false,
        ...(nativeClientId ? { clientId: nativeClientId } : {}),
      }).catch(err => console.warn('[App] GoogleAuth.initialize failed', err));
    } catch (e) {
      console.warn('[App] GoogleAuth init error', e);
    }
  }, []);

  useEffect(() => {
    const stopOnExit = () => stopAIGuideTts();
    document.addEventListener('visibilitychange', stopOnExit);
    window.addEventListener('pagehide', stopOnExit);
    window.addEventListener('beforeunload', stopOnExit);
    return () => {
      document.removeEventListener('visibilitychange', stopOnExit);
      window.removeEventListener('pagehide', stopOnExit);
      window.removeEventListener('beforeunload', stopOnExit);
    };
  }, []);

  return (
  <AuthProvider>
    <ThemeProvider>
    <PermissionsProvider>
    <OnboardingProvider>
    <OfflineProvider>
    <SignupProvider>
      <ErrorBoundary>
        <IonApp>
          <OfflineBanner />
          <IonReactRouter>
            <ProximityAIProvider>
            <IonRouterOutlet>

              {/* ── Onboarding ──────────────────────────────────────────────────── */}
            <Route exact path="/onboarding"     component={Onboarding}         />

            {/* ── Splash ────────────────────────────────────────────────────── */}
            <Route exact path="/splash"         component={SplashScreen}      />

            {/* ── Auth ──────────────────────────────────────────────────────── */}
            <Route exact path="/login"          component={Login}             />
            <Route exact path="/reset-password" component={ResetPassword}     />
            <Route exact path="/signUp1"        component={SignUP1}           />
            <Route exact path="/signup2"        component={SignUP2}           />
            <Route exact path="/signup3"        component={SignUP3}           />
            <Route exact path="/terms-signup"   component={TermsSignup}       />
            <Route exact path="/googleUser"     component={GoogleUserProfile} />
            
            {/* ── Main app ──────────────────────────────────────────────────── */}
            <ProtectedRoute exact path="/home"           component={Home}              allowedRole="user" />
            <ProtectedRoute exact path="/popular"        component={PopularAll}        allowedRole="user" />
            <ProtectedRoute exact path="/recommended"    component={RecommendedAll}    allowedRole="user" />
            <ProtectedRoute exact path="/notifications"  component={Notifications}     allowedRole="user" />
            <ProtectedRoute exact path="/maps"           component={MapPage}           allowedRole="user" />
            <ProtectedRoute path="/destination/:id"      component={DestinationDetail} allowedRole="user" />
            
            <ProtectedRoute exact path="/ai-guide"       component={AIGuide}           allowedRole="user" />

            {/* ── Settings ──────────────────────────────────────────────────── */}
            <ProtectedRoute exact path="/settings"       component={Settings}          allowedRole="user" />
            <ProtectedRoute exact path="/profile"        component={Profile}           allowedRole="user" />
            <ProtectedRoute exact path="/favorites"      component={Favorites}         allowedRole="user" />
            <ProtectedRoute exact path="/my-reviews"     component={MyReviews}         allowedRole="user" />
            <ProtectedRoute exact path="/tour"           component={BookingHistory}    allowedRole="user" />
            <ProtectedRoute exact path="/scan"           component={Scan}              allowedRole="user" />
            <ProtectedRoute exact path="/settings/verify-email" component={VerifyEmail} allowedRole="user" />
            <ProtectedRoute exact path="/settings/verify-phone" component={VerifyPhone} allowedRole="user" />
            <ProtectedRoute exact path="/settings/change-password" component={ChangePassword} allowedRole="user" />
            <ProtectedRoute exact path="/settings/about" component={About}             allowedRole="user" />
            <ProtectedRoute exact path="/settings/permissions" component={Permissions} allowedRole="user" />
            <ProtectedRoute exact path="/settings/help"  component={Help}              allowedRole="user" />
            <ProtectedRoute exact path="/settings/contact-support" component={ContactSupport} allowedRole="user" />
            <ProtectedRoute exact path="/support-chat/:ticketId" component={SupportChat} allowedRole="user" />
            <ProtectedRoute exact path="/settings/terms"          component={Terms}             allowedRole="user" />

            {/* ── Destination detail ────────────────────────────────────────── */}

            
            {/* ── Tourguide ─────────────────────────────────────────────────── */}
            <ProtectedRoute exact path="/tourguide/home"            component={TourGuideHome}     allowedRole="tourguide" />
            <ProtectedRoute exact path="/tourguide/profile"         component={TourGuideProfile}  allowedRole="tourguide" />
            <ProtectedRoute exact path="/tourguide/history"         component={TourGuideHistory}  allowedRole="tourguide" />
            <ProtectedRoute exact path="/tourguide/list/:sessionId?" component={TourGuideList}     allowedRole="tourguide" />
            <ProtectedRoute exact path="/feedback-qr/:sessionId"    component={FeedbackQR}        allowedRole="tourguide" />
            <ProtectedRoute exact path="/tourguide/generateQR"      component={GenerateQR}        allowedRole="tourguide" />
            <ProtectedRoute exact path="/tourguide/change-password" component={TouristChangepass} allowedRole="tourguide" />
            <ProtectedRoute exact path="/tourguide/analytics"       component={TourGuideAnalytics} allowedRole="tourguide" />

            {/* ── Tour Session (tourist view) ────────────────────────────────── */}
            <ProtectedRoute exact path="/tour-session/:sessionId"   component={TourSession}      allowedRole="user" />
            <ProtectedRoute exact path="/tour-chat/:sessionId"      component={TouristChat}      allowedRole="user" />
            <ProtectedRoute exact path="/feedback/:sessionId" component={Tourguidefeedback} allowedRole="user" />
            <Route exact path="/reviews/:sessionId?/:guideId?" component={Reviews} />

            {/* ── Default: show loading first ────────────────────────────────── */}
            <Route exact path="/" render={() => <Redirect to="/splash" />} />
            <Route render={() => <Redirect to="/login" />} />

          </IonRouterOutlet>
          <ProximityAITalkingOverlay />
          </ProximityAIProvider>
          
          </IonReactRouter>

          <PushNotificationsBootstrap />
        </IonApp>
      </ErrorBoundary>
    </SignupProvider>
    </OfflineProvider>
    </OnboardingProvider>
    </PermissionsProvider>
    </ThemeProvider>
  </AuthProvider>
)};

export default App;

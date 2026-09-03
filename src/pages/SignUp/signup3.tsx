import React, { useEffect, useState } from 'react';
import {
  IonContent, IonPage, IonToolbar,
  IonButtons, IonBackButton, IonButton, IonInput,
  IonItem, IonLabel, IonIcon, IonLoading,
  IonAvatar, IonSelect, IonSelectOption,
} from '@ionic/react';
import { cameraOutline, checkmarkCircleOutline } from 'ionicons/icons';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { auth } from '../../firebase';
import { useSignup } from '../../context/SignupContext';
import { createUserProfile } from '../../services/userProfileService';
import { useIonRouter, useIonViewWillEnter } from '@ionic/react';
import OtherSelect from '../../components/OtherSelect';
import './signup.css';
import FeedbackOverlay from '../../components/FeedbackOverlay';

const RELIGIONS = [
  'Roman Catholic','Islam','Evangelical','Iglesia ni Cristo','Seventh-day Adventist',
  'United Church of Christ','Baptist','Other Christian','Buddhist','Hindu','Non-religious','Other',
];

const NATIONALITIES = [
  'Filipino','American','Japanese','Korean','Chinese',
  'British','Australian','Canadian','Indian','Other',
];

const SignUP3: React.FC = () => {
  const history   = useIonRouter();
  const { signupData, updateSignupData, resetSignupData } = useSignup();

  const [username,      setUsername]      = useState(signupData.username    ?? '');
  const [dateOfBirth,   setDateOfBirth]   = useState(signupData.dateOfBirth ?? '');
  const [age,           setAge]           = useState<string>(signupData.age ? String(signupData.age) : '');
  const [nationality,   setNationality]   = useState(signupData.nationality ?? '');
  const [otherNationality, setOtherNationality] = useState('');
  const [gender,        setGender]        = useState(signupData.gender ?? '');
  const [religion,      setReligion]      = useState('');
  const [otherReligion, setOtherReligion] = useState('');
  const [address,       setAddress]       = useState(signupData.address ?? '');
  const [acceptedTerms, setAcceptedTerms] = useState(signupData.acceptedTerms ?? false);
  const [termsError,    setTermsError]    = useState(false);
  const [profilePic,    setProfilePic]    = useState<string | null>(signupData.profilePic);
  const [loading,       setLoading]       = useState(false);
  const [showAlert,     setShowAlert]     = useState(false);
  const [alertHeader,   setAlertHeader]   = useState('');
  const [alertMessage,  setAlertMessage]  = useState('');

  const fileInputRef = React.useRef<HTMLInputElement>(null);



  // ── Auto-calc age from DOB ────────────────────────────────────────────────
  const handleDobChange = (value: string) => {
    setDateOfBirth(value);
    if (value) {
      const today   = new Date();
      const dob     = new Date(value);
      let calcAge   = today.getFullYear() - dob.getFullYear();
      const m       = today.getMonth() - dob.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) calcAge--;
      if (calcAge >= 0) setAge(String(calcAge));
    }
  };

  const ageValidationLabel = (() => {
    if (!dateOfBirth) return '';
    const dob = new Date(dateOfBirth);
    const today = new Date();
    let calculatedAge = today.getFullYear() - dob.getFullYear();
    const monthDifference = today.getMonth() - dob.getMonth();
    if (monthDifference < 0 || (monthDifference === 0 && today.getDate() < dob.getDate())) calculatedAge--;
    if (Number.isNaN(dob.getTime()) || dob > today) return 'Enter a valid date of birth.';
    if (calculatedAge < 10) return 'You must be at least 10 years old.';
    return `Age: ${calculatedAge} years old`;
  })();

  const ageValidationError = ageValidationLabel === 'Enter a valid date of birth.' ||
    ageValidationLabel === 'You must be at least 10 years old.';

  // ── Photo picker ──────────────────────────────────────────────────────────
  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      setProfilePic(result);
      updateSignupData({ profilePic: result });
    };
    reader.readAsDataURL(file);
  };

  const handleAcceptedTermsChange = (checked: boolean) => {
    setAcceptedTerms(checked);
    setTermsError(false);
    updateSignupData({ acceptedTerms: checked });
  };

  useIonViewWillEnter(() => {
    setAcceptedTerms(signupData.acceptedTerms ?? false);
    setTermsError(false);
  });

  useEffect(() => {
    setAcceptedTerms(signupData.acceptedTerms ?? false);
  }, [signupData.acceptedTerms]);

  // ── Submit ────────────────────────────────────────────────────────────────
  const handleSignUp = async () => {
    const selectedNationality = nationality === 'other' ? otherNationality.trim() : nationality;
    const selectedReligion = religion === 'Other' ? otherReligion.trim() : religion;

    if (!username.trim() || !dateOfBirth.trim() || !selectedNationality || !gender) {
      setAlertHeader('Missing Fields');
      setAlertMessage('Please fill in all required fields (Username, Date of Birth, Gender, Nationality).');
      setShowAlert(true);
      return;
    }
    if (!selectedReligion) {
      setAlertHeader('Missing Field');
      setAlertMessage('Please select your religion.');
      setShowAlert(true);
      return;
    }
    if (!address.trim()) {
      setAlertHeader('Missing Address');
      setAlertMessage('Please enter your full address.');
      setShowAlert(true);
      return;
    }
    const dob = new Date(dateOfBirth);
    const today = new Date();
    let calculatedAge = today.getFullYear() - dob.getFullYear();
    const monthDifference = today.getMonth() - dob.getMonth();
    if (monthDifference < 0 || (monthDifference === 0 && today.getDate() < dob.getDate())) calculatedAge--;
    if (Number.isNaN(dob.getTime()) || dob > today || calculatedAge < 10) {
      setAlertHeader('Age Requirement');
      setAlertMessage('You must be at least 10 years old to create an account.');
      setShowAlert(true);
      return;
    }
    if (!acceptedTerms) {
      setTermsError(true);
      setAlertHeader('Terms Required');
      setAlertMessage('Please accept the Terms and Conditions to continue.');
      setShowAlert(true);
      return;
    }

    if (!signupData.email || !signupData.password) {
      setAlertHeader('Missing Credentials');
      setAlertMessage('Your signup session expired. Please start over.');
      setShowAlert(true);
      setTimeout(() => history.push('/signUp1', 'root', 'replace'), 1500);
      return;
    }

    setLoading(true);
    try {
      const userCredential = await createUserWithEmailAndPassword(
        auth, signupData.email, signupData.password,
      );

      await createUserProfile(userCredential.user.uid, {
        name: {
          firstname: signupData.firstName,
          surname:   signupData.surname,
          suffix:    signupData.suffix,
        },
        email:             signupData.email,
        dateOfBirth,
        age,
        gender,
        nationality: selectedNationality,
        nickname:          username,
        img:               profilePic,
        address:           address.trim(),
        religion: selectedReligion,
        isGoogleUser:      false,
        isFullyRegistered: true,
        acceptedTerms,
        emailVerified:     userCredential.user.emailVerified,
        phoneVerified:     false,
      });

      resetSignupData();
      history.push('/home', 'root', 'replace');
    } catch (error: any) {
      setLoading(false);
      setAlertHeader('Sign Up Failed');
      if (error.code === 'auth/email-already-in-use') {
        setAlertMessage('This email is already registered. Please log in or use a different email.');
      } else if (error.code === 'auth/weak-password') {
        setAlertMessage('Your password is too weak. Please choose a stronger one.');
      } else {
        setAlertMessage(error.message || 'An unexpected error occurred. Please try again.');
      }
      setShowAlert(true);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────

  return (
    <IonPage>
      <IonContent className="login-content" fullscreen>

        <IonToolbar style={{ '--background': 'transparent', '--border-width': '0' }}>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/signup2" />
          </IonButtons>
        </IonToolbar>

        {/* Branding */}

        <div className="login-wrapper">
          <div className="logo-wrap">
            <img src="/assets/images/Pasig Logo.png" alt="Pasig Logo" className="logo" />
          </div>
          <h2 className="title">Catour</h2>
          <p className="subtitle">DISCOVER THE PASIG WITH AI GUIDANCE!</p>

          <div className="login-card">
            <div className="form">
              <p className="formSubtitle">Create your profile</p>

              {/* Photo Upload */}
              <div className="photo-upload">
                <div className="photo-container">
                  <IonAvatar className={`profile-avatar ${profilePic ? 'has-photo' : 'no-photo'}`}>
                    {profilePic ? (
                      <img src={profilePic} alt="Profile" />
                    ) : (
                      <div className="placeholder">
                        <IonIcon icon={cameraOutline} className="placeholder-icon" />
                        <span>Add Photo</span>
                      </div>
                    )}
                  </IonAvatar>
                  <input type="file" ref={fileInputRef} accept="image/*" onChange={handleFileSelect} style={{ display: 'none' }} />
                  <IonButton fill="clear" className="camera-button" onClick={() => fileInputRef.current?.click()}>
                    <IonIcon icon={profilePic ? checkmarkCircleOutline : cameraOutline} />
                  </IonButton>
                </div>
                <p className="photo-hint">{profilePic ? 'Tap to change photo' : 'Tap the camera icon to upload a profile picture'}</p>
              </div>

              {/* Name fields */}
              <IonLabel position="stacked" className="signup-3-label">First Name *</IonLabel>
              <IonItem className="input-item">
                <IonInput placeholder="Enter your first name" value={signupData.firstName} readonly className="text-input" />
              </IonItem>

              <IonLabel position="stacked" className="signup-3-label">Surname *</IonLabel>
              <IonItem className="input-item">
                <IonInput placeholder="Enter your surname" value={signupData.surname} readonly className="text-input" />
              </IonItem>

              {/* Date of Birth */}
              <IonLabel position="stacked" className="signup-3-label">Date of Birth *</IonLabel>
              <IonItem className="input-item">
                <IonInput placeholder="YYYY-MM-DD" type="date" value={dateOfBirth} onIonChange={(e) => handleDobChange(e.detail.value!)} className="text-input" />
              </IonItem>

              {/* Age */}
              <IonLabel position="stacked" className="signup-3-label">Age</IonLabel>
              <IonItem className="input-item">
                <IonInput placeholder="Auto-filled from date of birth" type="number" value={age} onIonChange={(e) => setAge(e.detail.value!)} className="text-input" />
              </IonItem>
              <IonLabel className={`age-validation-label${ageValidationError ? ' age-validation-label--error' : ''}`}>
                {ageValidationLabel}
              </IonLabel>

              {/* Username */}
              <IonLabel position="stacked" className="signup-3-label">Username</IonLabel>
              <IonItem className="input-item">
                <IonInput placeholder="Enter your username" value={username} onIonChange={(e) => setUsername(e.detail.value!)} className="text-input" />
              </IonItem>

              {/* Gender */}
              <IonLabel position="stacked" className="signup-3-label">Gender *</IonLabel>
              <IonItem className="input-item">
                <IonSelect placeholder="Select your gender" value={gender} onIonChange={e => setGender(e.detail.value ?? '')}>
                  <IonSelectOption value="male">Male</IonSelectOption>
                  <IonSelectOption value="female">Female</IonSelectOption>
                  <IonSelectOption value="other">Other</IonSelectOption>
                  <IonSelectOption value="prefer-not-to-say">Prefer not to say</IonSelectOption>
                </IonSelect>
              </IonItem>

              {/* Nationality */}
              <IonLabel position="stacked" className="signup-3-label">Nationality *</IonLabel>
              <OtherSelect
                label="Nationality"
                options={NATIONALITIES}
                value={nationality}
                onChange={(val) => {
                  setNationality(val);
                  if (val !== 'other') setOtherNationality('');
                }}
                otherValue={otherNationality}
                onOtherChange={setOtherNationality}
                placeholder="Select your nationality"
              />

              {/* Religion */}
              <IonLabel position="stacked" className="signup-3-label">Religion *</IonLabel>
              <OtherSelect
                label="Religion"
                options={RELIGIONS}
                value={religion}
                onChange={(val) => {
                  setReligion(val);
                  if (val !== 'Other') setOtherReligion('');
                }}
                otherValue={otherReligion}
                onOtherChange={setOtherReligion}
                placeholder="Select your religion"
              />

            </div>

            {/* ── Address ──────────────────────────────────────────────────── */}
            <IonLabel position="stacked" className="signup-3-label">Address *</IonLabel>
            <IonItem className="input-item">
              <IonInput
                placeholder="Enter your full address"
                value={address}
                onIonChange={(e) => setAddress(e.detail.value!)}
                className="text-input"
              />
            </IonItem>

            {/* ── Terms ────────────────────────────────────────────────────── */}
            <div className="terms-container">
              <div className="checkbox-wrapper">
                <input
                  type="checkbox"
                  id="signup3-terms"
                  checked={acceptedTerms}
                  onChange={(e) => {
                    handleAcceptedTermsChange(e.target.checked);
                  }}
                  className="terms-checkbox"
                />
                <label htmlFor="signup3-terms" className="terms-label">
                  I agree to the{' '}
                  <a
                    href="#"
                    className="terms-link"
                    onClick={(e) => {
                      e.preventDefault();
                      history.push('/terms-signup?tab=terms&returnTo=%2Fsignup3', 'forward');
                    }}
                  >Terms and Conditions</a>
                  {' '}and{' '}
                  <a
                    href="#"
                    className="terms-link"
                    onClick={(e) => {
                      e.preventDefault();
                      history.push('/terms-signup?tab=privacy&returnTo=%2Fsignup3', 'forward');
                    }}
                  >Privacy Policy</a>
                </label>
              </div>
              {termsError && (
                <p className="terms-error">Please accept the terms to continue</p>
              )}
            </div>

            <IonButton
              expand="block"
              className="login-button"
              onClick={handleSignUp}
              disabled={loading}
            >
              Sign Up
            </IonButton>

          </div>
        </div>

        <IonLoading isOpen={loading} message="Creating your account..." />
        <FeedbackOverlay
          isOpen={showAlert}
          onDidDismiss={() => setShowAlert(false)}
          header={alertHeader}
          message={alertMessage}
          buttons={['OK']}
        />

      </IonContent>
    </IonPage>
  );
};

export default SignUP3;

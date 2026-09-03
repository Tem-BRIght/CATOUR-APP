// src/pages/Onboarding/Onboarding.tsx
import React, { useState } from 'react';
import {
  IonPage,
  IonContent,
  IonButton,
  IonIcon,
} from '@ionic/react';
import {
  mapOutline,
  compassOutline,
  chatbubbleEllipsesOutline,
} from 'ionicons/icons';
import { useHistory } from 'react-router-dom';
import { useOnboarding } from '../../context/OnboardingContext';
import './Onboarding.css';

interface SlideData {
  title: string;
  description: string;
  icon: string;
}

const slides: SlideData[] = [
  {
    title: 'Discover Catanauan',
    description: 'Explore beautiful destinations, beaches, and cultural landmarks in Catanauan, Quezon.',
    icon: compassOutline,
  },
  {
    title: 'Smart Tour Guide',
    description: 'Get AI-powered narration and directions as you visit each destination.',
    icon: mapOutline,
  },
  {
    title: 'Join & Connect',
    description: 'Scan QR codes to join guided tours, chat with your guide, and share your experience.',
    icon: chatbubbleEllipsesOutline,
  },
];

const Onboarding: React.FC = () => {
  const history = useHistory();
  const { complete } = useOnboarding();
  const [activeIndex, setActiveIndex] = useState(0);

  const isLastSlide = activeIndex === slides.length - 1;

  const handleNext = () => {
    if (isLastSlide) {
      complete();
      history.replace('/home');
    } else {
      setActiveIndex(prev => prev + 1);
    }
  };

  const handleSkip = () => {
    complete();
    history.replace('/home');
  };

  return (
    <IonPage className="onboarding-page">
      <IonContent fullscreen>
        {/* Skip button */}
        {!isLastSlide && (
          <button className="onboarding-skip" onClick={handleSkip}>
            Skip
          </button>
        )}

        {/* Slides container */}
        <div className="onboarding-slides">
          {slides.map((slide, idx) => (
            <div
              key={idx}
              className={`onboarding-slide${idx === activeIndex ? ' onboarding-slide--active' : ''}${idx < activeIndex ? ' onboarding-slide--left' : ''}${idx > activeIndex ? ' onboarding-slide--right' : ''}`}
            >
              <div className="onboarding-image-wrap">
                <div className="onboarding-icon-circle">
                  <IonIcon icon={slide.icon} />
                </div>
              </div>
              <h1 className="onboarding-title">{slide.title}</h1>
              <p className="onboarding-desc">{slide.description}</p>
            </div>
          ))}
        </div>

        {/* Dots indicator */}
        <div className="onboarding-dots">
          {slides.map((_, idx) => (
            <span
              key={idx}
              className={`onboarding-dot${idx === activeIndex ? ' onboarding-dot--active' : ''}`}
              onClick={() => setActiveIndex(idx)}
            />
          ))}
        </div>

        {/* Action button */}
        <div className="onboarding-actions">
          <IonButton
            expand="block"
            className="onboarding-btn"
            onClick={handleNext}
          >
            {isLastSlide ? 'Get Started' : 'Next'}
          </IonButton>
        </div>
      </IonContent>
    </IonPage>
  );
};

export default Onboarding;

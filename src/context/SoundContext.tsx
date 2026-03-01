
'use client';

import React, { createContext, useState, useEffect, ReactNode, useCallback, useRef } from 'react';

interface SoundContextType {
  isSoundEnabled: boolean;
  setIsSoundEnabled: (enabled: boolean) => void;
  playSound: (sound: string) => void;
  stopSound: (sound: string) => void;
}

export const SoundContext = createContext<SoundContextType | undefined>(undefined);

const soundFiles: { [key: string]: string } = {
  bid: '/sounds/bid.mp3',
  fold: '/sounds/fold.mp3',
  allIn: '/sounds/all-in.mp3',
  win: '/sounds/win.mp3',
  lose: '/sounds/lose.mp3',
  deal: '/sounds/deal.mp3',
  click: '/sounds/click.mp3',
  timerEnd: '/sounds/timer-end.mp3',
  prize: '/sounds/prize.mp3',
  donation: '/sounds/donation.mp3',
  gameOver: '/sounds/gameOver.mp3',
  tie: '/sounds/tie.mp3',
  reveal: '/sounds/reveal.mp3',
  accept: '/sounds/accept.mp3',
  reject: '/sounds/reject.mp3',
  forfeit: '/sounds/forfeit.mp3',
  offer: '/sounds/offer.mp3',
};

export const SoundProvider = ({ children }: { children: ReactNode }) => {
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [audioElements, setAudioElements] = useState<{ [key: string]: HTMLAudioElement }>({});
  const [isInitialized, setIsInitialized] = useState(false);
  const playingSoundsRef = useRef<{ [key: string]: HTMLAudioElement[] }>({});


  useEffect(() => {
    // Load setting from localStorage
    const savedSoundSetting = localStorage.getItem('soundEnabled');
    if (savedSoundSetting !== null) {
      setIsSoundEnabled(savedSoundSetting === 'true');
    }
  }, []);

  const initializeAudio = useCallback(() => {
    if (isInitialized) return;
    const newAudioElements: { [key: string]: HTMLAudioElement } = {};
    Object.keys(soundFiles).forEach(key => {
        const audio = new Audio(soundFiles[key]);
        audio.preload = 'auto';
        newAudioElements[key] = audio;
    });
    setAudioElements(newAudioElements);
    setIsInitialized(true);
  }, [isInitialized]);

  useEffect(() => {
    // Add a global event listener to initialize audio on the first user interaction
    window.addEventListener('click', initializeAudio, { once: true });
    window.addEventListener('keydown', initializeAudio, { once: true });

    return () => {
      window.removeEventListener('click', initializeAudio);
      window.removeEventListener('keydown', initializeAudio);
    };
  }, [initializeAudio]);


  const handleSetIsSoundEnabled = (enabled: boolean) => {
    setIsSoundEnabled(enabled);
    localStorage.setItem('soundEnabled', String(enabled));
  };

  const playSound = useCallback((sound: string) => {
    if (isSoundEnabled && audioElements[sound]) {
      const audioToPlay = audioElements[sound].cloneNode() as HTMLAudioElement;

      if (!playingSoundsRef.current[sound]) {
        playingSoundsRef.current[sound] = [];
      }
      playingSoundsRef.current[sound].push(audioToPlay);

      audioToPlay.addEventListener('ended', () => {
        playingSoundsRef.current[sound] = playingSoundsRef.current[sound].filter(a => a !== audioToPlay);
      });
      
      audioToPlay.play().catch(e => console.error(`Error playing sound ${sound}:`, e));
    }
  }, [isSoundEnabled, audioElements]);
  
  const stopSound = useCallback((sound: string) => {
    const soundsToStop = playingSoundsRef.current[sound];
    if (soundsToStop && soundsToStop.length > 0) {
      soundsToStop.forEach(audio => {
        if (!audio.paused) {
          audio.pause();
          audio.currentTime = 0;
        }
      });
      playingSoundsRef.current[sound] = [];
    }
  }, []);

  return (
    <SoundContext.Provider value={{ isSoundEnabled, setIsSoundEnabled: handleSetIsSoundEnabled, playSound, stopSound }}>
      {children}
    </SoundContext.Provider>
  );
};

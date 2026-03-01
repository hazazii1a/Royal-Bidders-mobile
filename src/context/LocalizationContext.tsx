
'use client';

import React, { createContext, useState, useEffect, ReactNode, useCallback } from 'react';
import en from '@/locales/en.json';
import ar from '@/locales/ar.json';

type Language = 'en' | 'ar';

interface LocalizationContextType {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: string, replacements?: Record<string, string | number>) => string;
  dir: 'ltr' | 'rtl';
}

export const LocalizationContext = createContext<LocalizationContextType | undefined>(undefined);

const translations: Record<string, any> = { en, ar };

// Helper to get nested value from a path string like 'parent.child.key'
const getNestedValue = (obj: any, path: string) => {
    return path.split('.').reduce((acc, part) => acc && acc[part], obj);
};

export const LocalizationProvider = ({ children }: { children: ReactNode }) => {
  const [language, setLanguage] = useState<Language>('en');
  const [dir, setDir] = useState<'ltr' | 'rtl'>('ltr');
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    // On mount, check for saved language in localStorage
    const savedLang = localStorage.getItem('language') as Language | null;
    if (savedLang && ['en', 'ar'].includes(savedLang)) {
      setLanguage(savedLang);
    }
    setIsMounted(true);
  }, []);

  useEffect(() => {
    // When language changes, update the document's dir and lang attributes
    if (isMounted) {
        const newDir = language === 'ar' ? 'rtl' : 'ltr';
        setDir(newDir);
        document.documentElement.lang = language;
        document.documentElement.dir = newDir;
    }
  }, [language, isMounted]);

  const handleSetLanguage = (lang: Language) => {
    setLanguage(lang);
    localStorage.setItem('language', lang);
  };

  const t = useCallback((key: string, replacements?: Record<string, string | number>) => {
    // Prevent returning keys during server render/hydration before client takes over
    if (!isMounted) return ''; 
    
    let translation = getNestedValue(translations[language], key);
    
    // Fallback to English if the key is not found in the current language
    if (!translation) {
      translation = getNestedValue(translations['en'], key);
      if (!translation) {
        return key; // Return the key itself if not found anywhere
      }
    }
    
    let strResult = String(translation);

    // Replace placeholders like {{name}} with actual values
    if(replacements) {
        Object.keys(replacements).forEach(r_key => {
            strResult = strResult.replace(new RegExp(`{{${r_key}}}`, 'g'), String(replacements[r_key]));
        });
    }

    return strResult;
  }, [language, isMounted]);


  // To avoid hydration mismatch, we don't render children until the component has mounted on the client
  if (!isMounted) {
    return null;
  }

  return (
    <LocalizationContext.Provider value={{ language, setLanguage: handleSetLanguage, t, dir }}>
      {children}
    </LocalizationContext.Provider>
  );
};

'use client';

import { useEffect } from 'react';

export default function GoogleTranslate() {
  useEffect(() => {
    const savedLanguage = window.localStorage.getItem('cofarmz_language');
    const cookieLanguage = document.cookie.match(/googtrans=\/en\/([a-z]+)/)?.[1];
    if (savedLanguage && savedLanguage !== 'en' && savedLanguage !== cookieLanguage) {
      document.cookie = `googtrans=/en/${savedLanguage}; path=/; max-age=31536000; SameSite=Lax`;
    }
    if (!navigator.onLine) return;

    (window as any).googleTranslateElementInit = () => {
      new (window as any).google.translate.TranslateElement(
        {
          pageLanguage: 'en',
          includedLanguages: 'hi,te,ta,kn,mr,gu,pa,bn,ml,ur,en',
          autoDisplay: false, // This should prevent auto-showing the banner
        },
        'google_translate_element'
      );
    };

    if (!document.getElementById('google-translate-script')) {
      const script = document.createElement('script');
      script.id = 'google-translate-script';
      script.src = '//translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
      script.async = true;
      document.body.appendChild(script);
    }

    (window as any).triggerTranslate = (lang: string) => {
      const attempt = (tries: number) => {
        const combo = document.querySelector('select.goog-te-combo') as HTMLSelectElement | null;
        if (combo) {
          combo.value = lang;
          combo.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (tries > 0) {
          setTimeout(() => attempt(tries - 1), 500);
        } else {
          document.cookie = `googtrans=/en/${lang}; path=/`;
          document.cookie = `googtrans=/en/${lang}; path=/; domain=.${window.location.hostname}`;
          window.location.reload();
        }
      };
      attempt(10);
    };
  }, []);

  return <div id="google_translate_element" style={{ display: 'none', position: 'absolute' }} />;
}

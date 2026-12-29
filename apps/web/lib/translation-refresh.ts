export function shouldReloadForTranslation(language: string, cookieLanguage?: string, alreadyAttempted = false): boolean {
  // English is already the source language, so a missing cookie needs no reload.
  const mismatch = language === 'en' ? Boolean(cookieLanguage) : language !== cookieLanguage;
  return mismatch && !alreadyAttempted;
}

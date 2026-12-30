import { useCallback, useEffect, useState } from 'react';
import { isLanguage, type Language, languageFor } from '../../text';
import { recall, remember } from './settings';

/** 覚えておく名前 */
const KEY = 'language';

/** 画面の言語（UI-04）。初めはブラウザーの言語に合わせ、選んだら覚える。 */
export function useLanguage(): readonly [Language, (language: Language) => void] {
  const [language, setLanguage] = useState<Language>(() => {
    const saved = recall(KEY);
    return isLanguage(saved) ? saved : languageFor(navigator.language);
  });
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const choose = useCallback((next: Language): void => {
    remember(KEY, next);
    setLanguage(next);
  }, []);
  return [language, choose];
}

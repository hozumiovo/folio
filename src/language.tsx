import { createContext, useContext, useState, type ReactNode } from 'react';
import { english, type Message } from './messages';

export type Language = 'en' | 'zh-CN';
const storageKey = 'paper-workbench.language';

function initialLanguage(): Language {
  try {
    if (localStorage.getItem(storageKey) === 'zh-CN') return 'zh-CN';
  } catch {
    // A blocked storage area should not prevent the workspace from opening.
  }
  return 'en';
}

function applyLanguage(language: Language) {
  document.documentElement.lang = language;
  const host = window as Window & { folioDesktop?: boolean; chrome?: { webview?: { postMessage(message: string): void } } };
  if (host.folioDesktop) host.chrome?.webview?.postMessage('language:' + language);
}

const LanguageContext = createContext<{
  language: Language;
  changeLanguage: (language: Language) => void;
  storageError: boolean;
} | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(() => {
    const initial = initialLanguage();
    applyLanguage(initial);
    return initial;
  });
  const [storageError, setStorageError] = useState(false);
  function changeLanguage(next: Language) {
    applyLanguage(next);
    setLanguage(next);
    try {
      localStorage.setItem(storageKey, next);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }
  return <LanguageContext.Provider value={{ language, changeLanguage, storageError }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext)!;
  const isEnglish = context.language === 'en';
  const t = (key: Message) => isEnglish ? english[key] : key;
  // Only for system messages and built-in labels. User content is always rendered verbatim.
  function translate(key: string): string {
    if (!isEnglish) return key;
    if (Object.hasOwn(english, key)) return english[key as Message];
    // Streamed guide errors also include the stage at which generation stopped.
    const batch = /^处理第 (\d+) \/ (\d+) 批时(.+)$/.exec(key);
    if (batch) return `Batch ${batch[1]} of ${batch[2]} — ${translate(batch[3])}`;
    if (key.startsWith('汇总导读时')) return 'Guide summary — ' + translate(key.slice('汇总导读时'.length));
    return key;
  }
  return { ...context, isEnglish, t, translate };
}

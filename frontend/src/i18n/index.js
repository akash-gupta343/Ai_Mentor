import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";

import en from "./locales/en.json";
import es from "./locales/es.json";
import zh from "./locales/zh.json";
import hi from "./locales/hi.json";
import ar from "./locales/ar.json";
import pt from "./locales/pt.json";
import fr from "./locales/fr.json";
import ru from "./locales/ru.json";
import ja from "./locales/ja.json";
import de from "./locales/de.json";

export const DEFAULT_LOCALE = "en";

export const SUPPORTED_LOCALES = ["en", "es", "zh", "hi", "ar", "pt", "fr", "ru", "ja", "de"];

const applyDocumentLocale = (lng) => {
  const normalized = SUPPORTED_LOCALES.includes(lng) ? lng : DEFAULT_LOCALE;
  document.documentElement.dir = normalized === "ar" ? "rtl" : "ltr";
  document.documentElement.lang = normalized;
};

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      es: { translation: es },
      zh: { translation: zh },
      hi: { translation: hi },
      ar: { translation: ar },
      pt: { translation: pt },
      fr: { translation: fr },
      ru: { translation: ru },
      ja: { translation: ja },
      de: { translation: de },
    },
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: SUPPORTED_LOCALES,
    detection: {
      order: ["localStorage", "navigator"],
      caches: ["localStorage"],
      lookupLocalStorage: "i18nextLng",
    },
    interpolation: {
      escapeValue: false,
    },
  });

// Apply initial direction and language, and keep RTL synced for Arabic
applyDocumentLocale(i18n.resolvedLanguage || i18n.language);
i18n.on("languageChanged", (lng) => {
  applyDocumentLocale(lng);
});

export default i18n;

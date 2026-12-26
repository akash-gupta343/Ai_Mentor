import React, { createContext, useContext, useEffect, useState } from "react";

const ThemeContext = createContext();

export const DEFAULT_THEME = "auto";

export const SUPPORTED_THEMES = ["light", "dark", "auto"];

export const DEFAULT_ACCESSIBILITY_SETTINGS = {
  reducedMotion: false,
  textScale: "normal",
  highContrast: false,
};

const normalizeTheme = (value) => (SUPPORTED_THEMES.includes(value) ? value : DEFAULT_THEME);

export const ThemeProvider = ({ children }) => {
  const [theme, setThemeState] = useState(() => {
    return normalizeTheme(localStorage.getItem("theme"));
  });

  const setTheme = (nextTheme) => {
    setThemeState((prev) => {
      const resolved = typeof nextTheme === "function" ? nextTheme(prev) : nextTheme;
      return normalizeTheme(resolved);
    });
  };

  const resetThemeAndAccessibility = () => {
    setThemeState(DEFAULT_THEME);
    setAccessibilitySettings({ ...DEFAULT_ACCESSIBILITY_SETTINGS });
  };

  const [accessibilitySettings, setAccessibilitySettings] = useState(() => {
    try {
      const saved = localStorage.getItem("accessibilityPreferences");
      return saved
        ? { ...DEFAULT_ACCESSIBILITY_SETTINGS, ...JSON.parse(saved) }
        : DEFAULT_ACCESSIBILITY_SETTINGS;
    } catch {
      return DEFAULT_ACCESSIBILITY_SETTINGS;
    }
  });

  const getSystemTheme = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

  const isDark = theme === "dark" || (theme === "auto" && getSystemTheme());

  useEffect(() => {
    const root = document.documentElement;

    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }

    localStorage.setItem("theme", theme);
  }, [theme, isDark]);

  useEffect(() => {
    if (theme !== "auto") return;

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => setTheme("auto");

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("accessibilityPreferences", JSON.stringify(accessibilitySettings));

    const root = document.documentElement;

    root.dataset.reducedMotion = accessibilitySettings.reducedMotion ? "true" : "false";

    root.dataset.textScale = accessibilitySettings.textScale;
    root.dataset.highContrast = accessibilitySettings.highContrast ? "true" : "false";
  }, [accessibilitySettings]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        isDark,
        accessibilitySettings,
        setAccessibilitySettings,
        resetThemeAndAccessibility,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);

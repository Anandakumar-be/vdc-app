'use client';
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';

const ThemeContext = createContext();
const themeListeners = new Set();

function subscribeTheme(callback) {
  themeListeners.add(callback);
  const onStorage = (e) => {
    if (!e || e.key === 'dental-theme' || e.key === null) callback();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    themeListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function getThemeSnapshot() {
  if (typeof window === 'undefined') return 'light';
  return localStorage.getItem('dental-theme') || 'light';
}

function getServerThemeSnapshot() {
  return 'light';
}

export function ThemeProvider({ children }) {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('dental-theme', next);
    document.documentElement.setAttribute('data-theme', next);
    themeListeners.forEach((cb) => cb());
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

'use client';

import { useSyncExternalStore } from 'react';

const listeners = new Set();

function subscribe(callback) {
  listeners.add(callback);
  const onStorage = (e) => {
    if (!e || e.key === 'user' || e.key === null) callback();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

let cachedRaw = undefined;
let cachedParsed = null;

function getSnapshot() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('user');
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    cachedParsed = raw ? JSON.parse(raw) : null;
    return cachedParsed;
  } catch {
    return null;
  }
}

function getServerSnapshot() {
  return null;
}

export function useLocalUser() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

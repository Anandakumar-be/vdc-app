'use client';
import { useState, useEffect, useRef } from 'react';
import { useTheme } from './ThemeProvider';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function TopBar({ onMenuClick }) {
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);

  // Global search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState({ patients: [], appointments: [] });
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const searchContainerRef = useRef(null);

  useEffect(() => {
    const savedUser = localStorage.getItem('user');
    if (savedUser) {
      try { setUser(JSON.parse(savedUser)); } catch (e) { /* corrupted user data */ }
    }
    
    const fetchUnread = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetch('/api/notifications/unread-count')
        .then(res => res.json())
        .then(data => setUnreadCount((data && typeof data.count === 'number') ? data.count : 0))
        .catch(() => {});
    };

    fetchUnread();
    const interval = setInterval(fetchUnread, 20000);
    return () => clearInterval(interval);
  }, []);

  // Handle global search debounce
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults({ patients: [], appointments: [] });
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    const handler = setTimeout(async () => {
      try {
        const q = searchQuery.trim();
        const [patientsRes, apptsRes] = await Promise.all([
          fetch(`/api/patients?search=${encodeURIComponent(q)}&compact=true&limit=5`, { signal: controller.signal }).then(r => r.json()).catch(() => []),
          fetch(`/api/appointments?search=${encodeURIComponent(q)}&limit=3`, { signal: controller.signal }).then(r => r.json()).catch(() => [])
        ]);

        const matchingPatients = Array.isArray(patientsRes) ? patientsRes.slice(0, 5) : [];
        const matchingAppts = Array.isArray(apptsRes) ? apptsRes.slice(0, 3) : [];

        setSearchResults({
          patients: matchingPatients,
          appointments: matchingAppts
        });
      } catch (err) {
        if (err?.name !== 'AbortError') {
          console.error('[GlobalSearch] Error:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(handler);
      controller.abort();
    };
  }, [searchQuery]);

  // Click outside to dismiss search dropdown
  useEffect(() => {
    function handleClickOutside(e) {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowSearchDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {
      console.error('[Logout] Heartbeat or log failed:', e);
    }
    localStorage.removeItem('auth_token');
    localStorage.removeItem('user');
    document.cookie = 'auth_token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
    window.location.href = '/login';
  };

  const hasResults = searchResults.patients.length > 0 || searchResults.appointments.length > 0;

  return (
    <header className="topbar">
      <div className="topbar-left" ref={searchContainerRef} style={{ position: 'relative' }}>
        <button className="topbar-icon-btn mobile-menu-btn" onClick={onMenuClick} aria-label="Menu">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>
          </svg>
        </button>

        <div style={{ position: 'relative', width: '100%', maxWidth: '380px' }}>
          <input 
            type="text" 
            className="input-field input-search topbar-search" 
            placeholder="Search patients, appointments..." 
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowSearchDropdown(true);
            }}
            onFocus={() => setShowSearchDropdown(true)}
          />
          {searchQuery && (
            <button 
              onClick={() => { setSearchQuery(''); setShowSearchDropdown(false); }}
              style={{
                position: 'absolute',
                right: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'transparent',
                border: 'none',
                color: 'var(--color-text-tertiary)',
                cursor: 'pointer',
                fontSize: '0.85rem'
              }}
            >
              ✕
            </button>
          )}
        </div>

        {/* Global Live Search Results Dropdown */}
        {showSearchDropdown && searchQuery.trim() && (
          <div className="global-search-dropdown glass-card">
            {isSearching ? (
              <div style={{ padding: '16px', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
                Searching database...
              </div>
            ) : hasResults ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {searchResults.patients.length > 0 && (
                  <div>
                    <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--color-accent)', fontWeight: 700, padding: '4px 8px' }}>
                      👤 Patients ({searchResults.patients.length})
                    </div>
                    {searchResults.patients.map(p => (
                      <div 
                        key={p.id} 
                        className="search-result-item"
                        onClick={() => {
                          setShowSearchDropdown(false);
                          setSearchQuery('');
                          router.push(`/patients/${p.id}`);
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{p.name}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                          📞 {p.phone || 'No phone'} {p.age ? `• Age ${p.age}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {searchResults.appointments.length > 0 && (
                  <div style={{ marginTop: searchResults.patients.length > 0 ? '6px' : 0 }}>
                    <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--color-warning)', fontWeight: 700, padding: '4px 8px' }}>
                      📅 Appointments ({searchResults.appointments.length})
                    </div>
                    {searchResults.appointments.map(a => (
                      <div 
                        key={a.id} 
                        className="search-result-item"
                        onClick={() => {
                          setShowSearchDropdown(false);
                          setSearchQuery('');
                          router.push('/appointments');
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{a.patient_name || a.patientName || 'Appointment'}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                          {a.date} at {a.time} • <span style={{ textTransform: 'capitalize' }}>{a.type}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ padding: '16px', textAlign: 'center', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
                No matching patients or appointments found in database.
              </div>
            )}
          </div>
        )}
      </div>

      <div className="topbar-right">
        <button className="topbar-icon-btn" onClick={toggleTheme} aria-label="Toggle theme" title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}>
          {theme === 'light' ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="12" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
            </svg>
          )}
        </button>
        <button className="topbar-icon-btn" aria-label="Notifications" onClick={() => router.push('/notifications')}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
          </svg>
          {unreadCount > 0 && <span className="topbar-notification-dot" />}
        </button>
        <button className="topbar-icon-btn" onClick={handleLogout} title="Sign Out">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
        </button>
        <div className="topbar-avatar" title={user?.name}>
          {user?.name ? user.name.split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2) : 'DR'}
        </div>
      </div>
      <style jsx>{`
        .mobile-menu-btn { display: none; }
        @media (max-width: 991px) { .mobile-menu-btn { display: flex; } }
        .global-search-dropdown {
          position: absolute;
          top: calc(100% + 8px);
          left: 0;
          width: 100%;
          min-width: 320px;
          max-width: 420px;
          padding: 8px;
          border-radius: var(--radius-lg);
          background: var(--color-bg-primary);
          box-shadow: 0 12px 36px rgba(0, 0, 0, 0.35), 0 0 0 1px var(--color-border);
          z-index: 1000;
          max-height: 400px;
          overflow-y: auto;
          animation: fadeIn 0.2s ease;
        }
        .search-result-item {
          padding: 8px 12px;
          border-radius: var(--radius-md);
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .search-result-item:hover {
          background: rgba(0, 122, 255, 0.12);
        }
      `}</style>
    </header>
  );
}

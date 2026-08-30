'use client';
import { useState, useEffect } from 'react';
import { ThemeProvider } from './ThemeProvider';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import { usePathname, useRouter } from 'next/navigation';

export default function AppShell({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === '/login';
  
  const [user, setUser] = useState(null);

  useEffect(() => {
    if (isLoginPage) return;

    const savedUser = localStorage.getItem('user');
    if (savedUser) {
      try { setUser(JSON.parse(savedUser)); } catch (e) { /* corrupted user data */ }
    }

    // Call heartbeat immediately and then every 30 seconds
    const sendHeartbeat = async () => {
      try {
        await fetch('/api/auth/heartbeat', { method: 'POST' });
      } catch (e) {
        console.warn('[Heartbeat] Polling failed:', e.message);
      }
    };

    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 30000);
    return () => clearInterval(interval);
  }, [isLoginPage]);

  if (isLoginPage) {
    return (
      <ThemeProvider>
        {children}
      </ThemeProvider>
    );
  }

  const role = user?.role ? String(user.role).toLowerCase().trim() : null;

  // Strict route-based authorization check matching user role
  const isAuthorized = () => {
    if (!role || role === 'admin' || role === 'super_admin' || role === 'doctor') {
      return true;
    }

    if (pathname.startsWith('/staff')) {
      return role === 'admin' || role === 'super_admin';
    }

    if (pathname.startsWith('/settings')) {
      return role === 'admin' || role === 'super_admin';
    }

    if (pathname.startsWith('/dashboard/revenue')) {
      return role === 'admin' || role === 'super_admin' || role === 'accountant';
    }

    if (pathname.startsWith('/reports/outstanding')) {
      return role === 'admin' || role === 'super_admin' || role === 'accountant';
    }

    if (pathname.startsWith('/expenses')) {
      return role === 'admin' || role === 'super_admin' || role === 'accountant' || role === 'dentist';
    }

    if (pathname.startsWith('/inventory')) {
      return role === 'admin' || role === 'super_admin' || role === 'dentist' || role === 'assistant';
    }

    // Public / operational clinic routes allowed for receptionist and all staff
    // (/, /patients, /appointments, /reports/follow-ups, /reports/reminders, /notifications)
    return true;
  };

  const authorized = isAuthorized();

  return (
    <ThemeProvider>
      <div className="app-layout">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <TopBar onMenuClick={() => setSidebarOpen(!sidebarOpen)} />
        <main className="main-content">
          <div className="page-container">
            {authorized ? (
              children
            ) : (
              <div className="glass-card stagger" style={{ 
                padding: 'var(--space-2xl)', 
                textAlign: 'center', 
                maxWidth: '600px', 
                margin: '80px auto',
                borderRadius: '16px',
                border: '1px solid rgba(255,59,48,0.25)'
              }}>
                <div style={{ fontSize: '3.5rem', marginBottom: 'var(--space-md)' }}>🚫</div>
                <h1 style={{ fontSize: '1.6rem', fontWeight: '700', marginBottom: 'var(--space-sm)' }}>Permission Denied</h1>
                <p style={{ color: 'var(--color-text-secondary)', marginBottom: 'var(--space-xl)', fontSize: '0.95rem', lineHeight: 1.5 }}>
                  You don&apos;t have permission to access this section. Please contact the administrator.
                </p>
                <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
                  <button className="btn btn-secondary" onClick={() => router.back()}>
                    ⬅️ Go Back
                  </button>
                  <button className="btn btn-primary" onClick={() => router.push('/')}>
                    🏠 Return to Dashboard
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </ThemeProvider>
  );
}

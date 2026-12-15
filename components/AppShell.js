'use client';
import { useState, useEffect } from 'react';
import { ThemeProvider } from './ThemeProvider';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import { usePathname, useRouter } from 'next/navigation';
import { useLocalUser } from '@/lib/useLocalUser';

export default function AppShell({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === '/login';
  const user = useLocalUser();

  useEffect(() => {
    if (isLoginPage) return;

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

  const rawRole = user?.role ? String(user.role).toLowerCase().trim() : null;
  const role = rawRole === 'reception' ? 'receptionist' : rawRole;

  // Strict route-based authorization check matching user role
  const isAuthorized = () => {
    if (!role) return true; // Wait for localStorage user snapshot; middleware guards unauthenticated sessions
    if (role === 'admin' || role === 'super_admin' || role === 'doctor') {
      return true;
    }

    if (pathname.startsWith('/staff') || pathname.startsWith('/settings')) {
      return false;
    }

    if (pathname.startsWith('/reports/follow-ups') || pathname.startsWith('/reports/reminders')) {
      return false;
    }

    if (pathname.startsWith('/dashboard/revenue') || pathname.startsWith('/reports/outstanding')) {
      return role === 'accountant';
    }

    if (pathname.startsWith('/expenses')) {
      return role === 'accountant' || role === 'dentist';
    }

    if (pathname.startsWith('/inventory')) {
      return role === 'dentist' || role === 'assistant';
    }

    if (pathname.startsWith('/appointments')) {
      return role === 'dentist' || role === 'receptionist' || role === 'assistant';
    }

    if (pathname.startsWith('/documents')) {
      return role === 'dentist' || role === 'receptionist' || role === 'accountant';
    }

    // Core operational routes (/, /patients, /notifications)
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
                  Permission Denied. Please contact your administrator.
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

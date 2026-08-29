'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const allNavItems = [
  { label: 'Dashboard', href: '/', icon: '📊' },
  { label: 'Revenue & Billing', href: '/dashboard/revenue', icon: '💰' },
  { label: 'Patients', href: '/patients', icon: '👤' },
  { label: 'Appointments', href: '/appointments', icon: '📅' },
  { label: 'Follow-Ups & Insights', href: '/reports/follow-ups', icon: '📈' },
  { label: 'Reminders History', href: '/reports/reminders', icon: '📱' },
  { label: 'Outstanding Dues', href: '/reports/outstanding', icon: '⏳' },
  { label: 'Inventory', href: '/inventory', icon: '📦' },
  { label: 'Expenses', href: '/expenses', icon: '💸' },
  { label: 'Staff Management', href: '/staff', icon: '👥' },
  { label: 'Notifications', href: '/notifications', icon: '🔔' },
  { label: 'Settings', href: '/settings', icon: '⚙️' },
];

export default function Sidebar({ isOpen, onClose }) {
  const pathname = usePathname();
  const [userRole, setUserRole] = useState(null);

  useEffect(() => {
    const savedUser = localStorage.getItem('user');
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        if (parsed && parsed.role) {
          setUserRole(parsed.role);
        }
      } catch (e) {
        /* ignore corrupted user state */
      }
    }
  }, []);

  const role = userRole ? String(userRole).toLowerCase().trim() : null;

  // Filter items based on user role restrictions
  // Default to showing all items if role is admin, super_admin, doctor, staff, empty or unrecognized
  const navItems = allNavItems.filter((item) => {
    if (!role || role === 'admin' || role === 'super_admin' || role === 'doctor' || role === 'staff') {
      return true;
    }

    if (role === 'receptionist') {
      return ['Dashboard', 'Patients', 'Appointments', 'Follow-Ups & Insights', 'Notifications'].includes(item.label);
    }
    if (role === 'dentist') {
      return ['Dashboard', 'Patients', 'Appointments', 'Expenses', 'Notifications'].includes(item.label);
    }
    if (role === 'accountant') {
      return ['Dashboard', 'Revenue & Billing', 'Patients', 'Outstanding Dues', 'Expenses', 'Notifications'].includes(item.label);
    }
    if (role === 'assistant') {
      return ['Dashboard', 'Patients', 'Appointments', 'Notifications'].includes(item.label);
    }

    // Default fallback so sidebar menu items never get hidden completely
    return true;
  });

  return (
    <>
      {isOpen && <div className="sidebar-backdrop" onClick={onClose} />}
      <aside className={`sidebar ${isOpen ? 'open' : ''}`}>
        {/* Branding & Logo */}
        <Link href="/" className="sidebar-logo" style={{ textDecoration: 'none', padding: '16px 12px', display: 'flex', alignItems: 'center', gap: '12px', marginBottom: 'var(--space-md)' }}>
          <img 
            src="/assets/logo.png" 
            alt="Victoria Dental Care" 
            style={{ height: '48px', width: 'auto', maxWidth: '100%', objectFit: 'contain' }} 
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="sidebar-logo-text" style={{ fontWeight: '700', fontSize: '1rem', color: 'var(--color-text-primary)', letterSpacing: '-0.02em' }}>Victoria Dental</span>
            <span className="sidebar-logo-sub" style={{ fontSize: '0.7rem', color: 'var(--color-accent)', fontWeight: '600' }}>Care & Management</span>
          </div>
        </Link>

        <div className="sidebar-section-label">Navigation Menu</div>
        <nav className="sidebar-nav">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`sidebar-link ${isActive ? 'active' : ''}`}
                onClick={onClose}
              >
                <span className="sidebar-link-icon">{item.icon}</span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div style={{ flex: 1, minHeight: '20px' }} />
        <div className="sidebar-section-label">Clinic Hours</div>
        <div style={{ padding: '8px 12px', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
          <div>Mon – Sat: 9:00 AM – 9:00 PM</div>
          <div>Sunday: By appt</div>
        </div>
      </aside>
      <style jsx>{`
        .sidebar-backdrop {
          display: none;
          position: fixed;
          inset: 0;
          background: rgba(0,0,0,0.4);
          z-index: 99;
          backdrop-filter: blur(4px);
        }
        @media (max-width: 991px) {
          .sidebar-backdrop { display: block; }
        }
      `}</style>
    </>
  );
}

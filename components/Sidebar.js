'use client';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useLocalUser } from '@/lib/useLocalUser';
import { normalizeClinicRole } from '@/lib/document-rbac';

const allNavItems = [
  { label: 'Dashboard', href: '/', icon: '📊' },
  { label: 'Revenue', href: '/dashboard/revenue', icon: '💰' },
  { label: 'Patients', href: '/patients', icon: '👤' },
  { label: 'Discharge & Receipts', href: '/documents', icon: '📄' },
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
  const user = useLocalUser();
  const userRole = user?.role || null;

  const role = userRole ? normalizeClinicRole(userRole) : null;

  // Filter items based on normalized user role restrictions
  const navItems = allNavItems.filter((item) => {
    if (!role) return ['Dashboard', 'Patients', 'Discharge & Receipts', 'Appointments', 'Notifications'].includes(item.label);
    if (role === 'admin' || role === 'super_admin') {
      return true;
    }
    if (role === 'doctor') {
      return [
        'Dashboard',
        'Patients',
        'Discharge & Receipts',
        'Appointments',
        'Follow-Ups & Insights',
        'Reminders History',
        'Inventory',
        'Notifications',
      ].includes(item.label);
    }
    if (role === 'receptionist') {
      return ['Dashboard', 'Patients', 'Discharge & Receipts', 'Appointments', 'Notifications'].includes(item.label);
    }
    if (role === 'accountant') {
      return ['Dashboard', 'Revenue', 'Patients', 'Discharge & Receipts', 'Outstanding Dues', 'Expenses', 'Notifications'].includes(item.label);
    }
    if (role === 'assistant') {
      return ['Dashboard', 'Patients', 'Appointments', 'Inventory', 'Notifications'].includes(item.label);
    }

    return ['Dashboard', 'Notifications'].includes(item.label);
  });

  return (
    <>
      {isOpen && <div className="sidebar-backdrop" onClick={onClose} />}
      <aside className={`sidebar ${isOpen ? 'open' : ''}`}>
        {/* Real VDC Logo & Branding */}
        <Link href="/" className="sidebar-logo" style={{ textDecoration: 'none', padding: '16px 8px', display: 'flex', justifyContent: 'center', alignItems: 'center', marginBottom: 'var(--space-md)' }}>
          <Image
            src="/assets/logo.png"
            alt="Victoria Dental Care"
            width={172}
            height={65}
            priority
            style={{ height: '65px', width: 'auto', maxWidth: '100%', objectFit: 'contain' }}
          />
        </Link>

        <div className="sidebar-section-label">Menu</div>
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

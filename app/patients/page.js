'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import Modal from '../../components/Modal';
import { parseMedicalHistory } from '../../components/MedicalHistoryForm';

const MedicalHistoryForm = dynamic(() => import('../../components/MedicalHistoryForm'), {
  ssr: false,
  loading: () => <div style={{ padding: '16px', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>Loading medical form...</div>,
});

function calculateAge(dobString) {
  if (!dobString) return '';
  const birthDate = new Date(dobString);
  if (isNaN(birthDate.getTime())) return '';
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age >= 0 ? age : '';
}

export default function PatientsPage() {
  const [patients, setPatients] = useState([]);
  const [totalPatients, setTotalPatients] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 24;
  const pageCacheRef = useRef(new Map());

  const [showModal, setShowModal] = useState(false);
  const [newPatient, setNewPatient] = useState({ 
    name: '', 
    gender: '', 
    dob: '', 
    age: '', 
    phone: '', 
    email: '', 
    address: '', 
    medicalHistory: '' 
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [patientToDelete, setPatientToDelete] = useState(null);
  const [view, setView] = useState('list'); // 'list' or 'bin'

  // Debounce search and reset to page 1
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setCurrentPage(1);
    }, 220);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchPatientsPage = useCallback(async (isBin, page, q, signal) => {
    const cacheKey = `${isBin ? 'bin' : 'act'}:${page}:${q}`;
    const cached = pageCacheRef.current.get(cacheKey);
    if (cached && Date.now() - cached.ts < 30000) {
      setPatients(cached.items);
      setTotalPatients(cached.total);
      setTotalPages(cached.totalPages);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const qs = new URLSearchParams({
        withMeta: 'true',
        page: String(page),
        limit: String(pageSize),
      });
      if (isBin) qs.set('bin', 'true');
      if (q) qs.set('search', q);

      const res = await fetch(`/api/patients?${qs.toString()}`, { signal });
      const data = await res.json();
      if (Array.isArray(data)) {
        setPatients(data);
        setTotalPatients(data.length);
        setTotalPages(1);
      } else {
        const items = Array.isArray(data.items) ? data.items : [];
        const total = data.total ?? items.length;
        const tPages = data.totalPages ?? 1;
        pageCacheRef.current.set(cacheKey, { ts: Date.now(), items, total, totalPages: tPages });
        setPatients(items);
        setTotalPatients(total);
        setTotalPages(tPages);
      }
    } catch (error) {
      if (error?.name !== 'AbortError') {
        console.error('Failed to fetch patients:', error);
        setPatients([]);
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchPatientsPage(view === 'bin', currentPage, debouncedSearch, controller.signal);
    return () => controller.abort();
  }, [view, currentPage, debouncedSearch, fetchPatientsPage]);

  async function handleDeletePatient() {
    if (!patientToDelete) return;
    setIsSubmitting(true);
    const permanent = view === 'bin';
    try {
      const res = await fetch(`/api/patients/${patientToDelete.id}${permanent ? '?permanent=true' : ''}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        pageCacheRef.current.clear();
        setPatients(prev => prev.filter(p => p.id !== patientToDelete.id));
        setTotalPatients(prev => Math.max(0, prev - 1));
        setShowDeleteModal(false);
        setPatientToDelete(null);
      } else {
        alert('Failed to delete patient');
      }
    } catch (error) {
      console.error(error);
      alert('Error deleting patient');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRestorePatient(e, patientId) {
    e.preventDefault();
    e.stopPropagation();
    try {
      const res = await fetch(`/api/patients/${patientId}/restore`, {
        method: 'POST'
      });
      if (res.ok) {
        pageCacheRef.current.clear();
        setPatients(prev => prev.filter(p => p.id !== patientId));
        setTotalPatients(prev => Math.max(0, prev - 1));
      }
    } catch (error) {
      console.error('Restore failed:', error);
    }
  }

  function confirmDelete(e, patient) {
    e.preventDefault();
    e.stopPropagation();
    setPatientToDelete(patient);
    setShowDeleteModal(true);
  }

  const handleDobChange = (e) => {
    const dobVal = e.target.value;
    const calcAge = calculateAge(dobVal);
    setNewPatient({
      ...newPatient,
      dob: dobVal,
      age: calcAge !== '' ? String(calcAge) : ''
    });
  };

  async function handleAddPatient() {
    if (!newPatient.name.trim()) {
      alert('Please enter patient full name.');
      return;
    }
    if (!newPatient.gender) {
      alert('Please select a gender.');
      return;
    }
    if (!newPatient.dob) {
      alert('Please select date of birth.');
      return;
    }

    const birthDate = new Date(newPatient.dob);
    if (isNaN(birthDate.getTime()) || birthDate > new Date()) {
      alert('Date of birth cannot be in the future or invalid.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/patients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPatient)
      });
      if (res.ok) {
        const addedPatient = await res.json();
        pageCacheRef.current.clear();
        setPatients(prev => [addedPatient, ...prev].slice(0, pageSize));
        setTotalPatients(prev => prev + 1);
        setShowModal(false);
        setNewPatient({ 
          name: '', 
          gender: '', 
          dob: '', 
          age: '', 
          phone: '', 
          email: '', 
          address: '', 
          medicalHistory: '' 
        });
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to add patient');
      }
    } catch (error) {
      console.error(error);
      alert('Error saving patient');
    } finally {
      setIsSubmitting(false);
    }
  }

  const paginatedPatients = patients;

  const colors = [
    'linear-gradient(135deg, #007aff, #5ac8fa)',
    'linear-gradient(135deg, #34c759, #30d158)',
    'linear-gradient(135deg, #af52de, #5e5ce6)',
    'linear-gradient(135deg, #ff9f0a, #ff6723)',
    'linear-gradient(135deg, #ff3b30, #ff453a)',
    'linear-gradient(135deg, #5ac8fa, #007aff)',
    'linear-gradient(135deg, #ff6723, #ff9f0a)',
    'linear-gradient(135deg, #5e5ce6, #af52de)',
  ];

  return (
    <div className="stagger">
      {/* Header with perfectly aligned and wrapped buttons */}
      <div className="flex-between" style={{ marginBottom: 'var(--space-md)', flexWrap: 'wrap', gap: 'var(--space-md)', alignItems: 'center' }}>
        <div>
          <h1 className="page-title">Patients {view === 'bin' && <span style={{ color: 'var(--color-danger)' }}>(Bin)</span>}</h1>
          <p className="page-subtitle">Manage your clinic&apos;s patient records and history</p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-md)', flexWrap: 'wrap', alignItems: 'center' }}>
          <button className={`btn ${view === 'bin' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setCurrentPage(1); setView(view === 'list' ? 'bin' : 'list'); }}>
            {view === 'list' ? '🗑️ View Bin' : '⬅️ Back to List'}
          </button>
          <button className="btn btn-primary" onClick={() => setShowModal(true)} style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add Patient
          </button>
        </div>
      </div>

      {/* Patient Stats Banner */}
      <div style={{ marginBottom: 'var(--space-lg)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--space-md)' }}>
        <div className="glass-card stat-card" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', padding: '20px' }}>
          <div style={{ 
            width: 48, height: 48, borderRadius: 'var(--radius-lg)', 
            background: 'var(--color-accent-light)', color: 'var(--color-accent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.5rem'
          }}>👤</div>
          <div>
            <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{totalPatients}</div>
            <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {view === 'bin' ? 'Deleted Patients' : debouncedSearch ? 'Matching Patients' : 'Active Patients'}
            </div>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div style={{ marginBottom: 'var(--space-lg)', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="text"
          className="input-field input-search"
          placeholder="Search by name, email, phone, ID, or gender..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ maxWidth: 480, flex: 1 }}
        />
        {search && (
          <button className="btn btn-ghost btn-sm" onClick={() => setSearch('')}>
            Clear Search
          </button>
        )}
      </div>

      {/* Patients Display Grid */}
      {loading ? (
        <div className="grid-3" style={{ gap: 'var(--space-md)' }}>
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="glass-card" style={{ height: '164px', opacity: 0.65 }}>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '16px' }}>
                <div style={{ width: 48, height: 48, borderRadius: 'var(--radius-lg)', background: 'var(--color-surface-secondary)' }} />
                <div style={{ flex: 1 }}>
                  <div style={{ height: 14, width: '65%', borderRadius: 6, background: 'var(--color-surface-secondary)', marginBottom: 8 }} />
                  <div style={{ height: 11, width: '40%', borderRadius: 6, background: 'var(--color-surface-secondary)' }} />
                </div>
              </div>
              <div style={{ height: 11, width: '50%', borderRadius: 6, background: 'var(--color-surface-secondary)', marginBottom: 8 }} />
              <div style={{ height: 11, width: '70%', borderRadius: 6, background: 'var(--color-surface-secondary)' }} />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="grid-3" style={{ gap: 'var(--space-md)' }}>
            {paginatedPatients.map((patient, i) => {
              const medParsed = parseMedicalHistory(patient.medicalHistory || patient.medical_history);
              const activeConditions = medParsed.conditions || [];
              return (
                <div key={patient.id} className="glass-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', marginBottom: 'var(--space-md)' }}>
                      <Link href={`/patients/${patient.id}`} style={{ textDecoration: 'none', color: 'inherit', display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flex: 1 }}>
                        <div style={{
                          width: 48, height: 48, borderRadius: 'var(--radius-lg)',
                          background: colors[i % colors.length],
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          color: '#fff', fontWeight: 600, fontSize: '1rem', flexShrink: 0,
                        }}>{patient.name ? patient.name.substring(0, 2).toUpperCase() : 'UI'}</div>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '1rem' }}>{patient.name}</div>
                          <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                            Age: {patient.age ?? 'N/A'}{patient.gender ? ` • ${patient.gender}` : ''}
                          </div>
                        </div>
                      </Link>
                      <div style={{ marginLeft: 'auto', display: 'flex', gap: '4px' }}>
                        {view === 'bin' ? (
                          <button 
                            className="btn btn-ghost btn-sm" 
                            onClick={(e) => handleRestorePatient(e, patient.id)}
                            style={{ color: 'var(--color-success)', padding: '6px' }}
                            title="Restore Patient"
                          >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>
                          </button>
                        ) : null}
                        <button 
                          className="btn btn-ghost btn-sm" 
                          onClick={(e) => confirmDelete(e, patient)}
                          style={{ color: 'var(--color-danger)', padding: '6px' }}
                          title={view === 'bin' ? 'Permanent Delete' : 'Delete Patient'}
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
                        </button>
                      </div>
                    </div>
                    
                    <Link href={`/patients/${patient.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                          {patient.phone || 'No phone'}
                        </div>
                        {patient.email && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                            {patient.email}
                          </div>
                        )}
                      </div>

                      {(activeConditions.length > 0 || medParsed.legacyNotes) && (
                        <div style={{ marginTop: 'var(--space-sm)', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                          {activeConditions.slice(0, 3).map(c => (
                            <span key={c} className="badge badge-pending" style={{ fontSize: '0.65rem' }}>⚕️ {c}</span>
                          ))}
                          {activeConditions.length > 3 && (
                            <span className="badge" style={{ fontSize: '0.65rem', background: 'rgba(255,255,255,0.08)' }}>+{activeConditions.length - 3} more</span>
                          )}
                          {!activeConditions.length && medParsed.legacyNotes && (
                            <span className="badge badge-pending" style={{ fontSize: '0.65rem' }}>⚕️ {medParsed.legacyNotes}</span>
                          )}
                        </div>
                      )}
                    </Link>
                  </div>

                  {view !== 'bin' && (
                    <div style={{ marginTop: 'var(--space-md)', paddingTop: 'var(--space-sm)', borderTop: '1px solid var(--color-border)', display: 'flex', justifyContent: 'flex-end' }}>
                      <Link 
                        href={`/appointments?patientId=${patient.id}&patientName=${encodeURIComponent(patient.name || '')}`} 
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: '0.75rem', padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                      >
                        📅 + Add Appointment
                      </Link>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Pagination Navigation */}
          {totalPatients > pageSize && (
            <div className="flex-between" style={{ marginTop: 'var(--space-xl)', padding: '16px 20px', background: 'var(--color-bg-secondary)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
                Showing <strong>{(currentPage - 1) * pageSize + 1}</strong> – <strong>{Math.min(currentPage * pageSize, totalPatients)}</strong> of <strong>{totalPatients}</strong> patients
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button 
                  className="btn btn-secondary btn-sm" 
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                >
                  ⬅️ Previous
                </button>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, padding: '0 8px' }}>
                  Page {currentPage} of {totalPages}
                </span>
                <button 
                  className="btn btn-secondary btn-sm" 
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                >
                  Next ➡️
                </button>
              </div>
            </div>
          )}

          {patients.length === 0 && (
            <div className="empty-state">
              <div className="empty-state-icon">{view === 'bin' ? '🗑️' : '🔍'}</div>
              <div className="empty-state-title">No patients found {view === 'bin' ? 'in bin' : ''}</div>
              <div className="empty-state-desc">{view === 'bin' ? 'The trash is empty.' : 'Try adjusting your search or add a new patient'}</div>
            </div>
          )}
        </>
      )}

      {/* Add Patient Modal with Gender and DOB Layout */}
      <Modal isOpen={showModal} onClose={() => setShowModal(false)} title="Add New Patient" footer={
        <>
          <button className="btn btn-secondary" onClick={() => setShowModal(false)} disabled={isSubmitting}>Cancel</button>
          <button className="btn btn-primary" onClick={handleAddPatient} disabled={isSubmitting}>{isSubmitting ? 'Saving...' : 'Add Patient'}</button>
        </>
      }>
        {/* Row 1: Full Name * & Gender * */}
        <div className="grid-2">
          <div className="input-group">
            <label>Full Name *</label>
            <input 
              type="text" 
              className="input-field" 
              placeholder="John Doe" 
              value={newPatient.name} 
              onChange={e => setNewPatient({...newPatient, name: e.target.value})} 
            />
          </div>
          <div className="input-group">
            <label>Gender *</label>
            <select 
              className="input-field" 
              value={newPatient.gender} 
              onChange={e => setNewPatient({...newPatient, gender: e.target.value})}
            >
              <option value="">Select Gender</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
              <option value="Prefer not to say">Prefer not to say</option>
            </select>
          </div>
        </div>

        {/* Row 2: Date of Birth * & Age (Auto-calculated) */}
        <div className="grid-2">
          <div className="input-group">
            <label>Date of Birth *</label>
            <input 
              type="date" 
              className="input-field theme-input" 
              max={new Date().toISOString().split('T')[0]}
              value={newPatient.dob} 
              onChange={handleDobChange} 
            />
          </div>
          <div className="input-group">
            <label>Age</label>
            <input 
              type="text" 
              className="input-field" 
              placeholder="Auto-calculated" 
              value={newPatient.age ? `${newPatient.age} years` : ''} 
              readOnly 
              style={{ background: 'var(--color-bg-secondary)', cursor: 'not-allowed', color: 'var(--color-text-primary)' }}
            />
          </div>
        </div>

        {/* Row 3: Phone Number & Email Address */}
        <div className="grid-2">
          <div className="input-group">
            <label>Phone Number</label>
            <input 
              type="tel" 
              className="input-field" 
              placeholder="+91 98765 43210" 
              value={newPatient.phone} 
              onChange={e => setNewPatient({...newPatient, phone: e.target.value})} 
            />
          </div>
          <div className="input-group">
            <label>Email Address</label>
            <input 
              type="email" 
              className="input-field" 
              placeholder="john@email.com" 
              value={newPatient.email} 
              onChange={e => setNewPatient({...newPatient, email: e.target.value})} 
            />
          </div>
        </div>

        {/* Row 4: Address (Full Width) */}
        <div className="input-group">
          <label>Address</label>
          <textarea 
            className="input-field" 
            placeholder="Full address..." 
            rows={2} 
            value={newPatient.address} 
            onChange={e => setNewPatient({...newPatient, address: e.target.value})} 
          />
        </div>

        {/* Medical History */}
        <div className="input-group">
          <label>Medical History & Conditions</label>
          <MedicalHistoryForm 
            value={newPatient.medicalHistory} 
            onChange={val => setNewPatient({...newPatient, medicalHistory: val})} 
          />
        </div>
        <style jsx>{`
          .theme-input {
            color-scheme: light dark;
          }
          :global([data-theme="dark"]) .theme-input {
            color-scheme: dark;
          }
        `}</style>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal 
        isOpen={showDeleteModal} 
        onClose={() => setShowDeleteModal(false)} 
        title={view === 'bin' ? 'Permanently Delete Patient' : 'Move to Bin'} 
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setShowDeleteModal(false)} disabled={isSubmitting}>Cancel</button>
            <button className="btn btn-primary" style={{ background: 'var(--color-danger)' }} onClick={handleDeletePatient} disabled={isSubmitting}>
              {isSubmitting ? 'Deleting...' : view === 'bin' ? 'Delete Permanently' : 'Move to Bin'}
            </button>
          </>
        }
      >
        <div style={{ textAlign: 'center', padding: 'var(--space-md) 0' }}>
          <div style={{ fontSize: '3rem', marginBottom: 'var(--space-md)' }}>{view === 'bin' ? '⚠️' : '🗑️'}</div>
          <h3 style={{ marginBottom: 'var(--space-xs)' }}>{view === 'bin' ? 'Are you sure?' : 'Move to trash bin?'}</h3>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9375rem' }}>
            {view === 'bin' 
              ? `This will permanently delete ${patientToDelete?.name} and all records. This cannot be undone.`
              : `${patientToDelete?.name} will be moved to the bin. You can restore them later.`}
          </p>
        </div>
      </Modal>
    </div>
  );
}

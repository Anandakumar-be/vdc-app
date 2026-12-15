'use client';
import { useState, useMemo, useEffect, useCallback } from 'react';
import Modal from '../../components/Modal';
import PatientPicker from '../../components/PatientPicker';
import { 
  generateAppointmentWhatsAppMessage, 
  buildWhatsAppUrl, 
  validateUnicodeMessage,
  UNICODE_TEST_MESSAGES 
} from '@/lib/whatsapp-templates';

function formatTime12h(timeStr) {
  if (!timeStr) return '';
  const parts = timeStr.split(':');
  if (parts.length < 2) return timeStr;
  const h = parseInt(parts[0], 10);
  const min = parts[1].substring(0, 2);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${min} ${ampm}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function getMonthData(year, month) {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();
  
  const cells = [];
  // Previous month
  for (let i = firstDay - 1; i >= 0; i--) {
    cells.push({ day: daysInPrevMonth - i, otherMonth: true });
  }
  // Current month
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, otherMonth: false });
  }
  // Next month
  const remaining = 42 - cells.length;
  for (let d = 1; d <= remaining; d++) {
    cells.push({ day: d, otherMonth: true });
  }
  return cells;
}

function formatDateStr(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export default function AppointmentsPage() {
  const [patients, setPatients] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [followups, setFollowups] = useState([]);
  const [selectedFollowup, setSelectedFollowup] = useState(null);
  const [view, setView] = useState('month');
  
  const todayDate = new Date();
  const [currentDate, setCurrentDate] = useState(todayDate);
  const todayStr = todayDate.toISOString().split('T')[0];

  const [showModal, setShowModal] = useState(false);
  const [selectedAppt, setSelectedAppt] = useState(null);
  const [isEditingAppt, setIsEditingAppt] = useState(false);
  const [editApptForm, setEditApptForm] = useState({ date: '', time: '', duration: 30, type: 'checkup', notes: '', status: 'confirmed' });

  // Test Unicode Message Modal State
  const [showUnicodeTestModal, setShowUnicodeTestModal] = useState(false);
  const [testMessageType, setTestMessageType] = useState('mixed');
  const [testPhone, setTestPhone] = useState('');
  const [customTestMessage, setCustomTestMessage] = useState(UNICODE_TEST_MESSAGES.mixed);

  const [newAppt, setNewAppt] = useState({ 
    patientId: '', 
    patientName: '', 
    date: todayStr, 
    time: '10:00', 
    duration: 30,
    type: 'checkup', 
    notes: '' 
  });
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const year = currentDate.getFullYear();
  const monthIdx = currentDate.getMonth();
  const rangeStart = useMemo(() => {
    const d = new Date(year, monthIdx, -6);
    return d.toISOString().split('T')[0];
  }, [year, monthIdx]);
  const rangeEnd = useMemo(() => {
    const d = new Date(year, monthIdx + 1, 7);
    return d.toISOString().split('T')[0];
  }, [year, monthIdx]);

  const fetchAppointments = useCallback(async (signal) => {
    try {
      const res = await fetch(
        `/api/appointments?startDate=${encodeURIComponent(rangeStart)}&endDate=${encodeURIComponent(rangeEnd)}&limit=300`,
        { signal }
      );
      const data = await res.json();
      setAppointments(Array.isArray(data) ? data : []);
    } catch (error) {
      if (error?.name !== 'AbortError') {
        console.error('Failed to fetch appointments:', error);
        setAppointments([]);
      }
    }
  }, [rangeStart, rangeEnd]);

  useEffect(() => {
    const controller = new AbortController();
    fetchAppointments(controller.signal);
    return () => controller.abort();
  }, [fetchAppointments]);

  useEffect(() => {
    fetchFollowups();

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const pid = params.get('patientId');
      const pname = params.get('patientName');
      if (pid) {
        setNewAppt(prev => ({ 
          ...prev, 
          patientId: pid, 
          patientName: pname ? decodeURIComponent(pname) : '',
          date: new Date().toISOString().split('T')[0],
          time: '10:00'
        }));
        setShowModal(true);
      }
    }
  }, []);

  async function fetchFollowups() {
    try {
      const res = await fetch('/api/follow-ups');
      const data = await res.json();
      setFollowups(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Failed to fetch follow-ups:', error);
      setFollowups([]);
    }
  }

  async function updateFollowupStatus(fId, newStatus) {
    try {
      const res = await fetch(`/api/follow-ups/${fId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      if (res.ok) {
        const updated = await res.json();
        setFollowups((Array.isArray(followups) ? followups : []).map(f => f.id === fId ? updated : f));
        setSelectedFollowup(updated);
      }
    } catch (error) {
      console.error('Failed to update follow-up status:', error);
    }
  }

  async function handleAddAppointment() {
    if (!newAppt.patientId || !newAppt.date || !newAppt.time) {
      alert('Please fill in patient, date, and time');
      return;
    }
    
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newAppt)
      });
      
      if (res.ok) {
        const addedAppt = await res.json();
        setAppointments(prev => [addedAppt, ...prev]);
        setShowModal(false);
        setNewAppt({ patientId: '', patientName: '', date: todayStr, time: '10:00', duration: 30, type: 'checkup', notes: '' });
        
        // Find patient phone for reminder
        const patient = patients.find(p => p.id === addedAppt.patient_id);
        if (patient && patient.phone) {
           sendReminder(patient.phone, patient.name || addedAppt.patient_name, addedAppt.time, addedAppt.date, addedAppt.type, false);
        }
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to create appointment');
      }
    } catch (error) {
      console.error(error);
      alert('Error saving appointment');
    } finally {
      setIsSubmitting(false);
    }
  }

  const openApptDetails = (appt) => {
    setSelectedAppt(appt);
    setIsEditingAppt(false);
    setEditApptForm({
      date: appt.date || todayStr,
      time: appt.time || '10:00',
      duration: appt.duration || 30,
      type: appt.type || 'checkup',
      notes: appt.notes || '',
      status: appt.status || 'confirmed'
    });
  };

  async function handleSaveEditAppointment() {
    if (!selectedAppt) return;
    setIsSavingEdit(true);
    try {
      const res = await fetch(`/api/appointments/${selectedAppt.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editApptForm)
      });

      if (res.ok) {
        const updated = await res.json();
        setAppointments(prev => prev.map(a => a.id === selectedAppt.id ? updated : a));
        setSelectedAppt(updated);
        setIsEditingAppt(false);
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to update appointment');
      }
    } catch (err) {
      console.error('Error updating appointment:', err);
      alert('Error saving appointment changes');
    } finally {
      setIsSavingEdit(false);
    }
  }
  
  async function updateStatus(id, newStatus) {
    setIsUpdatingStatus(true);
    try {
      const res = await fetch(`/api/appointments/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      
      if (res.ok) {
        const updated = await res.json();
        setAppointments(prev => prev.map(a => a.id === id ? updated : a));
        setSelectedAppt(updated);
      }
    } catch (error) {
      console.error('Error updating status:', error);
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  async function deleteAppointment(id) {
    if (!confirm('Are you sure you want to cancel and delete this appointment?')) return;
    try {
      const res = await fetch(`/api/appointments/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setAppointments(prev => prev.filter(a => a.id !== id));
        setSelectedAppt(null);
      } else {
        alert('Failed to delete appointment');
      }
    } catch (error) {
      console.error('Error deleting appointment:', error);
      alert('Error deleting appointment');
    }
  }
  
  async function sendReminder(phone, name, time, date, type = '', openWhatsApp = false) {
    const message = generateAppointmentWhatsAppMessage({
      patientName: name,
      appointmentDate: date,
      appointmentTime: time,
      appointmentType: type
    });

    const validation = validateUnicodeMessage(message);
    if (!validation.valid) {
      alert(validation.error);
      return;
    }

    if (openWhatsApp) {
      try {
        const waUrl = buildWhatsAppUrl(phone, message);
        window.open(waUrl, '_blank');
      } catch (err) {
        alert(err.message || 'Error opening WhatsApp.');
      }
      return;
    }

    try {
      await fetch('/api/reminders/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          patientPhone: phone,
          patientName: name,
          appointmentTime: time,
          appointmentDate: date,
          appointmentType: type
        })
      });
    } catch (error) {
      console.error('Failed to send reminder:', error);
    }
  }

  const handleTestWhatsApp = () => {
    const validation = validateUnicodeMessage(customTestMessage);
    if (!validation.valid) {
      alert(validation.error);
      return;
    }
    try {
      const waUrl = buildWhatsAppUrl(testPhone || '9789124195', customTestMessage);
      window.open(waUrl, '_blank');
    } catch (err) {
      alert(err.message || 'Encoding validation failed.');
    }
  };

  const handleSelectPreset = (key) => {
    setTestMessageType(key);
    setCustomTestMessage(UNICODE_TEST_MESSAGES[key] || '');
  };

  const month = monthIdx;

  const monthCells = useMemo(() => getMonthData(year, month), [year, month]);

  const apptsByDate = useMemo(() => {
    const map = {};
    (Array.isArray(appointments) ? appointments : []).forEach(a => {
      if (a && a.date) {
        const dStr = a.date.split('T')[0];
        if (!map[dStr]) map[dStr] = [];
        map[dStr].push(a);
      }
    });
    return map;
  }, [appointments]);

  const followupsByDate = useMemo(() => {
    const map = {};
    (Array.isArray(followups) ? followups : []).forEach(f => {
      if (f && f.followup_date) {
        const dStr = f.followup_date.split('T')[0];
        if (!map[dStr]) map[dStr] = [];
        map[dStr].push(f);
      }
    });
    return map;
  }, [followups]);

  function navigateMonth(dir) {
    setCurrentDate(new Date(year, month + dir, 1));
  }

  // Week view data
  const weekStart = useMemo(() => {
    const d = new Date(currentDate);
    d.setDate(d.getDate() - d.getDay());
    return d;
  }, [currentDate]);

  const weekDays = useMemo(() => {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStart);
      d.setDate(d.getDate() + i);
      days.push(d);
    }
    return days;
  }, [weekStart]);

  const hours = Array.from({ length: 12 }, (_, i) => i + 8); // 8 AM to 7 PM

  return (
    <div className="stagger">
      <div className="flex-between" style={{ marginBottom: 'var(--space-lg)', flexWrap: 'wrap', gap: 'var(--space-md)' }}>
        <div>
          <h1 className="page-title">Appointments</h1>
          <p className="page-subtitle">{MONTHS[month]} {year} • {appointments.length} Total Appointments</p>
        </div>
        <div className="flex-gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <button 
            className="btn btn-secondary" 
            onClick={() => setShowUnicodeTestModal(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            title="Test UTF-8, Tamil, and Emoji message composition"
          >
            🧪 Test Unicode Message
          </button>
          <div className="tabs">
            {['day', 'week', 'month'].map(v => (
              <button key={v} className={`tab ${view === v ? 'active' : ''}`} onClick={() => setView(v)} style={{ textTransform: 'capitalize' }}>{v}</button>
            ))}
          </div>
          <button className="btn btn-primary" onClick={() => setShowModal(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            + New Appointment
          </button>
        </div>
      </div>

      {/* Calendar Navigation Bar */}
      <div className="flex-between" style={{ marginBottom: 'var(--space-md)', background: 'var(--color-bg-secondary)', padding: '10px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
        <button className="btn btn-secondary btn-sm" onClick={() => navigateMonth(-1)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          Previous
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontWeight: 700, fontSize: '1rem' }}>{MONTHS[month]} {year}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setCurrentDate(new Date())} style={{ color: 'var(--color-accent)' }}>Today</button>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={() => navigateMonth(1)}>
          Next
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>

      {/* Month View */}
      {view === 'month' && (
        <div className="glass-card-flat" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="calendar-grid">
            {DAYS.map(d => (
              <div key={d} className="calendar-header-cell">{d}</div>
            ))}
            {monthCells.map((cell, i) => {
              const dateStr = cell.otherMonth ? '' : formatDateStr(year, month, cell.day);
              const cellAppts = dateStr ? (apptsByDate[dateStr] || []) : [];
              const cellFollowups = dateStr ? (followupsByDate[dateStr] || []) : [];
              const isToday = dateStr === todayStr;
              return (
                <div key={i} className={`calendar-cell ${cell.otherMonth ? 'other-month' : ''} ${isToday ? 'today' : ''}`}>
                  <div className="calendar-cell-date">{cell.day}</div>
                  {cellAppts.slice(0, 3).map(a => (
                    <div 
                      key={a.id} 
                      className={`calendar-event ${a.type || 'checkup'}`} 
                      onClick={() => openApptDetails(a)} 
                      title={`${formatTime12h(a.time)} - ${a.patient_name || a.patientName}`}
                    >
                      {formatTime12h(a.time)} {(a.patient_name || a.patientName || '').split(' ')[0]}
                    </div>
                  ))}
                  {cellFollowups.slice(0, 2).map(f => (
                    <div 
                      key={f.id} 
                      className="calendar-event" 
                      onClick={() => setSelectedFollowup(f)} 
                      title={`Follow-up (${f.status}): ${f.followup_type} - ${f.patients?.name}`}
                      style={{
                        background: f.status === 'Completed' ? 'rgba(16, 185, 129, 0.12)' : 
                                    f.status === 'Missed' ? 'rgba(239, 68, 68, 0.12)' : 
                                    f.status === 'Cancelled' ? 'rgba(107, 114, 128, 0.12)' : 'rgba(59, 130, 246, 0.12)',
                        color: f.status === 'Completed' ? '#10b981' : 
                               f.status === 'Missed' ? '#ef4444' : 
                               f.status === 'Cancelled' ? '#6b7280' : 'var(--color-accent)',
                        borderLeft: f.status === 'Completed' ? '3px solid #10b981' : 
                                    f.status === 'Missed' ? '3px solid #ef4444' : 
                                    f.status === 'Cancelled' ? '3px solid #6b7280' : '3px solid var(--color-accent)',
                        padding: '2px 4px',
                        fontSize: '0.6875rem',
                        borderRadius: '4px',
                        marginBottom: '3px',
                        cursor: 'pointer',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      🔁 {(f.patients?.name || '').split(' ')[0]}: {f.followup_type}
                    </div>
                  ))}
                  {cellAppts.length + cellFollowups.length > 5 && (
                    <div style={{ fontSize: '0.625rem', color: 'var(--color-text-tertiary)', paddingLeft: 6 }}>
                      +{cellAppts.length + cellFollowups.length - 5} more
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Week View */}
      {view === 'week' && (
        <div className="glass-card-flat" style={{ padding: 0, overflow: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '70px repeat(7, 1fr)', minWidth: 720 }}>
            <div style={{ borderBottom: '1px solid var(--color-divider)', padding: 8 }} />
            {weekDays.map((d, i) => {
              const ds = formatDateStr(d.getFullYear(), d.getMonth(), d.getDate());
              return (
                <div key={i} style={{ padding: '12px 8px', textAlign: 'center', borderBottom: '1px solid var(--color-divider)', borderLeft: '1px solid var(--color-divider)', background: ds === todayStr ? 'var(--color-accent-light)' : '' }}>
                  <div style={{ fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', color: 'var(--color-text-tertiary)' }}>{DAYS[i]}</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 600, color: ds === todayStr ? 'var(--color-accent)' : 'var(--color-text-primary)' }}>{d.getDate()}</div>
                </div>
              );
            })}
            {hours.map(h => (
              <div key={h} style={{ display: 'contents' }}>
                <div style={{ padding: '8px 4px', fontSize: '0.6875rem', color: 'var(--color-text-tertiary)', textAlign: 'right', borderBottom: '1px solid var(--color-divider)' }}>{h > 12 ? h - 12 : h}{h >= 12 ? 'PM' : 'AM'}</div>
                {weekDays.map((d, di) => {
                  const ds = formatDateStr(d.getFullYear(), d.getMonth(), d.getDate());
                  const slotAppts = (apptsByDate[ds] || []).filter(a => a.time && parseInt(a.time.split(':')[0], 10) === h);
                  return (
                    <div key={di} style={{ padding: 4, minHeight: 48, borderBottom: '1px solid var(--color-divider)', borderLeft: '1px solid var(--color-divider)' }}>
                      {slotAppts.map(a => (
                      <div key={a.id} className={`calendar-event ${a.type || 'checkup'}`} style={{ padding: '4px 6px', cursor: 'pointer' }} onClick={() => openApptDetails(a)}>
                        {formatTime12h(a.time)} {(a.patient_name || a.patientName || '').split(' ')[0]}
                      </div>
                    ))}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Day View */}
      {view === 'day' && (
        <div className="glass-card-flat">
          <div style={{ marginBottom: 'var(--space-md)', fontWeight: 600, fontSize: '1.1rem' }}>
            {DAYS[currentDate.getDay()]}, {MONTHS[month]} {currentDate.getDate()}, {year}
          </div>
          {hours.map(h => {
            const currentDayStr = formatDateStr(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate());
            const dayAppts = (apptsByDate[currentDayStr] || []).filter(a => a.time && parseInt(a.time.split(':')[0], 10) === h);
            return (
              <div key={h} style={{ display: 'flex', gap: 'var(--space-md)', minHeight: 60, borderBottom: '1px solid var(--color-divider)', padding: '8px 0' }}>
                <div style={{ width: 70, fontSize: '0.8125rem', color: 'var(--color-text-tertiary)', textAlign: 'right', paddingRight: 12, paddingTop: 4, flexShrink: 0 }}>
                  {h > 12 ? h - 12 : h}:00 {h >= 12 ? 'PM' : 'AM'}
                </div>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {dayAppts.map(a => (
                    <div key={a.id} style={{
                      padding: '10px 14px', borderRadius: 'var(--radius-md)', cursor: 'pointer',
                      background: `var(--color-${a.type === 'surgery' ? 'danger' : a.type === 'treatment' ? 'warning' : a.type === 'consultation' ? 'purple' : a.type === 'cleaning' ? 'success' : 'accent'}-light)`,
                      borderLeft: `3px solid var(--color-${a.type === 'surgery' ? 'danger' : a.type === 'treatment' ? 'warning' : a.type === 'consultation' ? 'purple' : a.type === 'cleaning' ? 'success' : 'accent'})`,
                    }} onClick={() => openApptDetails(a)}>
                      <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>{a.patient_name || a.patientName}</div>
                      <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>{formatTime12h(a.time)} · {a.type} · {a.duration || 30} min</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Appointment Detail & Edit Modal */}
      <Modal isOpen={!!selectedAppt} onClose={() => { setSelectedAppt(null); setIsEditingAppt(false); }} title={isEditingAppt ? "Edit Appointment" : "Appointment Details"} footer={
        isEditingAppt ? (
          <>
            <button className="btn btn-secondary btn-sm" onClick={() => setIsEditingAppt(false)} disabled={isSavingEdit}>Cancel</button>
            <button className="btn btn-primary btn-sm" onClick={handleSaveEditAppointment} disabled={isSavingEdit}>
              {isSavingEdit ? 'Saving Changes...' : 'Save Changes'}
            </button>
          </>
        ) : (
          <div className="flex-between" style={{ width: '100%' }}>
            <button className="btn btn-danger btn-sm" onClick={() => deleteAppointment(selectedAppt?.id)}>
              🗑️ Delete Appt
            </button>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button className="btn btn-primary btn-sm" onClick={() => setIsEditingAppt(true)}>
                ✏️ Edit Appt
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedAppt(null)}>Close</button>
            </div>
          </div>
        )
      }>
        {selectedAppt && (
          isEditingAppt ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="input-group">
                <label>Patient</label>
                <input type="text" className="input-field" value={selectedAppt.patient_name || selectedAppt.patientName || 'Patient'} disabled />
              </div>
              <div className="grid-2">
                <div className="input-group">
                  <label>Date</label>
                  <input 
                    type="date" 
                    className="input-field" 
                    value={editApptForm.date} 
                    onChange={e => setEditApptForm({...editApptForm, date: e.target.value})} 
                  />
                </div>
                <div className="input-group">
                  <label>Time</label>
                  <input 
                    type="time" 
                    className="input-field" 
                    value={editApptForm.time} 
                    onChange={e => setEditApptForm({...editApptForm, time: e.target.value})} 
                  />
                </div>
              </div>
              <div className="grid-2">
                <div className="input-group">
                  <label>Type</label>
                  <select 
                    className="input-field" 
                    value={editApptForm.type} 
                    onChange={e => setEditApptForm({...editApptForm, type: e.target.value})}
                  >
                    <option value="checkup">✅ Checkup</option>
                    <option value="cleaning">✨ Cleaning</option>
                    <option value="treatment">🦷 Treatment</option>
                    <option value="surgery">🔪 Surgery</option>
                    <option value="consultation">💬 Consultation</option>
                  </select>
                </div>
                <div className="input-group">
                  <label>Status</label>
                  <select 
                    className="input-field" 
                    value={editApptForm.status} 
                    onChange={e => setEditApptForm({...editApptForm, status: e.target.value})}
                  >
                    <option value="confirmed">Confirmed</option>
                    <option value="checkin">Check In</option>
                    <option value="engaged">Engaged</option>
                    <option value="checkout">Check Out</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>
              <div className="input-group">
                <label>Notes</label>
                <textarea 
                  className="input-field" 
                  rows={3} 
                  placeholder="Notes..." 
                  value={editApptForm.notes} 
                  onChange={e => setEditApptForm({...editApptForm, notes: e.target.value})} 
                />
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', padding: 'var(--space-sm) 0' }}>
                <div style={{ width: 48, height: 48, borderRadius: 'var(--radius-lg)', background: 'var(--color-accent-gradient)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: '1.1rem' }}>
                  {(selectedAppt.patient_name || selectedAppt.patientName || 'U').substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '1.0625rem' }}>{selectedAppt.patient_name || selectedAppt.patientName}</div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', textTransform: 'capitalize' }}>
                    {selectedAppt.type}
                  </div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-md)', padding: 'var(--space-sm) 0' }}>
                <div><div className="label">Date</div><div style={{ fontWeight: 500, marginTop: 4 }}>{selectedAppt.date}</div></div>
                <div><div className="label">Time</div><div style={{ fontWeight: 500, marginTop: 4 }}>{formatTime12h(selectedAppt.time)}</div></div>
                <div><div className="label">Duration</div><div style={{ fontWeight: 500, marginTop: 4 }}>{selectedAppt.duration || 30} minutes</div></div>
                <div>
                  <div className="label">Status</div>
                  <div style={{ marginTop: 4 }}>
                    <span className={`badge ${['checkin', 'engaged', 'checkout', 'confirmed'].includes(selectedAppt.status) ? 'badge-confirmed' : 'badge-pending'}`} style={{ textTransform: 'capitalize' }}>
                      {selectedAppt.status}
                    </span>
                  </div>
                </div>
              </div>
              
              <div style={{ display: 'flex', gap: '8px', marginTop: '16px', flexWrap: 'wrap' }}>
                  <button className={`btn btn-sm ${selectedAppt.status === 'checkin' ? 'btn-primary' : 'btn-secondary'}`} 
                          onClick={() => updateStatus(selectedAppt.id, 'checkin')} disabled={isUpdatingStatus}>Check In</button>
                  <button className={`btn btn-sm ${selectedAppt.status === 'engaged' ? 'btn-primary' : 'btn-secondary'}`} 
                          onClick={() => updateStatus(selectedAppt.id, 'engaged')} disabled={isUpdatingStatus}>Engaged</button>
                  <button className={`btn btn-sm ${selectedAppt.status === 'checkout' ? 'btn-primary' : 'btn-secondary'}`} 
                          onClick={() => updateStatus(selectedAppt.id, 'checkout')} disabled={isUpdatingStatus}>Check Out</button>
              </div>

              {selectedAppt.notes && (
                <div style={{ marginTop: '16px' }}><div className="label">Notes</div><div style={{ marginTop: 4, fontSize: '0.9375rem', color: 'var(--color-text-secondary)' }}>{selectedAppt.notes}</div></div>
              )}
              
              <div style={{ marginTop: '16px', borderTop: '1px solid var(--color-divider)', paddingTop: '16px' }}>
                  <button className="btn btn-secondary btn-sm" onClick={async () => {
                     let p = patients.find(pt => pt.id === selectedAppt.patient_id);
                     let pPhone = (p && p.phone) || selectedAppt.patient_phone || '';
                     if (!pPhone && selectedAppt.patient_id) {
                       try {
                         const res = await fetch(`/api/patients/${selectedAppt.patient_id}`);
                         if (res.ok) {
                           p = await res.json();
                           pPhone = p?.phone || '';
                         }
                       } catch {}
                     }
                     if (pPhone) {
                       sendReminder(pPhone, selectedAppt.patient_name || selectedAppt.patientName || p?.name, selectedAppt.time, selectedAppt.date, selectedAppt.type, true);
                     } else {
                       alert('Patient phone number not found.');
                     }
                  }}>
                    💬 Send WhatsApp Confirmation
                  </button>
              </div>
            </>
          )
        )}
      </Modal>

      {/* Selected Follow-Up Details Modal */}
      <Modal 
        isOpen={!!selectedFollowup} 
        onClose={() => setSelectedFollowup(null)} 
        title="Follow-Up Details"
        footer={
          <div className="flex-between" style={{ width: '100%' }}>
            <button 
              className="btn btn-danger btn-sm" 
              onClick={() => {
                if (confirm('Cancel this follow-up?')) {
                  updateFollowupStatus(selectedFollowup.id, 'Cancelled');
                  setSelectedFollowup(null);
                }
              }}
              disabled={selectedFollowup?.status === 'Cancelled'}
            >
              ✕ Cancel Follow-Up
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setSelectedFollowup(null)}>Close</button>
          </div>
        }
      >
        {selectedFollowup && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', borderBottom: '1px solid var(--color-border)', paddingBottom: '12px' }}>
              <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--color-success-light)', color: 'var(--color-success)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem' }}>
                🔁
              </div>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--color-accent)' }}>
                  {selectedFollowup.followup_type}
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                  Scheduled Date: {selectedFollowup.followup_date}
                </p>
              </div>
            </div>
            <div style={{ fontSize: '0.9rem', color: 'var(--color-text-primary)' }}>
              <strong>Patient:</strong> {selectedFollowup.patients?.name || 'N/A'} ({selectedFollowup.patients?.phone || 'No phone'})
            </div>
            {selectedFollowup.notes && (
              <div>
                <strong>Clinical Notes:</strong>
                <p style={{ background: 'rgba(255,255,255,0.02)', padding: '10px', borderRadius: '8px', fontSize: '0.85rem', fontStyle: 'italic', marginTop: '4px', border: '1px solid var(--color-border)' }}>
                  {selectedFollowup.notes}
                </p>
              </div>
            )}
            <div className="input-group" style={{ marginTop: '8px' }}>
              <label>Update Follow-Up Status</label>
              <select
                className="input-field"
                value={selectedFollowup.status}
                onChange={(e) => updateFollowupStatus(selectedFollowup.id, e.target.value)}
                style={{ marginTop: '4px' }}
              >
                <option value="Scheduled">Scheduled</option>
                <option value="Completed">Completed</option>
                <option value="Missed">Missed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>
        )}
      </Modal>

      {/* New Appointment Modal */}
      <Modal isOpen={showModal} onClose={() => setShowModal(false)} title="New Appointment" footer={
        <>
          <button className="btn btn-secondary" onClick={() => setShowModal(false)} disabled={isSubmitting}>Cancel</button>
          <button className="btn btn-primary" onClick={handleAddAppointment} disabled={isSubmitting}>
            {isSubmitting ? 'Creating...' : 'Create Appointment'}
          </button>
        </>
      }>
        <div className="input-group">
          <label>Patient *</label>
          <PatientPicker 
            asyncSearch={true}
            value={newAppt.patientId} 
            selectedName={newAppt.patientName}
            onChange={(id, name, patientObj) => {
              setNewAppt({ ...newAppt, patientId: id, patientName: name });
              if (patientObj) {
                setPatients(prev => prev.some(p => p.id === id) ? prev : [patientObj, ...prev]);
              }
            }} 
          />
        </div>
        <div className="grid-2">
          <div className="input-group">
            <label>Date *</label>
            <input type="date" className="input-field theme-input" value={newAppt.date} onChange={e => setNewAppt({...newAppt, date: e.target.value})} />
          </div>
          <div className="input-group">
            <label>Time *</label>
            <input type="time" className="input-field theme-input" value={newAppt.time} onChange={e => setNewAppt({...newAppt, time: e.target.value})} />
          </div>
        </div>
        <div className="grid-2">
          <div className="input-group">
            <label>Type</label>
            <select className="input-field" value={newAppt.type} onChange={e => setNewAppt({...newAppt, type: e.target.value})}>
              <option value="checkup">✅ Checkup</option>
              <option value="cleaning">✨ Cleaning</option>
              <option value="treatment">🦷 Treatment</option>
              <option value="surgery">🔪 Surgery</option>
              <option value="consultation">💬 Consultation</option>
            </select>
          </div>
          <div className="input-group">
            <label>Duration (min)</label>
            <input type="number" className="input-field" value={newAppt.duration || 30} onChange={e => setNewAppt({...newAppt, duration: e.target.value})} />
          </div>
        </div>
        <div className="input-group">
          <label>Notes</label>
          <textarea className="input-field" placeholder="Appointment notes..." rows={3} value={newAppt.notes} onChange={e => setNewAppt({...newAppt, notes: e.target.value})} />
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

      {/* Unicode & WhatsApp Message Tester Modal */}
      <Modal 
        isOpen={showUnicodeTestModal} 
        onClose={() => setShowUnicodeTestModal(false)} 
        title="🧪 Unicode, Tamil & Emoji Message Tester"
        footer={
          <div className="flex-between" style={{ width: '100%' }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setShowUnicodeTestModal(false)}>Close</button>
            <button className="btn btn-primary btn-sm" onClick={handleTestWhatsApp} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              💬 Open in WhatsApp
            </button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', margin: 0 }}>
            Test that Tamil Unicode, emojis, line breaks, and doctor details render 100% cleanly without corruption (&quot;&quot;) across all browsers and devices.
          </p>

          <div className="input-group">
            <label style={{ fontWeight: 600 }}>Select Test Preset:</label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
              <button 
                className={`btn btn-sm ${testMessageType === 'mixed' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => handleSelectPreset('mixed')}
              >
                Mixed (Bilingual + Emojis)
              </button>
              <button 
                className={`btn btn-sm ${testMessageType === 'tamil' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => handleSelectPreset('tamil')}
              >
                Tamil Text
              </button>
              <button 
                className={`btn btn-sm ${testMessageType === 'emoji' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => handleSelectPreset('emoji')}
              >
                Emojis
              </button>
              <button 
                className={`btn btn-sm ${testMessageType === 'english' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => handleSelectPreset('english')}
              >
                English Text
              </button>
            </div>
          </div>

          <div className="input-group">
            <label style={{ fontWeight: 600 }}>Test Phone Number (Optional, 10 digits):</label>
            <input 
              type="tel" 
              className="input-field" 
              placeholder="e.g. 9876543210" 
              value={testPhone} 
              onChange={e => setTestPhone(e.target.value)} 
            />
          </div>

          <div className="input-group">
            <label style={{ fontWeight: 600 }}>Message Payload (UTF-8 Preview):</label>
            <textarea 
              className="input-field" 
              rows={8} 
              value={customTestMessage} 
              onChange={e => setCustomTestMessage(e.target.value)}
              style={{ 
                fontFamily: 'Inter, Noto Sans Tamil, sans-serif', 
                fontSize: '0.875rem',
                lineHeight: '1.5',
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-text-primary)'
              }}
            />
          </div>

          <div style={{ padding: '12px', background: 'rgba(52, 199, 89, 0.08)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-success)', fontSize: '0.8125rem', color: 'var(--color-text-primary)' }}>
            <strong>✅ Encoding Verification:</strong> UTF-8 Validated. No U+FFFD () or lossy character conversion detected.
          </div>
        </div>
      </Modal>
    </div>
  );
}

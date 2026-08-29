'use client';
import { useState, useEffect } from 'react';

export const MEDICAL_CONDITIONS = [
  'AIDS',
  'Cancer',
  'Jaundice',
  'Rheumatic Fever',
  'Asthma',
  'Liver Disease',
  'TB',
  'Respiratory Disease',
  'Arthritis / Rheumatism',
  'Epilepsy',
  'Kidney Disease',
  'Thyroid Problems',
  'Blood Disease',
  'Psychiatric Treatment',
  'Ulcer',
  'Herpes',
  'Corticosteroid Treatment',
  'Radiation Treatment',
  'Venereal Disease',
  'Hepatitis'
];

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

/**
 * Helper to parse raw medical_history column into structured object.
 * Preserves legacy plain text in `legacyNotes` without losing information.
 */
export function parseMedicalHistory(rawHistory) {
  const defaultState = {
    conditions: [],
    bloodPressure: 'No',
    diabetes: 'No',
    cardiacProblems: 'No',
    bloodGroup: '',
    pregnancy: 'No',
    pregnancyMonths: '',
    nursing: 'No',
    tobacco: 'No',
    alcohol: 'No',
    smoking: 'No',
    legacyNotes: ''
  };

  if (!rawHistory) return defaultState;

  if (typeof rawHistory === 'object' && rawHistory !== null) {
    return { ...defaultState, ...rawHistory };
  }

  if (typeof rawHistory === 'string') {
    const trimmed = rawHistory.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        return { ...defaultState, ...parsed };
      } catch (e) {
        // Fall through to text parsing
      }
    }
    
    // Legacy text parsing
    const legacyState = { ...defaultState, legacyNotes: trimmed };
    const matchedConditions = [];
    
    MEDICAL_CONDITIONS.forEach(cond => {
      if (trimmed.toLowerCase().includes(cond.toLowerCase())) {
        matchedConditions.push(cond);
      }
    });

    legacyState.conditions = matchedConditions;
    return legacyState;
  }

  return defaultState;
}

/**
 * Helper to stringify structured medical state into JSON string for Supabase storage.
 */
export function serializeMedicalHistory(state) {
  return JSON.stringify(state);
}

export default function MedicalHistoryForm({ value, onChange }) {
  const state = parseMedicalHistory(value);

  const updateState = (updater) => {
    const newState = typeof updater === 'function' ? updater(state) : { ...state, ...updater };
    onChange(serializeMedicalHistory(newState));
  };

  const toggleCondition = (cond) => {
    const current = state.conditions || [];
    const updated = current.includes(cond)
      ? current.filter(c => c !== cond)
      : [...current, cond];
    updateState({ conditions: updated });
  };

  return (
    <div className="medical-history-container">
      {/* Existing Conditions Selection */}
      <div className="section-title">Existing Conditions / History</div>
      <p className="section-subtitle">Select all medical conditions that apply to this patient.</p>
      
      <div className="conditions-grid">
        {MEDICAL_CONDITIONS.map(cond => {
          const isChecked = (state.conditions || []).includes(cond);
          return (
            <label key={cond} className={`condition-checkbox-card ${isChecked ? 'selected' : ''}`}>
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => toggleCondition(cond)}
              />
              <span className="condition-label">{cond}</span>
            </label>
          );
        })}
      </div>

      {/* Other Medical Information */}
      <div className="section-title" style={{ marginTop: '16px' }}>Other Medical Information</div>
      
      <div className="medical-questions-grid">
        {/* Blood Pressure */}
        <div className="question-card">
          <label className="question-label">High / Low Blood Pressure</label>
          <div className="radio-options">
            {['Yes', 'No', "Don't know"].map(opt => (
              <label key={opt} className={`radio-pill ${state.bloodPressure === opt ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="bp"
                  value={opt}
                  checked={state.bloodPressure === opt}
                  onChange={(e) => updateState({ bloodPressure: e.target.value })}
                />
                {opt}
              </label>
            ))}
          </div>
        </div>

        {/* Diabetes */}
        <div className="question-card">
          <label className="question-label">Diabetes</label>
          <div className="radio-options">
            {['Yes', 'No', "Don't know"].map(opt => (
              <label key={opt} className={`radio-pill ${state.diabetes === opt ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="diabetes"
                  value={opt}
                  checked={state.diabetes === opt}
                  onChange={(e) => updateState({ diabetes: e.target.value })}
                />
                {opt}
              </label>
            ))}
          </div>
        </div>

        {/* Cardiac Problems */}
        <div className="question-card">
          <label className="question-label">Cardiac Problems</label>
          <div className="radio-options">
            {['Yes', 'No', "Don't know"].map(opt => (
              <label key={opt} className={`radio-pill ${state.cardiacProblems === opt ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="cardiac"
                  value={opt}
                  checked={state.cardiacProblems === opt}
                  onChange={(e) => updateState({ cardiacProblems: e.target.value })}
                />
                {opt}
              </label>
            ))}
          </div>
        </div>

        {/* Blood Group */}
        <div className="question-card">
          <label className="question-label">Blood Group</label>
          <select
            className="input-field select-field"
            value={state.bloodGroup || ''}
            onChange={(e) => updateState({ bloodGroup: e.target.value })}
          >
            <option value="">Select Blood Group...</option>
            {BLOOD_GROUPS.map(bg => (
              <option key={bg} value={bg}>{bg}</option>
            ))}
          </select>
        </div>

        {/* Pregnancy */}
        <div className="question-card">
          <label className="question-label">Pregnancy</label>
          <div className="radio-options">
            {['Yes', 'No'].map(opt => (
              <label key={opt} className={`radio-pill ${state.pregnancy === opt ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="pregnancy"
                  value={opt}
                  checked={state.pregnancy === opt}
                  onChange={(e) => updateState({ pregnancy: e.target.value, pregnancyMonths: e.target.value === 'No' ? '' : state.pregnancyMonths })}
                />
                {opt}
              </label>
            ))}
          </div>
          {state.pregnancy === 'Yes' && (
            <div style={{ marginTop: '6px' }}>
              <input
                type="number"
                min="1"
                max="9"
                placeholder="Months of pregnancy..."
                className="input-field"
                value={state.pregnancyMonths || ''}
                onChange={(e) => updateState({ pregnancyMonths: e.target.value })}
              />
            </div>
          )}
        </div>

        {/* Nursing a Child */}
        <div className="question-card">
          <label className="question-label">Nursing a Child</label>
          <div className="radio-options">
            {['Yes', 'No'].map(opt => (
              <label key={opt} className={`radio-pill ${state.nursing === opt ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="nursing"
                  value={opt}
                  checked={state.nursing === opt}
                  onChange={(e) => updateState({ nursing: e.target.value })}
                />
                {opt}
              </label>
            ))}
          </div>
        </div>

        {/* Pan Masala / Tobacco */}
        <div className="question-card">
          <label className="question-label">Pan Masala / Tobacco Chewing</label>
          <div className="radio-options">
            {['Yes', 'No'].map(opt => (
              <label key={opt} className={`radio-pill ${state.tobacco === opt ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="tobacco"
                  value={opt}
                  checked={state.tobacco === opt}
                  onChange={(e) => updateState({ tobacco: e.target.value })}
                />
                {opt}
              </label>
            ))}
          </div>
        </div>

        {/* Alcoholic */}
        <div className="question-card">
          <label className="question-label">Alcoholic</label>
          <div className="radio-options">
            {['Yes', 'No'].map(opt => (
              <label key={opt} className={`radio-pill ${state.alcohol === opt ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="alcohol"
                  value={opt}
                  checked={state.alcohol === opt}
                  onChange={(e) => updateState({ alcohol: e.target.value })}
                />
                {opt}
              </label>
            ))}
          </div>
        </div>

        {/* Smoking */}
        <div className="question-card">
          <label className="question-label">Smoking</label>
          <div className="radio-options">
            {['Yes', 'No'].map(opt => (
              <label key={opt} className={`radio-pill ${state.smoking === opt ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="smoking"
                  value={opt}
                  checked={state.smoking === opt}
                  onChange={(e) => updateState({ smoking: e.target.value })}
                />
                {opt}
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Additional / Legacy Notes */}
      <div style={{ marginTop: '14px' }}>
        <label className="question-label">Additional / Legacy Medical Notes</label>
        <textarea
          className="input-field"
          rows={2}
          placeholder="Any additional medical notes, allergies, or medications..."
          value={state.legacyNotes || ''}
          onChange={(e) => updateState({ legacyNotes: e.target.value })}
        />
      </div>

      <style jsx>{`
        .medical-history-container {
          display: flex;
          flex-direction: column;
          gap: 10px;
          max-height: 55vh;
          overflow-y: auto;
          padding-right: 6px;
        }
        .section-title {
          font-weight: 600;
          font-size: 0.95rem;
          color: var(--color-accent);
        }
        .section-subtitle {
          font-size: 0.78rem;
          color: var(--color-text-secondary);
          margin-top: -6px;
          margin-bottom: 4px;
        }
        .conditions-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
          gap: 8px;
        }
        .condition-checkbox-card {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 10px;
          border-radius: var(--radius-md);
          border: 1px solid var(--color-border);
          background: var(--color-bg-secondary);
          cursor: pointer;
          transition: all 0.2s ease;
          user-select: none;
        }
        .condition-checkbox-card:hover {
          border-color: var(--color-accent);
        }
        .condition-checkbox-card.selected {
          border-color: var(--color-accent);
          background: rgba(0, 122, 255, 0.12);
        }
        .condition-label {
          font-size: 0.8125rem;
          font-weight: 500;
        }
        .medical-questions-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
          gap: 10px;
        }
        .question-card {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 8px 10px;
          border: 1px solid var(--color-border);
          border-radius: var(--radius-md);
          background: var(--color-bg-secondary);
        }
        .question-label {
          font-size: 0.8125rem;
          font-weight: 600;
          color: var(--color-text-primary);
        }
        .radio-options {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .radio-pill {
          display: inline-flex;
          align-items: center;
          padding: 4px 10px;
          border-radius: var(--radius-sm);
          border: 1px solid var(--color-border);
          font-size: 0.75rem;
          cursor: pointer;
          transition: all 0.15s ease;
          background: var(--color-bg-primary);
        }
        .radio-pill input {
          display: none;
        }
        .radio-pill.active {
          background: var(--color-accent);
          color: #fff;
          border-color: var(--color-accent);
        }
        .select-field {
          height: 36px;
          font-size: 0.8125rem;
        }
      `}</style>
    </div>
  );
}

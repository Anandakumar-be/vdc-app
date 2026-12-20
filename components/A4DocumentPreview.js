'use client';

import { memo, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import {
  CLINIC_OFFICIAL,
  DEFAULT_SECTION_ORDER,
  DOCUMENT_LABELS,
  formatAgeAndSex,
  formatDisplayDate,
  formatIndianCurrency,
  validateReceiptItems,
} from '@/lib/document-helpers';

const A4_W = 595;
const A4_H = 842;

function toList(val) {
  if (Array.isArray(val)) return val.map((v) => String(v || '').trim()).filter(Boolean);
  return String(val || '')
    .split(/\r?\n/)
    .map((s) => s.replace(/^\s*\d+\.\s*/, '').trim())
    .filter(Boolean);
}

function ScaledA4Sheet({ children, pageLabel }) {
  const containerRef = useRef(null);
  const [scale, setScale] = useState(0.85);

  useEffect(() => {
    if (!containerRef.current) return;
    const updateScale = () => {
      if (!containerRef.current) return;
      const avail = containerRef.current.clientWidth;
      if (avail > 0) {
        setScale(Math.min(1.05, avail / A4_W));
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div style={{ width: '100%' }}>
      {pageLabel && (
        <div style={{
          fontSize: '0.75rem',
          fontWeight: 600,
          color: 'var(--color-text-secondary)',
          marginBottom: '6px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <span>{pageLabel}</span>
          <span>A4 (210 × 297 mm)</span>
        </div>
      )}
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: `${Math.round(A4_H * scale)}px`,
          position: 'relative',
          overflow: 'hidden',
          borderRadius: '8px',
          boxShadow: '0 8px 30px rgba(0, 0, 0, 0.18)',
          border: '1px solid rgba(15, 23, 42, 0.12)',
          background: '#ffffff',
        }}
      >
        <div
          style={{
            width: `${A4_W}px`,
            height: `${A4_H}px`,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            position: 'relative',
            backgroundColor: '#ffffff',
            color: '#1e293b',
            fontFamily: "'VDCNotoSans', 'VDCNotoTamil', 'Noto Sans Tamil', sans-serif",
            overflow: 'hidden',
          }}
        >
          {/* Official Victoria Dental Care Letterhead (preserved unstretched & uncropped) */}
          <Image
            src="/assets/letterhead.jpg"
            alt="Victoria Dental Care Official Letterhead"
            fill
            unoptimized
            priority
            style={{
              objectFit: 'contain',
              pointerEvents: 'none',
              userSelect: 'none',
            }}
          />
          {children}
        </div>
      </div>
    </div>
  );
}

function AuthorizationFooter({ labels }) {
  return (
    <>
      {/* C. Rectangular doctor's details stamp at bottom-left blank area (~6° tilt) */}
      <div
        style={{
          position: 'absolute',
          left: '58px',
          top: '650px',
          width: '186px',
          height: '70px',
          transform: 'rotate(-6deg)',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      >
        <Image
          src="/assets/doctor-stamp.png"
          alt="Doctor Details Stamp"
          width={186}
          height={70}
          unoptimized
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        />
      </div>

      {/* A & B. Bottom-right authorization arrangement: Circular clinic seal + Signature directly below */}
      <div
        style={{
          position: 'absolute',
          left: '305px',
          top: '594px',
          width: '242px',
          color: '#0f172a',
          fontSize: '10px',
          lineHeight: 1.3,
          textAlign: 'center',
        }}
      >
        <div style={{ fontWeight: 700, color: '#1e293b', marginBottom: '2px' }}>{labels.forLabel}</div>
        <div style={{ width: '90px', height: '60px', margin: '0 auto' }}>
          <Image
            src="/assets/clinic-seal.png"
            alt="Victoria Dental Care Seal"
            width={90}
            height={60}
            unoptimized
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
        </div>
        <div style={{ width: '58px', height: '46px', margin: '0 auto 2px' }}>
          <Image
            src="/assets/doctor-signature.png"
            alt="Doctor Handwritten Signature"
            width={58}
            height={46}
            unoptimized
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
        </div>
        <div
          style={{
            borderBottom: '1px solid #cbd5e1',
            marginBottom: '4px',
          }}
        />
        <div style={{ fontWeight: 700, fontSize: '10.5px', color: '#0b4f8c' }}>
          {CLINIC_OFFICIAL.clinicName}
        </div>
        <div style={{ fontWeight: 700, fontSize: '9.8px', color: '#0f172a' }}>
          {CLINIC_OFFICIAL.doctorName}
        </div>
      </div>
    </>
  );
}

function A4DocumentPreview({
  documentType = 'both',
  language = 'en',
  documentDate,
  documentNumber,
  patient = {},
  clinical = {},
  receiptItems = [],
  sectionOrder = DEFAULT_SECTION_ORDER,
  activePreviewTab = 'all',
  onTabChange,
}) {
  const langKey = ['en', 'ta', 'bilingual'].includes(language) ? language : 'en';
  const labels = DOCUMENT_LABELS[langKey];
  const isBilingual = langKey === 'bilingual';
  const displayDate = formatDisplayDate(documentDate);

  const includeSummary = documentType === 'discharge_summary' || documentType === 'both';
  const includeReceipt = documentType === 'receipt' || documentType === 'both';

  const patientName = String(patient.name || '').trim() || 'Not specified';
  const ageSexStr = formatAgeAndSex(patient.age, patient.sex);
  const fileNumStr = String(patient.fileNumber || '').trim() || 'Not specified';

  const diagnosisList = toList(clinical.diagnosis);
  const advisedList = toList(clinical.advisedTreatmentPlan);
  const doneList = toList(clinical.treatmentDone);
  const { items: normalizedItems, computedTotal } = validateReceiptItems(receiptItems);

  const showSummarySheet =
    includeSummary && (activePreviewTab === 'all' || activePreviewTab === 'summary' || !includeReceipt);
  const showReceiptSheet =
    includeReceipt && (activePreviewTab === 'all' || activePreviewTab === 'receipt' || !includeSummary);

  const validOrder = Array.isArray(sectionOrder) && sectionOrder.length === 4 ? sectionOrder : DEFAULT_SECTION_ORDER;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {includeSummary && includeReceipt && onTabChange && (
        <div style={{
          display: 'flex',
          gap: '6px',
          padding: '4px',
          background: 'var(--color-surface-secondary)',
          borderRadius: '10px',
          border: '1px solid var(--color-border)',
          width: 'fit-content',
        }}>
          {[
            { id: 'all', label: 'All Pages (1 & 2)' },
            { id: 'summary', label: 'Page 1: Discharge Summary' },
            { id: 'receipt', label: 'Page 2: Receipt' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                fontSize: '0.78rem',
                fontWeight: 600,
                background: activePreviewTab === tab.id ? 'var(--color-accent)' : 'transparent',
                color: activePreviewTab === tab.id ? '#fff' : 'var(--color-text-secondary)',
                transition: 'all 0.15s ease',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {showSummarySheet && (
        <ScaledA4Sheet pageLabel="Page 1 — Discharge Summary Preview">
          <div style={{ position: 'relative', width: '100%', height: '100%', padding: '114px 48px 250px 48px' }}>
            {/* Header Band */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '12px',
              paddingBottom: '8px',
              borderBottom: '1.5px solid #0b4f8c',
              marginBottom: '14px',
            }}>
              <div style={{
                fontSize: isBilingual ? '12.5px' : '14px',
                fontWeight: 700,
                color: '#0b4f8c',
                lineHeight: 1.3,
              }}>
                {labels.dischargeSummary}
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: '10px', fontWeight: 700, color: '#1e293b' }}>
                  {labels.date}: {displayDate}
                </div>
                {documentNumber && (
                  <div style={{ fontSize: '8px', color: '#64748b', marginTop: '2px' }}>
                    Ref: {documentNumber}
                  </div>
                )}
              </div>
            </div>

            {/* Aligned Patient Information Table */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: `${isBilingual ? '186px' : '122px'} 14px 1fr`,
              rowGap: '5px',
              fontSize: isBilingual ? '9.2px' : '10px',
              lineHeight: 1.35,
              paddingBottom: '10px',
              borderBottom: '1px solid #cbd5e1',
              marginBottom: '14px',
            }}>
              <div style={{ fontWeight: 700, color: '#1e293b' }}>{labels.patientName}</div>
              <div style={{ fontWeight: 700, color: '#475569' }}>:</div>
              <div style={{ fontWeight: 700, color: '#0f172a' }}>{patientName}</div>

              <div style={{ fontWeight: 700, color: '#1e293b' }}>{labels.ageSex}</div>
              <div style={{ fontWeight: 700, color: '#475569' }}>:</div>
              <div style={{ color: '#0f172a' }}>{ageSexStr}</div>

              <div style={{ fontWeight: 700, color: '#1e293b' }}>{labels.fileNumber}</div>
              <div style={{ fontWeight: 700, color: '#475569' }}>:</div>
              <div style={{ color: '#0f172a' }}>{fileNumStr}</div>
            </div>

            {/* Clinical Sections in Exact Order */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '10px', lineHeight: 1.44 }}>
              {validOrder.map((key) => {
                if (key === 'chiefComplaint') {
                  const text = String(clinical.chiefComplaint || '').trim() || '—';
                  return (
                    <div key={key}>
                      <div style={{ fontSize: isBilingual ? '10px' : '10.5px', fontWeight: 700, color: '#0b4f8c', marginBottom: '3px' }}>
                        {labels.chiefComplaint}
                      </div>
                      <div style={{ color: text === '—' ? '#64748b' : '#1e293b', whiteSpace: 'pre-line' }}>
                        {text}
                      </div>
                    </div>
                  );
                }

                const list =
                  key === 'diagnosis'
                    ? diagnosisList
                    : key === 'advisedTreatmentPlan'
                    ? advisedList
                    : doneList;
                const heading =
                  key === 'diagnosis'
                    ? labels.diagnosis
                    : key === 'advisedTreatmentPlan'
                    ? labels.advisedTreatmentPlan
                    : labels.treatmentDone;

                return (
                  <div key={key}>
                    <div style={{ fontSize: isBilingual ? '10px' : '10.5px', fontWeight: 700, color: '#0b4f8c', marginBottom: '3px' }}>
                      {heading}
                    </div>
                    {list.length === 0 ? (
                      <div style={{ color: '#64748b' }}>—</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {list.map((item, idx) => (
                          <div key={idx} style={{ display: 'grid', gridTemplateColumns: '22px 1fr' }}>
                            <span style={{ fontWeight: 700, color: '#334155' }}>{idx + 1}.</span>
                            <span style={{ color: '#1e293b', whiteSpace: 'pre-line' }}>{item}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <AuthorizationFooter labels={labels} />
        </ScaledA4Sheet>
      )}

      {showReceiptSheet && (
        <ScaledA4Sheet pageLabel={includeSummary ? 'Page 2 — Receipt Preview' : 'Page 1 — Receipt Preview'}>
          <div style={{ position: 'relative', width: '100%', height: '100%', padding: '114px 48px 250px 48px' }}>
            {/* Header Band */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '12px',
              paddingBottom: '8px',
              borderBottom: '1.5px solid #0b4f8c',
              marginBottom: '10px',
            }}>
              <div style={{
                fontSize: isBilingual ? '12.5px' : '14px',
                fontWeight: 700,
                color: '#0b4f8c',
                lineHeight: 1.3,
              }}>
                {labels.receipt}
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: '10px', fontWeight: 700, color: '#1e293b' }}>
                  {labels.date}: {displayDate}
                </div>
                {documentNumber && (
                  <div style={{ fontSize: '8px', color: '#64748b', marginTop: '2px' }}>
                    Ref: {documentNumber}
                  </div>
                )}
              </div>
            </div>

            {/* Patient Strip */}
            <div style={{ fontSize: '9.5px', color: '#334155', marginBottom: '12px' }}>
              {labels.receiptPatientRef}: <strong>{patientName}</strong>
              {fileNumStr !== 'Not specified' && (
                <span>
                  {'   |   '}
                  {labels.fileNumber}: <strong>{fileNumStr}</strong>
                </span>
              )}
            </div>

            {/* Three-Column Receipt Table */}
            <div style={{ width: '100%' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '258px 128px 1fr',
                  alignItems: 'center',
                  background: 'rgba(232, 241, 251, 0.72)',
                  borderTop: '1px solid #0b4f8c',
                  borderBottom: '1px solid #0b4f8c',
                  padding: '6px 6px',
                  fontSize: '9.5px',
                  fontWeight: 700,
                  color: '#0b4f8c',
                }}
              >
                <div>{labels.description}</div>
                <div style={{ textAlign: 'right' }}>{labels.qtyUnitPrice}</div>
                <div style={{ textAlign: 'right' }}>{labels.amount}</div>
              </div>

              {normalizedItems.length === 0 ? (
                <div style={{ padding: '14px 6px', fontSize: '10px', color: '#64748b' }}>
                  No itemized charges entered.
                </div>
              ) : (
                normalizedItems.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '258px 128px 1fr',
                      alignItems: 'start',
                      padding: '6px 6px',
                      background: idx % 2 === 1 ? 'rgba(248, 250, 252, 0.5)' : 'transparent',
                      borderBottom: '0.5px solid #e2e8f0',
                      fontSize: '9.8px',
                      lineHeight: 1.38,
                    }}
                  >
                    <div style={{ color: '#0f172a', whiteSpace: 'pre-line' }}>
                      {idx + 1}. {item.description || 'Dental Service'}
                    </div>
                    <div style={{ textAlign: 'right', color: '#475569', fontSize: '9.5px' }}>
                      {item.quantity != null && item.unitPrice != null
                        ? `${item.quantity} × ${formatIndianCurrency(item.unitPrice)}`
                        : '—'}
                    </div>
                    <div style={{ textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                      {formatIndianCurrency(item.amount)}
                    </div>
                  </div>
                ))
              )}

              {/* Prominent Total Box */}
              <div
                style={{
                  marginTop: '10px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 10px',
                  background: 'rgba(232, 241, 251, 0.78)',
                  borderTop: '1.2px solid #0b4f8c',
                  borderBottom: '1.5px solid #0b4f8c',
                }}
              >
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0b4f8c' }}>
                  {labels.total}
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#0f172a' }}>
                  {formatIndianCurrency(computedTotal)}
                </span>
              </div>
            </div>
          </div>

          <AuthorizationFooter labels={labels} />
        </ScaledA4Sheet>
      )}
    </div>
  );
}

export default memo(A4DocumentPreview);

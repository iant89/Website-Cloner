// Shared ENTERPRISE-UI style components (spec §61).
import React from 'react';

export function Badge({ status }: { status: string }) {
  const cls = ['COMPLETE', 'ONLINE', 'STORED', 'UP', 'VALID'].includes(status) ? 'ok'
    : ['RUNNING', 'CRAWLING', 'PROCESSING', 'ACTIVE'].includes(status) ? 'info'
    : ['QUEUED', 'CREATED', 'PAUSED', 'PARTIAL', 'PENDING'].includes(status) ? 'warn'
    : ['FAILED', 'CANCELLED', 'OFFLINE', 'AUTH_FAILED', 'TIMEOUT', 'ERROR'].includes(status) ? 'err' : '';
  return <span className={`badge ${cls}`}>{status}</span>;
}

export function Card({ title, right, children, className = '' }: { title?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      {(title || right) && (
        <div className="row-between" style={{ marginBottom: 10 }}>
          {title ? <div className="card-title" style={{ marginBottom: 0 }}>{title}</div> : <span />}
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

export function Progress({ value, status }: { value: number; status?: string }) {
  const cls = status === 'FAILED' || status === 'CANCELLED' ? 'err' : status === 'COMPLETE' ? 'ok' : '';
  return (
    <div className="progress">
      <div className={`progress-bar ${cls}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="row-between mb">
          <h3>{title}</h3>
          <button className="btn btn-sm btn-icon" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="small muted" style={{ marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <div className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} role="switch" aria-checked={on} />;
}

export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}

export function Spinner() {
  return <span className="spinner" />;
}

export function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="toast">{message}</div>;
}

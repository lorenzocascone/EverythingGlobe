import { appState } from '../state/appState';
import { useAppVersion } from './hooks';

const STATE_LABEL: Record<string, string> = {
  ok: 'Live',
  connecting: 'Connecting',
  error: 'Error',
  disabled: 'Off',
};

export function StatusBar() {
  useAppVersion();
  const statuses = [...appState.statuses.values()];
  if (statuses.length === 0) return null;

  return (
    <div className="status-bar" role="status" aria-label="Data source status">
      {statuses.map((s) => (
        <span key={s.id} className={`status-chip ${s.state}`} title={`${s.label} — ${STATE_LABEL[s.state]}${s.detail ? `: ${s.detail}` : ''}`}>
          <span className="status-dot" aria-hidden="true" />
          <span className="status-label">
            {s.label.split('·')[1]?.trim() ?? s.label}
            {typeof s.count === 'number' && s.state === 'ok' ? ` ${s.count.toLocaleString()}` : ''}
          </span>
          <span className="sr-only">
            {s.label}: {STATE_LABEL[s.state]}
            {s.detail ? `. ${s.detail}` : ''}
          </span>
        </span>
      ))}
    </div>
  );
}

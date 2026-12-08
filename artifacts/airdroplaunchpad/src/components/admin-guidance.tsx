import { Info } from 'lucide-react';

/**
 * Short, contextual operating notes for the protected Admin workspace.
 * Use these to explain purpose, scope, and confirmation without repeating
 * form labels or changing any existing workflow.
 */
export function AdminGuidance({
  purpose,
  scope,
  confirm,
  className = '',
}: {
  purpose: string;
  scope: string;
  confirm: string;
  className?: string;
}) {
  return (
    <aside
      className={`admin-guidance ${className}`}
      aria-label="About this Admin section"
      data-testid="admin-guidance"
    >
      <Info className="admin-guidance-icon" aria-hidden="true" />
      <div className="admin-guidance-grid">
        <p><strong>Purpose</strong><span>{purpose}</span></p>
        <p><strong>Applies to</strong><span>{scope}</span></p>
        <p><strong>Confirm</strong><span>{confirm}</span></p>
      </div>
    </aside>
  );
}

export function AdminFieldError({ id, children }: { id: string; children: string }) {
  return <span id={id} className="admin-field-error" role="alert">{children}</span>;
}

export function AdminFieldHint({ children }: { children: string }) {
  return <span className="admin-field-hint">{children}</span>;
}

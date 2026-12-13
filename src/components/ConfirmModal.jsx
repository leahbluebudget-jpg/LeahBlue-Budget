import { useEffect } from 'react';

function ConfirmModal({
  isOpen,
  title = 'Confirm Action',
  message = 'Are you sure you want to continue?',
  details = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'danger',
  isLoading = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !isLoading) {
        onCancel?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onCancel]);

  if (!isOpen) return null;

  const confirmClass = confirmVariant === 'danger' ? 'btn-delete' : 'btn-primary';

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isLoading) {
          onCancel?.();
        }
      }}
    >
      <div
        className="modal-card"
        style={{ maxWidth: '460px' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
      >
        <header className="modal-header">
          <div>
            <span className="brand-eyebrow">Please Confirm</span>
            <h2 id="confirm-modal-title" className="card-title" style={{ fontSize: '1.25rem' }}>
              {title}
            </h2>
          </div>

          <button
            type="button"
            className="modal-close-btn"
            onClick={onCancel}
            disabled={isLoading}
            aria-label="Close confirmation dialog"
          >
            Close
          </button>
        </header>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <p style={{ color: 'var(--text-primary)', lineHeight: 1.5, margin: 0 }}>{message}</p>
          {details && (
            <p
              className="alert-error"
              style={{ margin: 0, lineHeight: 1.45, fontSize: '0.85rem' }}
            >
              {details}
            </p>
          )}
        </div>

        <div className="action-row" style={{ justifyContent: 'flex-end', marginTop: '0.25rem' }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ minHeight: '42px', padding: '0.45rem 1rem' }}
            onClick={onCancel}
            disabled={isLoading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={confirmClass}
            style={{
              minHeight: '42px',
              padding: '0.45rem 1.15rem',
              flex: '0 0 auto',
              marginTop: 0,
            }}
            onClick={onConfirm}
            disabled={isLoading}
          >
            {isLoading ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmModal;

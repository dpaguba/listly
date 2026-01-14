interface ConfirmDialogProps {
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  busyLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  message,
  confirmLabel = "Yes",
  cancelLabel = "Cancel",
  busy = false,
  busyLabel = "…",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <div className="confirm-bar" role="alertdialog" aria-live="assertive">
      <span>{message}</span>
      <div className="spacer" />
      <button className="danger" onClick={onConfirm} disabled={busy}>
        {busy ? busyLabel : confirmLabel}
      </button>
      <button onClick={onCancel} disabled={busy}>
        {cancelLabel}
      </button>
    </div>
  );
}

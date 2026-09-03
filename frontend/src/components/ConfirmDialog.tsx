import { Modal } from "./Modal";

interface ConfirmDialogProps {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  busyLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** A question before something that is hard to undo. It starts at Cancel. */
export function ConfirmDialog({
  title = "Are you sure?",
  message,
  confirmLabel = "Yes",
  cancelLabel = "Cancel",
  busy = false,
  busyLabel = "…",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal role="alertdialog" label={title} className="confirm" onClose={() => !busy && onCancel()}>
      <h2>{title}</h2>
      <p>{message}</p>
      <div className="actions">
        <button onClick={onCancel} disabled={busy} data-autofocus>
          {cancelLabel}
        </button>
        <button className="danger solid" onClick={onConfirm} disabled={busy}>
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

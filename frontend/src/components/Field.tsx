import { useId, type ReactNode } from "react";

import { isLeaving } from "../pending";

interface FieldBaseProps {
  label: string;
  hint?: string;
  /** Why what it holds was not saved. */
  error?: string | null;
}

/** Ties a control to its error message. */
export function describedBy(id: string, error: string | null | undefined) {
  return error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};
}

export function FieldError({ id, error }: { id: string; error: string | null | undefined }) {
  if (!error) return null;
  return (
    <p id={`${id}-error`} className="field-error" role="alert">
      {error}
    </p>
  );
}

interface TextFieldProps extends FieldBaseProps {
  /** Which keys a phone offers. */
  inputMode?: "text" | "decimal";
  type?: "text" | "password";
  value: string;
  onChange: (value: string) => void;
  /** The field was left, but not by the question before leaving the screen. */
  onCommit?: (value: string) => void;
  placeholder?: string;
}

export function TextField({
  label,
  hint,
  error,
  inputMode,
  type = "text",
  value,
  onChange,
  onCommit,
  placeholder,
}: TextFieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {hint && <span className="muted field-hint">{hint}</span>}
      </label>
      <input
        id={id}
        type={type}
        inputMode={inputMode}
        autoComplete="off"
        value={value}
        {...describedBy(id, error)}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => !isLeaving() && onCommit?.(event.target.value)}
      />
      <FieldError id={id} error={error} />
    </div>
  );
}

interface TextAreaProps extends FieldBaseProps {
  rows?: number;
  value: string;
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
  placeholder?: string;
  className?: string;
  readOnly?: boolean;
}

export function TextArea({
  label,
  hint,
  error,
  rows = 4,
  value,
  onChange,
  onCommit,
  placeholder,
  className,
  readOnly,
}: TextAreaProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {hint && <span className="muted field-hint">{hint}</span>}
      </label>
      {/* The text is there twice for browsers that cannot fit a text area to it. See the style sheet. */}
      <div className={`grow ${className ?? ""}`} data-text={value}>
        <textarea
          id={id}
          rows={rows}
          value={value}
          {...describedBy(id, error)}
          placeholder={placeholder}
          readOnly={readOnly}
          onChange={(event) => onChange(event.target.value)}
          onBlur={(event) => !isLeaving() && onCommit?.(event.target.value)}
        />
      </div>
      <FieldError id={id} error={error} />
    </div>
  );
}

interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
  children: ReactNode;
}

export function Checkbox({ checked, onChange, className = "", children }: CheckboxProps) {
  return (
    <label className={`checkbox ${className}`}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {children}
    </label>
  );
}

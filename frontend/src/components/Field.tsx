import { useId } from "react";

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
  type?: "text" | "number" | "date";
  /** The earliest and latest day of a date field. */
  min?: string;
  max?: string;
  value: string | number | null;
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
  placeholder?: string;
}

export function TextField({
  label,
  hint,
  error,
  type = "text",
  min,
  max,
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
        min={min}
        max={max}
        value={value ?? ""}
        {...describedBy(id, error)}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onCommit?.(event.target.value)}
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
      <textarea
        id={id}
        rows={rows}
        value={value}
        {...describedBy(id, error)}
        placeholder={placeholder}
        className={className}
        readOnly={readOnly}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onCommit?.(event.target.value)}
      />
      <FieldError id={id} error={error} />
    </div>
  );
}

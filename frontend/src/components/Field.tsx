import { useId } from "react";

interface FieldBaseProps {
  label: string;
  hint?: string;
  /** Whether what it holds is wrong or could not be saved. The reason is told elsewhere. */
  invalid?: boolean;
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
  invalid,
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
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onCommit?.(event.target.value)}
      />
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
  invalid,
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
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        className={className}
        readOnly={readOnly}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onCommit?.(event.target.value)}
      />
    </div>
  );
}

import { useId } from "react";

interface FieldBaseProps {
  label: string;
  hint?: string;
}

interface TextFieldProps extends FieldBaseProps {
  type?: "text" | "number";
  value: string | number | null;
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
  placeholder?: string;
}

export function TextField({
  label,
  hint,
  type = "text",
  value,
  onChange,
  onCommit,
  placeholder,
}: TextFieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>
        {label}
        {hint && <span className="muted field-hint">{hint}</span>}
      </label>
      <input
        id={id}
        type={type}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onCommit?.(event.target.value)}
      />
    </div>
  );
}

interface SelectFieldProps<T extends string> extends FieldBaseProps {
  value: T | "";
  options: { value: T; label: string }[];
  onChange: (value: T | null) => void;
  emptyLabel?: string;
}

export function SelectField<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
  emptyLabel = "",
}: SelectFieldProps<T>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>
        {label}
        {hint && <span className="muted field-hint">{hint}</span>}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange((event.target.value || null) as T | null)}
      >
        <option value="">{emptyLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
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
    <div>
      <label htmlFor={id}>
        {label}
        {hint && <span className="muted field-hint">{hint}</span>}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        className={className}
        readOnly={readOnly}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onCommit?.(event.target.value)}
      />
    </div>
  );
}

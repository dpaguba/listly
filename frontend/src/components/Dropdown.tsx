import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { describedBy, FieldError } from "./Field";
import { Popup } from "./Popup";

/** How far PageUp and PageDown go. */
const PAGE = 10;

interface DropdownProps<T extends string> {
  label: string;
  hint?: string;
  error?: string | null;
  value: T | "";
  options: { value: T; label: string }[];
  onChange: (value: T | null) => void;
  /** The entry for no value. Null when something is always chosen. */
  emptyLabel?: string | null;
  /** For a toolbar: something is always chosen, and the label is only read out. */
  compact?: boolean;
}

/** A list to choose one value from. It works like a native `select`, which the platform would draw. */
export function Dropdown<T extends string>({
  label,
  hint,
  error,
  value,
  options,
  onChange,
  emptyLabel = "Not set",
  compact = false,
}: DropdownProps<T>) {
  const labelId = useId();
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const entries: { value: T | null; label: string }[] = compact || emptyLabel === null
    ? options
    : [{ value: null, label: emptyLabel }, ...options];
  const selected = Math.max(
    entries.findIndex((entry) => (entry.value ?? "") === value),
    0,
  );
  const last = entries.length - 1;

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = (index: number) => {
    setActive(index);
    setOpen(true);
  };

  const dismiss = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const choose = (index: number) => {
    dismiss();
    onChange(entries[index]!.value);
  };

  /** The next entry that begins with this letter, from the top again after the last one. */
  const startingWith = (letter: string, from: number): number | null => {
    for (let step = 1; step <= entries.length; step += 1) {
      const index = (from + step) % entries.length;
      if (entries[index]!.label.toLowerCase().startsWith(letter.toLowerCase())) return index;
    }
    return null;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Tab") {
      if (open) {
        setOpen(false);
        if (active !== selected) onChange(entries[active]!.value);
      }
      return;
    }
    const from = open ? active : selected;
    const targets: Record<string, number> = {
      ArrowDown: open ? Math.min(active + 1, last) : selected,
      ArrowUp: open ? Math.max(active - 1, 0) : selected,
      PageDown: Math.min(from + PAGE, last),
      PageUp: Math.max(from - PAGE, 0),
      Home: 0,
      End: last,
    };
    const presses = event.key === "Enter" || event.key === " ";
    const target = event.key.length === 1 && !presses ? startingWith(event.key, from) : targets[event.key];
    if (presses) {
      if (open) choose(active);
      else show(selected);
    } else if (event.key === "Escape" && open) dismiss();
    else if (target !== undefined && target !== null) show(target);
    else return;
    // Whoever is around, a dialog for example, sees by this that the key was used.
    event.preventDefault();
  };

  return (
    <div className={compact ? "dropdown compact" : "dropdown field"}>
      <span className={compact ? "visually-hidden" : "field-label"} id={labelId}>
        {label}
        {hint && <span className="muted field-hint">{hint}</span>}
      </span>
      <button
        type="button"
        ref={trigger}
        className="dropdown-trigger"
        role="combobox"
        aria-labelledby={labelId}
        aria-expanded={open}
        {...describedBy(listId, error)}
        aria-haspopup="listbox"
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        onClick={() => (open ? dismiss() : show(selected))}
        onKeyDown={onKeyDown}
      >
        <span className={!compact && value === "" ? "muted" : undefined}>{entries[selected]!.label}</span>
        <span className="dropdown-arrow" aria-hidden="true" />
      </button>

      <Popup
        open={open}
        anchor={trigger}
        wide
        className="dropdown-list"
        onOutside={() => setOpen(false)}
        // The focus, and with it the keys, stay with the button.
        onMouseDown={(event) => event.preventDefault()}
      >
        <ul ref={list} id={listId} role="listbox" aria-labelledby={labelId}>
          {entries.map((entry, index) => (
            <li
              key={entry.value ?? "__empty"}
              id={optionId(index)}
              role="option"
              aria-selected={index === selected}
              className={`${index === active ? "active" : ""} ${entry.value === null ? "muted" : ""}`}
              // Not entering, which also happens when the list scrolls below a resting pointer.
              onPointerMove={() => setActive(index)}
              onClick={() => choose(index)}
            >
              {entry.label}
            </li>
          ))}
        </ul>
      </Popup>
      <FieldError id={listId} error={error} />
    </div>
  );
}

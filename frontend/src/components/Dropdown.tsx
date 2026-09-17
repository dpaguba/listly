import { useEffect, useId, useRef, useState } from "react";

import { describedBy, FieldError } from "./Field";

/** Height the list is allowed to take before it starts scrolling. */
export const LIST_MAX_HEIGHT = 340;
const GAP = 12;

/**
 * Opens upward when the list would otherwise be cut off by the bottom of
 * the window and there is more room above than below.
 */
export function shouldDropUp(spaceBelow: number, spaceAbove: number): boolean {
  const needed = LIST_MAX_HEIGHT + GAP;
  if (spaceBelow >= needed) return false;
  return spaceAbove > spaceBelow;
}

interface DropdownProps<T extends string> {
  label: string;
  hint?: string;
  error?: string | null;
  value: T | "";
  options: { value: T; label: string }[];
  onChange: (value: T | null) => void;
  emptyLabel?: string;
}

/**
 * A listbox the app draws itself. A native `select` is drawn by the platform,
 * so its height and inner spacing never match the text fields beside it, and
 * neither does its popup.
 */
export function Dropdown<T extends string>({
  label,
  hint,
  error,
  value,
  options,
  onChange,
  emptyLabel = "Not set",
}: DropdownProps<T>) {
  const labelId = useId();
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [dropUp, setDropUp] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const entries: { value: T | null; label: string }[] = [
    { value: null, label: emptyLabel },
    ...options,
  ];
  const selectedIndex = entries.findIndex((entry) => (entry.value ?? "") === value);
  const shown = entries[selectedIndex === -1 ? 0 : selectedIndex]!.label;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const show = () => {
    const box = trigger.current?.getBoundingClientRect();
    if (box) {
      setDropUp(shouldDropUp(window.innerHeight - box.bottom, box.top));
    }
    setActive(selectedIndex === -1 ? 0 : selectedIndex);
    setOpen(true);
  };

  const choose = (index: number) => {
    setOpen(false);
    trigger.current?.focus();
    onChange(entries[index]!.value);
  };

  const dismiss = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
        event.preventDefault();
        show();
      }
      return;
    }

    switch (event.key) {
      case "Escape":
        event.preventDefault();
        dismiss();
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        choose(active);
        break;
      case "ArrowDown":
        event.preventDefault();
        setActive((index) => Math.min(index + 1, entries.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActive((index) => Math.max(index - 1, 0));
        break;
      case "Home":
        event.preventDefault();
        setActive(0);
        break;
      case "End":
        event.preventDefault();
        setActive(entries.length - 1);
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        break;
    }
  };

  return (
    <div className="field">
      <span className="field-label" id={labelId}>
        {label}
        {hint && <span className="muted field-hint">{hint}</span>}
      </span>
      <div className="dropdown" ref={root}>
        <button
          type="button"
          ref={trigger}
          className="dropdown-trigger"
          role="combobox"
          aria-labelledby={labelId}
          aria-expanded={open}
          {...describedBy(listId, error)}
          aria-haspopup="listbox"
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? optionId(active) : undefined}
          onClick={() => (open ? dismiss() : show())}
          onKeyDown={onKeyDown}
        >
          <span className={value === "" ? "muted" : undefined}>{shown}</span>
          <span className="dropdown-arrow" aria-hidden="true" />
        </button>

        {open && (
          <ul
            id={listId}
            className={`dropdown-list${dropUp ? " above" : ""}`}
            style={{ maxHeight: LIST_MAX_HEIGHT }}
            role="listbox"
            aria-labelledby={labelId}
          >
            {entries.map((entry, index) => (
              <li
                key={entry.value ?? "__empty"}
                id={optionId(index)}
                role="option"
                aria-selected={(entry.value ?? "") === value}
                className={[
                  index === active ? "active" : "",
                  (entry.value ?? "") === value ? "chosen" : "",
                  entry.value === null ? "muted" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onPointerEnter={() => setActive(index)}
                onClick={() => choose(index)}
              >
                {entry.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      <FieldError id={listId} error={error} />
    </div>
  );
}

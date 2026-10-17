import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { addDays, addMonths, monthName, parseDay, weekday, writeDay } from "../dates";
import { describedBy, FieldError } from "./Field";
import { Icon } from "./Icon";
import { Popup } from "./Popup";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** Every month fits into six weeks. Always showing as many keeps the calendar from changing its height. */
const WEEKS = [0, 1, 2, 3, 4, 5];

interface DateFieldProps {
  label: string;
  /** As it is typed, DD.MM.YYYY. `parseDay` tells which day it is. */
  value: string;
  onChange: (value: string) => void;
  /** The field was left. */
  onCommit: () => void;
  error?: string | null;
  /** All days are YYYY-MM-DD. */
  min: string;
  max: string;
  today: string;
}

/** A day, typed or chosen in a calendar. */
export function DateField({ label, value, onChange, onCommit, error, min, max, today }: DateFieldProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const day = parseDay(value);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div className="field date-field">
      <label htmlFor={id}>{label}</label>
      <div className="date-box" ref={box}>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          placeholder="DD.MM.YYYY"
          value={value}
          {...describedBy(id, error)}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setOpen(false)}
          onBlur={() => {
            if (day && writeDay(day) !== value) onChange(writeDay(day));
            onCommit();
          }}
        />
        <button
          ref={button}
          type="button"
          className="icon-button inside"
          aria-label={day ? `Choose a day, ${dayName(day)} is chosen` : "Choose a day"}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <Icon name="calendar" />
        </button>
      </div>
      <Popup open={open} anchor={box} className="calendar-popup" onOutside={() => setOpen(false)}>
        {open && (
          <Calendar
            chosen={day}
            min={min}
            max={max}
            today={today}
            onChoose={(chosen) => {
              onChange(writeDay(chosen));
              close();
            }}
            onClose={close}
          />
        )}
      </Popup>
      <FieldError id={id} error={error} />
    </div>
  );
}

interface CalendarProps {
  chosen: string | null;
  min: string;
  max: string;
  today: string;
  onChoose: (day: string) => void;
  onClose: () => void;
}

/** The keys are those of the date picker dialog in the ARIA Authoring Practices. */
function Calendar({ chosen, min, max, today, onChoose, onClose }: CalendarProps) {
  const titleId = useId();
  const inRange = (day: string) => (day < min ? min : day > max ? max : day);
  /** The day that has the focus, or gets it next. Its month is the one shown. */
  const [current, setCurrent] = useState(() => inRange(chosen ?? today));
  const grid = useRef<HTMLTableElement>(null);
  /** The focus follows the arrow keys into another month, but stays on the buttons above when they are used. */
  const focusDay = useRef(true);

  const focusCurrent = () =>
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });

  useEffect(() => {
    if (focusDay.current) focusCurrent();
    focusDay.current = false;
  }, [current]);

  const goTo = (day: string) => {
    if (inRange(day) === current) return focusCurrent();
    focusDay.current = true;
    setCurrent(inRange(day));
  };

  const month = current.slice(0, 7);
  const monday = addDays(`${month}-01`, -weekday(`${month}-01`));

  const onGridKey = (event: KeyboardEvent) => {
    const targets: Record<string, () => string> = {
      ArrowLeft: () => addDays(current, -1),
      ArrowRight: () => addDays(current, 1),
      ArrowUp: () => addDays(current, -7),
      ArrowDown: () => addDays(current, 7),
      Home: () => addDays(current, -weekday(current)),
      End: () => addDays(current, 6 - weekday(current)),
      PageUp: () => addMonths(current, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(current, event.shiftKey ? 12 : 1),
    };
    const target = targets[event.key];
    if (!target) return;
    event.preventDefault();
    goTo(target());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      // Only the calendar closes, not the dialog it is in.
      event.preventDefault();
      onClose();
    }
    // After a click beside the days the calendar itself has the focus.
    if (event.target === event.currentTarget) onGridKey(event);
    if (event.key !== "Tab") return;
    // The focus goes round in the calendar.
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])')];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    stops.at(event.shiftKey ? Math.max(at, 0) - 1 : (at + 1) % stops.length)?.focus();
  };

  const turn = (label: string, icon: "left" | "right", months: -1 | 1) => {
    const target = addMonths(current, months).slice(0, 7);
    const possible = target >= min.slice(0, 7) && target <= max.slice(0, 7);
    return (
      <button
        type="button"
        className="icon-button"
        aria-label={label}
        // Not `disabled`, which would take the focus away.
        aria-disabled={!possible}
        onClick={() => possible && setCurrent(inRange(addMonths(current, months)))}
      >
        <Icon name={icon} />
      </button>
    );
  };

  return (
    <div
      className="calendar"
      role="dialog"
      aria-modal="true"
      aria-label="Choose a day"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="calendar-head">
        {turn("Previous month", "left", -1)}
        <strong id={titleId} aria-live="polite">
          {monthName(month)} {month.slice(0, 4)}
        </strong>
        {turn("Next month", "right", 1)}
      </div>
      <table ref={grid} role="grid" aria-labelledby={titleId} onKeyDown={onGridKey}>
        <thead>
          <tr>
            {WEEKDAYS.map((name) => (
              <th key={name} scope="col" abbr={name}>
                {name.slice(0, 2)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WEEKS.map((week) => (
            <tr key={week}>
              {WEEKDAYS.map((name, index) => {
                const day = addDays(monday, week * 7 + index);
                if (day.slice(0, 7) !== month) return <td key={name} />;
                return (
                  <td key={name} aria-selected={day === chosen}>
                    <button
                      type="button"
                      className="day"
                      tabIndex={day === current ? 0 : -1}
                      aria-label={dayName(day)}
                      aria-current={day === today ? "date" : undefined}
                      disabled={day < min || day > max}
                      onClick={() => onChoose(day)}
                    >
                      {Number(day.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="calendar-today" onClick={() => onChoose(today)}>
        Today
      </button>
    </div>
  );
}

/** "2026-03-05" as "5 March 2026". */
function dayName(day: string): string {
  return `${Number(day.slice(8))} ${monthName(day.slice(0, 7))} ${day.slice(0, 4)}`;
}

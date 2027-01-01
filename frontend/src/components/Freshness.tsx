import { useEffect, useRef, useState } from "react";

import { berlinDate, formatDay } from "../dates";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";

interface FreshnessProps {
  refreshing: boolean;
  /** Why the last fresh read failed. The screen tells it in full. */
  error: string | null;
  /** When what is shown was read from the storage. */
  readAt: number | null;
  onRefresh: () => void;
}

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/** How old the screen is, quietly, with a way to bring it up to date. */
export function Freshness({ refreshing, error, readAt, onRefresh }: FreshnessProps) {
  const asked = useRef(false);
  const [result, setResult] = useState("");

  // Only what the person asked for is read out, not every update behind the scenes.
  useEffect(() => {
    if (refreshing) setResult("");
    else if (asked.current) {
      asked.current = false;
      setResult(error ? "Could not refresh." : "Up to date.");
    }
  }, [refreshing]);

  return (
    <div className="freshness">
      <span>{refreshing ? "Updating" : error && "May be out of date"}</span>
      <span className="visually-hidden" aria-live="polite">
        {result}
      </span>
      <Tooltip text={readAt === null ? "Refresh" : `Refresh, read ${when(readAt)}`}>
        <button
          className="icon-button"
          aria-label="Refresh"
          // Not `disabled`, which would take the focus away.
          aria-disabled={refreshing}
          onClick={() => {
            if (refreshing) return;
            asked.current = true;
            onRefresh();
          }}
        >
          <Icon name="refresh" />
        </button>
      </Tooltip>
    </div>
  );
}

function when(readAt: number): string {
  const date = new Date(readAt);
  const day = berlinDate(date);
  const time = `at ${TIME.format(date)}`;
  return day === berlinDate(new Date()) ? time : `on ${formatDay(day)} ${time}`;
}

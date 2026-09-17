import { berlinDate, formatDay } from "../dates";
import { Icon } from "./Icon";

interface FreshnessProps {
  refreshing: boolean;
  /** Why the last fresh read failed. The screen tells it in full. */
  error: string | null;
  /** When what is shown was read from Notion. */
  readAt: number | null;
  onRefresh: () => void;
}

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/** How old the screen is, quietly, with a way to bring it up to date. */
export function Freshness({ refreshing, error, readAt, onRefresh }: FreshnessProps) {
  return (
    <div className="freshness">
      <span>{refreshing ? "Updating" : error ? "May be out of date" : readAt !== null && `Read ${when(readAt)}`}</span>
      <button
        className="icon-button"
        aria-label="Refresh"
        title="Refresh"
        // Not `disabled`, which would take the focus away.
        aria-disabled={refreshing}
        onClick={() => !refreshing && onRefresh()}
      >
        <Icon name="refresh" />
      </button>
    </div>
  );
}

function when(readAt: number): string {
  const date = new Date(readAt);
  const day = berlinDate(date);
  const time = `at ${TIME.format(date)}`;
  return day === berlinDate(new Date()) ? time : `on ${formatDay(day)} ${time}`;
}

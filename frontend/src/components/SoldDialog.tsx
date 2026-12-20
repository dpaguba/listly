import { useEffect, useRef, useState, type FormEvent } from "react";

import { hasAdToDelete } from "../ads";
import { messageOf, readUser } from "../api";
import { berlinDate, FIRST_DAY, parseDay, saleDay, writeDay } from "../dates";
import { formatAmount, formatEuros, parsePrice } from "../money";
import { SALE_PLATFORM_LABELS, type Product, type SaleInput, type SalePlatform } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { DateField } from "./DateField";
import { Dropdown } from "./Dropdown";
import { Checkbox, TextField } from "./Field";
import { Modal } from "./Modal";

const PLATFORM_OPTIONS = (Object.keys(SALE_PLATFORM_LABELS) as SalePlatform[]).map((value) => ({
  value,
  label: SALE_PLATFORM_LABELS[value],
}));

interface SoldDialogProps {
  product: Product;
  /** Rejects with the reason when the sale was not saved. */
  onSave: (sale: SaleInput, deleteAd: boolean) => Promise<void>;
  onCancel: () => void;
  /** Whether something was entered that is not saved. */
  onDirty: (dirty: boolean) => void;
}

/** Records a sale, or corrects the one of a sold product. */
export function SoldDialog({ product, onSave, onCancel, onDirty }: SoldDialogProps) {
  // As it was when the dialog opened: a change elsewhere must not replace what is being typed.
  const [{ editing, recorded, recordedDay, asked, today }] = useState(() => ({
    editing: product.status === "sold",
    recorded: product.status === "sold" ? product.sale : null,
    recordedDay: product.status === "sold" ? saleDay(product.sale?.sold_at) : null,
    asked: product.price_cents,
    today: berlinDate(new Date()),
  }));
  const [price, setPrice] = useState(() =>
    recorded && recorded.price_cents !== null ? formatAmount(recorded.price_cents) : "",
  );
  /** As it is typed. */
  const [date, setDate] = useState(() => {
    const day = editing ? recordedDay : today;
    return day ? writeDay(day) : "";
  });
  const [dateError, setDateError] = useState<string | null>(null);
  const [platform, setPlatform] = useState<SalePlatform | "">(() => {
    if (editing) return recorded?.platform ?? "";
    const published = product.listings.filter(({ status }) => status === "published");
    return published.length === 1 ? published[0]!.platform : "";
  });
  const [seller, setSeller] = useState(recorded?.sold_by ?? "");
  const sellerTyped = useRef(false);
  const dirty = useRef(false);
  /** A mouse button went down and has not become a click yet. */
  const pressing = useRef(false);
  const dateLeft = useRef(false);
  const [deleteAd, setDeleteAd] = useState(true);
  const canDeleteAd = !editing && hasAdToDelete(product);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The question whether to drop what was entered. */
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (editing) return;
    // Without the answer the person types the name.
    readUser().then(
      ({ user }) => {
        if (!sellerTyped.current) setSeller(user);
      },
      () => {},
    );
  }, [editing]);

  const enter = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      dirty.current = true;
      onDirty(true);
    };
  };

  /** Why the typed date cannot be the day of a sale. An empty field is judged when saving. */
  const checkDate = (): string | null => {
    if (!date.trim()) return null;
    const day = parseDay(date);
    if (!day) return "There is no such day. Write it as DD.MM.YYYY, for example 05.03.2026.";
    if (day < FIRST_DAY) return "The date of the sale cannot be before 2000. Check the year.";
    if (day > today) return "The date of the sale cannot be in the future.";
    return null;
  };

  /** The message moves everything below it. During a press it waits for the click, which would otherwise
   * miss the button that was pressed. */
  const leaveDate = () => {
    if (pressing.current) dateLeft.current = true;
    else setDateError(checkDate());
  };

  const endPress = () => {
    pressing.current = false;
    if (dateLeft.current) setDateError(checkDate());
    dateLeft.current = false;
  };

  /** A string is why it cannot be saved. */
  const read = (): SaleInput | string => {
    const price_cents = parsePrice(price);
    if (!price.trim()) return "Enter the price you really got. 0 means given away.";
    if (price_cents === null) return "Write the price as 12 or 12,50, without a thousands separator.";
    // Only what was never recorded may stay empty.
    if (!date.trim() && (!editing || recordedDay)) return "Enter the date of the sale.";
    if (!platform && (!editing || recorded?.platform)) return "Choose where it was sold.";
    const sold_by = seller.trim();
    if (!sold_by && (!editing || recorded?.sold_by)) return "Enter who sold it.";
    const sale = { price_cents, date: parseDay(date), platform: platform || null, sold_by: sold_by || null };
    if (!editing) return { edit: false, ...sale };
    // What was not touched is left out, because somebody may have corrected it meanwhile.
    return {
      edit: true,
      ...(price_cents !== recorded?.price_cents && { price_cents }),
      ...(sale.date !== recordedDay && { date: sale.date }),
      ...(sale.platform !== (recorded?.platform ?? null) && { platform: sale.platform }),
      ...(sale.sold_by !== (recorded?.sold_by ?? null) && { sold_by: sale.sold_by }),
    };
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const wrongDate = checkDate();
    setDateError(wrongDate);
    if (wrongDate) return setError(null);
    const sale = read();
    if (typeof sale === "string") {
      setError(sale);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave(sale, canDeleteAd && deleteAd);
    } catch (failure) {
      setError(messageOf(failure));
      setSaving(false);
    }
  };

  const title = editing ? "Edit sale" : "Sold";

  const close = () => {
    if (saving) return;
    if (dirty.current) setLeaving(true);
    else onCancel();
  };

  return (
    <>
      <Modal label={title} className="sale-dialog" onClose={close}>
        <form
          noValidate
          onSubmit={submit}
          onPointerDownCapture={() => (pressing.current = true)}
          onClickCapture={endPress}
          onKeyDownCapture={endPress}
        >
          <h2>{title}</h2>
          <div className="sale-fields">
            <TextField
              label="Price you got (€)"
              hint={asked === null ? undefined : `(asked ${formatEuros(asked)})`}
              inputMode="decimal"
              value={price}
              onChange={enter(setPrice)}
            />
            <DateField
              label="Date"
              value={date}
              onChange={enter((text: string) => {
                setDate(text);
                setDateError(null);
              })}
              onCommit={leaveDate}
              error={dateError}
              min={FIRST_DAY}
              max={today}
              today={today}
            />
            <Dropdown
              label="Platform"
              value={platform}
              options={PLATFORM_OPTIONS}
              emptyLabel={editing && !recorded?.platform ? "Not recorded" : "Choose"}
              onChange={enter((value: SalePlatform | null) => setPlatform(value ?? ""))}
            />
            <TextField
              label="Sold by"
              value={seller}
              onChange={enter((value: string) => {
                sellerTyped.current = true;
                setSeller(value);
              })}
            />
          </div>
          {canDeleteAd && (
            <Checkbox checked={deleteAd} onChange={setDeleteAd}>
              Delete the ad on Kleinanzeigen
            </Checkbox>
          )}
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <div className="actions">
            <button type="button" onClick={onCancel} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </Modal>
      {leaving && (
        <ConfirmDialog
          title="Close without saving?"
          message="The sale is not saved."
          confirmLabel="Close it"
          cancelLabel="Keep editing"
          onConfirm={onCancel}
          onCancel={() => setLeaving(false)}
        />
      )}
    </>
  );
}

import { useEffect, useRef, useState, type FormEvent } from "react";

import { messageOf, readUser } from "../api";
import { berlinDate, FIRST_DAY, saleDay } from "../dates";
import { formatAmount, formatEuros, parsePrice } from "../money";
import { SALE_PLATFORM_LABELS, type Product, type SaleInput, type SalePlatform } from "../types";
import { Dropdown } from "./Dropdown";
import { TextField } from "./Field";
import { Modal } from "./Modal";

const PLATFORM_OPTIONS = (Object.keys(SALE_PLATFORM_LABELS) as SalePlatform[]).map((value) => ({
  value,
  label: SALE_PLATFORM_LABELS[value],
}));

interface SoldDialogProps {
  product: Product;
  /** Rejects with the reason when the sale was not saved. */
  onSave: (sale: SaleInput) => Promise<void>;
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
  const [date, setDate] = useState(() => (editing ? (recordedDay ?? "") : today));
  const [platform, setPlatform] = useState<SalePlatform | "">(() => {
    if (editing) return recorded?.platform ?? "";
    const published = product.listings.filter(({ status }) => status === "published");
    return published.length === 1 ? published[0]!.platform : "";
  });
  const [seller, setSeller] = useState(recorded?.sold_by ?? "");
  const sellerTyped = useRef(false);
  const dirty = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  /** A string is why it cannot be saved. */
  const read = (): SaleInput | string => {
    const price_cents = parsePrice(price);
    if (!price.trim()) return "Enter the price you really got. 0 means given away.";
    if (price_cents === null) return "Write the price as 12 or 12,50, without a thousands separator.";
    // Only what was never recorded may stay empty.
    if (!date && (!editing || recordedDay)) return "Enter the date of the sale.";
    if (date && date < FIRST_DAY) return "The date of the sale cannot be before 2000. Check the year.";
    if (date > today) return "The date of the sale cannot be in the future.";
    if (!platform && (!editing || recorded?.platform)) return "Choose where it was sold.";
    const sold_by = seller.trim();
    if (!sold_by && (!editing || recorded?.sold_by)) return "Enter who sold it.";
    const sale = { price_cents, date: date || null, platform: platform || null, sold_by: sold_by || null };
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
    const sale = read();
    if (typeof sale === "string") {
      setError(sale);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave(sale);
    } catch (failure) {
      setError(messageOf(failure));
      setSaving(false);
    }
  };

  const title = editing ? "Edit sale" : "Sold";

  const close = () => {
    if (saving || (dirty.current && !window.confirm("The sale is not saved. Close it anyway?"))) return;
    onCancel();
  };

  return (
    <Modal label={title} className="sale-dialog" onClose={close}>
      <form noValidate onSubmit={submit}>
        <h2>{title}</h2>
        <div className="sale-fields">
          <TextField
            label="Price you got (€)"
            hint={asked === null ? undefined : `(asked ${formatEuros(asked)})`}
            value={price}
            onChange={enter(setPrice)}
          />
          <TextField label="Date" type="date" min={FIRST_DAY} max={today} value={date} onChange={enter(setDate)} />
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
  );
}

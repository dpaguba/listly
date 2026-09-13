// What a person says about a sale, turned into what is written. A part that was never
// recorded, as on migrated products, may stay empty. Nothing recorded can be emptied.
import { z } from "zod";
import { SalePlatformSchema, type Product, type SaleUpdate } from "./model.js";
import { berlinDate, FIRST_DAY, saleDay } from "./sales.js";

const NewSaleSchema = z
  .object({
    edit: z.literal(false),
    price_cents: z.number().int().nonnegative().safe(),
    /** The day of the sale in Berlin. */
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine(isRealDate, "There is no such day")
      .nullable(),
    platform: SalePlatformSchema.nullable(),
    sold_by: z.string().trim().min(1).nullable(),
  })
  .strict();

/** Corrects a recorded sale. A part that is left out was not touched and stays as it is in Notion. */
const CorrectionSchema = NewSaleSchema.partial().extend({ edit: z.literal(true) });

export const SaleInputSchema = z.discriminatedUnion("edit", [NewSaleSchema, CorrectionSchema]);

export type SaleInput = z.infer<typeof SaleInputSchema>;

/** Noon UTC is the same calendar day in Berlin all year. */
const atNoon = (date: string) => `${date}T12:00:00.000Z`;

function isRealDate(date: string): boolean {
  const day = new Date(atNoon(date));
  return !Number.isNaN(day.getTime()) && day.toISOString() === atNoon(date);
}

const DAY = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

/** Why a new sale would replace one that is already there, which somebody else may have just recorded. */
export function alreadyRecorded(product: Product, input: SaleInput): string | null {
  if (input.edit || product.status !== "sold") return null;
  const { price_cents = null, sold_at = null, sold_by = null } = product.sale ?? {};
  const day = saleDay(sold_at);
  const when = day ? `on ${DAY.format(new Date(day))}` : "on a date not recorded";
  const price =
    price_cents === null ? "a price not recorded" : `${(price_cents / 100).toFixed(2).replace(".", ",")} €`;
  return `${sold_by ?? "Somebody"} has already recorded this product as sold ${when} for ${price}. To change that, press Cancel and use Edit sale.`;
}

/** A string is why the sale cannot be recorded like this. `product` has to be just read, as the parts
 * that are left out of a correction are checked there. */
export function saleUpdate(product: Product, input: SaleInput, now = new Date()): SaleUpdate | string {
  const isSold = product.status === "sold";
  const recorded = isSold ? product.sale : null;
  const day = saleDay(recorded?.sold_at);
  const {
    price_cents = recorded?.price_cents ?? null,
    date = day,
    platform = recorded?.platform ?? null,
    sold_by = recorded?.sold_by ?? null,
  } = input;
  const isPart = [input.price_cents, input.date, input.platform, input.sold_by].includes(undefined);
  if (!isSold && isPart) return "This product is no longer recorded as sold. Press Cancel and look at it again.";

  if (price_cents === null) return "Enter the price you really got. 0 means given away.";
  if (date === null) {
    if (!isSold || day) return "Enter the date of the sale.";
  } else if (date !== day) {
    if (date < FIRST_DAY) return "The date of the sale cannot be before 2000. Check the year.";
    if (date > berlinDate(now)) return "The date of the sale cannot be in the future.";
  }
  if (!platform && (!isSold || recorded?.platform)) return "Choose where it was sold.";
  if (!sold_by && (!isSold || recorded?.sold_by)) return "Enter who sold it.";

  const update: SaleUpdate = {};
  if (input.price_cents !== undefined) update.price_cents = input.price_cents;
  // Sent only when the day changes, so that the recorded time of day survives a correction.
  if (date && date !== day) update.sold_at = atNoon(date);
  if (input.platform) update.platform = input.platform;
  if (input.sold_by) update.sold_by = input.sold_by;
  return update;
}

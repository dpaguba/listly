// What a person says about a sale, turned into what is written. A part that was never
// recorded, as on migrated products, may stay empty. Nothing recorded can be emptied.
import { z } from "zod";
import { SalePlatformSchema, type Product, type SaleUpdate } from "./model.js";
import { berlinDate } from "./sales.js";

export const SaleInputSchema = z
  .object({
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

export type SaleInput = z.infer<typeof SaleInputSchema>;

/** Noon UTC is the same calendar day in Berlin all year. */
const atNoon = (date: string) => `${date}T12:00:00.000Z`;

function isRealDate(date: string): boolean {
  const day = new Date(atNoon(date));
  return !Number.isNaN(day.getTime()) && day.toISOString() === atNoon(date);
}

/** A string is why the sale cannot be recorded like this. */
export function saleUpdate(product: Product, input: SaleInput, now = new Date()): SaleUpdate | string {
  const recorded = product.status === "sold" ? product.sale : null;
  const update: SaleUpdate = { price_cents: input.price_cents };

  const day = recorded?.sold_at ? berlinDate(recorded.sold_at) : null;
  if (input.date === null) {
    if (product.status !== "sold" || day) return "Enter the date of the sale.";
  } else if (input.date !== day) {
    // Sent only when the day changes, so that the recorded time of day survives a correction.
    if (input.date > berlinDate(now)) return "The date of the sale cannot be in the future.";
    update.sold_at = atNoon(input.date);
  }

  if (input.platform) update.platform = input.platform;
  else if (product.status !== "sold" || recorded?.platform) return "Choose where it was sold.";

  if (input.sold_by) update.sold_by = input.sold_by;
  else if (product.status !== "sold" || recorded?.sold_by) return "Enter who sold it.";

  return update;
}

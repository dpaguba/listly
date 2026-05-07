import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const optionalText = z
  .string()
  .nullable()
  .transform((text) => text?.trim() || null);

export const SettingsSchema = z
  .object({
    seller_postal_code: optionalText,
    seller_city: optionalText,
    default_currency: z.string().transform((text) => text.trim() || "EUR"),
    /** Fill in the form on the platform, but leave the last click to the person. */
    stop_before_submit: z.boolean(),
    /** Offer "Direkt kaufen" on Kleinanzeigen. */
    direct_buy: z.boolean(),
  })
  .strict();

export type Settings = z.infer<typeof SettingsSchema>;

const DEFAULTS: Settings = {
  seller_postal_code: null,
  seller_city: null,
  default_currency: "EUR",
  stop_before_submit: false,
  direct_buy: false,
};

export interface SettingsStore {
  /** The warning says why these are the defaults and not what the person once saved. */
  read(): Promise<{ settings: Settings; warning: string | null }>;
  write(settings: Settings): Promise<Settings>;
}

/** Settings of this computer. The file is written only by `write`, so a damaged one can still be repaired. */
export function createSettings(file: string): SettingsStore {
  return {
    async read() {
      try {
        const saved: unknown = JSON.parse(await readFile(file, "utf8"));
        const known = SettingsSchema.partial().strip().parse(saved);
        return { settings: { ...DEFAULTS, ...known }, warning: null };
      } catch (error) {
        const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
        const warning = missing
          ? "No settings are saved on this computer yet. These are the defaults."
          : `The settings file is damaged, so these are the defaults. Saving replaces it: ${file}`;
        return { settings: DEFAULTS, warning };
      }
    },

    async write(settings) {
      const checked = SettingsSchema.parse(settings);
      await mkdir(path.dirname(file), { recursive: true });
      const partial = `${file}.${randomUUID()}.part`;
      await writeFile(partial, `${JSON.stringify(checked, null, 2)}\n`);
      await rename(partial, file);
      return checked;
    },
  };
}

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
    /** Fill in the form on the platform, but leave the last click to the person. */
    stop_before_submit: z.boolean(),
    /** Offer "Direkt kaufen" on Kleinanzeigen. */
    direct_buy: z.boolean(),
    /** The prompt asks for the sentence that it is a private sale without warranty and returns. */
    private_seller: z.boolean(),
  })
  .strict();

export type Settings = z.infer<typeof SettingsSchema>;

const DEFAULTS: Settings = {
  seller_postal_code: null,
  seller_city: null,
  stop_before_submit: false,
  direct_buy: false,
  private_seller: true,
};

export interface SettingsAnswer {
  settings: Settings;
  /** For the person: why these are the defaults and not what was once saved. */
  warning: string | null;
  /** The file could not be read, so a "stop before submitting" saved in it is not known. */
  damaged: boolean;
}

export interface SettingsStore {
  read(): Promise<SettingsAnswer>;
  write(settings: Settings): Promise<Settings>;
}

/** Settings of this computer. The file is written only by `write`, so a damaged one can still be repaired.
 * With `stopAtFirst` Listly stops before submitting until something was saved. */
export function createSettings(file: string, { stopAtFirst = false } = {}): SettingsStore {
  return {
    async read() {
      try {
        const saved: unknown = JSON.parse(await readFile(file, "utf8"));
        const known = SettingsSchema.partial().strip().parse(saved);
        return { settings: { ...DEFAULTS, ...known }, warning: null, damaged: false };
      } catch (error) {
        // Nothing was saved on this computer yet.
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return { settings: { ...DEFAULTS, stop_before_submit: stopAtFirst }, warning: null, damaged: false };
        }
        const warning = `The settings file is damaged, so these are the defaults. Saving replaces it: ${file}`;
        return { settings: DEFAULTS, warning, damaged: true };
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

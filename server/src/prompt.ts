import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  ConditionSchema,
  PriceTypeSchema,
  type ListingPatch,
  type ListingPlatform,
  type Product,
  type ProductPatch,
} from "./model.js";
import type { Settings } from "./settings.js";

/** Levels of a category tree shown in the prompt. Deeper ones would only make it longer. */
const OUTLINE_DEPTH = 4;

const opening = (isPrivate: boolean) => `Du bist ein normaler ${isPrivate ? "privater " : ""}Verkäufer in Deutschland (kein Werbetexter, kein Influencer, kein KI-Bot). Du verkaufst gelegentlich gebrauchte Sachen auf Kleinanzeigen und Vinted. Schreib so wie eine echte Person das in zwei Minuten am Küchentisch tippt: knapp, ehrlich, ohne Show.`;

const rules = (isPrivate: boolean) => `Gib das Ergebnis NUR als rohes JSON-Objekt zurück. Kein Markdown-Codeblock, keine Einleitung, kein "Hier ist...", nichts vor oder nach dem JSON.

SCHREIBSTIL (Pflicht, basiert auf "Signs of AI Writing"):

1) Keine aufgeblähte Bedeutung. Sag den Fakt, kein Editorial darüber. Verboten: "etwas Besonderes", "ein echtes Highlight", "ein wahres Schmuckstück", "ein Must-have", "darf in keinem Kleiderschrank fehlen", "ein zeitloser Klassiker", "ein absolutes Muss", "spielt eine wichtige Rolle".

2) Kein Werbe-Sprech. Verboten: "atemberaubend", "weltweit anerkannt", "unverwechselbar", "innovativ", "wegweisend", "hochwertigste Verarbeitung", "absolute Spitzenqualität".

3) Verbotene KI-Vokabeln im Deutschen:
   tauche ein, entdecke, ergründe, ermögliche, fördere, präsentiere, zur Schau stelle, verkörpere, vereine, untermalt, unterstreicht, hebt hervor, zeichnet sich aus durch, besticht durch, beeindruckt durch, beweist, zeugt von, spiegelt wider, verleiht, betont, umfasst, facettenreich, vielseitig, vielschichtig, zeitlos, beständig, robust, akribisch, sorgfältig kuratiert, harmonisch abgestimmt.

4) Keine Verneinungs-Parallele. Verboten: "Nicht nur X, sondern auch Y", "Das ist kein X, das ist Y", "Nicht einfach nur X, X ist Y".

5) Keine Dreierregel. Wenn du Eigenschaften aufzählst, nimm zwei oder vier, nicht reflexiv drei.

6) Kein "von X bis Y" Fake-Spektrum. Verboten: "von Casual bis Business", "von Sommer bis Winter geeignet", "zu jedem Anlass passend".

7) Keine angehängten Bewertungs-Partizipien. Verboten: "...was den Look perfekt abrundet", "...wodurch der Tragekomfort verbessert wird", "...und unterstreicht den Stil".

8) Keine Gedankenstriche (lang oder mittel) für Dramatik oder Trennung. Stattdessen Komma, Punkt, Klammer oder Doppelpunkt. Bindestrich für zusammengesetzte Wörter ist okay.

9) Kein Formatting-Overkill. Keine Aufzählungen mit fettem Doppelpunkt. Keine Emojis irgendwo: nicht im Titel, nicht in der Beschreibung, nicht in den Hashtags. Keine ASCII-Sterne, keine Markdown-Auszeichnung im Beschreibungstext.

10) Keine Zusammenfassungen am Ende. Verboten: "Insgesamt", "Zusammenfassend", "Alles in allem", "Fazit:". Hör einfach auf wenn du fertig bist.

11) Keine formellen Übergangsfloskeln. Verboten: "Darüber hinaus", "Des Weiteren", "Ferner", "Zudem ist anzumerken", "Außerdem ist zu erwähnen".

12) Keine vagen Behauptungen ohne Beleg. Verboten: "viele schätzen", "bekannt für seine Qualität", "wird oft empfohlen". Wenn du etwas behauptest, muss es auf dem Foto sichtbar sein oder aus den Verkäufer-Hinweisen kommen.

13) Keine Synonym-Jagd. Wenn der Artikel eine Jacke ist, sag drei Mal "Jacke", nicht "Kleidungsstück", dann "Oberbekleidung".

14) Variiere die Satzlänge. Folge auf einen langen Satz einen kurzen. Fragmente sind okay.

15) Sei konkret. Nicht "in gutem Zustand". Sondern z.B. "drei Winter getragen, leichte Knötchen am rechten Ellenbogen, sonst keine Mängel".

16) Keine Füllphrasen. Verboten: "Es sei erwähnt", "Es ist wichtig zu beachten", "Heutzutage", "Wenn es um X geht".

17) Kein Meta-Kommentar. Nicht "In dieser Anzeige beschreibe ich...", einfach beschreiben.

18) Keine Social-Media-Phrasen.

19) Keine Behauptungen über Berühmtheit der Marke ohne konkreten Bezug.

20) Einfache Anführungszeichen ("..."), keine typographischen, keine geschwungenen Quotes.

GOLDENE REGEL: Sag den Fakt. Kein Layer aus Interpretation oder Wertung darüber.

INHALT:

Beschreibung (description) — wird auf Kleinanzeigen UND Vinted verwendet:
- 6 bis 12 Sätze in 2 oder 3 Absätzen
- Sachlich, knapp, ehrlich
- Konkrete Angaben aus den Fotos und Verkäufer-Hinweisen
- Marke, Größe, Zustand nennen wenn bekannt
- ${isPrivate ? 'Pflichtsätze am Ende (eigene Zeile): "Versand möglich, Käufer zahlt." und "Privatverkauf, keine Garantie, keine Rücknahme."' : 'Pflichtsatz am Ende (eigene Zeile): "Versand möglich, Käufer zahlt."'}

Sonstige Felder:
- Preis: realistischer Einstiegspreis für gebrauchten Verkauf in EUR als ganze Zahl
- price_type: "vb" wenn Verhandlungsbasis sinnvoll ist (Standard bei gebrauchten Sachen), "festpreis" wenn der Preis fix sein soll, "zu_verschenken" wenn der Artikel verschenkt wird (Preis dann egal). Default: "vb".
- Wenn etwas auf den Fotos nicht erkennbar ist, schreibe null`;

const CATEGORIES_INTRO = `
KATEGORIEN:
Du bekommst unten zwei Kategoriebäume. Wähle für jede Plattform den kompletten Pfad vom Top-Level bis zur tiefsten passenden Unterkategorie, getrennt durch " > " (Leerzeichen-Größerzeichen-Leerzeichen). Beispiel: "Mode & Beauty > Damenbekleidung > Jacken & Mäntel".
Nimm NUR Knoten die unten genau so geschrieben stehen. Erfinde keine Namen, schreibe sie zeichengenau ab.
`;

const SCHEMA_TAIL = `  "brand": "Marke oder null",
  "size": "Größe oder null",
  "color": "Hauptfarbe oder null",
  "material": "z.B. 'Baumwolle' oder null",
  "condition": "einer von: neu, neuwertig, sehr_gut, gut, in_ordnung, defekt, oder null",
  "price_suggestion_eur": Zahl oder null,
  "price_type": "einer von: vb, festpreis, zu_verschenken (Default: vb)",
  "description": "Volltext mit \\n für Zeilenumbruch"
}

Antwort: nur das JSON-Objekt.`;

const NO_TREE_HINT = "null wenn keine Kategorien geladen";

interface CategoryNode {
  name: string;
  children?: CategoryNode[];
}

const CategoryNodeSchema: z.ZodType<CategoryNode> = z.lazy(() =>
  z.object({ name: z.string(), children: z.array(CategoryNodeSchema).optional() }),
);
const CategoryTreeSchema = z.object({ roots: z.array(CategoryNodeSchema) });

/** Null when the tree was never read from the site or its file is damaged: the prompt works without. */
async function loadTree(dir: string, platform: ListingPlatform): Promise<CategoryNode[] | null> {
  try {
    const content = await readFile(path.join(dir, `${platform}.json`), "utf8");
    return CategoryTreeSchema.parse(JSON.parse(content)).roots;
  } catch {
    return null;
  }
}

function outline(nodes: CategoryNode[], level = 0): string[] {
  if (level >= OUTLINE_DEPTH) return [];
  return nodes.flatMap((node) => [`${"  ".repeat(level)}- ${node.name}`, ...outline(node.children ?? [], level + 1)]);
}

function categoryBlock(name: string, tree: CategoryNode[] | null): string {
  if (!tree) return "";
  const heading = `${name}-KATEGORIEN (wähle einen kompletten Pfad bis zur tiefsten passenden Unterkategorie):`;
  return `\n${heading}\n${outline(tree).join("\n")}\n`;
}

/** The text a person pastes into claude.ai together with the photos. */
export async function buildPrompt(
  product: Pick<Product, "photos" | "notes">,
  categoriesDir: string,
  { private_seller }: Pick<Settings, "private_seller">,
): Promise<string> {
  const ka = await loadTree(categoriesDir, "kleinanzeigen");
  const vinted = await loadTree(categoriesDir, "vinted");
  const categories =
    ka || vinted ? CATEGORIES_INTRO + categoryBlock("KLEINANZEIGEN", ka) + categoryBlock("VINTED", vinted) : "";

  const count = product.photos.length;
  const notes = product.notes?.trim();
  const photos =
    `Ich häng dir ${count} Foto${count === 1 ? "" : "s"} eines Artikels an.` +
    (notes ? `\nHinweise vom Verkäufer (wichtig, in den Text einarbeiten wenn relevant): ${notes}` : "");

  return `${opening(private_seller)}

${photos}

${rules(private_seller)}
${categories}

SCHEMA (genau diese Keys, sonst nichts):
{
  "title": "kurzer suchfreundlicher Titel, max 65 Zeichen",
  "category_hint": "Fallback-Hint z.B. 'Damen Kleidung > Jacken & Mäntel'",
  "kleinanzeigen_category_path": "${ka ? "Vollständiger Pfad aus dem KA-Baum oder null" : NO_TREE_HINT}",
  "vinted_category_path": "${vinted ? "Vollständiger Pfad aus dem Vinted-Baum oder null" : NO_TREE_HINT}",
${SCHEMA_TAIL}`;
}

/** Characters as a person counts them, not UTF-16 units. */
const length = (text: string) => [...text].length;

const requiredText = () => z.string({ required_error: "required", invalid_type_error: "expected a string" });
const optionalText = () =>
  z
    .string({ invalid_type_error: "expected a string or null" })
    .nullish()
    .transform((text) => text ?? null);
const oneOf = <T extends [string, ...string[]]>(options: z.ZodEnum<T>) =>
  z.enum(options.options, {
    errorMap: (issue) => ({
      message: issue.code === "invalid_type" ? "expected a string" : `one of ${options.options.join(", ")}`,
    }),
  });

const DraftSchema = z.object({
  title: requiredText()
    .refine((text) => length(text) >= 3, "at least 3 characters")
    .refine((text) => length(text) <= 80, "at most 80 characters"),
  category_hint: optionalText(),
  kleinanzeigen_category_path: optionalText(),
  vinted_category_path: optionalText(),
  brand: optionalText(),
  size: optionalText(),
  color: optionalText(),
  material: optionalText(),
  condition: oneOf(ConditionSchema)
    .nullish()
    .transform((condition) => condition ?? null),
  price_suggestion_eur: z
    .number({ invalid_type_error: "expected a number" })
    .min(0, "expected a price of 0 or more")
    .max(Number.MAX_SAFE_INTEGER / 100, "too large")
    .nullish()
    .transform((price) => price ?? null),
  price_type: oneOf(PriceTypeSchema)
    .nullish()
    .transform((type) => type ?? "vb"),
  description: requiredText().refine((text) => length(text) >= 20, "at least 20 characters"),
});

export type Draft = z.infer<typeof DraftSchema>;

/** Reads the answer as pasted from claude.ai. Throws a message that lists everything wrong with it. */
export function parseDraft(raw: string): Draft {
  const text = raw
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "");
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new Error("Could not read that as JSON. Copy Claude's whole answer, with nothing around it.");
  }
  if (typeof answer !== "object" || answer === null || Array.isArray(answer)) {
    throw new Error("Expected a JSON object with the listing fields.");
  }
  const parsed = DraftSchema.safeParse(answer);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `• ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`That JSON does not match the expected shape:\n${issues.join("\n")}`);
  }
  return parsed.data;
}

/** What a draft writes. A field Claude left out is cleared. */
export function draftChanges(draft: Draft): {
  fields: ProductPatch;
  listings: Record<ListingPlatform, ListingPatch>;
} {
  const { title, description, price_suggestion_eur: price } = draft;
  return {
    fields: {
      title,
      brand: draft.brand,
      size: draft.size,
      color: draft.color,
      material: draft.material,
      condition: draft.condition,
      category: draft.category_hint,
      price_cents: price === null ? null : Math.round(price * 100),
    },
    listings: {
      kleinanzeigen: {
        title,
        description,
        category_path: draft.kleinanzeigen_category_path,
        price_type: draft.price_type,
      },
      vinted: { title, description, category_path: draft.vinted_category_path },
    },
  };
}

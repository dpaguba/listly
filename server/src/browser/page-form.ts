import type { Page, Request } from "playwright";
import type { Filled, ListingDraft, ListingForm, Outcome, Report } from "./form.js";
import { type Submission, visibleErrors, waitForOutcome } from "./outcome.js";
import type { PlatformForm } from "./platform.js";

/** These say that the site did not take the form. After the others, such as 408, 409 and 429, it may
 * still have it. */
const REFUSALS = [400, 401, 403, 404, 405, 413, 415, 422];

/** One tab with a listing form. It also watches whether the form leaves the page, because a person
 * can press the button in the window at any time. */
export class PageForm implements ListingForm {
  private opened = false;
  private confirmed: { url: string | null } | null = null;
  /** Everything that may have carried the form away, with what became of it. */
  private readonly sendings = new Map<Request, "sending" | "refused" | "unsure">();

  constructor(
    private readonly page: Page,
    private readonly platform: PlatformForm,
    private readonly evidence: (page: Page) => Promise<void> = async () => {},
  ) {
    page.on("request", (request) => {
      if (!this.opened) return;
      const leaves = request.isNavigationRequest() && request.frame() === page.mainFrame();
      if (leaves || platform.isSubmission(request)) this.sendings.set(request, "sending");
    });
    page.on("response", (response) => {
      const request = response.request();
      if (this.sendings.has(request)) {
        this.sendings.set(request, REFUSALS.includes(response.status()) ? "refused" : "unsure");
      }
    });
    page.on("requestfailed", (request) => {
      if (this.sendings.has(request)) this.sendings.set(request, "unsure");
    });
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame() || !URL.canParse(frame.url())) return;
      this.confirmed ??= platform.confirmedBy(new URL(frame.url()), this.submitted());
    });
  }

  fill(draft: ListingDraft, report: Report): Promise<Filled> {
    return this.platform.fill(this.page, draft, report, () => void (this.opened = true));
  }

  async ready(): Promise<void> {
    const errors = await visibleErrors(this.page, this.platform);
    if (errors.length > 0) throw new Error(`The form shows an error: ${errors.join(" ")}`);
    await this.platform.submitButton(this.page).click({ trial: true });
  }

  /** The only place in Listly that clicks the button. */
  async submit(): Promise<void> {
    await this.platform.submitButton(this.page).click();
  }

  async outcome({ byPerson }: { byPerson: boolean }): Promise<Outcome> {
    const outcome = await waitForOutcome(this.page, this.platform, {
      byPerson,
      submission: () => this.submission(),
      submitted: () => this.submitted(),
    });
    if (outcome.kind === "unknown" && this.confirmed) return { kind: "published", url: this.confirmed.url };
    return outcome;
  }

  sent(): Outcome | null {
    if (this.confirmed) return { kind: "published", url: this.confirmed.url };
    return this.submission() === "none" ? null : { kind: "unknown" };
  }

  /** One unclear answer is enough for doubt, whatever a later try brought. */
  private submission(): Submission {
    const states = [...this.sendings.values()];
    return states.find((state) => state === "sending") ?? states.find((state) => state === "unsure") ?? "none";
  }

  /** Whether the form itself was sent, and not only the page left. */
  private submitted(): boolean {
    return [...this.sendings].some(([request, state]) => state !== "refused" && this.platform.isSubmission(request));
  }

  async keepEvidence(): Promise<void> {
    if (!this.page.isClosed()) await this.evidence(this.page);
  }

  async close(): Promise<void> {
    await this.page.close();
  }
}

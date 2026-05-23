import type { Page, Request } from "playwright";
import type { Filled, ListingDraft, ListingForm, Outcome, Report } from "./form.js";
import { visibleErrors, waitForOutcome } from "./outcome.js";
import type { PlatformForm } from "./platform.js";

/** One tab with a listing form. It also watches whether the form leaves the page, because a person
 * can press the button in the window at any time. */
export class PageForm implements ListingForm {
  private opened = false;
  private wasSent = false;
  private confirmed: { url: string | null } | null = null;
  private readonly onItsWay = new Set<Request>();

  constructor(
    private readonly page: Page,
    private readonly platform: PlatformForm,
    private readonly evidence: (page: Page) => Promise<void> = async () => {},
  ) {
    page.on("request", (request) => {
      if (!this.opened) return;
      const leaves = request.isNavigationRequest() && request.frame() === page.mainFrame();
      if (!leaves && !platform.isSubmission(request)) return;
      this.wasSent = true;
      this.onItsWay.add(request);
    });
    page.on("requestfinished", (request) => this.onItsWay.delete(request));
    page.on("requestfailed", (request) => this.onItsWay.delete(request));
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame() || !URL.canParse(frame.url())) return;
      this.confirmed ??= platform.confirmedBy(new URL(frame.url()));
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
    const outcome = await waitForOutcome(this.page, this.platform, { byPerson, sending: () => this.onItsWay.size > 0 });
    if (outcome.kind === "unknown" && this.confirmed) return { kind: "published", url: this.confirmed.url };
    // The form was sent, but it came back. From here on only another try counts.
    if (outcome.kind === "rejected") this.wasSent = false;
    return outcome;
  }

  sent(): Outcome | null {
    if (this.confirmed) return { kind: "published", url: this.confirmed.url };
    return this.wasSent ? { kind: "unknown" } : null;
  }

  async keepEvidence(): Promise<void> {
    if (!this.page.isClosed()) await this.evidence(this.page);
  }

  async close(): Promise<void> {
    await this.page.close();
  }
}

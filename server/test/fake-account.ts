import type { AccountAd, OpenAccount } from "../src/browser/delete-all.js";

export const makeAd = (adId: string, title = `Ad ${adId}`, state = "online"): AccountAd => ({
  adId,
  title,
  state,
  deletable: state !== "sold",
});

/** The account page of Kleinanzeigen without a browser. It remembers what was done to it. */
export class FakeAccount implements OpenAccount {
  readonly steps: string[] = [];
  open = true;
  /** Runs before each step, to fail it or to change something at that moment. */
  before: (step: string) => void | Promise<void> = () => {};
  /** Ads that stay although they were removed. */
  readonly sticky = new Set<string>();

  constructor(public ads: AccountAd[]) {}

  async list(): Promise<AccountAd[]> {
    await this.step("list");
    return structuredClone(this.ads);
  }

  async remove(adId: string): Promise<void> {
    await this.step(`remove ${adId}`);
    if (!this.sticky.has(adId)) this.ads = this.ads.filter((ad) => ad.adId !== adId);
  }

  isOpen(): boolean {
    return this.open;
  }

  removed(): string[] {
    return this.steps.filter((step) => step.startsWith("remove"));
  }

  private async step(step: string): Promise<void> {
    this.steps.push(step);
    await this.before(step);
  }
}

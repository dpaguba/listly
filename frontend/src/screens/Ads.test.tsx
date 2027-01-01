import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountAd, DeletionState, ProductStatus } from "../types";

const api = {
  deleteAccountAds: vi.fn(async () => {}),
  dismissDeletion: vi.fn(async () => {}),
  loadAccountAds: vi.fn(async () => {}),
  stopDeletion: vi.fn(async () => {}),
  messageOf: (error: unknown) => (error as Error).message,
};
vi.mock("../api", () => api);

const { Ads } = await import("./Ads");

const ad = (adId: string, title: string, product?: [string, ProductStatus], state = "online"): AccountAd => ({
  adId,
  title,
  state,
  deletable: state !== "sold",
  product: product ? { id: `p${adId}`, title: product[0], status: product[1] } : null,
});
const ADS = [
  ad("11", "Lamp", ["Lampe", "published"]),
  ad("22", "Chair", ["Stuhl", "sold"], "reserved or paused"),
  ad("33", "Table"),
];
const IDLE: DeletionState = { phase: "idle", error: null };
const listed = (ads = ADS, changed = false): DeletionState => ({ phase: "listed", ads, changed });

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => userEvent.click(button(name));
const box = (name: RegExp) => screen.getByRole("checkbox", { name });
const boxes = () => within(screen.getByRole("list", { name: "Ads" })).getAllByRole<HTMLInputElement>("checkbox");
const chosen = () => boxes().map(({ checked }) => checked);
const confirm = (name: string) =>
  userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));

beforeEach(() => vi.clearAllMocks());

describe("reading the ads", () => {
  it("starts only with the button", async () => {
    render(<Ads state={IDLE} />);
    expect(api.loadAccountAds).not.toHaveBeenCalled();
    await click("Read the ads");
    expect(api.loadAccountAds).toHaveBeenCalledOnce();
  });

  it("says why it was refused", async () => {
    api.loadAccountAds.mockRejectedValueOnce(new Error("This product is being published by Mia."));
    render(<Ads state={IDLE} />);
    await click("Read the ads");
    expect(await screen.findByRole("alert")).toHaveTextContent("published by Mia");
  });

  it("says that nothing is deleted yet, and takes the focus along", () => {
    const { rerender } = render(<Ads state={IDLE} />);
    rerender(<Ads state={{ phase: "listing" }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Nothing is deleted yet");
    expect(screen.getByRole("status").parentElement).toHaveFocus();
  });

  it("says why the list could not be read, and tries again", async () => {
    render(<Ads state={{ phase: "idle", error: "Sign in to Kleinanzeigen first." }} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/nothing was deleted.*Sign in/);
    await click("Try again");
    expect(api.loadAccountAds).toHaveBeenCalledOnce();
  });

  it("waits while the ad of one product is deleted", () => {
    render(<Ads state={{ phase: "removing", product: { id: "p1", title: "Lamp" } }} />);
    expect(button("Read the ads")).toBeDisabled();
  });
});

describe("choosing", () => {
  it("shows every ad with its product and whether that is sold, and none is chosen", () => {
    render(<Ads state={listed()} />);
    const rows = within(screen.getByRole("list", { name: "Ads" })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Lamp online Product: Lampe ",
      "Chair reserved or paused Product: Stuhl Sold",
      "Table online No product found ",
    ]);
    expect(chosen()).toEqual([false, false, false]);
    expect(button("Delete ads")).toBeDisabled();
  });

  it("deletes the chosen ads after one question", async () => {
    render(<Ads state={listed()} />);
    await userEvent.click(box(/^Table/));
    await userEvent.click(box(/^Lamp/));
    await click("Delete 2 ads");
    const question = screen.getByRole("alertdialog", { name: "Delete 2 ads?" });
    for (const text of [/2 ads/, /Kleinanzeigen account/, /cannot be undone/, /somebody else uses it too, tell them first/]) {
      expect(question).toHaveTextContent(text);
    }
    expect(within(question).getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(api.deleteAccountAds).not.toHaveBeenCalled();
    await confirm("Delete 2 ads");
    expect(api.deleteAccountAds).toHaveBeenCalledExactlyOnceWith(["11", "22", "33"], ["11", "33"]);
  });

  it("deletes nothing when the question is cancelled, and keeps the choice", async () => {
    render(<Ads state={listed()} />);
    await userEvent.click(box(/^Lamp/));
    await click("Delete 1 ad");
    await confirm("Cancel");
    expect(api.deleteAccountAds).not.toHaveBeenCalled();
    expect(chosen()).toEqual([true, false, false]);
  });

  it("selects all and none", async () => {
    render(<Ads state={listed()} />);
    await userEvent.click(box(/^Select all/));
    expect(chosen()).toEqual([true, true, true]);
    await userEvent.click(box(/^Chair/));
    expect(box(/^Select all/)).not.toBeChecked();
    await userEvent.click(box(/^Select all/));
    await userEvent.click(box(/^Select all/));
    expect(chosen()).toEqual([false, false, false]);
  });

  it("selects exactly the ads of sold products", async () => {
    render(<Ads state={listed()} />);
    await userEvent.click(box(/^Lamp/));
    await click("Select sold");
    expect(chosen()).toEqual([false, true, false]);
  });

  it("does not offer that without sold products", () => {
    render(<Ads state={listed([ADS[0]!, ADS[2]!])} />);
    expect(screen.queryByRole("button", { name: "Select sold" })).not.toBeInTheDocument();
  });

  it("shows why the start was refused and keeps the choice", async () => {
    api.deleteAccountAds.mockRejectedValueOnce(new Error("This product is being published by Mia."));
    render(<Ads state={listed()} />);
    await userEvent.click(box(/^Lamp/));
    await click("Delete 1 ad");
    await confirm("Delete 1 ad");
    expect(await screen.findByRole("alert")).toHaveTextContent("published by Mia");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(chosen()).toEqual([true, false, false]);
  });

  it("has to be done again when the list changed", async () => {
    const { rerender } = render(<Ads state={listed()} />);
    await userEvent.click(box(/^Select all/));
    await click("Delete 3 ads");
    rerender(<Ads state={listed([...ADS.slice(1), ad("44", "New")], true)} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/changed.*nothing was deleted/);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(chosen()).toEqual([false, false, false]);
  });

  it("only says that there is nothing to delete in an empty account", () => {
    render(<Ads state={listed([])} />);
    expect(screen.getByRole("heading", { name: "Nothing to delete" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();
  });

  it("shows ads that cannot be deleted apart, does not count them, and still sends the whole list", async () => {
    render(<Ads state={listed([ad("44", "Sofa", undefined, "sold"), ...ADS])} />);
    const others = screen.getByRole("region", { name: "Listly cannot delete these, remove them on Kleinanzeigen" });
    expect(within(others).getByRole("listitem")).toHaveTextContent("Sofa sold");
    expect(within(others).queryByRole("checkbox")).not.toBeInTheDocument();
    await userEvent.click(box(/^Select all/));
    await click("Delete 3 ads");
    await confirm("Delete 3 ads");
    expect(api.deleteAccountAds).toHaveBeenCalledExactlyOnceWith(["44", "11", "22", "33"], ["11", "22", "33"]);
  });

  it("has nothing to choose when no ad can be deleted", () => {
    render(<Ads state={listed([ad("44", "Sofa", undefined, "sold")])} />);
    expect(screen.getByText("The account has no ads that Listly can delete.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /cannot delete these/ })).toHaveTextContent("Sofa");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("can read the list again", async () => {
    render(<Ads state={listed()} />);
    await click("Read again");
    expect(api.loadAccountAds).toHaveBeenCalledOnce();
  });
});

describe("during and after the deletion", () => {
  it("shows the progress and can be stopped", async () => {
    const running = { phase: "running", total: 12, deleted: 3, stopping: false } as const;
    const { rerender } = render(<Ads state={running} />);
    expect(screen.getByRole("status")).toHaveTextContent("3 of 12 deleted");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
    await click("Stop");
    expect(api.stopDeletion).toHaveBeenCalledOnce();
    rerender(<Ads state={{ ...running, stopping: true }} />);
    expect(button(/Stopping/)).toBeDisabled();
  });

  const finished = { phase: "finished", total: 3, deleted: ADS, failed: null, stopped: false, error: null } as const;

  it("keeps the result until it is closed, with the ads to mark by hand", async () => {
    render(<Ads state={finished} />);
    expect(screen.getByRole("status")).toHaveTextContent("3 of 3 deleted");
    expect(screen.getByText(/No product was found for 1 of them/)).toBeInTheDocument();
    await click("Close");
    expect(api.dismissDeletion).toHaveBeenCalledOnce();
  });

  it("says where it stopped and what is deleted", () => {
    const failed = { ad: ADS[1]!, error: "Kleinanzeigen still shows this ad. Check this ad by hand on Kleinanzeigen." };
    render(<Ads state={{ ...finished, deleted: [ADS[0]!], failed }} />);
    expect(screen.getByRole("status")).toHaveTextContent("1 of 3 deleted");
    expect(screen.getByRole("alert")).toHaveTextContent(/Chair.*by hand/);
    expect(within(screen.getByRole("region", { name: "Deleted" })).getByRole("listitem")).toHaveTextContent("Lamp");
  });

  it("says that it was stopped, or that it never began", () => {
    const { rerender } = render(<Ads state={{ ...finished, deleted: [ADS[0]!], stopped: true }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Stopped");
    rerender(<Ads state={{ ...finished, deleted: [], error: "The browser window was closed." }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("window was closed. Nothing was deleted.");
  });
});

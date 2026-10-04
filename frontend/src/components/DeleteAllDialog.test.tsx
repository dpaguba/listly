import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountAd, DeletionState, ProductStatus } from "../types";

const api = {
  deleteAccountAds: vi.fn(async () => {}),
  dismissDeletion: vi.fn(async () => {}),
  stopDeletion: vi.fn(async () => {}),
  messageOf: (error: unknown) => (error as Error).message,
};
vi.mock("../api", () => api);

const { DeleteAllDialog } = await import("./DeleteAllDialog");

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
const listed = (ads = ADS, changed = false): DeletionState => ({ phase: "listed", ads, changed });

const typed = () => screen.getByRole("textbox", { name: /type their number/ });
const remove = () => screen.getByRole("button", { name: "Delete all ads" });

beforeEach(() => vi.clearAllMocks());

describe("before the deletion", () => {
  it("shows nothing until the list is asked for", () => {
    const { container } = render(<DeleteAllDialog state={{ phase: "idle", error: null }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says why the list could not be read", async () => {
    render(<DeleteAllDialog state={{ phase: "idle", error: "Sign in to Kleinanzeigen in Settings first." }} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("Sign in to Kleinanzeigen");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(api.dismissDeletion).toHaveBeenCalledOnce();
  });

  it("lists every ad with its state and its product", () => {
    render(<DeleteAllDialog state={listed()} />);
    const rows = screen.getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));
    expect(rows).toEqual([
      ["Lamp", "online", "Lampe"],
      ["Chair", "reserved or paused", "Stuhl (sold, stays as it is)"],
      ["Table", "online", "Not found"],
    ]);
  });

  it("warns about the shared account", () => {
    render(<DeleteAllDialog state={listed()} />);
    const dialog = screen.getByRole("dialog");
    for (const warning of [/whole shared account/, /not created with Listly/, /cannot be undone/, /Tell the other person/]) {
      expect(dialog).toHaveTextContent(warning);
    }
  });

  it("deletes only after the right number", async () => {
    render(<DeleteAllDialog state={listed()} />);
    expect(remove()).toBeDisabled();
    await userEvent.type(typed(), "30");
    expect(remove()).toBeDisabled();
    expect(screen.getByRole("dialog")).toHaveTextContent("not the number of ads");
    await userEvent.type(typed(), "{Backspace}");
    await userEvent.click(remove());
    expect(api.deleteAccountAds).toHaveBeenCalledExactlyOnceWith(3, ["11", "22", "33"]);
  });

  it("shows why the start was refused", async () => {
    api.deleteAccountAds.mockRejectedValueOnce(new Error("This product is being published by Mia."));
    render(<DeleteAllDialog state={listed()} />);
    await userEvent.type(typed(), "3");
    await userEvent.click(remove());
    expect(await screen.findByRole("alert")).toHaveTextContent("published by Mia");
    expect(typed()).toHaveValue("3");
  });

  it("asks for the number again when the list changed", async () => {
    const { rerender } = render(<DeleteAllDialog state={listed()} />);
    await userEvent.type(typed(), "3");
    rerender(<DeleteAllDialog state={listed([...ADS.slice(1), ad("44", "New")], true)} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/changed.*nothing was deleted/);
    expect(typed()).toHaveValue("");
    expect(remove()).toBeDisabled();
  });

  it("only says that there is nothing to delete in an empty account", () => {
    render(<DeleteAllDialog state={listed([])} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("nothing to delete");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete all ads" })).not.toBeInTheDocument();
  });

  it("shows sold ads apart, does not count them, and still sends the whole list", async () => {
    render(<DeleteAllDialog state={listed([ad("44", "Sofa", undefined, "sold"), ...ADS])} />);
    const others = screen.getByRole("region", { name: "Listly cannot delete these, remove them on Kleinanzeigen" });
    expect(within(others).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Sofa (sold)"]);
    expect(within(screen.getByRole("table")).queryByText("Sofa")).not.toBeInTheDocument();
    await userEvent.type(typed(), "4");
    expect(remove()).toBeDisabled();
    await userEvent.type(typed(), "{Backspace}3");
    await userEvent.click(remove());
    expect(api.deleteAccountAds).toHaveBeenCalledExactlyOnceWith(3, ["44", "11", "22", "33"]);
  });

  it("has nothing to delete when there are only sold ads", () => {
    render(<DeleteAllDialog state={listed([ad("44", "Sofa", undefined, "sold")])} />);
    expect(screen.getByRole("dialog")).toHaveTextContent(/no ads that Listly can delete.*nothing to delete.*cannot delete these.*Sofa/);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("can be cancelled", async () => {
    render(<DeleteAllDialog state={listed()} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(api.dismissDeletion).toHaveBeenCalledOnce();
    expect(api.deleteAccountAds).not.toHaveBeenCalled();
  });
});

describe("during and after the deletion", () => {
  it("shows the progress and can be stopped", async () => {
    const running = { phase: "running", total: 12, deleted: 3, stopping: false } as const;
    const { rerender } = render(<DeleteAllDialog state={running} />);
    expect(screen.getByRole("status")).toHaveTextContent("3 of 12 deleted");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(api.stopDeletion).toHaveBeenCalledOnce();
    rerender(<DeleteAllDialog state={{ ...running, stopping: true }} />);
    expect(screen.getByRole("button", { name: /Stopping/ })).toBeDisabled();
  });

  const finished = { phase: "finished", total: 3, deleted: ADS, failed: null, stopped: false, error: null } as const;

  it("keeps the result until it is closed, with the ads to mark by hand", async () => {
    render(<DeleteAllDialog state={finished} />);
    expect(screen.getByRole("status")).toHaveTextContent("3 of 3 deleted");
    expect(screen.getByRole("dialog")).toHaveTextContent("No product was found for 1 of them");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(api.dismissDeletion).toHaveBeenCalledOnce();
  });

  it("says where it stopped and what is deleted", () => {
    const failed = { ad: ADS[1]!, error: "Kleinanzeigen still shows this ad. Check this ad by hand on Kleinanzeigen." };
    render(<DeleteAllDialog state={{ ...finished, deleted: [ADS[0]!], failed }} />);
    expect(screen.getByRole("status")).toHaveTextContent("1 of 3 deleted");
    expect(screen.getByRole("alert")).toHaveTextContent(/Chair.*by hand/);
    expect(screen.getByRole("cell", { name: "Lamp" })).toBeInTheDocument();
  });

  it("says that it was stopped, or that it never began", () => {
    const { rerender } = render(<DeleteAllDialog state={{ ...finished, deleted: [ADS[0]!], stopped: true }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Stopped");
    rerender(<DeleteAllDialog state={{ ...finished, deleted: [], error: "The browser window was closed." }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("window was closed. Nothing was deleted.");
  });
});

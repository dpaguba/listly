import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const openUrl = vi.fn();
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: (url: string) => openUrl(url) }));

import { Banner } from "./Banner";
import { ConfirmDialog } from "./ConfirmDialog";
import { TextField } from "./Field";
import { PlatformBlock } from "./PlatformBlock";
import { ListingStatusPill, ProductStatusPill } from "./StatusPill";
import type { Listing } from "../types";

describe("Banner", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("clears a success message on its own", () => {
    const onDismiss = vi.fn();
    render(<Banner message={{ kind: "ok", text: "Applied" }} onDismiss={onDismiss} />);

    act(() => void vi.advanceTimersByTime(4000));

    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("leaves an error on the screen", () => {
    const onDismiss = vi.fn();
    render(<Banner message={{ kind: "err", text: "It broke" }} onDismiss={onDismiss} />);

    act(() => void vi.advanceTimersByTime(60_000));

    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("It broke");
  });

  it("shows nothing when there is no message", () => {
    const { container } = render(<Banner message={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ConfirmDialog", () => {
  it("asks before it acts", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        message="Delete this product?"
        confirmLabel="Yes, delete"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(onConfirm).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("cannot be clicked twice while it is working", () => {
    render(
      <ConfirmDialog
        message="Delete?"
        busy
        busyLabel="Deleting…"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });
});

describe("TextField", () => {
  it("saves when the field loses focus, not on every keystroke", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    const onChange = vi.fn();
    render(
      <TextField label="Brand" value="" onChange={onChange} onCommit={onCommit} />,
    );

    const input = screen.getByLabelText("Brand");
    await user.type(input, "Levis");
    expect(onCommit).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalled();

    await user.tab();
    expect(onCommit).toHaveBeenCalledOnce();
  });
});

describe("status pills", () => {
  it("names the product status", () => {
    render(<ProductStatusPill status="ready" />);
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("says nothing about a listing that is merely waiting", () => {
    const { container } = render(<ListingStatusPill status="pending" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says nothing about a listing that does not exist yet", () => {
    const { container } = render(<ListingStatusPill status={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("names a failure", () => {
    render(<ListingStatusPill status="failed" />);
    expect(screen.getByText("failed")).toBeInTheDocument();
  });
});

describe("PlatformBlock", () => {
  const listing: Listing = {
    id: "l1",
    product_id: "p1",
    platform: "vinted",
    title: null,
    description: "Text",
    category_path: null,
    price_type: null,
    status: "failed",
    external_url: "https://www.vinted.de/items/1",
    error: "step \"fill title\" failed",
    posted_at: null,
    updated_at: "",
  };

  it("refuses to publish without a description", () => {
    render(
      <PlatformBlock
        platform="vinted"
        listing={undefined}
        canPublish={false}
        busy={false}
        onOpenForm={vi.fn()}
        onAutoSubmit={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: /open the form/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /publish automatically/i })).toBeDisabled();
  });

  it("shows the failure the last run produced", () => {
    render(
      <PlatformBlock
        platform="vinted"
        listing={listing}
        canPublish
        busy={false}
        onOpenForm={vi.fn()}
        onAutoSubmit={vi.fn()}
      />,
    );

    expect(screen.getByText(/fill title/)).toBeInTheDocument();
  });

  it("opens the published listing in the real browser, not in the app window", async () => {
    const user = userEvent.setup();
    render(
      <PlatformBlock
        platform="vinted"
        listing={listing}
        canPublish
        busy={false}
        onOpenForm={vi.fn()}
        onAutoSubmit={vi.fn()}
      />,
    );

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "https://www.vinted.de/items/1" }));

    expect(openUrl).toHaveBeenCalledWith("https://www.vinted.de/items/1");
  });

  it("keeps both publish buttons out of reach while a publish is running", () => {
    render(
      <PlatformBlock
        platform="kleinanzeigen"
        listing={listing}
        canPublish
        busy
        onOpenForm={vi.fn()}
        onAutoSubmit={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: /open the form/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /publish automatically/i })).toBeDisabled();
  });
});

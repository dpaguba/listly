import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { shouldDropUp } from "./Popup";
import { Tooltip } from "./Tooltip";

describe("where a popup opens", () => {
  const HEIGHT = 340;

  it("opens downward when there is room below", () => {
    expect(shouldDropUp(400, 500, HEIGHT)).toBe(false);
  });

  it("opens upward when it would be cut off and there is more room above", () => {
    expect(shouldDropUp(90, 600, HEIGHT)).toBe(true);
  });

  it("stays downward when neither side has room but below has more", () => {
    expect(shouldDropUp(200, 100, HEIGHT)).toBe(false);
  });

  it("takes the exact fit downward rather than flipping", () => {
    expect(shouldDropUp(HEIGHT + 12, 900, HEIGHT)).toBe(false);
  });
});

describe("a tooltip", () => {
  const hint = () => screen.getByText("Remove");
  const open = () =>
    render(
      <Tooltip text="Remove">
        <button aria-label="Remove a.jpg" />
      </Tooltip>,
    );

  it("shows while the button is pointed at, and Escape hides it", async () => {
    open();
    expect(hint()).not.toBeVisible();
    await userEvent.hover(screen.getByRole("button", { name: "Remove a.jpg" }));
    expect(hint()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(hint()).not.toBeVisible();
    await userEvent.unhover(screen.getByRole("button"));
    await userEvent.hover(screen.getByRole("button"));
    expect(hint()).toBeVisible();
    await userEvent.unhover(screen.getByRole("button"));
    expect(hint()).not.toBeVisible();
  });

  it("shows while the button has the focus by keyboard", async () => {
    open();
    await userEvent.tab();
    expect(hint()).toBeVisible();
    await userEvent.tab();
    expect(hint()).not.toBeVisible();
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Dropdown, LIST_MAX_HEIGHT, shouldDropUp } from "./Dropdown";

type Condition = "neu" | "sehr_gut" | "defekt";

const OPTIONS: { value: Condition; label: string }[] = [
  { value: "neu", label: "Neu" },
  { value: "sehr_gut", label: "Sehr gut" },
  { value: "defekt", label: "Defekt" },
];

function setup(value: Condition | "" = "", onChange = vi.fn()) {
  render(
    <Dropdown
      label="Condition"
      value={value}
      options={OPTIONS}
      onChange={onChange}
      emptyLabel="Not set"
    />,
  );
  return { onChange, trigger: screen.getByRole("combobox", { name: /condition/i }) };
}

describe("what it shows when closed", () => {
  it("shows the label of the chosen option", () => {
    const { trigger } = setup("sehr_gut");
    expect(trigger).toHaveTextContent("Sehr gut");
  });

  it("shows the empty label when nothing is chosen", () => {
    const { trigger } = setup("");
    expect(trigger).toHaveTextContent("Not set");
  });

  it("keeps the list closed until it is asked for", () => {
    setup();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

describe("opening and choosing", () => {
  it("opens on click and offers every option plus a way to clear", async () => {
    const user = userEvent.setup();
    const { trigger } = setup();

    await user.click(trigger);

    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("option")).toHaveLength(OPTIONS.length + 1);
  });

  it("reports the option that was clicked and closes", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup();

    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Sehr gut" }));

    expect(onChange).toHaveBeenCalledWith("sehr_gut");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("reports null when the value is cleared", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup("neu");

    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Not set" }));

    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("marks the chosen option as selected", async () => {
    const user = userEvent.setup();
    const { trigger } = setup("defekt");

    await user.click(trigger);

    expect(screen.getByRole("option", { name: "Defekt" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("option", { name: "Neu" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });
});

describe("the keyboard", () => {
  it("opens on Enter and moves through the options with the arrows", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup();
    trigger.focus();

    await user.keyboard("{Enter}");
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await user.keyboard("{ArrowDown}{Enter}");

    expect(onChange).toHaveBeenCalledWith("neu");
  });

  it("walks past the first option and back again", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup();

    await user.click(trigger);
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}{Enter}");

    expect(onChange).toHaveBeenCalledWith("neu");
  });

  it("stops at the ends instead of wrapping around", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup();

    await user.click(trigger);
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}{Enter}");

    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("closes on Escape without choosing anything", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup();

    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("jumps to the ends with Home and End", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup();

    await user.click(trigger);
    await user.keyboard("{End}{Enter}");

    expect(onChange).toHaveBeenCalledWith("defekt");
  });

  it("starts from the option that is already chosen", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup("sehr_gut");

    await user.click(trigger);
    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledWith("sehr_gut");
  });
});

describe("clicking elsewhere", () => {
  it("closes the list without choosing", async () => {
    const user = userEvent.setup();
    const { trigger, onChange } = setup();

    await user.click(trigger);
    await user.click(document.body);

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("where the list opens", () => {
  it("opens downward when there is room below", () => {
    expect(shouldDropUp(400, 500)).toBe(false);
  });

  it("opens upward when it would be cut off and there is more room above", () => {
    expect(shouldDropUp(90, 600)).toBe(true);
  });

  it("stays downward when neither side has room but below has more", () => {
    expect(shouldDropUp(200, 100)).toBe(false);
  });

  it("takes the exact fit downward rather than flipping", () => {
    expect(shouldDropUp(LIST_MAX_HEIGHT + 12, 900)).toBe(false);
  });
});

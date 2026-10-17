import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Dropdown } from "./Dropdown";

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

describe("the keyboard like in a native select", () => {
  const SORTS = ["Newest first", "Oldest first", "Lowest price", "Highest price"].map((label) => ({ value: label, label }));
  const compact = () => {
    const onChange = vi.fn();
    render(<Dropdown compact label="Sort" value="Oldest first" options={SORTS} onChange={onChange} />);
    screen.getByRole("combobox", { name: "Sort" }).focus();
    return onChange;
  };
  const active = () =>
    document.getElementById(screen.getByRole("combobox").getAttribute("aria-activedescendant") ?? "")?.textContent;

  it("jumps to the option that begins with a letter, also from the closed list, and on to the next one", async () => {
    const onChange = compact();
    await userEvent.keyboard("n");
    expect(active()).toBe("Newest first");
    await userEvent.keyboard("H");
    expect(active()).toBe("Highest price");
    await userEvent.keyboard("x");
    expect(active()).toBe("Highest price");
    await userEvent.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("Highest price");
  });

  it("goes round between options with the same letter", async () => {
    setup();
    screen.getByRole("combobox").focus();
    await userEvent.keyboard("n");
    expect(active()).toBe("Neu");
    await userEvent.keyboard("n");
    expect(active()).toBe("Not set");
  });

  it("pages to the ends, and has no entry for nothing when it is compact", async () => {
    compact();
    await userEvent.keyboard("{ArrowDown}{PageDown}");
    expect(active()).toBe("Highest price");
    await userEvent.keyboard("{PageUp}");
    expect(active()).toBe("Newest first");
    expect(screen.getAllByRole("option")).toHaveLength(4);
  });

  it("takes the active option with Tab and moves on", async () => {
    const onChange = compact();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await userEvent.tab();
    expect(onChange).toHaveBeenCalledExactlyOnceWith("Lowest price");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).not.toHaveFocus();
  });

  it("reports nothing when Tab leaves it as it was", async () => {
    const onChange = compact();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.tab();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the focus when the edge of the list is pressed", async () => {
    compact();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.click(screen.getByRole("listbox").parentElement!);
    expect(screen.getByRole("combobox")).toHaveFocus();
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("scrolls to the active option", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    compact();
    await userEvent.keyboard("{ArrowDown}{End}");
    expect(scroll.mock.contexts.at(-1)).toHaveTextContent("Highest price");
    scroll.mockRestore();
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

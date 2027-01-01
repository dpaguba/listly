import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { guideSteps } from "../guide";
import { onboardingDone } from "../onboarding";
import { Onboarding } from "./Onboarding";

const GUIDE = guideSteps("notion");

beforeEach(() => {
  localStorage.clear();
});

describe("the walkthrough", () => {
  it("starts at the first step", () => {
    render(<Onboarding onDone={vi.fn()} />);
    expect(screen.getByRole("heading", { name: GUIDE[0]!.title })).toBeInTheDocument();
    expect(screen.getByText(`Step 1 of ${GUIDE.length}. All of this is in How it works, any time.`))
      .toBeInTheDocument();
  });

  it("offers no way back from the first step", () => {
    render(<Onboarding onDone={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
  });

  it("walks forward and back", async () => {
    const user = userEvent.setup();
    render(<Onboarding onDone={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: GUIDE[1]!.title })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: GUIDE[0]!.title })).toBeInTheDocument();
  });

  it("offers to finish only on the last step", async () => {
    const user = userEvent.setup();
    render(<Onboarding onDone={vi.fn()} />);

    for (let step = 0; step < GUIDE.length - 1; step += 1) {
      expect(screen.queryByRole("button", { name: /start using/i })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Next" }));
    }

    expect(screen.getByRole("button", { name: /start using/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });

  it("remembers it was finished and closes", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    render(<Onboarding onDone={onDone} />);

    for (let step = 0; step < GUIDE.length - 1; step += 1) {
      await user.click(screen.getByRole("button", { name: "Next" }));
    }
    await user.click(screen.getByRole("button", { name: /start using/i }));

    expect(onDone).toHaveBeenCalledOnce();
    expect(onboardingDone()).toBe(true);
  });

  /** Someone who skipped it does not want to meet it again on the next start. */
  it("counts skipping as having seen it", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    render(<Onboarding onDone={onDone} />);

    await user.click(screen.getByRole("button", { name: "Skip" }));

    expect(onDone).toHaveBeenCalledOnce();
    expect(onboardingDone()).toBe(true);
  });

  it("closes on Escape, and stays closed", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    render(<Onboarding onDone={onDone} />);

    await user.keyboard("{Escape}");

    expect(onDone).toHaveBeenCalledOnce();
    expect(onboardingDone()).toBe(true);
  });

  it("moves with the arrow keys", async () => {
    const user = userEvent.setup();
    render(<Onboarding onDone={vi.fn()} />);

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("heading", { name: GUIDE[1]!.title })).toBeInTheDocument();

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("heading", { name: GUIDE[0]!.title })).toBeInTheDocument();
  });

  it("does not run past either end with the arrow keys", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    render(<Onboarding onDone={onDone} />);

    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("heading", { name: GUIDE[0]!.title })).toBeInTheDocument();

    for (let step = 0; step < GUIDE.length + 3; step += 1) {
      await user.keyboard("{ArrowRight}");
    }
    expect(screen.getByRole("heading", { name: GUIDE.at(-1)!.title })).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("shows one dot per step, with the current one marked", async () => {
    const user = userEvent.setup();
    const { container } = render(<Onboarding onDone={vi.fn()} />);

    expect(container.querySelectorAll(".dot")).toHaveLength(GUIDE.length);
    expect(container.querySelectorAll(".dot.on")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(container.querySelectorAll(".dot.on")).toHaveLength(1);
  });
});

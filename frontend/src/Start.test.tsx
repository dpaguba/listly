import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { useStorage } from "./storage";

const api = {
  readStart: vi.fn(),
  setUp: vi.fn(async () => {}),
  isSetUp: vi.fn(),
  messageOf: (error: unknown) => (error as Error).message,
};
vi.mock("./api", () => api);
vi.mock("./App", () => ({ App: () => <p>The app with {useStorage()}</p> }));
const { Start } = await import("./Start");

beforeEach(() => vi.clearAllMocks());

it.each(["local", "notion"])("shows the app of an installation with the storage %s", async (storage) => {
  api.readStart.mockResolvedValue({ user: "Alex", storage });
  render(<Start />);
  expect(await screen.findByText(`The app with ${storage}`)).toBeInTheDocument();
});

it("shows the first screen before the setup, and the app after it", async () => {
  api.readStart.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: "Alex", storage: "local" });
  render(<Start />);
  await userEvent.type(await screen.findByLabelText(/^Your name/), "Alex{Enter}");
  expect(await screen.findByText("The app with local")).toBeInTheDocument();
});

it("offers to try again when the server does not answer", async () => {
  api.readStart.mockRejectedValueOnce(new Error("Listly is not running.")).mockResolvedValueOnce({ user: "Alex", storage: "local" });
  render(<Start />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Listly is not running.");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("The app with local")).toBeInTheDocument();
});

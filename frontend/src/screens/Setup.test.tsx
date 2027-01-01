import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = {
  setUp: vi.fn(),
  isSetUp: vi.fn(),
  messageOf: (error: unknown) => (error as Error).message,
};
vi.mock("../api", () => api);
const { Setup } = await import("./Setup");

const onDone = vi.fn();
const name = () => screen.getByLabelText(/^Your name/);
const token = () => screen.getByLabelText("API token");
const radio = (label: RegExp) => screen.getByRole("radio", { name: label });
const submit = () => userEvent.click(screen.getByRole("button", { name: "Continue" }));

beforeEach(() => {
  vi.resetAllMocks();
  api.setUp.mockResolvedValue(undefined);
  api.isSetUp.mockResolvedValue(false);
  render(<Setup onDone={onDone} />);
});

describe("the first screen", () => {
  it("asks for a name and proposes this computer", async () => {
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Welcome to Listly");
    expect(radio(/^On this computer/)).toBeChecked();
    expect(screen.queryByLabelText("API token")).not.toBeInTheDocument();
    await userEvent.type(name(), " Alex ");
    await submit();
    expect(api.setUp).toHaveBeenCalledExactlyOnceWith({ kind: "local", user: "Alex" });
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("needs a name, and leads to the field", async () => {
    await submit();
    expect(api.setUp).not.toHaveBeenCalled();
    expect(name()).toHaveAccessibleDescription("Enter your name.");
    expect(name()).toHaveFocus();
    await userEvent.type(name(), "A");
    expect(name()).not.toHaveAttribute("aria-invalid");
  });

  it("works by keyboard alone", async () => {
    await userEvent.tab();
    expect(name()).toHaveFocus();
    await userEvent.keyboard("Alex");
    await userEvent.tab();
    expect(radio(/^On this computer/)).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(radio(/^In Notion/)).toBeChecked();
    await userEvent.keyboard("{ArrowUp}{Enter}");
    expect(api.setUp).toHaveBeenCalledWith({ kind: "local", user: "Alex" });
  });
});

describe("with Notion", () => {
  beforeEach(async () => {
    await userEvent.type(name(), "Alex");
    await userEvent.click(radio(/^In Notion/));
  });

  it("explains how to get the token and creates a database on a page", async () => {
    expect(screen.getByRole("link", { name: /Developer portal/ })).toHaveAttribute("href", "https://app.notion.com/developers/connections");
    expect(token()).toHaveAttribute("type", "password");
    await userEvent.type(token(), " ntn_1 ");
    await userEvent.type(screen.getByLabelText("Link to the Listly page"), "https://www.notion.so/x");
    await submit();
    expect(api.setUp).toHaveBeenCalledWith({ kind: "notion", user: "Alex", token: "ntn_1", page: "https://www.notion.so/x" });
  });

  it("can use a database that somebody else has set up", async () => {
    await userEvent.click(radio(/already/));
    expect(screen.getByText(/different name/)).toBeInTheDocument();
    await userEvent.type(token(), "ntn_1");
    await userEvent.type(screen.getByLabelText(/^Data source ID/), "440d");
    await submit();
    expect(api.setUp).toHaveBeenCalledWith({ kind: "notion", user: "Alex", token: "ntn_1", dataSourceId: "440d" });
  });

  it("names every field that is empty and leads to the first", async () => {
    await submit();
    expect(api.setUp).not.toHaveBeenCalled();
    expect(token()).toHaveFocus();
    expect(token()).toBeInvalid();
    expect(screen.getByLabelText("Link to the Listly page")).toBeInvalid();
  });

  it("shows why it did not work, keeps the input and lets the person try again", async () => {
    api.setUp.mockRejectedValueOnce(new Error("Notion does not accept the token."));
    await userEvent.type(token(), "ntn_1");
    await userEvent.type(screen.getByLabelText("Link to the Listly page"), "x");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Notion does not accept the token.");
    expect(onDone).not.toHaveBeenCalled();
    expect(token()).toHaveValue("ntn_1");
    await submit();
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("drops the error and the link when another way is chosen", async () => {
    api.setUp.mockRejectedValueOnce(new Error("This is not a link to a Notion page."));
    await userEvent.type(token(), "ntn_1");
    await userEvent.type(screen.getByLabelText("Link to the Listly page"), "x");
    await submit();
    await screen.findByRole("alert");
    await userEvent.click(radio(/already/));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Data source ID/)).toHaveValue("");
    expect(token()).toHaveValue("ntn_1");
  });

  it("sends only one request at a time and keeps the focus", async () => {
    let finish!: () => void;
    api.setUp.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    await userEvent.type(token(), "ntn_1");
    await userEvent.type(screen.getByLabelText("Link to the Listly page"), "x");
    await submit();
    const button = screen.getByRole("button", { name: "Asking Notion…" });
    expect(button).toHaveFocus();
    await userEvent.click(button);
    await userEvent.type(token(), "{Enter}");
    expect(api.setUp).toHaveBeenCalledOnce();
    finish();
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  });
});

it("goes on when Listly was set up in another tab", async () => {
  api.setUp.mockRejectedValueOnce(new Error("Listly is already set up."));
  api.isSetUp.mockResolvedValueOnce(true);
  await userEvent.type(name(), "Alex");
  await submit();
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

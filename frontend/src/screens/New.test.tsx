import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NewProduct } from "./New";

const fetchMock = vi.fn<typeof fetch>();
const revoked: string[] = [];

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "p1" }), { status: 201 }));
  vi.stubGlobal("fetch", fetchMock);
  revoked.length = 0;
  URL.createObjectURL = (file) => `blob:${(file as File).name}`;
  URL.revokeObjectURL = (url) => void revoked.push(url);
});
afterEach(() => vi.unstubAllGlobals());

const photo = (name: string, type = "image/jpeg") => new File([name], name, { type, lastModified: 1 });

function open() {
  const onCreated = vi.fn();
  const view = render(<NewProduct onCreated={onCreated} onCancel={vi.fn()} />);
  return { onCreated, ...view };
}

const drop = (files: File[]) => fireEvent.drop(screen.getByTestId("dropzone"), { dataTransfer: { files } });
const create = () => userEvent.click(screen.getByRole("button", { name: "Create product" }));
const sentNames = () => {
  const form = fetchMock.mock.calls[0]![1]!.body as FormData;
  return form.getAll("files").map((file) => (file as File).name);
};

describe("the new product screen", () => {
  it("posts dropped files and the notes as multipart, in order", async () => {
    const { onCreated } = open();
    drop([photo("b.jpg"), photo("a.HEIC", "")]);
    await userEvent.type(screen.getByLabelText(/notes for claude/i), "size L");
    await create();

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("p1"));
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/products", expect.objectContaining({ method: "POST" }));
    expect(sentNames()).toEqual(["b.jpg", "a.HEIC"]);
    expect((fetchMock.mock.calls[0]![1]!.body as FormData).get("notes")).toBe("size L");
  });

  it("accepts a drop beside the drop zone, where the browser would open the file instead", () => {
    open();
    const missed = !fireEvent.drop(document.body, { dataTransfer: { files: [photo("a.jpg")] } });
    expect(missed).toBe(true);
    expect(screen.getByAltText("a.jpg")).toBeInTheDocument();
  });

  it("takes files from the file dialog, HEIC included", async () => {
    open();
    const input = screen.getByLabelText("Choose photos");
    expect(input).toHaveAttribute("accept", expect.stringContaining(".heic"));
    await userEvent.upload(input, [photo("a.heic", "")], { applyAccept: false });
    await create();
    await waitFor(() => expect(sentNames()).toEqual(["a.heic"]));
  });

  it("shows the name of a photo the browser cannot preview", () => {
    open();
    drop([photo("IMG_1.HEIC", "image/heic")]);
    fireEvent.error(screen.getByAltText("IMG_1.HEIC"));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("IMG_1.HEIC")).toBeInTheDocument();
  });

  it("names files that are not photos and leaves them out", () => {
    open();
    drop([photo("a.jpg"), photo("notes.txt", "text/plain")]);
    expect(screen.getByRole("alert")).toHaveTextContent("notes.txt");
    expect(screen.getAllByRole("img")).toHaveLength(1);
  });

  it("takes at most 20 photos, each once", () => {
    open();
    drop([photo("a.jpg")]);
    drop([photo("a.jpg")]);
    expect(screen.getAllByRole("img")).toHaveLength(1);
    drop(Array.from({ length: 25 }, (_, i) => photo(`${i}.jpg`)));
    expect(screen.getAllByRole("img")).toHaveLength(20);
    expect(screen.getByRole("alert")).toHaveTextContent("At most 20 photos");
  });

  it("keeps photos and notes after an error, so the bad photo can be taken out", async () => {
    const { onCreated } = open();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "bad.jpg is not a photo that can be read" }), { status: 400 }),
    );
    drop([photo("a.jpg"), photo("bad.jpg")]);
    await userEvent.type(screen.getByLabelText(/notes for claude/i), "size L");
    await create();

    expect(await screen.findByRole("alert")).toHaveTextContent("bad.jpg is not a photo that can be read");
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/notes for claude/i)).toHaveValue("size L");
    await userEvent.click(screen.getByRole("button", { name: "Remove bad.jpg" }));
    expect(revoked).toEqual(["blob:bad.jpg"]);
    fetchMock.mockClear();
    await create();
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("p1"));
    expect(sentNames()).toEqual(["a.jpg"]);
  });

  it("takes no notes while it is uploading, since they would not be sent", async () => {
    fetchMock.mockReturnValueOnce(new Promise(() => {}));
    open();
    drop([photo("a.jpg")]);
    await create();
    expect(screen.getByLabelText(/notes for claude/i)).toHaveAttribute("readonly");
  });

  it("refuses to create a product with no photos", async () => {
    open();
    await create();
    expect(screen.getByRole("alert")).toHaveTextContent("at least one photo");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

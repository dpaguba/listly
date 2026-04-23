import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { normalizePhoto } from "../src/photos.js";

const RED = [255, 0, 0];
const BLUE = [0, 0, 255];

/** Left half red, right half blue. */
function halves(width = 64, height = 32) {
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) pixels.set(i % width < width / 2 ? RED : BLUE, i * 3);
  return sharp(pixels, { raw: { width, height, channels: 3 } });
}

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

async function describePhoto(photo: Buffer) {
  const { format, width, height, orientation, exif } = await sharp(photo).metadata();
  return { format, width, height, orientation, exif };
}

/** Colour of the pixel at a relative position. */
async function colorAt(photo: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(photo).raw().toBuffer({ resolveWithObject: true });
  const offset = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
  return [...data.subarray(offset, offset + 3)];
}

/** JPEG is lossy, so colours only come back approximately. */
function expectColor(actual: number[], expected: number[]) {
  for (const [i, value] of expected.entries()) expect(Math.abs(actual[i]! - value), `${actual}`).toBeLessThan(12);
}

describe("normalizePhoto", () => {
  it("shrinks a large photo to 2000 px on the longest side", async () => {
    const result = await normalizePhoto(await halves(4000, 3000).jpeg().toBuffer(), "big.jpg");
    expect(await describePhoto(result)).toMatchObject({ format: "jpeg", width: 2000, height: 1500 });
  });

  it.each(["png", "webp"] as const)("turns %s into a JPEG without enlarging it", async (format) => {
    const result = await normalizePhoto(await halves().toFormat(format).toBuffer(), `a.${format}`);
    expect(await describePhoto(result)).toMatchObject({ format: "jpeg", width: 64, height: 32 });
  });

  it("puts transparent areas on white", async () => {
    const transparent = await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    expectColor(await colorAt(await normalizePhoto(transparent, "logo.png"), 0.5, 0.5), [255, 255, 255]);
  });

  it("applies the EXIF rotation and drops the tag", async () => {
    const rotated = await halves().jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const result = await normalizePhoto(rotated, "phone.jpg");
    expect(await describePhoto(result)).toMatchObject({ width: 32, height: 64, orientation: undefined });
    expectColor(await colorAt(result, 0.5, 0.25), RED);
    expectColor(await colorAt(result, 0.5, 0.75), BLUE);
  });

  it("removes the location and all other metadata", async () => {
    const tagged = await halves()
      .jpeg()
      .withExif({ IFD0: { Make: "Phone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "52/1 31/1 0/1" } })
      .toBuffer();
    expect((await sharp(tagged).metadata()).exif).toBeDefined();
    expect((await describePhoto(await normalizePhoto(tagged, "gps.jpg"))).exif).toBeUndefined();
  });

  it("converts an iPhone HEIC photo and keeps its Display P3 colours", async () => {
    const result = await normalizePhoto(fixture("upright.heic"), "IMG_1.HEIC");
    expect(await describePhoto(result)).toMatchObject({ format: "jpeg", width: 64, height: 32 });
    expectColor(await colorAt(result, 0.25, 0.5), RED);
    expectColor(await colorAt(result, 0.75, 0.5), BLUE);
  });

  it("turns a rotated HEIC photo upright exactly once", async () => {
    // The file carries the rotation twice: as a HEIF transform and as an EXIF tag.
    const result = await normalizePhoto(fixture("rotated.heic"), "IMG_2.HEIC");
    expect(await describePhoto(result)).toMatchObject({ width: 32, height: 64, orientation: undefined, exif: undefined });
    expectColor(await colorAt(result, 0.5, 0.25), RED);
    expectColor(await colorAt(result, 0.5, 0.75), BLUE);
  });

  it("recognises HEIC by content, not by name", async () => {
    const result = await normalizePhoto(fixture("upright.heic"), "photo.jpg");
    expect((await describePhoto(result)).format).toBe("jpeg");
  });

  it.each(["notes.txt", "broken.heic"])("names %s when it is not a readable photo", async (name) => {
    const content = name.endsWith(".heic") ? fixture("upright.heic").subarray(0, 100) : Buffer.from("hello");
    await expect(normalizePhoto(content, name)).rejects.toThrow(name);
  });
});

import convertHeic from "heic-convert";
import sharp from "sharp";

const MAX_SIDE = 2000;
const JPEG_QUALITY = 88;

/** Turns a dropped-in photo into the JPEG that is stored: upright, sRGB, without metadata such as GPS. */
export async function normalizePhoto(input: Buffer, name: string): Promise<Buffer> {
  try {
    const source = isHeic(input) ? await decodeHeic(input) : input;
    return await sharp(source, { failOn: "none" })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer();
  } catch (cause) {
    throw new Error(`${name} is not a photo that can be read`, { cause });
  }
}

/** Whether the bytes can be kept as they are: a JPEG that is small enough and carries no EXIF
 * (with its location), XMP or IPTC. Recompressing such a file would only lose quality. */
export async function isReadyToStore(input: Buffer): Promise<boolean> {
  if (input[0] !== 0xff || input[1] !== 0xd8 || input[2] !== 0xff) return false;
  try {
    const { exif, xmp, iptc, width, height } = await sharp(input).metadata();
    return !exif && !xmp && !iptc && Math.max(width, height) <= MAX_SIDE;
  } catch {
    // normalizePhoto reports unreadable files by name.
    return false;
  }
}

/** An ISO media file that lists an HEVC image brand. AVIF shares the container but not the brands. */
function isHeic(input: Buffer): boolean {
  if (input.toString("latin1", 4, 8) !== "ftyp") return false;
  const brands = input.toString("latin1", 8, Math.min(input.readUInt32BE(0), input.length));
  return /hei[cxms]|hev[cx]/.test(brands);
}

/** sharp's prebuilt binaries cannot decode HEVC. The decoder applies the HEIF rotation and returns
 * no EXIF, so nothing is rotated twice. It drops the colour profile too, which is put back here:
 * without it the Display P3 colours of an iPhone would be read as sRGB and look washed out. */
async function decodeHeic(input: Buffer): Promise<Buffer> {
  const { icc } = await sharp(input).metadata();
  const jpeg = Buffer.from(await convertHeic({ buffer: input, format: "JPEG", quality: 1 }));
  return icc ? withProfile(jpeg, icc) : jpeg;
}

/** Inserts the profile as an APP2 segment right after the start of the JPEG. */
function withProfile(jpeg: Buffer, icc: Buffer): Buffer {
  const header = Buffer.from("\xff\xe2\0\0ICC_PROFILE\0\x01\x01", "latin1");
  const length = header.length - 2 + icc.length;
  // A larger profile would need several segments. Camera profiles are far smaller.
  if (length > 0xffff) return jpeg;
  header.writeUInt16BE(length, 2);
  return Buffer.concat([jpeg.subarray(0, 2), header, icc, jpeg.subarray(2)]);
}

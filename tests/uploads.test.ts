import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ImageFileError,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  prepareImageFile,
  releasePreparedImage,
} from "../src/uploads";

const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
let createObjectUrl: ReturnType<typeof vi.fn>;
let revokeObjectUrl: ReturnType<typeof vi.fn>;

function makeFile(type = "image/png", bytes = 100): File {
  return new File([new Uint8Array(bytes)], "portrait.png", { type });
}

beforeEach(() => {
  createObjectUrl = vi.fn(() => "blob:portrait-test");
  revokeObjectUrl = vi.fn();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectUrl });
});

afterEach(() => {
  if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate);
  else Reflect.deleteProperty(URL, "createObjectURL");
  if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke);
  else Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("local image validation and preview resources", () => {
  it.each(["image/jpeg", "image/png", "image/webp", "image/avif"])("accepts supported type %s", async (type) => {
    const prepared = await prepareImageFile(makeFile(type), async () => ({ width: 1280, height: 720 }));
    expect(prepared).toMatchObject({ width: 1280, height: 720, previewUrl: "blob:portrait-test" });
    expect(prepared.file.type).toBe(type);
    releasePreparedImage(prepared);
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:portrait-test");
  });

  it("rejects unsupported formats before creating a preview", async () => {
    await expect(prepareImageFile(makeFile("image/gif"))).rejects.toMatchObject({
      code: "UNSUPPORTED_IMAGE_TYPE",
    });
    expect(createObjectUrl).not.toHaveBeenCalled();
  });

  it("enforces non-empty and bounded file size", async () => {
    await expect(prepareImageFile(makeFile("image/png", 0))).rejects.toMatchObject({
      code: "IMAGE_TOO_LARGE",
    });
    const tooLarge = new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], "large.png", { type: "image/png" });
    await expect(prepareImageFile(tooLarge)).rejects.toMatchObject({ code: "IMAGE_TOO_LARGE" });
    expect(createObjectUrl).not.toHaveBeenCalled();
  });

  it("rejects malformed data and releases its temporary preview URL", async () => {
    await expect(
      prepareImageFile(makeFile(), async () => {
        throw new Error("decoder failure detail");
      }),
    ).rejects.toMatchObject({ code: "MALFORMED_IMAGE" });
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:portrait-test");
  });

  it.each([
    { width: MAX_IMAGE_DIMENSION + 1, height: 1 },
    { width: 10_000, height: 10_000 },
    { width: 0, height: 10 },
    { width: 1.5, height: 10 },
  ])("rejects unsafe dimensions $width × $height", async (dimensions) => {
    await expect(prepareImageFile(makeFile(), async () => dimensions)).rejects.toBeInstanceOf(ImageFileError);
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:portrait-test");
  });

  it("accepts exact maximum pixel area", async () => {
    const width = 5_000;
    const height = MAX_IMAGE_PIXELS / width;
    await expect(prepareImageFile(makeFile(), async () => ({ width, height }))).resolves.toMatchObject({
      width,
      height,
    });
  });
});

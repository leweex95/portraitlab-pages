export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 8_000;
export const MAX_IMAGE_PIXELS = 40_000_000;

export const SUPPORTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;

export type SupportedImageType = (typeof SUPPORTED_IMAGE_TYPES)[number];

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface PreparedImage {
  file: File;
  width: number;
  height: number;
  previewUrl: string;
}

export type ImageDecoder = (objectUrl: string) => Promise<ImageDimensions>;

export class ImageFileError extends Error {
  constructor(readonly code: "UNSUPPORTED_IMAGE_TYPE" | "IMAGE_TOO_LARGE" | "MALFORMED_IMAGE" | "IMAGE_DIMENSIONS_INVALID" | "IMAGE_PREVIEW_UNAVAILABLE") {
    super(code);
    this.name = "ImageFileError";
  }
}

function decodeInBrowser(objectUrl: string): Promise<ImageDimensions> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new ImageFileError("MALFORMED_IMAGE"));
    image.src = objectUrl;
  });
}

export async function prepareImageFile(
  file: File,
  decode: ImageDecoder = decodeInBrowser,
): Promise<PreparedImage> {
  if (!(SUPPORTED_IMAGE_TYPES as readonly string[]).includes(file.type.toLowerCase())) {
    throw new ImageFileError("UNSUPPORTED_IMAGE_TYPE");
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    throw new ImageFileError("IMAGE_TOO_LARGE");
  }

  let previewUrl: string;
  try {
    previewUrl = URL.createObjectURL(file);
  } catch {
    throw new ImageFileError("IMAGE_PREVIEW_UNAVAILABLE");
  }

  try {
    const dimensions = await decode(previewUrl);
    if (
      !Number.isInteger(dimensions.width) ||
      !Number.isInteger(dimensions.height) ||
      dimensions.width <= 0 ||
      dimensions.height <= 0 ||
      dimensions.width > MAX_IMAGE_DIMENSION ||
      dimensions.height > MAX_IMAGE_DIMENSION ||
      dimensions.width * dimensions.height > MAX_IMAGE_PIXELS
    ) {
      throw new ImageFileError("IMAGE_DIMENSIONS_INVALID");
    }
    return { file, ...dimensions, previewUrl };
  } catch (error) {
    URL.revokeObjectURL(previewUrl);
    if (error instanceof ImageFileError) throw error;
    throw new ImageFileError("MALFORMED_IMAGE");
  }
}

export function releasePreparedImage(image: PreparedImage | null): void {
  if (image) URL.revokeObjectURL(image.previewUrl);
}

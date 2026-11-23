export const ACCEPTED_IMAGE_TYPES =
  "image/png,image/jpeg,image/jpg,image/gif,image/webp,image/svg+xml,image/bmp,image/tiff,image/avif,image/heic,image/heif,.png,.jpg,.jpeg,.gif,.webp,.svg,.bmp,.tif,.tiff,.avif,.heic,.heif,video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.m4v,.ogv";

const MODEL_SAFE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export function isVideoFile(file: File): boolean {
  return file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name);
}

export function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/") || isVideoFile(file)) return true;
  return /\.(png|jpe?g|gif|webp|svg|bmp|tiff?|avif|heic|heif)$/i.test(file.name);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read this image file."));
    img.src = src;
  });
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });
}

export interface NormalizedImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
}

/**
 * Accepts any common image format and returns a model-safe PNG/JPEG payload.
 * SVG, BMP, TIFF, AVIF, HEIC and friends are rasterized to PNG in a canvas.
 */
/** Grabs a representative frame (~40% in) from a video as a PNG for grading. */
async function videoFrame(file: File): Promise<NormalizedImage> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    await new Promise<void>((res, rej) => {
      video.onloadedmetadata = () => res();
      video.onerror = () => rej(new Error("Could not read this video file."));
    });
    const target = Number.isFinite(video.duration) ? video.duration * 0.4 : 0;
    await new Promise<void>((res) => {
      video.onseeked = () => res();
      video.currentTime = target;
      setTimeout(res, 3000);
    });
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth || 1, video.videoHeight || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((video.videoWidth || 1024) * scale));
    canvas.height = Math.max(1, Math.round((video.videoHeight || 1024) * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not process this video.");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    return { dataUrl, base64: dataUrl.split(",")[1] ?? "", mimeType: "image/png" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function normalizeImage(file: File): Promise<NormalizedImage> {
  if (isVideoFile(file)) return videoFrame(file);
  const original = await readAsDataUrl(file);
  const type = file.type || "";

  if (MODEL_SAFE_TYPES.includes(type)) {
    return { dataUrl: original, base64: original.split(",")[1] ?? "", mimeType: type };
  }

  // Rasterize everything else through a canvas.
  const img = await loadImage(original);
  const maxSide = 2048;
  const width = img.naturalWidth || img.width || 1024;
  const height = img.naturalHeight || img.height || 1024;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process this image format.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/png");
  return { dataUrl, base64: dataUrl.split(",")[1] ?? "", mimeType: "image/png" };
}

export function downloadDataUrl(dataUrl: string, filename = "download.png") {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

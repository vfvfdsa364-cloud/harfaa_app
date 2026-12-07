export const IMAGE_BUDGETS = {
  portraitMaxPx: 360,
  portraitBytes: 95_000,
  docMaxPx: 960,
  docBytes: 240_000,
  dossierWidth: 720,
  dossierHeight: 960,
  dossierBytes: 190_000,
} as const;

export function canvasToBudgetJpeg(
  canvas: HTMLCanvasElement,
  maxBytes: number,
  qualities: readonly number[] = [0.7, 0.58, 0.48, 0.38, 0.3],
): string {
  let last = "";
  for (const q of qualities) {
    last = canvas.toDataURL("image/jpeg", q);
    if (last.length <= maxBytes) return last;
  }
  return last;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("لم يُقرأ الملف."));
    reader.readAsDataURL(file);
  });
}

function loadBitmap(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("لم تُفتح الصورة."));
    image.src = src;
  });
}

export async function shrinkImageToBudget(
  file: File | undefined,
  maxPx: number,
  maxBytes: number,
): Promise<string> {
  if (!file) return "";
  const data = await readDataUrl(file);
  const image = await loadBitmap(data);
  let limit = maxPx;
  let result = "";
  for (let pass = 0; pass < 3; pass += 1) {
    const scale = Math.min(1, limit / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    result = canvasToBudgetJpeg(canvas, maxBytes);
    if (result.length <= maxBytes) return result;
    limit = Math.max(240, Math.round(limit * 0.78));
  }
  return result;
}

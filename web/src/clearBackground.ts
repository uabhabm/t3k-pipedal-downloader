const SOLID = 235;
const RIM = 200;

/**
 * Makes the white background of a product photo transparent, so it sits on the app's dark page: near-white pixels
 * connected to the border are cleared, and the anti-aliased rim fades out. Light parts inside the object, such as a
 * white pickguard, are kept. Pictures whose border isn't mostly white come back unchanged.
 */
export async function clearWhiteBackground(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const { width: w, height: h } = bitmap;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const light = (p: number) => Math.min(px[p * 4], px[p * 4 + 1], px[p * 4 + 2]);

  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  const white = border.filter((p) => px[p * 4 + 3] > 200 && light(p) >= SOLID).length;
  if (white < border.length * 0.6) return file;

  const seen = new Uint8Array(w * h);
  const stack = border;
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    const l = light(p);
    if (l < RIM) continue;
    const alpha = l >= SOLID ? 0 : Math.round((255 * (SOLID - l)) / (SOLID - RIM));
    px[p * 4 + 3] = Math.min(px[p * 4 + 3], alpha);
    if (l < SOLID) continue;
    const x = p % w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (p >= w) stack.push(p - w);
    if (p < w * (h - 1)) stack.push(p + w);
  }
  ctx.putImageData(image, 0, 0);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), 'image/png'));
}

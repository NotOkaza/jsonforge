let cached = "";

export function missingUrl(): string {
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 2, 2);
  ctx.fillStyle = "#f800f8";
  ctx.fillRect(0, 0, 1, 1);
  ctx.fillRect(1, 1, 1, 1);
  cached = canvas.toDataURL();
  return cached;
}

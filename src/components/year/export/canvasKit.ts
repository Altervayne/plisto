/*
 * Small Canvas 2D helpers the year image painters share.
 */

/** Traces a rounded rectangle as the current path. */
export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Sets a shadow in image pixels. Canvas shadows ignore the transform, so they are scaled by hand. */
export function shadow(ctx: CanvasRenderingContext2D, color: string, blur: number, offsetY = 0): void {
  const k = ctx.getTransform().a;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * k;
  ctx.shadowOffsetY = offsetY * k;
}

/** Sets the font and its tracking, both in image pixels. */
export function setFont(ctx: CanvasRenderingContext2D, size: number, weight: number, family: string, tracking = 0): void {
  ctx.font = `${weight} ${size}px ${family}`;
  // Tracking is a newer canvas property; where it is missing the label is drawn untracked.
  if ("letterSpacing" in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${tracking}px`;
}

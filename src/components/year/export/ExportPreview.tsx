// -- Framework Imports --
import { useEffect, useRef, useState } from "react";

// -- Local Imports --
import { paintExport } from "./paintExport";

// -- Type Imports --
import type { ExportLook } from "./exportChoices";
import type { ExportContent } from "./exportContent";
import type { Composition } from "./exportLayout";
import type { PaintArt } from "./paintExport";

// -- Style Imports --
import styles from "./YearExportModal.module.css";

/**
 * The image as it will be saved, scaled to fit its well: the same painter on a smaller canvas, drawn at
 * the screen's pixel density so the preview stays sharp.
 */
export function ExportPreview({
  composition,
  content,
  look,
  art,
  label,
}: {
  composition: Composition;
  content: ExportContent;
  look: ExportLook;
  art: PaintArt;
  label: string;
}) {
  const wellRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const well = wellRef.current;
    if (!well) return;
    const measure = () => setRoom({ w: well.clientWidth, h: well.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(well);
    return () => observer.disconnect();
  }, []);

  const scale = room ? Math.min(room.w / composition.width, room.h / composition.height) : 0;
  const w = Math.floor(composition.width * scale);
  const h = Math.floor(composition.height * scale);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || scale <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    paintExport(ctx, composition, content, look, art);
  }, [composition, content, look, art, scale, w, h]);

  return (
    <div ref={wellRef} className={styles.well}>
      <canvas ref={canvasRef} className={styles.preview} style={{ width: w, height: h }} role="img" aria-label={label} />
    </div>
  );
}

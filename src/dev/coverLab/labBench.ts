/*
 * The cover lab's bench mode, per drawn type and size: the main-thread draw (with a one-pixel read so the
 * raster is flushed), one worker render end to end to a JPEG blob, and the whole type rendered at once
 * through the two-worker pool, as ms per cover.
 */

// -- Local Imports --
import { renderLibraryCover } from "../../components/covers/library/coverRenderer";
import { drawnCovers, type DrawFn } from "./labDraw";

const SIZES = [128, 256, 512];
const TITLE = "Concrete Orchard";

export interface BenchRow {
  type: string;
  size: number;
  covers: number;
  drawAvg: number;
  drawMax: number;
  workerAvg: number;
  workerMax: number;
  poolPerCover: number;
}

function stats(ms: number[]): [number, number] {
  return [ms.reduce((a, b) => a + b, 0) / ms.length, Math.max(...ms)];
}

function drawMs(draw: DrawFn, size: number): number {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const t = performance.now();
  draw(ctx, size, { title: TITLE });
  ctx.getImageData(0, 0, 1, 1);
  return performance.now() - t;
}

export async function runBench(typeId: string | null): Promise<BenchRow[]> {
  const all = drawnCovers(typeId);
  // Warm both workers and the fonts before anything is timed.
  await Promise.all(all.slice(0, 4).map((c) => renderLibraryCover({ coverId: c.id, size: 128, opts: { title: TITLE } })));
  const rows: BenchRow[] = [];
  for (const type of [...new Set(all.map((c) => c.typeId))]) {
    const covers = all.filter((c) => c.typeId === type);
    for (const size of SIZES) {
      const draw: number[] = [], worker: number[] = [];
      for (const cover of covers) {
        drawMs(cover.draw as DrawFn, size);
        draw.push(drawMs(cover.draw as DrawFn, size));
        const t = performance.now();
        await renderLibraryCover({ coverId: cover.id, size, opts: { title: TITLE } }, "interactive");
        worker.push(performance.now() - t);
      }
      const t = performance.now();
      await Promise.all(covers.map((c) => renderLibraryCover({ coverId: c.id, size, opts: { title: TITLE, seed: "bench" } })));
      const pool = (performance.now() - t) / covers.length;
      const [drawAvg, drawMax] = stats(draw), [workerAvg, workerMax] = stats(worker);
      rows.push({ type, size, covers: covers.length, drawAvg, drawMax, workerAvg, workerMax, poolPerCover: pool });
    }
  }
  return rows;
}

/*
 * The cover renderer's wait line: interactive requests (a picker tile, a preview) go before background ones
 * (filling the cache), each in arrival order.
 */

export type RenderPriority = "interactive" | "background";

export class RenderQueue<T> {
  private interactive: T[] = [];
  private background: T[] = [];

  push(item: T, priority: RenderPriority): void {
    (priority === "interactive" ? this.interactive : this.background).push(item);
  }

  shift(): T | undefined {
    return this.interactive.length > 0 ? this.interactive.shift() : this.background.shift();
  }

  get size(): number {
    return this.interactive.length + this.background.length;
  }
}

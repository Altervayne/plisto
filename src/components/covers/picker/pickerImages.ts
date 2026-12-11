/*
 * The picker's rendered images: one blob URL per cover and size, drawn through the renderer at interactive
 * priority and shared by every tile and the preview that ask for it. Disposing revokes every URL, and a
 * render that lands afterwards is revoked on arrival, so nothing outlives the picker.
 */

// -- Utils Imports --
import { renderLibraryCover } from "../library/coverRenderer";

// -- Type Imports --
import type { DrawOptions } from "../library/kit";

type Render = (coverId: string, size: number, opts: DrawOptions) => Promise<Blob>;

export interface UrlApi {
  create: (blob: Blob) => string;
  revoke: (url: string) => void;
}

const defaultRender: Render = (coverId, size, opts) => renderLibraryCover({ coverId, size, opts }, "interactive");
const defaultUrls: UrlApi = { create: (blob) => URL.createObjectURL(blob), revoke: (url) => URL.revokeObjectURL(url) };

export class PickerImages {
  private urls = new Map<string, string>();
  private asked = new Set<string>();
  private listeners = new Map<string, Set<() => void>>();
  private disposed = false;

  constructor(
    private opts: DrawOptions,
    private render: Render = defaultRender,
    private api: UrlApi = defaultUrls,
  ) {}

  private key(coverId: string, size: number): string {
    return `${coverId}@${size}`;
  }

  /** The URL once the render has landed, else undefined. */
  get(coverId: string, size: number): string | undefined {
    return this.urls.get(this.key(coverId, size));
  }

  /** Starts a render unless one was started already. A failed render stays blank. */
  request(coverId: string, size: number): void {
    const key = this.key(coverId, size);
    if (this.disposed || this.asked.has(key)) return;
    this.asked.add(key);
    this.render(coverId, size, this.opts).then(
      (blob) => {
        if (this.disposed) return;
        this.urls.set(key, this.api.create(blob));
        this.listeners.get(key)?.forEach((fn) => fn());
      },
      () => {},
    );
  }

  subscribe(coverId: string, size: number, fn: () => void): () => void {
    const key = this.key(coverId, size);
    const set = this.listeners.get(key) ?? new Set();
    set.add(fn);
    this.listeners.set(key, set);
    return () => set.delete(fn);
  }

  /** Revokes every URL and ignores any render still in flight. */
  dispose(): void {
    this.disposed = true;
    for (const url of this.urls.values()) this.api.revoke(url);
    this.urls.clear();
    this.listeners.clear();
  }
}

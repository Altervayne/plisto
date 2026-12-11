// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { PickerImages } from "./pickerImages";

function harness() {
  const renders: { id: string; size: number; resolve: (b: Blob) => void }[] = [];
  const revoked: string[] = [];
  let n = 0;
  const images = new PickerImages(
    { seed: "album:1", title: "T" },
    (id, size) => new Promise<Blob>((resolve) => renders.push({ id, size, resolve })),
    { create: () => `blob:${++n}`, revoke: (u) => revoked.push(u) },
  );
  return { images, renders, revoked };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("PickerImages", () => {
  it("renders a cover and size once and tells its subscribers when it lands", async () => {
    const { images, renders } = harness();
    let heard = 0;
    images.subscribe("c", 184, () => heard++);
    images.request("c", 184);
    images.request("c", 184);
    expect(renders).toHaveLength(1);
    expect(images.get("c", 184)).toBeUndefined();
    renders[0].resolve(new Blob());
    await flush();
    expect(images.get("c", 184)).toBe("blob:1");
    expect(heard).toBe(1);
  });

  it("keeps sizes apart", () => {
    const { images, renders } = harness();
    images.request("c", 184);
    images.request("c", 440);
    expect(renders).toHaveLength(2);
  });

  it("revokes every URL on dispose and drops a render that lands after", async () => {
    const { images, renders, revoked } = harness();
    images.request("a", 184);
    images.request("b", 184);
    renders[0].resolve(new Blob());
    await flush();
    images.dispose();
    renders[1].resolve(new Blob());
    await flush();
    expect(revoked).toEqual(["blob:1"]);
    expect(images.get("b", 184)).toBeUndefined();
  });
});

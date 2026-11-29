// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { favouritesOpenedOverPlaylist, playlistOpener } from "./favouritesRouting";

describe("playlistOpener", () => {
  it("closes Favourites in the same call that opens a playlist", () => {
    const calls: string[] = [];
    const open = playlistOpener(
      (next) => calls.push(`playlist:${String(next)}`),
      () => calls.push("favourites:closed"),
    );
    open(7);
    expect(calls).toEqual(["favourites:closed", "playlist:7"]);
  });

  it("leaves Favourites alone when the playlist closes", () => {
    const closeFavourites = vi.fn();
    const open = playlistOpener(() => {}, closeFavourites);
    open(null);
    expect(closeFavourites).not.toHaveBeenCalled();
  });
});

describe("favouritesOpenedOverPlaylist", () => {
  it("is true only on the open transition while a playlist is open (See all from Home)", () => {
    expect(favouritesOpenedOverPlaylist(false, true, 7)).toBe(true);
    expect(favouritesOpenedOverPlaylist(true, true, 7)).toBe(false);
    expect(favouritesOpenedOverPlaylist(false, true, null)).toBe(false);
    expect(favouritesOpenedOverPlaylist(false, false, 7)).toBe(false);
  });
});

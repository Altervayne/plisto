// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { SleeveLeftPage } from "./SleeveLeftPage";
import { sleeveCredits } from "./sleeveCredits";
import { sleeveHistory } from "./sleeveHistory";
import { createT } from "../../../../i18n";

const en = createT("en");
const secs = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime() / 1000;
const now = new Date(2026, 11, 20, 12).getTime();

const credits = sleeveCredits({
  artist: "Ines Valcourt",
  genre: "Ambient",
  credits: { composers: ["Ines Valcourt"], labels: ["Hollow Pine"], unread: 0 },
  pending: false,
  t: en,
});

const page = (history: Parameters<typeof sleeveHistory>[0]["history"], ratings = [{ favourite: true, stars: 4 }]) =>
  renderToStaticMarkup(
    <SleeveLeftPage
      title="Glass Garden"
      byline="Ines Valcourt - 2024"
      coverSrc={null}
      credits={credits}
      history={sleeveHistory({ history, filedAt: 0, ratings, t: en, locale: "en", nowMs: now })}
      onTurnBack={() => {}}
    />,
  );

/** The visible text of the markup, tags dropped. */
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("SleeveLeftPage", () => {
  it("reads a never played album as a kind sentence over its added date", () => {
    const html = page({ added_at: secs(2026, 12, 5), first_played_at: null, last_played_at: null, plays: 0 }, [
      { favourite: false, stars: 0 },
    ]);
    const shown = text(html);
    expect(shown).toContain("Not played yet Press play to start its story.");
    expect(shown).toContain("Added 5 Dec 2026");
    expect(shown).not.toContain("First played");
    expect(shown).not.toContain("0 times");
  });

  it("lays out a full history under the credits", () => {
    const html = page({
      added_at: secs(2024, 3, 14),
      first_played_at: secs(2024, 3, 16),
      last_played_at: secs(2026, 12, 17),
      plays: 23,
    });
    const shown = text(html);
    expect(shown).toContain(
      "Credits Artist Ines Valcourt Composer Ines Valcourt Genre Ambient Label Hollow Pine Your history",
    );
    expect(shown).toContain(
      "Added 14 Mar 2024 First played 16 Mar 2024 Played 23 times Hearts 1 of 1 Stars 4 average Last played Thursday",
    );
    expect(shown).not.toContain("Not played yet");
    expect(html).toContain('aria-label="Turn back"');
  });

  it("holds a credit row while the files are read", () => {
    const pending = sleeveCredits({ artist: "Ines Valcourt", genre: null, credits: null, pending: true, t: en });
    const html = renderToStaticMarkup(
      <SleeveLeftPage
        title="Glass Garden"
        byline=""
        coverSrc={null}
        credits={pending}
        history={{ never: false, rows: [] }}
        onTurnBack={() => {}}
      />,
    );
    expect(html.match(/aria-busy="true"/g)).toHaveLength(2);
  });
});

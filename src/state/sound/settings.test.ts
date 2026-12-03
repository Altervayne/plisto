// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  BANDS,
  defaultSoundSettings,
  parseSoundSettings,
  serializeSoundSettings,
  type Levelling,
  type LevellingMode,
} from "./settings";

const FLAT = [0, 0, 0, 0, 0, 0, 0, 0];

interface Case {
  name: string;
  raw: string;
  on: boolean;
  preset: string | null;
  gains: number[];
  preampDb: number;
  levelling: Levelling;
  levellingMode: LevellingMode;
}

// The same table runs in src-tauri/src/sound_settings.rs; keep the two in step. The levelling_mode
// cases are front-end only: Rust never reads that key.
const CASES: Case[] = [
  {
    name: "full blob",
    raw: '{"v":1,"eq":{"on":true,"preset":"rock","gains":[1,2,3,-1,-2,-3,4,5]},"preamp_db":-3,"levelling":"track"}',
    on: true,
    preset: "rock",
    gains: [1, 2, 3, -1, -2, -3, 4, 5],
    preampDb: -3,
    levelling: "track",
    levellingMode: "track",
  },
  {
    name: "version mismatch",
    raw: '{"v":2,"eq":{"on":true,"preset":"rock","gains":[1,2,3,4,5,6,7,8]},"preamp_db":-3,"levelling":"track"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 0,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "missing version",
    raw: '{"eq":{"on":true,"gains":[1,2,3,4,5,6,7,8]},"preamp_db":-3,"levelling":"track"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 0,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "wrong gains length",
    raw: '{"v":1,"eq":{"on":true,"preset":"rock","gains":[1,2,3]},"preamp_db":-3,"levelling":"track"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: -3,
    levelling: "track",
    levellingMode: "track",
  },
  {
    name: "non-finite gain",
    raw: '{"v":1,"eq":{"on":true,"preset":"rock","gains":[1,2,null,4,5,6,7,8]},"preamp_db":2,"levelling":"off"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 2,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "gains clamp",
    raw: '{"v":1,"eq":{"on":true,"preset":null,"gains":[99,-99,12,-12,0,0,0,0]},"preamp_db":0,"levelling":"off"}',
    on: true,
    preset: null,
    gains: [12, -12, 12, -12, 0, 0, 0, 0],
    preampDb: 0,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "preamp clamps high",
    raw: '{"v":1,"eq":{"on":false,"gains":[0,0,0,0,0,0,0,0]},"preamp_db":40,"levelling":"off"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 6,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "preamp clamps low",
    raw: '{"v":1,"eq":{"on":false,"gains":[0,0,0,0,0,0,0,0]},"preamp_db":-40,"levelling":"off"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: -12,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "album",
    raw: '{"v":1,"eq":{"on":true,"gains":[0,0,0,0,0,0,0,0]},"preamp_db":1,"levelling":"album"}',
    on: true,
    preset: null,
    gains: FLAT,
    preampDb: 1,
    levelling: "album",
    levellingMode: "album",
  },
  {
    name: "smart",
    raw: '{"v":1,"eq":{"on":true,"gains":[0,0,0,0,0,0,0,0]},"preamp_db":1,"levelling":"smart"}',
    on: true,
    preset: null,
    gains: FLAT,
    preampDb: 1,
    levelling: "smart",
    levellingMode: "smart",
  },
  {
    name: "unknown levelling word",
    raw: '{"v":1,"eq":{"on":true,"gains":[0,0,0,0,0,0,0,0]},"preamp_db":1,"levelling":"loud"}',
    on: true,
    preset: null,
    gains: FLAT,
    preampDb: 1,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "off remembers the stored mode",
    raw: '{"v":1,"levelling":"off","levelling_mode":"album"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 0,
    levelling: "off",
    levellingMode: "album",
  },
  {
    name: "junk stored mode reads smart",
    raw: '{"v":1,"levelling":"off","levelling_mode":"loud"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 0,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "an active mode wins over the stored one",
    raw: '{"v":1,"levelling":"track","levelling_mode":"album"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 0,
    levelling: "track",
    levellingMode: "track",
  },
  {
    name: "missing fields",
    raw: '{"v":1}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 0,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "missing eq keeps the other fields",
    raw: '{"v":1,"preamp_db":-2,"levelling":"track"}',
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: -2,
    levelling: "track",
    levellingMode: "track",
  },
  {
    name: "empty string",
    raw: "",
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 0,
    levelling: "off",
    levellingMode: "smart",
  },
  {
    name: "unparsable json",
    raw: "{not json",
    on: false,
    preset: null,
    gains: FLAT,
    preampDb: 0,
    levelling: "off",
    levellingMode: "smart",
  },
];

describe("parseSoundSettings", () => {
  it.each(CASES)("$name", (c) => {
    const got = parseSoundSettings(c.raw);
    expect(got.eq.on).toBe(c.on);
    expect(got.eq.preset).toBe(c.preset);
    expect(got.eq.gains).toEqual(c.gains);
    expect(got.preampDb).toBe(c.preampDb);
    expect(got.levelling).toBe(c.levelling);
    expect(got.levellingMode).toBe(c.levellingMode);
  });

  it("round-trips through the wire form", () => {
    const settings = {
      eq: { on: true, preset: "vocal", gains: [1.5, 0, -2, 3, 0.5, -1, 2, 4] },
      preampDb: -4.5,
      levelling: "track" as const,
      levellingMode: "track" as const,
    };
    expect(parseSoundSettings(serializeSoundSettings(settings))).toEqual(settings);
  });

  it("keeps the remembered mode while levelling is off", () => {
    const settings = {
      ...defaultSoundSettings(),
      levellingMode: "album" as const,
    };
    expect(parseSoundSettings(serializeSoundSettings(settings))).toEqual(settings);
    expect(JSON.parse(serializeSoundSettings(settings)).levelling_mode).toBe("album");
  });

  it("defaults to bypassed, flat, preamp 0, levelling off", () => {
    expect(defaultSoundSettings()).toEqual({
      eq: { on: false, preset: null, gains: FLAT },
      preampDb: 0,
      levelling: "off",
      levellingMode: "smart",
    });
  });
});

describe("BANDS", () => {
  it("lists the eight bands low to high with shelves at the ends", () => {
    expect(BANDS.map((b) => b.freqHz)).toEqual([60, 150, 400, 1000, 2400, 5000, 9000, 14000]);
    expect(BANDS[0].kind).toBe("lowShelf");
    expect(BANDS[7].kind).toBe("highShelf");
  });
});

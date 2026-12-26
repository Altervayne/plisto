/*
 * The name rules of the genre vocabulary: the alike key, which only makes suggestions and never decides
 * that two names are one genre, the names that are no genre at all, and the two orders.
 */

// -- Utils Imports --
import { fold } from "../../lib/fold";

// -- Type Imports --
import type { GenreRow } from "../../types";

export interface NameKeys {
  /** Empty when the name holds no letter or digit; an empty key matches nothing. */
  alike: string;
  words: string[];
  /** The words in alphabetical order. */
  order: string;
  /** The alike key without the text in brackets. */
  bare: string;
  /** The alike key with doubled letters written once. */
  single: string;
}

/** Accents drop on Latin and Greek letters only: in kana and Cyrillic the same marks make another letter. */
function dropAccents(folded: string): string {
  return folded
    .normalize("NFD")
    .replace(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, "$1")
    .normalize("NFC");
}

function wordKey(word: string): string {
  if (word === "and" || word === "et") return "n";
  const plural = /^\p{L}{4,}s$/u.test(word) && !word.endsWith("ss") && word !== "blues";
  return plural ? word.slice(0, -1) : word;
}

function wordsOf(name: string): string[] {
  return dropAccents(fold(name))
    .replace(/&/g, " n ")
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean)
    .map(wordKey);
}

/** The form two spellings of one genre share: "Hip-Hop" and "hiphop", "R&B" and "RnB". */
export function alikeKey(name: string): string {
  return wordsOf(name).join("");
}

export function nameKeys(name: string): NameKeys {
  const words = wordsOf(name);
  const alike = words.join("");
  return {
    alike,
    words,
    order: [...words].sort().join(" "),
    bare: alikeKey(name.replace(/\([^)]*\)|\[[^\]]*\]/g, " ")),
    single: alike.replace(/(.)\1+/gu, "$1"),
  };
}

const JUNK_WORDS = "unknown|other|misc|genre|none|default|divers|inconnu|sans genre|n/a|no genre";
const JUNK = new RegExp(`^(?:[([]?\\d+[)\\]]?|\\d+ ?kbps|track ?\\d+|${JUNK_WORDS})$`);

/** True when the whole name is a number, a bitrate, a track number or a filler word. */
export function isJunk(name: string): boolean {
  return JUNK.test(fold(name));
}

/** Alphabetical, with accents and case only as a tie-break. */
export function byName(a: GenreRow, b: GenreRow): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.name.localeCompare(b.name) || a.id - b.id;
}

/** Most tracks first, then alphabetical: the first one is the name a merge keeps. */
export function byUse(a: GenreRow, b: GenreRow): number {
  return b.track_count - a.track_count || byName(a, b);
}

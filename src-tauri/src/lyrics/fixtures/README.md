# Lyrics fixtures

Small LRC files with invented text, read by tests through `include_bytes!`. Lines end in LF unless noted. The last column is the decoded first line (without its line ending).

| File | Covers | First line |
| --- | --- | --- |
| `offset_positive.lrc` | `[offset:+500]` after two ID lines | `[ti:Harbor Lights]` |
| `offset_negative.lrc` | `[offset:-500]` after two ID lines | `[ti:Harbor Lights]` |
| `stamp_mmss.lrc` | `[mm:ss]` stamps | `[00:05]Opening line` |
| `stamp_ms3.lrc` | `[mm:ss.xxx]` stamps | `[00:05.250]Opening line` |
| `stamp_colon.lrc` | `[mm:ss:xx]` stamps | `[00:05:25]Opening line` |
| `minutes_over_99.lrc` | minutes 99, 100 and 125 | `[00:10.00]Short line` |
| `multi_stamp.lrc` | two and three stamps on one line | `[00:12.00][01:30.00]Chorus line one` |
| `enhanced_words.lrc` | `<mm:ss.xx>` word stamps, plus one plain line | `[00:10.00]<00:10.00>Walking <00:10.60>past <00:11.10>the <00:11.40>harbor` |
| `unsorted.lrc` | lines out of time order | `[00:30.00]Third in time` |
| `empty_timed.lrc` | empty timed lines (gaps), one mid-file and one last | `[00:05.00]Before the gap` |
| `crlf.lrc` | CRLF line endings | `[00:05.00]Line one` |
| `lf.lrc` | LF line endings | `[00:05.00]Line one` |
| `utf8_nobom.lrc` | UTF-8, no BOM, non-ASCII text | `[00:05.00]Café lights over the quay` (e acute) |
| `utf8_bom.lrc` | same text, UTF-8 BOM `EF BB BF` | same as above, BOM not part of the text |
| `utf16le.lrc` | same text, UTF-16 LE with BOM `FF FE` | same as above |
| `utf16be.lrc` | same text, UTF-16 BE with BOM `FE FF` | same as above |
| `cp1252.lrc` | Windows-1252, CRLF, bytes in `0x80-0x9F` (right quote `0x92`, euro `0x80`, dashes), a-grave and u-umlaut | `[ti:Lumière d’automne]` |
| `gbk.lrc` | GBK, Simplified Chinese, CRLF | `[ti:` + 4 hanzi for "harbor's light" (`BA A3 B8 DB B5 C4 B5 C6`) + `]` |
| `big5.lrc` | Big5, Traditional Chinese, CRLF | same title in Traditional form (`AE FC B4 E4 AA BA BF 4F`) |
| `sjis.lrc` | Shift-JIS, Japanese kana and kanji, CRLF | `[ti:` + hiragana/kanji title (`8D 60 82 CC 82 A0 82 A9 82 E8`) + `]` |

Notes:
- `é` style escapes in this table stand for the character; the files hold the real bytes.
- The four legacy files carry 6 to 7 lines so an encoding guess has enough bytes. A two-line file is not a fair test of guessing.
- GBK, Big5 and Shift-JIS bytes were written by a script that inverts node's decoders (node ships no encoders for them), and every file was decoded back to its source text as a check.

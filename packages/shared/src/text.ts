/**
Text helpers both ends of the bridge need.

A name the reader sees is interpolated into an HTML title or stored as
Telegram file metadata; either way a control character in it is not text.
The rule is the same in both places, so it lives here instead of in the two
modules that happen to need it.
*/

/**
Removes C0 and C1 control characters, keeping everything else as written.

Whitespace survives (the caller trims it if it wants to); only characters a
reader cannot see and that would corrupt a log line, a title or a file name
are dropped.
*/
export function stripControlCharacters(value: string): string {
  // C0 (0x00-0x1f) and DEL (0x7f); code points above it, including CJK and
  // emoji, pass through untouched. Written code point by code point because
  // a range literal here is a control-character regex by intent.
  let result = '';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) result += character;
  }
  return result;
}

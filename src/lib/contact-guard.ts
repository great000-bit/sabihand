/**
 * Anti-bypass contact-detection guard for Sabihand chat, feeds, open jobs, and profile fields.
 * Detects Nigerian phone numbers (standard, spaced, asterisk/punctuation-split, lookalike letters,
 * word-spelled digits, multi-line lists), emails, messaging apps, and social handles while allowing
 * legitimate Naira prices, dates, and quantities.
 */

export interface ContactCheck {
  blocked: boolean;
  reason: string | null;
}

export const CONTACT_BLOCK_MESSAGE =
  "This contains contact information (phone number, email, or external handle). Keep all communication and payments inside Sabihand so you stay protected.";

const NUMBER_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  naught: "0",
  nought: "0",
  nil: "0",
  one: "1",
  won: "1",
  two: "2",
  three: "3",
  tree: "3",
  four: "4",
  for: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  ate: "8",
  nine: "9",
  niner: "9",
};

/** Normalises Unicode fullwidth digits and circled digits to ASCII 0-9. */
function normaliseUnicodeDigits(input: string): string {
  return input
    .replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xff10 + 48))
    .replace(/[\u2460-\u2468]/g, (c) => String(c.charCodeAt(0) - 0x2460 + 1))
    .replace(/\u24EA/g, "0")
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "");
}

/**
 * Strips legitimate prices, measurements, and dates before digit-concatenation so adjacent numbers
 * like "₦50,000 and ₦80,000" or "2026-11-29" never accidentally look like a phone number.
 */
function stripSafeNumbers(input: string): string {
  return input
    .replace(/(?:₦|ngn)\s*\d[\d,]*(?:\.\d{1,2})?\s*k?\b/gi, " ")
    .replace(/\b\d[\d,]*(?:\.\d{1,2})?\s*(?:naira|ngn|kobo)\b/gi, " ")
    .replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, " ")
    .replace(/\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g, " ")
    .replace(/\b\d+(?:\.\d+)?\s*(?:mm|cm|km|ft|inch|inches|kg|watts?|kva|hp|amps?|volts?|sqm|hrs?|hours?|days?|weeks?)\b/gi, " ");
}

/**
 * Maps lookalike letters ONLY inside numeric/obfuscated chunks (tokens containing at least one digit
 * or isolated 1-char segments in a phone-like sequence) so ordinary prose words are never corrupted.
 */
function mapLookalikesInNumericTokens(input: string): string {
  const mapChar = (ch: string) => {
    switch (ch) {
      case "o":
      case "O":
        return "0";
      case "l":
      case "I":
      case "|":
        return "1";
      case "z":
      case "Z":
        return "2";
      case "s":
      case "S":
        return "5";
      case "b":
      case "B":
        return "8";
      case "g":
        return "9";
      default:
        return ch;
    }
  };
  return input
    .split(/(\s+)/)
    .map((tok) => {
      if (!tok.trim()) return tok;
      // Token has digits + separators + optional lookalikes (e.g., "o8o3-123-4567", "08O*3I2*3456")
      if (/\d/.test(tok) && /^[+\d()*._\-/\\,•·oOlI|zZsSbBg]+$/.test(tok)) {
        return [...tok].map(mapChar).join("");
      }
      // Single "o"/"O" between digits or number words (handled in word pass too)
      return tok;
    })
    .join("");
}

/** Converts English/Pidgin number-word sequences (including "double zero", "o eight o") into digits. */
function wordsToDigits(input: string): string {
  const tokens = input.toLowerCase().split(/([^a-z0-9+]+)/);
  const out: string[] = [];
  const isDigitTok = (t: string | undefined) =>
    Boolean(t && (/^\d+$/.test(t) || t in NUMBER_WORDS || t === "o"));

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!t) continue;
    if ((t === "double" || t === "triple") && i + 2 < tokens.length) {
      const nextWord = tokens[i + 2];
      const d = NUMBER_WORDS[nextWord] ?? (/^\d$/.test(nextWord) ? nextWord : null);
      if (d) {
        out.push(d.repeat(t === "triple" ? 3 : 2));
        i += 2;
        continue;
      }
    }
    if (t === "o") {
      // Only treat standalone "o" as 0 when adjacent to a digit or number word
      const prev = tokens[i - 2];
      const next = tokens[i + 2];
      if (isDigitTok(prev) || isDigitTok(next)) {
        out.push("0");
        continue;
      }
    }
    if (t in NUMBER_WORDS) {
      // Avoid converting "for" / "ate" / "won" / "tree" unless adjacent to another digit/number-word
      if (t === "for" || t === "ate" || t === "won" || t === "tree") {
        const prev = tokens[i - 2];
        const next = tokens[i + 2];
        if (isDigitTok(prev) || isDigitTok(next)) {
          out.push(NUMBER_WORDS[t]);
          continue;
        }
      } else {
        out.push(NUMBER_WORDS[t]);
        continue;
      }
    }
    out.push(t);
  }
  return out.join("");
}

/** Checks whether a compact digit string contains a Nigerian phone number (local 070/080/081/090/091/071 or 234). */
function hasNigerianDigits(compactDigits: string): boolean {
  if (/0(?:70|80|81|90|91|71)\d{8}/.test(compactDigits)) return true;
  if (/234(?:70|80|81|90|91|71)\d{8}/.test(compactDigits)) return true;
  return false;
}

/**
 * Also catches list/bullet/newline splits where someone writes:
 *   "- 0803\n- 123\n- 4567" or "1. 0803\n2. 1234\n3. 567"
 * by stripping numbered list prefixes ("1.", "2)", etc.) at line starts before digit extraction.
 */
function stripListPrefixes(input: string): string {
  return input.replace(/^[ \t]*(?:\d{1,2}[.)]|[-*•])[ \t]+/gm, " ");
}

const CONTACT_PATTERNS: { re: RegExp; reason: string }[] = [
  // Emails & obfuscated emails ("name at gmail dot com", "name [at] yahoo.com")
  { re: /[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+\.[a-z]{2,}/i, reason: "email" },
  { re: /\b[a-z0-9._%+-]+\s*(?:\[at\]|\(at\)|\bat\b)\s*[a-z0-9-]+\s*(?:\[dot\]|\(dot\)|\bdot\b|\.)\s*(?:com|ng|org|net|co|io|uk)\b/i, reason: "email" },
  // Messaging apps, external links, and social contact hints
  { re: /\b(?:whats\s*app|wats\s*app|whtsapp|wh[a@]tsapp|wa\.me|t\.me|telegram|signal\s+me|viber|snapchat|fb\.com|facebook|tiktok|instagram|insta\b)\b/i, reason: "messaging_app" },
  { re: /\b(?:ig|insta|tg|wa|fb)\s*[:=-]\s*@?[a-z0-9._]{3,}/i, reason: "social_handle" },
  { re: /https?:\/\/\S+|www\.[a-z0-9-]+\.[a-z]{2,}/i, reason: "url" },
  { re: /\b(?:dm|message|chat|ping|reach|text|call|buzz|hit)\s+(?:me|us)\s+(?:on|at|via)\s+@[a-z0-9._]{2,}/i, reason: "social_handle" },
  // Explicit 10-11 digit phone / bank account prompts
  { re: /\b(?:call|phone|dial|whatsapp|text|reach|contact|number|no|line|acct|account)\b[^.!?\n]{0,25}\b(?:0\d{9,10}|\+?234\d{10})\b/i, reason: "phone_cue" },
];

export function containsContactInfo(raw: string): ContactCheck {
  if (!raw || !raw.trim()) return { blocked: false, reason: null };

  const unicodeNorm = normaliseUnicodeDigits(raw);

  // 1. Check direct email, social app, handle, and link patterns
  for (const { re, reason } of CONTACT_PATTERNS) {
    if (re.test(unicodeNorm)) return { blocked: true, reason: CONTACT_BLOCK_MESSAGE || reason };
  }

  // 2. Clean out legitimate prices, dates, measurements, and bullet list prefixes
  const cleaned = stripSafeNumbers(stripListPrefixes(unicodeNorm));

  // 3. Apply lookalike letter->digit mapping inside numeric/obfuscated tokens
  const lookalikeFixed = mapLookalikesInNumericTokens(cleaned);

  // 4. Convert number words ("zero eight zero three...") into digits
  const wordConverted = wordsToDigits(lookalikeFixed);

  // 5. Collapse separators between digits (spaces, dashes, dots, asterisks, slashes, underscores, parens, commas, newlines)
  const digitsOnly = wordConverted.replace(/\D+/g, "");
  if (hasNigerianDigits(digitsOnly)) {
    return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }

  // 6. Catch international phone numbers with explicit + prefix (e.g. +44..., +1..., +234...) >= 10 digits
  if (/\+\s*\d[\d\s\-.*_/()]{8,16}\d/.test(lookalikeFixed)) {
    return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }

  // 7. Catch partial Nigerian prefix + 4-7 digits paired with explicit call/text/reach intent ("call 0803 1234", "first 4: 0803")
  if (/\b(?:call|phone|text|buzz|dial|reach|number|digit|digits|first|last)\b[^.!?\n]{0,20}\b0(?:70|80|81|90|91|71)\d{2,}\b/i.test(wordConverted.replace(/[\s\-.*_/]+/g, " "))) {
    return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }

  return { blocked: false, reason: null };
}

export function assertNoContactInfo(raw: string, fieldLabel?: string): void {
  const check = containsContactInfo(raw);
  if (check.blocked) {
    throw new Error(
      fieldLabel
        ? `${fieldLabel} cannot contain contact information (phone number, email, or external handle).`
        : CONTACT_BLOCK_MESSAGE,
    );
  }
}

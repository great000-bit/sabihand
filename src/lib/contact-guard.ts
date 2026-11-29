/**
 * Anti-bypass contact-detection guard for Sabihand chat, feeds, open jobs, and profile fields.
 *
 * Defends against:
 * 1. Standard, spaced, and +234 Nigerian phone numbers
 * 2. Prefix omission ("drop the zero": 803 123 4567, 812-456-7890)
 * 3. Spelled-out digits & Pidgin phrasing ("zero eight zero 3...", "oh-eight-one", "double four")
 * 4. Visual homoglyphs (O/o->0, I/l/!->1, Z->2, E->3, S/$->5, B->8) & Cyrillic/Greek confusables
 * 5. Noise, emoji, bracket, dot, and asterisk injection (0.8.0.3..., 080🔥312🔥34567)
 * 6. Math & riddles ("0803 100+23 4567", "08031234560 change the last zero to 7")
 * 7. Invisible Unicode, zero-width chars, and Unicode Tag characters (U+E0000–U+E007F) via NFKC + stripping
 * 8. Multi-message splitting (sliding-window concatenation across last 2–5 sender messages)
 * 9. Email evasion: symbol substitution ([at], dot co dot uk), spacing/newlines, Cyrillic spoofing,
 *    leetspeak/phonetic providers (gmai1.com, g-m-a-i-l.c0m, gee-mail.com), implicit providers
 *    ("send to chinedu on g-mail"), and social bio cross-referencing ("same username on IG/X, link in bio")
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

const CONFUSABLES: Record<string, string> = {
  // Cyrillic lookalikes
  "\u0430": "a", "\u0410": "A",
  "\u0432": "b", "\u0412": "B",
  "\u0435": "e", "\u0415": "E", "\u0451": "e", "\u0401": "E",
  "\u0437": "3", "\u0417": "3",
  "\u0456": "i", "\u0406": "I", "\u0457": "i", "\u0407": "I",
  "\u043a": "k", "\u041a": "K",
  "\u043c": "m", "\u041c": "M",
  "\u043d": "h", "\u041d": "H",
  "\u043e": "o", "\u041e": "O",
  "\u0440": "p", "\u0420": "P",
  "\u0441": "c", "\u0421": "C",
  "\u0442": "t", "\u0422": "T",
  "\u0443": "y", "\u0423": "Y",
  "\u0445": "x", "\u0425": "X",
  "\u0455": "s", "\u0405": "S",
  "\u0458": "j", "\u0408": "J",
  // Greek lookalikes
  "\u03b1": "a", "\u0391": "A",
  "\u03b2": "b", "\u0392": "B",
  "\u03b5": "e", "\u0395": "E",
  "\u03b9": "i", "\u0399": "I",
  "\u03ba": "k", "\u039a": "K",
  "\u03bc": "m", "\u039c": "M",
  "\u03bd": "v", "\u039d": "N",
  "\u03bf": "o", "\u039f": "O",
  "\u03c1": "p", "\u03a1": "P",
  "\u03c4": "t", "\u03a4": "T",
  "\u03c5": "y", "\u03a5": "Y",
  "\u03c7": "x", "\u03a7": "X",
};

/**
 * Strips invisible characters (zero-width spaces, directional marks, soft hyphens, Unicode tag chars U+E0000–U+E007F),
 * runs NFKC compatibility normalization, folds Latin combining accents, and maps Cyrillic/Greek homoglyphs.
 */
export function normaliseUnicode(input: string): string {
  const withoutInvisible = input
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u034F\u061C\u180E]/g, "")
    .replace(/[\u{E0000}-\u{E007F}]/gu, "")
    .replace(/[\u2460-\u2468]/g, (c) => String(c.charCodeAt(0) - 0x2460 + 1))
    .replace(/\u24EA/g, "0");

  const nfkc = withoutInvisible.normalize("NFKC");
  const foldedAccents = nfkc.normalize("NFD").replace(/\p{M}/gu, "");
  return foldedAccents.replace(/[\u0370-\u04FF]/g, (ch) => CONFUSABLES[ch] ?? ch);
}

/**
 * Strips legitimate prices, dates, and measurements before digit-concatenation so adjacent numbers
 * like "₦50,000 and ₦80,000" or "2026-11-29" never accidentally look like a phone number.
 */
function stripSafeNumbers(input: string): string {
  return input
    .replace(/(?:₦|ngn)\s*\d[\d,]*(?:\.\d{1,2})?\s*k?\b/gi, " ")
    .replace(/\b\d[\d,]*(?:\.\d{1,2})?\s*(?:naira|ngn|kobo)\b/gi, " ")
    .replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, " ")
    .replace(/\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g, " ")
    .replace(/\b\d+(?:\.\d+)?\s*(?:mm|cm|km|ft|inch|inches|kg|watts?|kva|kw|hp|amps?|volts?|v|sqm|hrs?|hours?|mins?|minutes?|days?|weeks?)\b/gi, " ");
}

/**
 * Resolves inline arithmetic obfuscation like "100+23" or "(200 - 77)" inside phone strings,
 * without mangling standard hyphen-separated phone blocks like "0701-555-8899".
 */
function resolveInlineMath(input: string): string {
  return input.replace(/(\d{1,4})(\s*\+\s*|\s+-\s+)(\d{1,4})/g, (full, aStr: string, op: string, bStr: string) => {
    const a = Number(aStr);
    const b = Number(bStr);
    const val = op.includes("+") ? a + b : a - b;
    if (!Number.isFinite(val) || val < 0 || val > 9999) return full;
    return String(val);
  });
}

function mapLookalikeChar(ch: string): string {
  switch (ch) {
    case "o":
    case "O":
      return "0";
    case "l":
    case "I":
    case "|":
    case "!":
      return "1";
    case "z":
    case "Z":
      return "2";
    case "E":
    case "e":
      return "3";
    case "s":
    case "S":
    case "$":
      return "5";
    case "b":
    case "B":
      return "8";
    case "g":
      return "9";
    default:
      return ch;
  }
}

/**
 * Maps lookalike letters/symbols (0->O/o, 1->I/l/!, 3->E, 5->S/$, 8->B) inside numeric or obfuscated phone chunks
 * and isolated homoglyph tokens adjacent to digit chunks (e.g., "O 8 O 3 - S S 5 - ! 2 E 4").
 */
function mapLookalikesInNumericTokens(input: string): string {
  const parts = input.split(/(\s+|[-.*_/\\,()[\]{}]+|\p{Extended_Pictographic}+)/u);
  const isLookalikeOnly = (tok: string) => /^[OoIl|!ZzESs$Bbg]+$/.test(tok) && tok.length <= 4;
  const hasDigit = (tok: string) => /\d/.test(tok);

  // Build non-separator token index for context checks
  const wordIdxs: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p && !/^(\s+|[-.*_/\\,()[\]{}]+|\p{Extended_Pictographic}+)$/u.test(p)) {
      wordIdxs.push(i);
    }
  }

  for (let wi = 0; wi < wordIdxs.length; wi++) {
    const idx = wordIdxs[wi];
    const tok = parts[idx];
    if (hasDigit(tok) && /^[+\dOoIl|!ZzEeSs$Bbg]+$/.test(tok)) {
      parts[idx] = [...tok].map(mapLookalikeChar).join("");
      continue;
    }
    // Check isolated homoglyph token adjacent (within 2 words) to a digit-containing token
    if (isLookalikeOnly(tok)) {
      const prev1 = wi > 0 ? parts[wordIdxs[wi - 1]] : "";
      const prev2 = wi > 1 ? parts[wordIdxs[wi - 2]] : "";
      const next1 = wi + 1 < wordIdxs.length ? parts[wordIdxs[wi + 1]] : "";
      const next2 = wi + 2 < wordIdxs.length ? parts[wordIdxs[wi + 2]] : "";
      const nearDigit = [prev1, prev2, next1, next2].some((n) => hasDigit(n) && /^[+\dOoIl|!ZzEeSs$Bbg]+$/.test(n));
      if (nearDigit) {
        parts[idx] = [...tok].map(mapLookalikeChar).join("");
      }
    }
  }
  return parts.join("");
}

/** Converts English/Pidgin number-word sequences (including "double four", "triple seven", "o eight one") into digits. */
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
      const prev = tokens[i - 2];
      const next = tokens[i + 2];
      if (isDigitTok(prev) || isDigitTok(next)) {
        out.push("0");
        continue;
      }
    }
    if (t in NUMBER_WORDS) {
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

/** Checks whether a compact digit string contains a Nigerian phone number (local 11-digit, 234..., or drop-zero 10-digit). */
function hasNigerianDigits(compactDigits: string): boolean {
  if (/0(?:70|80|81|90|91|71)\d{8}/.test(compactDigits)) return true;
  if (/234(?:70|80|81|90|91|71)\d{8}/.test(compactDigits)) return true;
  // Drop-the-zero trick (10 digits starting with valid Nigerian mobile prefixes)
  if (/(?:70[1-9]|80[2-9]|81[0-8]|90[1-9]|91[1-6]|71\d)\d{7}/.test(compactDigits)) return true;
  return false;
}

/** Strips bullet/numbered list prefixes ("1. 0803", "- 0803") at line starts before digit extraction. */
function stripListPrefixes(input: string): string {
  return input.replace(/^[ \t]*(?:\d{1,2}[.)]|[-*•])[ \t]+/gm, " ");
}

/** Normalises the domain side of an email so leetspeak/phonetic tricks (gmai1.com, g-m-a-i-l.c0m, gee-mail.com) are caught. */
function normaliseEmailDomain(domainRaw: string): string {
  const clean = domainRaw
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/-/g, "")
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/5/g, "s")
    .replace(/geemail/g, "gmail");
  return clean;
}

/** Detects direct, spaced, bracketed ([at]/[dot]), multi-dot (.co.uk), and leetspeak/phonetic email addresses. */
function hasObfuscatedEmail(norm: string): boolean {
  // 1. De-space around explicit @ and .
  const despaced = norm.replace(/\s*@\s*/g, "@").replace(/\s*\.\s*/g, ".");
  const directMatches = despaced.matchAll(/([a-z0-9._%+-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi);
  for (const m of directMatches) {
    const dom = normaliseEmailDomain(m[2]);
    if (/^[a-z0-9.-]+\.(?:com|net|org|ng|co|uk|io|me|edu|gov|info|biz|ai|xyz)(?:\.[a-z]{2,4})*$/.test(dom)) {
      return true;
    }
  }

  // 2. Symbol substitution: "name [at] yahoo dot co dot uk", "name (at) gmail [dot] com", "name AT outlook DOT com"
  const sub = norm
    .replace(/(?:\[\s*at\s*\]|\(\s*at\s*\))/gi, "@")
    .replace(/(?:\[\s*dot\s*\]|\(\s*dot\s*\))/gi, ".")
    .replace(/\b(?:at)\b(?=\s+[a-z0-9-]+\s+(?:dot|\.)\s+[a-z0-9]{2,})/gi, "@")
    .replace(/\b(?:dot)\b/gi, ".")
    .replace(/\s*@\s*/g, "@")
    .replace(/\s*\.\s*/g, ".");

  const subMatches = sub.matchAll(/([a-z0-9._%+-]{2,})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi);
  for (const m of subMatches) {
    const dom = normaliseEmailDomain(m[2]);
    if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\.[a-z]{2,4})*$/.test(dom)) {
      return true;
    }
  }
  return false;
}

const CONTACT_PATTERNS: { re: RegExp; reason: string }[] = [
  // Messaging apps, external links, and social contact hints
  { re: /\b(?:whats\s*app|wats\s*app|whtsapp|wh[a@]tsapp|wa\.me|t\.me|telegram|signal\s+me|viber|snapchat|fb\.com|facebook|tiktok|instagram|insta\b)\b/i, reason: "messaging_app" },
  { re: /\b(?:ig|insta|tg|wa|fb|x|twitter|linkedin)\s*[:=-]\s*@?[a-z0-9._]{3,}/i, reason: "social_handle" },
  { re: /https?:\/\/\S+|www\.[a-z0-9-]+\.[a-z]{2,}/i, reason: "url" },
  { re: /\b(?:dm|message|chat|ping|reach|text|call|buzz|hit|search|find|look\s+up|check|add|follow)\s+(?:me|us|for)?\s*(?:on|at|via|up)?\s*@[a-z0-9._]{2,}/i, reason: "social_handle" },
  // Implicit email provider assumptions ("send to chinedu on g-mail", "google mail, username is zainab_99")
  { re: /\b(?:send|hit|reach|mail|email|write|drop|message|username|user\s*name|handle|my|on)\b[^.!?\n]{0,45}\b(?:g[\s-]*mail|google\s*mail|gee[\s-]*mail|yahoo\s*mail|y[\s-]*mail|out[\s-]*look|hot[\s-]*mail|proton\s*mail|icloud)\b/i, reason: "implicit_email" },
  { re: /\b(?:g[\s-]*mail|google\s*mail|gee[\s-]*mail|yahoo\s*mail|y[\s-]*mail)\b[^.!?\n]{0,35}\b(?:username|user\s*name|is|id|handle)\b/i, reason: "implicit_email" },
  // Indirect social cross-referencing ("search my exact username on IG/X/LinkedIn", "link in my bio")
  { re: /\b(?:link|contact|number|details|handle|username)\s+(?:is\s+)?in\s+(?:my\s+)?bio\b/i, reason: "bio_cross_ref" },
  { re: /\b(?:exact|same)\s+(?:username|handle|name)\b[^.!?\n]{0,40}\b(?:ig|x|twitter|linkedin|fb|facebook|tiktok|threads|snap|telegram|insta)\b/i, reason: "social_cross_ref" },
  { re: /\b(?:search|find|look\s+up)\s+(?:my\s+)?(?:username|handle|profile|name)\s+(?:here\s+)?on\s+(?:ig|x|twitter|linkedin|fb|facebook|tiktok|threads|snap|telegram|insta)\b/i, reason: "social_cross_ref" },
  // Explicit phone / bank account cues with digits
  { re: /\b(?:call|phone|dial|whatsapp|text|reach|contact|number|no|line|mtn|airtel|glo|9mobile|acct|account)\b[^.!?\n]{0,28}\b(?:0?\d{9,10}|\+?234\d{10})\b/i, reason: "phone_cue" },
];

/** Extracts raw and math-resolved digit streams used for Nigerian phone matching from a single normalised string. */
function extractPhoneStreams(norm: string): { rawDigits: string; mathDigits: string; lookalikeFixed: string; wordConverted: string } {
  const cleaned = stripSafeNumbers(stripListPrefixes(norm));
  const lookalikeRaw = mapLookalikesInNumericTokens(cleaned);
  const wordsRaw = wordsToDigits(lookalikeRaw);

  const withMath = resolveInlineMath(cleaned);
  const lookalikeMath = mapLookalikesInNumericTokens(withMath);
  const wordsMath = wordsToDigits(lookalikeMath);

  return {
    rawDigits: wordsRaw.replace(/\D+/g, ""),
    mathDigits: wordsMath.replace(/\D+/g, ""),
    lookalikeFixed: lookalikeMath,
    wordConverted: wordsMath,
  };
}

/** Checks a single piece of text for phone numbers, obfuscated digits, emails, links, or social cross-references. */
export function containsContactInfo(raw: string): ContactCheck {
  if (!raw || !raw.trim()) return { blocked: false, reason: null };

  const norm = normaliseUnicode(raw);

  // 1. Emails (direct, spaced, bracketed/dot-substituted, leetspeak, Cyrillic-spoofed)
  if (hasObfuscatedEmail(norm)) {
    return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }

  // 2. Social handles, messaging apps, links, implicit email providers, bio cross-references
  for (const { re } of CONTACT_PATTERNS) {
    if (re.test(norm)) return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }

  // 3. Phone digit pipeline (both direct and math-resolved)
  const { rawDigits, mathDigits, lookalikeFixed, wordConverted } = extractPhoneStreams(norm);
  if (hasNigerianDigits(rawDigits) || hasNigerianDigits(mathDigits)) {
    return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }

  // 4. International numbers with explicit + prefix (>= 10 digits)
  if (/\+\s*\d[\d\s\-.*_/()]{8,16}\d/.test(lookalikeFixed)) {
    return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }

  // 5. Partial prefix + intent / riddle evasion ("0803 123456 change last to 7", "first 4: 0803")
  const flatWords = wordConverted.replace(/[\s\-.*_/]+/g, " ");
  if (/\b(?:call|phone|text|buzz|dial|reach|number|digit|digits|first|last|mtn|airtel|glo|9mobile|change|replace|swap|minus|plus)\b[^.!?\n]{0,28}\b0?(?:70|80|81|90|91|71)\d{2,}\b/i.test(flatWords)) {
    return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }
  if (/\b0?(?:70|80|81|90|91|71)\d{4,}\b[^.!?\n]{0,30}\b(?:change|replace|swap|instead|last\s+digit|last\s+zero|at\s+the\s+end|minus|plus)\b/i.test(flatWords)) {
    return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
  }

  return { blocked: false, reason: null };
}

/**
 * Sliding-window check across the user's last 2–5 messages to catch multi-message splitting
 * (e.g., Message 1: "0803", Message 2: "456", Message 3: "7890" or "tunde" + "at gmail" + "dot com").
 * Safe numbers (prices, dates, measurements) are stripped per message before concatenation to avoid false positives.
 */
export function containsContactInfoWithHistory(latestMessage: string, previousMessages: string[]): ContactCheck {
  const direct = containsContactInfo(latestMessage);
  if (direct.blocked) return direct;

  const recent = previousMessages.slice(-4);
  if (recent.length === 0) return { blocked: false, reason: null };

  // Strip safe numbers per message independently before building sliding windows
  const cleanedTrail = [...recent, latestMessage].map((m) => stripSafeNumbers(normaliseUnicode(m)));

  for (let start = cleanedTrail.length - 2; start >= 0; start--) {
    const windowSlice = cleanedTrail.slice(start);
    const spaceJoined = windowSlice.join(" ");
    const compactJoined = windowSlice.join("");

    if (hasObfuscatedEmail(spaceJoined) || hasObfuscatedEmail(compactJoined)) {
      return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
    }
    const spaceStreams = extractPhoneStreams(spaceJoined);
    const compactStreams = extractPhoneStreams(compactJoined);
    if (
      hasNigerianDigits(spaceStreams.rawDigits) ||
      hasNigerianDigits(spaceStreams.mathDigits) ||
      hasNigerianDigits(compactStreams.rawDigits) ||
      hasNigerianDigits(compactStreams.mathDigits)
    ) {
      return { blocked: true, reason: CONTACT_BLOCK_MESSAGE };
    }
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

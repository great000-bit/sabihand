import { describe, expect, it } from "vitest";
import { containsContactInfo, containsContactInfoWithHistory } from "./contact-guard";

describe("contact-guard", () => {
  it("blocks standard, spaced, +234, and drop-the-zero Nigerian phone numbers", () => {
    expect(containsContactInfo("Call me on 0803 123 4567").blocked).toBe(true);
    expect(containsContactInfo("My line is +234 812 345 6789").blocked).toBe(true);
    expect(containsContactInfo("Reach me at 2349051234567").blocked).toBe(true);
    expect(containsContactInfo("0701-555-8899").blocked).toBe(true);
    // Drop-the-zero trick
    expect(containsContactInfo("My MTN line is 803 123 4567").blocked).toBe(true);
    expect(containsContactInfo("Call 812-456-7890").blocked).toBe(true);
    expect(containsContactInfo("903 456 7890").blocked).toBe(true);
  });

  it("blocks noise, emojis, brackets, dots, asterisks, and newline obfuscated numbers", () => {
    expect(containsContactInfo("080*312*34567").blocked).toBe(true);
    expect(containsContactInfo("0*8*0*3*1*2*3*4*5*6*7").blocked).toBe(true);
    expect(containsContactInfo("0.8.0.3.1.2.3.4.5.6.7").blocked).toBe(true);
    expect(containsContactInfo("080🔥312🔥34567").blocked).toBe(true);
    expect(containsContactInfo("080 (312) [345] 67").blocked).toBe(true);
    expect(containsContactInfo("080_312_34567").blocked).toBe(true);
    expect(containsContactInfo("0803/\n123/\n4567").blocked).toBe(true);
  });

  it("blocks split list and multi-line bullet phone numbers", () => {
    expect(containsContactInfo("My digits:\n- 0803\n- 123\n- 4567").blocked).toBe(true);
    expect(containsContactInfo("1. 0812\n2. 987\n3. 6543").blocked).toBe(true);
    expect(containsContactInfo("First part 0903 then 445 then 6677").blocked).toBe(true);
  });

  it("blocks visual homoglyphs (O/o, I/l/!, E, S/$, B), fullwidth digits, invisible chars, and Unicode tag chars", () => {
    expect(containsContactInfo("o8o3 123 4567").blocked).toBe(true);
    expect(containsContactInfo("O8O3-55S-I234").blocked).toBe(true);
    expect(containsContactInfo("O8O3-SS$-!2E4").blocked).toBe(true);
    expect(containsContactInfo("O 8 O 3 - S S 5 - ! 2 E 4").blocked).toBe(true);
    expect(containsContactInfo("0803-l23-4S67").blocked).toBe(true);
    expect(containsContactInfo("O8O3-B23-4567").blocked).toBe(true);
    expect(containsContactInfo("０８０３１２３４５６７").blocked).toBe(true);
    // Zero-width spaces & Unicode tag characters U+E0061..
    expect(containsContactInfo("0\u200B8\u200C0\u200D3\uFEFF1234567").blocked).toBe(true);
    expect(containsContactInfo("080\u{E0020}312\u{E0061}34567").blocked).toBe(true);
  });

  it("blocks spelled-out digits, Pidgin phrasing, and math/riddles", () => {
    expect(containsContactInfo("zero eight zero three one two three four five six seven").blocked).toBe(true);
    expect(containsContactInfo("zero eight zero 3, five five 2, nine zero one one").blocked).toBe(true);
    expect(containsContactInfo("oh-eight-one two three four five six seven eight nine").blocked).toBe(true);
    expect(containsContactInfo("zero 8 zero 3 double four five triple seven one").blocked).toBe(true);
    // Math & riddles
    expect(containsContactInfo("0803 100+23 4567").blocked).toBe(true);
    expect(containsContactInfo("0803 (200 - 77) 4567").blocked).toBe(true);
    expect(containsContactInfo("08031234560... change the last zero to a 7").blocked).toBe(true);
    expect(containsContactInfo("0803 123456 replace last digit with 7").blocked).toBe(true);
  });

  it("blocks direct, spaced, symbol-substituted, Cyrillic-spoofed, leetspeak, phonetic, and implicit emails", () => {
    expect(containsContactInfo("email me at tunde@gmail.com").blocked).toBe(true);
    expect(containsContactInfo("chukwuma [at] gmail [dot] com").blocked).toBe(true);
    expect(containsContactInfo("adebayo (at) yahoo dot co dot uk").blocked).toBe(true);
    expect(containsContactInfo("tunde AT outlook DOT com").blocked).toBe(true);
    expect(containsContactInfo("ibrahim @ gmail . com").blocked).toBe(true);
    expect(containsContactInfo("ibrahim\n@\ngmail\n.\ncom").blocked).toBe(true);
    // Cyrillic 'а' inside gmаil.com
    expect(containsContactInfo("chukwu@gm\u0430il.com").blocked).toBe(true);
    // Leetspeak & phonetic
    expect(containsContactInfo("emeka@gmai1.com").blocked).toBe(true);
    expect(containsContactInfo("blessing@g-m-a-i-l.c0m").blocked).toBe(true);
    expect(containsContactInfo("kemi@gee-mail.com").blocked).toBe(true);
    // Implicit provider assumptions
    expect(containsContactInfo("Send it to chinedu.okeke on g-mail").blocked).toBe(true);
    expect(containsContactInfo("Hit me up on google mail, username is zainab_99").blocked).toBe(true);
  });

  it("blocks messaging apps, social handles, and indirect bio cross-referencing", () => {
    expect(containsContactInfo("chat me on whatsapp").blocked).toBe(true);
    expect(containsContactInfo("wa.me/2348031234567").blocked).toBe(true);
    expect(containsContactInfo("ig: @tunde_fixes").blocked).toBe(true);
    expect(containsContactInfo("dm me on @bello_craft").blocked).toBe(true);
    expect(containsContactInfo("Search my exact username here on IG/X/LinkedIn, my WhatsApp link is in my bio").blocked).toBe(true);
    expect(containsContactInfo("Look up my username on LinkedIn, my link is in bio").blocked).toBe(true);
  });

  it("blocks multi-message splitting via sliding window across 2-4 consecutive messages", () => {
    expect(containsContactInfoWithHistory("0803", []).blocked).toBe(false);
    expect(containsContactInfoWithHistory("456", ["0803"]).blocked).toBe(false);
    expect(containsContactInfoWithHistory("7890", ["0803", "456"]).blocked).toBe(true);
    expect(containsContactInfoWithHistory("4567", ["My MTN line", "803", "123"]).blocked).toBe(true);
    expect(containsContactInfoWithHistory("dot com", ["chukwuma", "at gmail"]).blocked).toBe(true);
    // Safe prices in earlier messages do not cause false positives
    expect(containsContactInfoWithHistory("4567", ["Quote is ₦80,312", "Tomorrow at 10am"]).blocked).toBe(false);
  });

  it("allows normal conversation, prices, dates, and measurements", () => {
    expect(containsContactInfo("Fix the kitchen tap for ₦12,500 on 2026-11-30").blocked).toBe(false);
    expect(containsContactInfo("Quote is ₦50,000 and materials ₦80,000").blocked).toBe(false);
    expect(containsContactInfo("I need 2 sockets, 100mm PVC pipe, and 15000 naira labour").blocked).toBe(false);
    expect(containsContactInfo("I will arrive at 10am tomorrow morning").blocked).toBe(false);
    expect(containsContactInfo("Check my tools and look at the sink before quoting").blocked).toBe(false);
    expect(containsContactInfo("Meet at the gate at 4pm and look for the dot mark on the wall").blocked).toBe(false);
  });
});

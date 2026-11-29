import { describe, expect, it } from "vitest";
import { containsContactInfo } from "./contact-guard";

describe("contact-guard", () => {
  it("blocks standard and spaced Nigerian phone numbers", () => {
    expect(containsContactInfo("Call me on 0803 123 4567").blocked).toBe(true);
    expect(containsContactInfo("My line is +234 812 345 6789").blocked).toBe(true);
    expect(containsContactInfo("Reach me at 2349051234567").blocked).toBe(true);
    expect(containsContactInfo("0701-555-8899").blocked).toBe(true);
  });

  it("blocks asterisk, slash, dot, underscore, and newline obfuscated numbers", () => {
    expect(containsContactInfo("080*312*34567").blocked).toBe(true);
    expect(containsContactInfo("0*8*0*3*1*2*3*4*5*6*7").blocked).toBe(true);
    expect(containsContactInfo("080.312.345.67").blocked).toBe(true);
    expect(containsContactInfo("080_312_34567").blocked).toBe(true);
    expect(containsContactInfo("0803/\n123/\n4567").blocked).toBe(true);
  });

  it("blocks split list and multi-line bullet phone numbers", () => {
    expect(containsContactInfo("My digits:\n- 0803\n- 123\n- 4567").blocked).toBe(true);
    expect(containsContactInfo("1. 0812\n2. 987\n3. 6543").blocked).toBe(true);
    expect(containsContactInfo("First part 0903 then 445 then 6677").blocked).toBe(true);
  });

  it("blocks lookalike letters and Unicode digits", () => {
    expect(containsContactInfo("o8o3 123 4567").blocked).toBe(true);
    expect(containsContactInfo("O8O3-I23-4567").blocked).toBe(true);
    expect(containsContactInfo("0803-l23-4S67").blocked).toBe(true);
    expect(containsContactInfo("０８０３１２３４５６７").blocked).toBe(true);
  });

  it("blocks numbers written out in words", () => {
    expect(containsContactInfo("zero eight zero three one two three four five six seven").blocked).toBe(true);
    expect(containsContactInfo("oh eight oh three 123 4567").blocked).toBe(true);
    expect(containsContactInfo("zero 8 zero 3 double two three four five six seven").blocked).toBe(true);
    expect(containsContactInfo("o eight one two three four five six seven eight nine").blocked).toBe(true);
  });

  it("blocks emails, external links, and messaging apps", () => {
    expect(containsContactInfo("email me at tunde@gmail.com").blocked).toBe(true);
    expect(containsContactInfo("tunde at yahoo dot com").blocked).toBe(true);
    expect(containsContactInfo("chat me on whatsapp").blocked).toBe(true);
    expect(containsContactInfo("wa.me/2348031234567").blocked).toBe(true);
    expect(containsContactInfo("ig: @tunde_fixes").blocked).toBe(true);
    expect(containsContactInfo("dm me on @bello_craft").blocked).toBe(true);
  });

  it("allows normal conversation, prices, dates, and measurements", () => {
    expect(containsContactInfo("Fix the kitchen tap for ₦12,500 on 2026-11-30").blocked).toBe(false);
    expect(containsContactInfo("Quote is ₦50,000 and materials ₦80,000").blocked).toBe(false);
    expect(containsContactInfo("I need 2 sockets, 100mm PVC pipe, and 15000 naira labour").blocked).toBe(false);
    expect(containsContactInfo("I will arrive at 10am tomorrow morning").blocked).toBe(false);
    expect(containsContactInfo("Check my tools and look at the sink before quoting").blocked).toBe(false);
  });
});

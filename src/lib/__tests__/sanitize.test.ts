import { describe, expect, it } from "vitest";
import { sanitizeArray, sanitizeText, sanitizeUserInput } from "@/lib/sanitize";

describe("text sanitization", () => {
  it.each([
    [" before <b>bold</b> after ", "before bold after"],
    ["keep <> and a trailing <", "keep <> and a trailing <"],
    ["text <unfinished tag", "text"],
    ["one <<nested> two > three", "one  two > three"],
    ["a </> b", "a  b"],
  ])("preserves tag-stripping behavior for %s", (input, expected) => {
    expect(sanitizeText(input)).toBe(expected);
    expect(sanitizeUserInput(input)).toBe(expected);
  });

  it("keeps the existing additional user-input filtering", () => {
    expect(sanitizeUserInput("  a\u200Bb\u0001 https://example.com  ")).toBe("ab");
    expect(sanitizeArray([" <b>one</b> ", "<tag>"])).toEqual(["one"]);
  });

  it("handles long unterminated tag sequences without excessive backtracking", () => {
    const input = `safe ${"</".repeat(200_000)}`;
    expect(sanitizeText(input)).toBe("safe");
    expect(sanitizeUserInput(input)).toBe("safe");
  }, 2000);
});

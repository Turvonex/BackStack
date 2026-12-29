import { describe, expect, it } from "vitest";
import { challenges } from "./index";

// The site's rule: "Rafi" is the only person's name anywhere. Example data uses "demo".
describe("challenge example data", () => {
  it("uses no person's name", () => {
    const text = JSON.stringify(challenges);
    expect(text).not.toMatch(/asha/i);
  });
});

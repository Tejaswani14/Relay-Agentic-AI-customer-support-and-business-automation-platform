import { describe, expect, it } from "vitest";
import {
  formatIstDateOnly,
  formatIstTimestamp,
  formatMoneyPaise,
} from "../formatters";

describe("formatters", () => {
  it("converts UTC ISO timestamps to readable IST format", () => {
    expect(formatIstTimestamp("2026-06-09T10:00:00Z")).toBe("9 June 2026, 3:30 PM IST");
    expect(formatIstDateOnly("2026-06-12T18:00:00Z")).toBe("12 June 2026");
  });

  it("formats paise to INR currency display", () => {
    expect(formatMoneyPaise(149900)).toBe("₹1,499");
    expect(formatMoneyPaise(84800)).toBe("₹848");
    expect(formatMoneyPaise(4950)).toBe("₹49.50");
  });
});

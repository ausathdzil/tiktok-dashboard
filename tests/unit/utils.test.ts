import { describe, expect, it } from "vitest";
import {
  calculateEngagement,
  extractTikTokVideoId,
  formatNumber,
  getWeekDateRange,
} from "@/lib/utils";

describe("utils", () => {
  it("UT-UTIL-01: formatNumber formats 0, non-finite, <1000, K, M, and negative numbers", () => {
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(Number.NaN)).toBe("0");
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("0");
    expect(formatNumber(Number.NEGATIVE_INFINITY)).toBe("0");
    expect(formatNumber(42)).toBe("42");
    expect(formatNumber(999)).toBe("999");
    expect(formatNumber(1_000)).toBe("1.0K");
    expect(formatNumber(12_500)).toBe("12.5K");
    expect(formatNumber(1_000_000)).toBe("1.0M");
    expect(formatNumber(1_200_000)).toBe("1.2M");
    expect(formatNumber(-50)).toBe("-50");
    expect(formatNumber(-1_500)).toBe("-1.5K");
    expect(formatNumber(-2_500_000)).toBe("-2.5M");
  });

  it("UT-UTIL-02: extractTikTokVideoId extracts IDs and rejects short or non-TikTok URLs", () => {
    expect(
      extractTikTokVideoId("https://www.tiktok.com/@creator/video/7123456789012345678")
    ).toBe("7123456789012345678");
    expect(
      extractTikTokVideoId(
        "  https://www.tiktok.com/@creator/video/7123456789012345678?is_from_webapp=1&sender_device=pc  "
      )
    ).toBe("7123456789012345678");
    expect(extractTikTokVideoId("https://www.tiktok.com/video/7123456789012345678")).toBe(
      "7123456789012345678"
    );

    expect(extractTikTokVideoId("https://vm.tiktok.com/ZM8abcdef/")).toBeNull();
    expect(extractTikTokVideoId("")).toBeNull();
    expect(extractTikTokVideoId("   ")).toBeNull();
    expect(extractTikTokVideoId("https://youtube.com/watch?v=123456")).toBeNull();
    expect(extractTikTokVideoId("https://www.tiktok.com/@creator")).toBeNull();
  });

  it("UT-UTIL-03: calculateEngagement handles normal and zero-view inputs and getWeekDateRange handles weeks 1-4 including Feb leap years", () => {
    expect(calculateEngagement(1000, 50, 10, 5)).toBeCloseTo(6.5);
    expect(calculateEngagement(0, 50, 10, 5)).toBe(0);
    expect(calculateEngagement(-100, 50, 10, 5)).toBe(0);

    expect(getWeekDateRange(1, 1, 2026)).toEqual({ start: 1, end: 7 });
    expect(getWeekDateRange(2, 1, 2026)).toEqual({ start: 8, end: 14 });
    expect(getWeekDateRange(3, 1, 2026)).toEqual({ start: 15, end: 21 });
    expect(getWeekDateRange(4, 1, 2026)).toEqual({ start: 22, end: 31 });
    expect(getWeekDateRange(4, 2, 2024)).toEqual({ start: 22, end: 29 });
    expect(getWeekDateRange(4, 2, 2025)).toEqual({ start: 22, end: 28 });
  });
});

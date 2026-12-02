import { describe, expect, it } from "vitest";
import {
  MIN_VIEWS_THRESHOLD,
  RANKING_WEIGHTS,
  RECENCY_DECAY_DAYS,
} from "@/lib/ranking";

describe("ranking constants", () => {
  it("UT-RANK-01: RANKING_WEIGHTS sum to 100 and thresholds match defaults", () => {
    expect(RANKING_WEIGHTS).toEqual({
      likes: 40,
      comments: 35,
      shares: 15,
      recency: 10,
    });

    const weightSum = Object.values(RANKING_WEIGHTS).reduce((sum, w) => sum + w, 0);
    expect(weightSum).toBe(100);
    expect(MIN_VIEWS_THRESHOLD).toBe(1000);
    expect(RECENCY_DECAY_DAYS).toBe(90);
  });
});

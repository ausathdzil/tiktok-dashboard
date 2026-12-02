import { describe, expect, it } from "vitest";
import { parseOverviewCsv } from "@/lib/csv-overview-import";

const HEADER = '"Date","Video Views","Profile Views","Likes","Comments","Shares"';

describe("parseOverviewCsv", () => {
  it("UT-CSV-01: strips UTF-8 BOM and parses valid CSV rows", () => {
    const csv = [
      `\uFEFF${HEADER}`,
      '"May 13","22944","273","1617","84","249"',
      '"May 14","10500","120","500","25","10"',
    ].join("\n");

    const { rows, skipped } = parseOverviewCsv(csv, new Date(Date.UTC(2026, 4, 14)));

    expect(skipped).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      dateStr: "May 13",
      videoViews: 22944,
      profileViews: 273,
      likes: 1617,
      comments: 84,
      shares: 249,
      date: new Date(Date.UTC(2026, 4, 13)),
    });
    expect(rows[1]).toEqual({
      dateStr: "May 14",
      videoViews: 10500,
      profileViews: 120,
      likes: 500,
      comments: 25,
      shares: 10,
      date: new Date(Date.UTC(2026, 4, 14)),
    });
  });

  it("UT-CSV-02: infers year rollover when walking backward across Dec->Jan boundary", () => {
    const csv = [
      HEADER,
      '"December 30","100","10","5","1","0"',
      '"December 31","200","20","10","2","1"',
      '"January 1","300","30","15","3","2"',
      '"January 2","400","40","20","4","3"',
    ].join("\n");

    const { rows, skipped } = parseOverviewCsv(csv, new Date(Date.UTC(2026, 0, 2)));

    expect(skipped).toEqual([]);
    expect(rows.map((row) => row.date.toISOString())).toEqual([
      "2025-12-30T00:00:00.000Z",
      "2025-12-31T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
    ]);
  });

  it("UT-CSV-03: throws on empty or header-only CSV", () => {
    expect(() => parseOverviewCsv("")).toThrow("CSV kosong atau cuma header");
    expect(() => parseOverviewCsv("   \n  ")).toThrow("CSV kosong atau cuma header");
    expect(() => parseOverviewCsv(HEADER)).toThrow("CSV kosong atau cuma header");
  });

  it("UT-CSV-04: reports rows with negative metric values in skipped and returns empty rows if all invalid", () => {
    const allInvalidCsv = [
      HEADER,
      '"May 13","-100","10","5","1","0"',
    ].join("\n");

    const allInvalidResult = parseOverviewCsv(allInvalidCsv, new Date(Date.UTC(2026, 4, 14)));
    expect(allInvalidResult.rows).toEqual([]);
    expect(allInvalidResult.skipped).toHaveLength(1);
    expect(allInvalidResult.skipped[0]?.line).toBe(2);
    expect(allInvalidResult.skipped[0]?.reason).toBeTruthy();

    const mixedCsv = [
      HEADER,
      '"May 13","-100","10","5","1","0"',
      '"May 14","500","15","20","2","1"',
    ].join("\n");

    const { rows, skipped } = parseOverviewCsv(mixedCsv, new Date(Date.UTC(2026, 4, 14)));

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      dateStr: "May 14",
      videoViews: 500,
      profileViews: 15,
      likes: 20,
      comments: 2,
      shares: 1,
    });
    expect(skipped).toHaveLength(1);
    expect(skipped[0]?.line).toBe(2);
    expect(skipped[0]?.reason).toBeTruthy();
  });

  it("UT-CSV-05: accepts abbreviated month names such as 'Oct 18'", () => {
    const csv = [
      HEADER,
      '"Oct 18","1200","45","90","12","5"',
    ].join("\n");

    const { rows, skipped } = parseOverviewCsv(csv, new Date(Date.UTC(2026, 9, 18)));

    expect(skipped).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      dateStr: "Oct 18",
      videoViews: 1200,
      profileViews: 45,
      likes: 90,
      comments: 12,
      shares: 5,
      date: new Date(Date.UTC(2026, 9, 18)),
    });
  });

  it("UT-CSV-06: rejects impossible calendar dates such as 'February 30' without rollover", () => {
    const standaloneCsv = [
      HEADER,
      '"February 30","100","10","5","1","0"',
    ].join("\n");

    const standalone = parseOverviewCsv(standaloneCsv, new Date("2026-03-02T00:00:00Z"));
    expect(standalone.rows).toEqual([]);
    expect(standalone.skipped).toHaveLength(1);
    expect(standalone.skipped[0]?.line).toBe(2);
    expect(standalone.skipped[0]?.reason).toContain("February 30");

    const mixedCsv = [
      HEADER,
      '"February 28","100","10","5","1","0"',
      '"February 30","200","20","10","2","1"',
      '"March 1","300","30","15","3","2"',
    ].join("\n");

    const mixed = parseOverviewCsv(mixedCsv, new Date("2026-03-02T00:00:00Z"));
    expect(mixed.rows.map((r) => r.date.toISOString())).toEqual([
      "2026-02-28T00:00:00.000Z",
      "2026-03-01T00:00:00.000Z",
    ]);
    expect(mixed.skipped).toHaveLength(1);
    expect(mixed.skipped[0]?.line).toBe(3);
    expect(mixed.skipped[0]?.reason).toContain("February 30");
  });

  it("handles leap-year February 29 properly for leap vs non-leap years", () => {
    const csv = [
      HEADER,
      '"February 29","500","25","40","4","2"',
    ].join("\n");

    const leap = parseOverviewCsv(csv, new Date("2028-03-01T00:00:00Z"));
    expect(leap.skipped).toEqual([]);
    expect(leap.rows).toHaveLength(1);
    expect(leap.rows[0]?.date.toISOString()).toBe("2028-02-29T00:00:00.000Z");

    const nonLeap = parseOverviewCsv(csv, new Date("2026-03-01T00:00:00Z"));
    expect(nonLeap.rows).toEqual([]);
    expect(nonLeap.skipped).toHaveLength(1);
    expect(nonLeap.skipped[0]?.line).toBe(2);
    expect(nonLeap.skipped[0]?.reason).toContain("2026");
  });

  it("handles double and extra spaces in date strings", () => {
    const csv = [
      HEADER,
      '"  May  05  ","200","20","10","2","1"',
      '"Oct   18","100","10","5","1","0"',
    ].join("\n");

    const { rows, skipped } = parseOverviewCsv(csv, new Date("2026-10-18T00:00:00Z"));

    expect(skipped).toEqual([]);
    expect(rows.map((r) => r.date.toISOString())).toEqual([
      "2026-05-05T00:00:00.000Z",
      "2026-10-18T00:00:00.000Z",
    ]);
  });

  it("supports all abbreviated month variations case-insensitively", () => {
    const csv = [
      HEADER,
      '"jan 1","10","1","1","0","0"',
      '"FEB 1","10","1","1","0","0"',
      '"Mar 1","10","1","1","0","0"',
      '"apr 1","10","1","1","0","0"',
      '"MAY 1","10","1","1","0","0"',
      '"jun 1","10","1","1","0","0"',
      '"Jul 1","10","1","1","0","0"',
      '"aug 1","10","1","1","0","0"',
      '"Sep 1","10","1","1","0","0"',
      '"sept 2","10","1","1","0","0"',
      '"OCT 1","10","1","1","0","0"',
      '"nov 1","10","1","1","0","0"',
      '"dec 1","10","1","1","0","0"',
    ].join("\n");

    const { rows, skipped } = parseOverviewCsv(csv, new Date("2026-12-31T00:00:00Z"));

    expect(skipped).toEqual([]);
    expect(rows.map((r) => r.date.toISOString())).toEqual([
      "2026-01-01T00:00:00.000Z",
      "2026-02-01T00:00:00.000Z",
      "2026-03-01T00:00:00.000Z",
      "2026-04-01T00:00:00.000Z",
      "2026-05-01T00:00:00.000Z",
      "2026-06-01T00:00:00.000Z",
      "2026-07-01T00:00:00.000Z",
      "2026-08-01T00:00:00.000Z",
      "2026-09-01T00:00:00.000Z",
      "2026-09-02T00:00:00.000Z",
      "2026-10-01T00:00:00.000Z",
      "2026-11-01T00:00:00.000Z",
      "2026-12-01T00:00:00.000Z",
    ]);
  });

  it("uses UTC year from endDate near Jan 1 UTC boundary", () => {
    const csv = [
      HEADER,
      '"Dec 31","100","10","5","1","0"',
      '"Jan 1","200","20","10","2","1"',
    ].join("\n");

    const { rows, skipped } = parseOverviewCsv(csv, new Date("2026-01-01T00:30:00Z"));

    expect(skipped).toEqual([]);
    expect(rows.map((r) => r.date.toISOString())).toEqual([
      "2025-12-31T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    ]);
  });

  it("reports accurate 1-based line numbers and reasons for all skipped row types", () => {
    const csv = [
      HEADER, // line 1
      '"May 1","100","10"', // line 2: < 6 columns
      "", // line 3: empty line (should not shift line numbers)
      '"May 2","-5","10","1","0","0"', // line 4: negative value
      '"Foo 10","100","10","5","1","0"', // line 5: unknown month
      '"May 3","100","10","5","1","0"', // line 6: valid
      '"April 31","100","10","5","1","0"', // line 7: impossible calendar date
      '"May 4","100","10","5","1","0"', // line 8: valid
    ].join("\n");

    const { rows, skipped } = parseOverviewCsv(csv, new Date("2026-05-04T00:00:00Z"));

    expect(rows.map((r) => r.date.toISOString())).toEqual([
      "2026-05-03T00:00:00.000Z",
      "2026-05-04T00:00:00.000Z",
    ]);
    expect(skipped).toHaveLength(4);
    expect(skipped.map((s) => s.line)).toEqual([2, 4, 5, 7]);
    expect(skipped[0]?.reason).toContain("6");
    expect(skipped[1]?.reason).toBeTruthy();
    expect(skipped[2]?.reason).toContain("Foo");
    expect(skipped[3]?.reason).toContain("April 31");
  });
});

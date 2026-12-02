import { describe, expect, it } from "vitest";
import { parseOverviewCsv } from "@/lib/csv-overview-import";

describe("parseOverviewCsv", () => {
  it("UT-CSV-01: strips UTF-8 BOM and parses valid CSV rows", () => {
    const csv = [
      '\uFEFF"Date","Video Views","Profile Views","Likes","Comments","Shares"',
      '"May 13","22944","273","1617","84","249"',
      '"May 14","10500","120","500","25","10"',
    ].join("\n");

    const rows = parseOverviewCsv(csv, new Date(2026, 4, 14));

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
      '"Date","Video Views","Profile Views","Likes","Comments","Shares"',
      '"December 30","100","10","5","1","0"',
      '"December 31","200","20","10","2","1"',
      '"January 1","300","30","15","3","2"',
      '"January 2","400","40","20","4","3"',
    ].join("\n");

    const rows = parseOverviewCsv(csv, new Date(2026, 0, 2));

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
    expect(() =>
      parseOverviewCsv('"Date","Video Views","Profile Views","Likes","Comments","Shares"')
    ).toThrow("CSV kosong atau cuma header");
  });

  it("UT-CSV-04: skips rows with negative metric values and throws if all rows are invalid", () => {
    const allInvalidCsv = [
      '"Date","Video Views","Profile Views","Likes","Comments","Shares"',
      '"May 13","-100","10","5","1","0"',
    ].join("\n");

    expect(() => parseOverviewCsv(allInvalidCsv)).toThrow("Nggak ada data valid di CSV");

    const mixedCsv = [
      '"Date","Video Views","Profile Views","Likes","Comments","Shares"',
      '"May 13","-100","10","5","1","0"',
      '"May 14","500","15","20","2","1"',
    ].join("\n");

    const rows = parseOverviewCsv(mixedCsv, new Date(2026, 4, 14));

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      dateStr: "May 14",
      videoViews: 500,
      profileViews: 15,
      likes: 20,
      comments: 2,
      shares: 1,
    });
  });

  it.todo("UT-CSV-05: accepts abbreviated month names such as 'Oct 18' (tracked in #1)");

  it.todo(
    "UT-CSV-06: rejects impossible calendar dates such as 'February 30' without rollover (tracked in #1)"
  );
});

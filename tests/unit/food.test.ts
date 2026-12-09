import { describe, expect, it } from "vitest";
import { computeShortage, convertUnit, scaleQuantity } from "@/lib/food/units";

describe("food unit conversions & recipe scaling", () => {
  it("converts compatible mass and volume units accurately", () => {
    expect(convertUnit(2.5, "kg", "g")).toBe(2500);
    expect(convertUnit(500, "g", "kg")).toBe(0.5);
    expect(convertUnit(1.5, "l", "ml")).toBe(1500);
    expect(convertUnit(250, "ml", "l")).toBe(0.25);
  });

  it("rejects incompatible unit conversions", () => {
    expect(() => convertUnit(1, "kg", "ml")).toThrow(/Cannot convert/);
    expect(() => convertUnit(10, "pcs", "g")).toThrow(/Cannot convert/);
  });

  it("scales recipe quantities proportionally", () => {
    expect(scaleQuantity(0.5, 10, 100)).toBe(5);
    expect(scaleQuantity(3, 10, 25)).toBe(7.5);
  });

  it("computes shortages across compatible units", () => {
    const res = computeShortage(5, "kg", 2000, "g");
    expect(res.availableInReqUnit).toBe(2);
    expect(res.shortageQty).toBe(3);
  });
});

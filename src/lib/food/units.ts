import { DomainError } from "@/lib/db/errors";
import type { UnitOfMeasure } from "@/types";

export const UNITS: { value: UnitOfMeasure; label: string; group: "mass" | "volume" | "count" }[] = [
  { value: "kg", label: "Kilograms (kg)", group: "mass" },
  { value: "g", label: "Grams (g)", group: "mass" },
  { value: "l", label: "Litres (L)", group: "volume" },
  { value: "ml", label: "Millilitres (mL)", group: "volume" },
  { value: "pcs", label: "Pieces (pcs)", group: "count" },
  { value: "packets", label: "Packets", group: "count" },
];

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function convertUnit(qty: number, from: UnitOfMeasure, to: UnitOfMeasure): number {
  if (!Number.isFinite(qty) || qty < 0) throw new DomainError("Quantity must be a non-negative number");
  if (from === to) return round2(qty);
  if (from === "kg" && to === "g") return round2(qty * 1000);
  if (from === "g" && to === "kg") return round2(qty / 1000);
  if (from === "l" && to === "ml") return round2(qty * 1000);
  if (from === "ml" && to === "l") return round2(qty / 1000);
  throw new DomainError(`Cannot convert ${from} to ${to}`);
}

export function scaleQuantity(baseQty: number, baseServings: number, targetServings: number): number {
  if (baseServings <= 0) throw new DomainError("Recipe servings must be greater than 0");
  if (targetServings < 0) throw new DomainError("Target servings cannot be negative");
  return round2((baseQty / baseServings) * targetServings);
}

export function computeShortage(
  requiredQty: number,
  requiredUnit: UnitOfMeasure,
  availableQty: number,
  availableUnit: UnitOfMeasure,
): { availableInReqUnit: number; shortageQty: number } {
  let availableInReqUnit = 0;
  try {
    availableInReqUnit = convertUnit(availableQty, availableUnit, requiredUnit);
  } catch {
    availableInReqUnit = 0; // Incompatible units cannot satisfy requirement automatically
  }
  return {
    availableInReqUnit,
    shortageQty: Math.max(0, round2(requiredQty - availableInReqUnit)),
  };
}

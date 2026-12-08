import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EventStatusBadge, PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { Flash, Stat } from "@/components/shared/common";
import { Button } from "@/components/ui/button";

describe("shared components", () => {
  it("shows human-readable status labels", () => {
    render(<><EventStatusBadge status="open_for_joining" /><PaymentStatusBadge status="awaiting_verification" /></>);
    expect(screen.getByText("Open for joining")).toBeInTheDocument();
    expect(screen.getByText("Awaiting verification")).toBeInTheDocument();
  });
  it("labels demo data clearly", () => {
    render(<DemoBadge />);
    expect(screen.getByText("Demo data")).toHaveAttribute("title", expect.stringContaining("Not a real transaction"));
  });
  it("announces errors to assistive tech", () => {
    render(<Flash error="Payment failed" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Payment failed");
  });
  it("renders stats and buttons", () => {
    render(<><Stat label="Collected" value="₹480" /><Button>Pay</Button></>);
    expect(screen.getByText("₹480")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay" })).toBeEnabled();
  });
});

/**
 * What each payment buys. Amounts are in paise. Business is a monthly
 * payment link for now (no automatic renewal), as agreed for Phase 4.
 */
export type PlanId = "check" | "business";

export interface Plan {
  id: PlanId;
  name: string;
  amountPaise: number;
  /** Days of API access each payment adds. */
  days: number;
  /** Leak tests allowed per calendar month (UTC). */
  testsPerMonth: number;
}

export const PLANS: Record<PlanId, Plan> = {
  check: { id: "check", name: "One-time check (launch price)", amountPaise: 15_000_00, days: 30, testsPerMonth: 20 },
  business: { id: "business", name: "Business, one month", amountPaise: 5_000_00, days: 31, testsPerMonth: 200 },
};

export const isPlanId = (x: unknown): x is PlanId => x === "check" || x === "business";

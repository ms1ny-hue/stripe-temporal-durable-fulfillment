export type Sector = "equipment" | "education" | "services";
export type Order = {
  id: string;
  sector: Sector;
  sessionId: string;
  amount: number;
  currency: "usd";
  requiresApproval: boolean;
};
export type PaymentSignal = {
  eventId: string;
  sessionId: string;
  orderId: string;
  amount: number;
  currency: string;
  paid: boolean;
};
export type ApprovalSignal = { decisionId: string; approved: boolean };
export const fixtures: Order[] = [
  {
    id: "equipment-001",
    sector: "equipment",
    sessionId: "cs_test_equipment_fixture",
    amount: 12900,
    currency: "usd",
    requiresApproval: true,
  },
  {
    id: "education-001",
    sector: "education",
    sessionId: "cs_test_education_fixture",
    amount: 7900,
    currency: "usd",
    requiresApproval: false,
  },
  {
    id: "services-001",
    sector: "services",
    sessionId: "cs_test_services_fixture",
    amount: 25000,
    currency: "usd",
    requiresApproval: true,
  },
];
export const fulfillmentKind = (sector: Sector) =>
  ({
    equipment: "dispatch equipment",
    education: "grant course access",
    services: "open work order",
  })[sector];

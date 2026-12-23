import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { billingUrl, cancelSubscriptions, stripeClient, syncSubscription } from "./billing.js";

type Row = Record<string, unknown>;
const PLANS: Row[] = [
  { id: "solo", name: "Solo", seats: 1, stripe_price_id: "price_solo" },
  { id: "team", name: "Team", seats: 5, stripe_price_id: "price_team" },
  { id: "bureau", name: "Bureau", seats: 20, stripe_price_id: null },
];
let ws: Row;
let subs: Row[];

// Just enough of both clients: one filter, one row.
const admin = {
  from: (table: string) => {
    const rows = table === "plans" ? PLANS : [ws];
    const by = (col: string, value: unknown) => ({ maybeSingle: async () => ({ data: rows.find((r) => r[col] === value) ?? null, error: null }) });
    return { select: () => ({ eq: by }), update: (patch: Row) => ({ eq: async () => (Object.assign(ws, patch), { error: null }) }) };
  },
} as unknown as SupabaseClient;

const calls = { customer: vi.fn(async () => ({ id: "cus_1" })), checkout: vi.fn(async (_: Row) => ({ url: "checkout" })), portal: vi.fn(async (_: Row) => ({ url: "portal" })), cancel: vi.fn(async () => ({})) };
const stripe = {
  customers: { create: calls.customer },
  checkout: { sessions: { create: calls.checkout } },
  billingPortal: { sessions: { create: calls.portal } },
  subscriptions: { list: async () => ({ data: subs }), retrieve: async (id: string) => subs.find((s) => s.id === id), cancel: calls.cancel },
} as unknown as Stripe;

const sub = (id: string, status: string, price = "price_team", metadata: Row = { workspace_id: "w", plan: "team" }) => ({ id, status, metadata, customer: "cus_1", items: { data: [{ id: "si_1", price: { id: price } }] } });
const go = (plan: string | null, seatsUsed = 1) => billingUrl(stripe, admin, { workspaceId: "w", plan, seatsUsed, email: "a@example.com", origin: "https://app.test" });

beforeEach(() => {
  ws = { id: "w", name: "Bureau", plan_id: "trial", stripe_customer_id: null, stripe_subscription_id: null, subscription_status: null };
  subs = [];
  vi.clearAllMocks();
});

describe("billingUrl", () => {
  it("starts a checkout that names the workspace, and remembers the customer", async () => {
    expect(await go("team")).toBe("checkout");
    expect(calls.checkout.mock.calls[0]![0]).toMatchObject({ customer: "cus_1", line_items: [{ price: "price_team", quantity: 1 }], automatic_tax: { enabled: true }, subscription_data: { metadata: { workspace_id: "w", plan: "team" } } });
    expect(ws.stripe_customer_id).toBe("cus_1");
  });
  it("never sells a second subscription, also when the webhook has not arrived yet", async () => {
    ws.stripe_customer_id = "cus_1";
    subs = [sub("sub_1", "active")];
    expect(await go("solo")).toBe("portal");
    expect(calls.portal.mock.calls[0]![0]).toMatchObject({ flow_data: { subscription_update_confirm: { subscription: "sub_1", items: [{ id: "si_1", price: "price_solo" }] } } });
    expect(calls.checkout).not.toHaveBeenCalled();
  });
  it("sells again after the old one was canceled or never paid", async () => {
    ws.stripe_customer_id = "cus_1";
    subs = [sub("sub_1", "canceled"), sub("sub_2", "incomplete")];
    expect(await go("team")).toBe("checkout");
  });
  it("refuses a plan that is too small, not for sale, and managing without a customer", async () => {
    await expect(go("solo", 3)).rejects.toMatchObject({ status: 409 });
    await expect(go("bureau")).rejects.toMatchObject({ status: 501 });
    await expect(go(null)).rejects.toMatchObject({ status: 409 });
  });
});

describe("syncSubscription", () => {
  it("puts the plan of the price on the workspace", async () => {
    subs = [sub("sub_1", "active", "price_solo")];
    await syncSubscription(stripe, admin, "sub_1");
    expect(ws).toMatchObject({ plan_id: "solo", subscription_status: "active", stripe_subscription_id: "sub_1" });
  });
  it("keeps the plan it was bought as when the price is no longer sold", async () => {
    subs = [sub("sub_1", "active", "price_2025")];
    await syncSubscription(stripe, admin, "sub_1");
    expect(ws.plan_id).toBe("team");
  });
  it("does not let a failed first payment end the trial", async () => {
    subs = [sub("sub_1", "incomplete")];
    await syncSubscription(stripe, admin, "sub_1");
    expect(ws).toMatchObject({ plan_id: "trial", subscription_status: null });
  });
  it("records the end of the current one, and ignores the end of an older one", async () => {
    subs = [sub("sub_1", "canceled"), sub("sub_2", "active")];
    await syncSubscription(stripe, admin, "sub_2");
    await syncSubscription(stripe, admin, "sub_1");
    expect(ws.subscription_status).toBe("active");
    subs[1]!.status = "canceled";
    await syncSubscription(stripe, admin, "sub_2");
    expect(ws.subscription_status).toBe("canceled");
  });
  it("ignores subscriptions that are not ours", async () => {
    subs = [sub("sub_9", "active", "price_team", {})];
    await syncSubscription(stripe, admin, "sub_9");
    expect(ws.plan_id).toBe("trial");
  });
});

it("cancels everything before a workspace goes, and needs no Stripe when nothing was ever bought", async () => {
  await cancelSubscriptions(() => { throw new Error("niet nodig"); }, admin, "w");
  ws.stripe_customer_id = "cus_1";
  subs = [sub("sub_1", "active"), sub("sub_2", "past_due")];
  await cancelSubscriptions(() => stripe, admin, "w");
  expect(calls.cancel).toHaveBeenCalledTimes(2);
});

it("says in plain words that paying isn't possible yet", () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  expect(stripeClient).toThrow("Betalen kan nog niet");
  vi.unstubAllEnvs();
});

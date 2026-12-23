import type { SupabaseClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import { HttpError } from "./http.js";

export function stripeClient(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new HttpError(501, "Betalen kan nog niet. Probeer het later opnieuw.");
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

type Workspace = { id: string; name: string; plan_id: string; stripe_customer_id: string | null; stripe_subscription_id: string | null };

const load = async (admin: SupabaseClient, id: string): Promise<Workspace | null> => {
  const { data, error } = await admin.from("workspaces").select("id, name, plan_id, stripe_customer_id, stripe_subscription_id").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
};

/** Still something to pay or to manage. A first payment that never came through is not. */
const isLive = (s: Stripe.Subscription) => !["canceled", "incomplete", "incomplete_expired"].includes(s.status);

/** The page at Stripe where an owner takes a plan, changes it or manages the payment (`plan` null). */
export async function billingUrl(stripe: Stripe, admin: SupabaseClient, input: { workspaceId: string; plan: string | null; seatsUsed: number; email: string; origin: string }): Promise<string> {
  const ws = await load(admin, input.workspaceId);
  if (!ws) throw new HttpError(404, "Deze werkruimte bestaat niet meer.");
  const back = `${input.origin}/instellingen?tab=abonnement`;

  if (!input.plan) {
    if (!ws.stripe_customer_id) throw new HttpError(409, "Je hebt nog geen abonnement.");
    return (await stripe.billingPortal.sessions.create({ customer: ws.stripe_customer_id, locale: "nl", return_url: back })).url;
  }

  const { data: plan, error } = await admin.from("plans").select("name, seats, stripe_price_id").eq("id", input.plan).maybeSingle();
  if (error) throw error;
  if (!plan?.stripe_price_id) throw new HttpError(501, "Dit abonnement is nog niet te koop.");
  if (input.seatsUsed > plan.seats) throw new HttpError(409, `Jullie zijn met ${input.seatsUsed} en ${plan.name} heeft plek voor ${plan.seats}. Haal eerst leden of uitnodigingen weg.`);

  let customer = ws.stripe_customer_id;
  if (!customer) {
    // The idempotency key makes two quick clicks end up at one and the same customer.
    customer = (await stripe.customers.create({ email: input.email, name: ws.name, preferred_locales: ["nl"], metadata: { workspace_id: ws.id } }, { idempotencyKey: `customer-${ws.id}-${input.email}` })).id;
    const saved = await admin.from("workspaces").update({ stripe_customer_id: customer }).eq("id", ws.id);
    if (saved.error) throw saved.error;
  }

  // Asked at Stripe, not our own table: just after paying the webhook may not have arrived, and nobody should pay twice.
  const current = (await stripe.subscriptions.list({ customer, limit: 10 })).data.find(isLive);
  if (current) {
    const item = current.items.data[0]!;
    if (item.price.id === plan.stripe_price_id) return (await stripe.billingPortal.sessions.create({ customer, locale: "nl", return_url: back })).url;
    const session = await stripe.billingPortal.sessions.create({
      customer,
      locale: "nl",
      return_url: back,
      flow_data: {
        type: "subscription_update_confirm",
        subscription_update_confirm: { subscription: current.id, items: [{ id: item.id, price: plan.stripe_price_id, quantity: 1 }] },
        after_completion: { type: "redirect", redirect: { return_url: `${back}&betaald=${input.plan}` } },
      },
    });
    return session.url;
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    locale: "nl",
    line_items: [{ price: plan.stripe_price_id, quantity: 1 }],
    // Prices are without VAT; Stripe Tax adds it, or shifts it for a company with a VAT number elsewhere in the EU.
    automatic_tax: { enabled: true },
    tax_id_collection: { enabled: true },
    billing_address_collection: "required",
    customer_update: { address: "auto", name: "auto" },
    subscription_data: { metadata: { workspace_id: ws.id, plan: input.plan } },
    success_url: `${back}&betaald=${input.plan}`,
    cancel_url: back,
  });
  if (!session.url) throw new Error("Stripe gaf geen betaalpagina terug");
  return session.url;
}

/** Copies a subscription to its workspace. Reads it fresh from Stripe, because events can arrive late and out of order. */
export async function syncSubscription(stripe: Stripe, admin: SupabaseClient, subscriptionId: string): Promise<void> {
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const ws = sub.metadata.workspace_id ? await load(admin, sub.metadata.workspace_id) : null;
  // Of another product on the same Stripe account, or of a workspace that has been deleted.
  if (!ws) return;
  if (!isLive(sub) && ws.stripe_subscription_id !== sub.id) return;

  const price = sub.items.data[0]?.price.id;
  const { data: plan, error } = await admin.from("plans").select("id").eq("stripe_price_id", price ?? "").maybeSingle();
  if (error) throw error;
  // An old price stays valid for whoever pays it: the plan it was bought as is in the metadata.
  const planId = plan?.id ?? sub.metadata.plan;
  if (!planId) throw new Error(`Geen abonnement gevonden voor prijs ${price}`);

  const saved = await admin
    .from("workspaces")
    .update({ plan_id: planId, stripe_customer_id: typeof sub.customer === "string" ? sub.customer : sub.customer.id, stripe_subscription_id: sub.id, subscription_status: sub.status })
    .eq("id", ws.id);
  if (saved.error) throw saved.error;
}

/** Stops every payment of a workspace that is about to disappear. */
export async function cancelSubscriptions(stripe: () => Stripe, admin: SupabaseClient, workspaceId: string): Promise<void> {
  const ws = await load(admin, workspaceId);
  if (!ws?.stripe_customer_id) return;
  const client = stripe();
  for (const s of (await client.subscriptions.list({ customer: ws.stripe_customer_id, limit: 100 })).data) if (s.status !== "incomplete_expired") await client.subscriptions.cancel(s.id);
}

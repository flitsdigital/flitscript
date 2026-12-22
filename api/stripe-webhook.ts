import type Stripe from "stripe";
import { stripeClient, syncSubscription } from "../server/billing.js";
import { asAdmin, env, HttpError, route } from "../server/http.js";

/** Called by Stripe. The signature is the only proof of that, so nothing happens before it is checked. */
export const POST = route(async (request) => {
  const stripe = stripeClient();
  const secret = env("STRIPE_WEBHOOK_SECRET");
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(await request.text(), request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    throw new HttpError(400, "Ongeldige handtekening.");
  }
  // An error becomes a 500, after which Stripe sends the event again.
  if (event.type.startsWith("customer.subscription.")) await syncSubscription(stripe, asAdmin(), (event.data.object as Stripe.Subscription).id);
  return Response.json({ received: true });
});

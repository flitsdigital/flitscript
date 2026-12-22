import { handleSchedule } from "@vercel/schedules";
import { asAdmin } from "../server/http.js";
import { sweep } from "../server/sweep.js";

/** Every night, started by Vercel. Has no public address: see `functions` in vercel.json. */
export const POST = handleSchedule(async () => {
  console.log("sweep", await sweep(asAdmin()));
});

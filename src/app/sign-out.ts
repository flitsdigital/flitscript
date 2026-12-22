import { supabase } from "../data/db";
import { stopExports } from "../export/queue";
import { stopJobs } from "../upload/jobs";

/** Signs out on this computer and starts the page over, so nothing of this account stays in memory. */
export async function signOut(): Promise<void> {
  stopJobs();
  stopExports();
  await supabase.auth.signOut({ scope: "local" });
  location.assign("/");
}

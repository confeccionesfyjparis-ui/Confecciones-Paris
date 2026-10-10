import { getProfitabilityByPeriod } from "@/lib/actions/profitability";
import { ProfitabilityClient } from "./ProfitabilityClient";

export const dynamic = "force-dynamic";

export default async function ProfitabilityPage() {
  const data = await getProfitabilityByPeriod();
  return <ProfitabilityClient periods={data} />;
}

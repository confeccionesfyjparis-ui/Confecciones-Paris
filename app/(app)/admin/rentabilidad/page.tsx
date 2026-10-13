import { getProfitabilityByPeriod, getProfitabilityByReference } from "@/lib/actions/profitability";
import { ProfitabilityClient } from "./ProfitabilityClient";

export const dynamic = "force-dynamic";

export default async function ProfitabilityPage() {
  const [periods, references] = await Promise.all([getProfitabilityByPeriod(), getProfitabilityByReference()]);
  return <ProfitabilityClient periods={periods} references={references} />;
}

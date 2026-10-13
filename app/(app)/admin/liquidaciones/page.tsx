import { getSettlements } from "@/lib/actions/settlements";
import { getEmployees } from "@/lib/actions/employees";
import { getPeriods, getOpenPeriod } from "@/lib/actions/periods";
import { getOpenPeriodNovedades } from "@/lib/actions/deductions";
import { getFixedStaff, ensureFixedForOpenPeriod } from "@/lib/actions/fixed-staff";
import { SettlementsClient } from "./SettlementsClient";

export default async function SettlementsPage() {
  // el personal fijo siempre debe aparecer en el corte abierto
  await ensureFixedForOpenPeriod();
  const [settlements, employees, periods, openPeriod, openNovedades, fixedStaff] = await Promise.all([
    getSettlements(),
    getEmployees(true),
    getPeriods(),
    getOpenPeriod(),
    getOpenPeriodNovedades(),
    getFixedStaff(),
  ]);
  return (
    <SettlementsClient
      initialSettlements={settlements}
      employees={employees}
      periods={periods}
      openPeriod={openPeriod}
      initialOpenNovedades={openNovedades}
      fixedStaff={fixedStaff}
    />
  );
}

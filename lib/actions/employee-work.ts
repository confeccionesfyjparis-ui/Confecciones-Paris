"use server";

import { pool } from "@/lib/db";
import { requireAdminOrViewer } from "@/lib/auth";

export type DayRecord = {
  id: string;
  time: string;
  orderNumber: string;
  garmentName: string;
  operationName: string;
  qty: number;
  rate: number;
  total: number;
};
export type WorkDay = { date: string; units: number; total: number; records: DayRecord[] };
export type EmployeeWork = {
  employeeName: string;
  periodStart: string | null;
  periodEnd: string | null;
  totalUnits: number;
  totalAmount: number;
  days: WorkDay[]; // del más reciente al más antiguo
};

function bogotaToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
}
function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Trabajo día a día de un colaborador dentro del corte abierto (o del período indicado). */
export async function getEmployeeWork(employeeId: string, periodId?: string): Promise<EmployeeWork> {
  await requireAdminOrViewer();

  const empRes = await pool.query(`SELECT name FROM employees WHERE id = $1`, [employeeId]);
  const employeeName = empRes.rows[0]?.name || "";

  const periodRes = periodId
    ? await pool.query(
        `SELECT id, start_date::text AS s, end_date::text AS e FROM production_periods WHERE id = $1`,
        [periodId]
      )
    : await pool.query(
        `SELECT id, start_date::text AS s, end_date::text AS e FROM production_periods WHERE status = 'abierto' LIMIT 1`
      );
  const period = periodRes.rows[0];
  if (!period) {
    return { employeeName, periodStart: null, periodEnd: null, totalUnits: 0, totalAmount: 0, days: [] };
  }

  const recRes = await pool.query(
    `SELECT pr.id,
            (pr.registered_at AT TIME ZONE 'America/Bogota')::date::text AS day,
            to_char(pr.registered_at AT TIME ZONE 'America/Bogota', 'HH24:MI') AS time,
            po.number AS order_number, g.name AS garment_name,
            pr.operation_name, pr.qty, pr.rate, pr.total
     FROM production_records pr
     JOIN production_orders po ON po.id = pr.order_id
     JOIN garments g ON g.id = po.garment_id
     WHERE pr.employee_id = $1 AND pr.period_id = $2 AND pr.status IN ('activo','liquidado')
     ORDER BY pr.registered_at DESC`,
    [employeeId, period.id]
  );

  const byDay = new Map<string, WorkDay>();
  for (const r of recRes.rows) {
    if (!byDay.has(r.day)) byDay.set(r.day, { date: r.day, units: 0, total: 0, records: [] });
    const d = byDay.get(r.day)!;
    d.units += r.qty;
    d.total += Number(r.total);
    d.records.push({
      id: r.id,
      time: r.time,
      orderNumber: r.order_number,
      garmentName: r.garment_name,
      operationName: r.operation_name,
      qty: r.qty,
      rate: Number(r.rate),
      total: Number(r.total),
    });
  }

  // todos los días del corte hasta hoy (incluye los días sin registros)
  const last = bogotaToday() < period.e ? bogotaToday() : period.e;
  const days: WorkDay[] = [];
  for (let d = last; d >= period.s; d = addDays(d, -1)) {
    days.push(byDay.get(d) || { date: d, units: 0, total: 0, records: [] });
  }
  // registros fuera del rango calculado (por zona horaria) no se pierden
  for (const [d, wd] of byDay) if (!days.some((x) => x.date === d)) days.unshift(wd);
  days.sort((a, b) => (a.date < b.date ? 1 : -1));

  return {
    employeeName,
    periodStart: period.s,
    periodEnd: period.e,
    totalUnits: days.reduce((s, d) => s + d.units, 0),
    totalAmount: days.reduce((s, d) => s + d.total, 0),
    days,
  };
}

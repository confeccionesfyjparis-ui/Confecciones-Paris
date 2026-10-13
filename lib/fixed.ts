// Helpers (NO son server actions) para el personal fijo.

export function fixedLine(amount: number) {
  return [{ operationName: "Prestación de servicios", qty: 1, rate: amount, total: amount }];
}

/**
 * Crea, para el período dado, la liquidación manual de cada persona fija
 * activa que todavía no tenga una. Es idempotente. Devuelve cuántas creó.
 */
export async function ensureFixedSettlements(client: any, periodId: string): Promise<number> {
  const res = await client.query(
    `INSERT INTO settlements (period_id, employee_id, total, lines, deductions, net_total, is_manual, sealed)
     SELECT $1, e.id, e.fixed_salary,
            jsonb_build_array(jsonb_build_object(
              'operationName','Prestación de servicios','qty',1,'rate',e.fixed_salary,'total',e.fixed_salary)),
            COALESCE((SELECT jsonb_agg(jsonb_build_object('id',d.id,'concept',d.concept,'amount',d.amount,'note',d.note) ORDER BY d.created_at)
                      FROM deductions d WHERE d.period_id = $1 AND d.employee_id = e.id), '[]'::jsonb),
            e.fixed_salary + COALESCE((SELECT SUM(CASE WHEN d.concept = 'Pago por prestación de servicios' THEN d.amount ELSE -d.amount END)
                      FROM deductions d WHERE d.period_id = $1 AND d.employee_id = e.id), 0),
            true, false
     FROM employees e
     WHERE e.fixed_salary IS NOT NULL AND e.active = true
       AND NOT EXISTS (SELECT 1 FROM settlements s WHERE s.period_id = $1 AND s.employee_id = e.id)
     RETURNING id`,
    [periodId]
  );
  return res.rowCount ?? 0;
}

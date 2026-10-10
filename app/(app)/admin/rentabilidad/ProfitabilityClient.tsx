"use client";

import { useState } from "react";
import type { PeriodProfit } from "@/lib/actions/profitability";

const money = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n || 0)).toLocaleString("es-CO");
function human(iso: string) {
  return new Date(iso + "T00:00:00").toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
}

export function ProfitabilityClient({ periods }: { periods: PeriodProfit[] }) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set(periods[0] ? [periods[0].periodId] : []));
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  return (
    <div>
      <div className="text-[15px] font-semibold text-[var(--navy)] mb-1">Rentabilidad por corte</div>
      <div className="text-xs text-[var(--muted)] mb-3.5">
        Ingreso = prendas terminadas (con todas sus operaciones) en el corte × precio de venta. Costo = pago por destajo del corte
        + liquidaciones manuales. No incluye novedades (daños, préstamos).
      </div>

      {periods.length === 0 && <div className="text-center text-sm text-[var(--muted)] py-6">Todavía no hay cortes.</div>}

      <div className="flex flex-col gap-2">
        {periods.map((p) => {
          const open = openIds.has(p.periodId);
          const positive = p.profit >= 0;
          return (
            <div key={p.periodId} className="app-card">
              <button className="w-full flex justify-between items-center px-3.5 py-3 text-left" onClick={() => toggle(p.periodId)}>
                <div>
                  <div className="text-sm font-semibold">
                    {human(p.startDate)} – {human(p.endDate)}
                  </div>
                  <div className="text-xs text-[var(--muted)] mt-0.5">
                    {p.status === "abierto" ? "En curso" : "Cerrado"} · {p.unitsFinished.toLocaleString("es-CO")} prendas terminadas
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold" style={{ color: positive ? "var(--green)" : "var(--red)" }}>
                    {money(p.profit)}
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    {p.marginPct === null ? "sin ingresos" : `${p.marginPct.toFixed(1)}% margen`} {open ? "▲" : "▼"}
                  </div>
                </div>
              </button>

              {open && (
                <div className="px-3.5 pb-3.5 border-t border-[var(--card-border)] pt-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                    <Stat label="Ingreso" value={money(p.revenue)} />
                    <Stat label="Mano de obra (destajo)" value={money(p.laborCost)} />
                    <Stat label="Liquidaciones manuales" value={money(p.manualCost)} />
                    <Stat label="Utilidad" value={money(p.profit)} color={positive ? "var(--green)" : "var(--red)"} />
                  </div>

                  {p.missingPriceGarments.length > 0 && (
                    <div className="rounded-lg px-3 py-2 text-xs mb-3 bg-[var(--red-bg)] text-[var(--red)] border border-[#E3BBAB]">
                      Falta el precio de venta de: {p.missingPriceGarments.join(", ")}. Configúralo en Operaciones y tarifas para que cuente en el ingreso.
                    </div>
                  )}

                  {p.garments.length === 0 ? (
                    <div className="text-xs text-[var(--muted)]">Sin producción en este corte.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-xs text-[var(--muted)]">
                            <th className="py-1 pr-2 font-medium">Referencia</th>
                            <th className="py-1 pr-2 font-medium text-right">Terminadas</th>
                            <th className="py-1 pr-2 font-medium text-right">Ingreso</th>
                            <th className="py-1 pr-2 font-medium text-right">Mano de obra</th>
                            <th className="py-1 font-medium text-right">Utilidad</th>
                          </tr>
                        </thead>
                        <tbody>
                          {p.garments.map((g) => (
                            <tr key={g.garmentName} className="border-t border-[var(--card-border)]">
                              <td className="py-1.5 pr-2">{g.garmentName}</td>
                              <td className="py-1.5 pr-2 text-right">{g.unitsFinished.toLocaleString("es-CO")}</td>
                              <td className="py-1.5 pr-2 text-right">{money(g.revenue)}</td>
                              <td className="py-1.5 pr-2 text-right">{money(g.laborCost)}</td>
                              <td className="py-1.5 text-right font-semibold" style={{ color: g.profit >= 0 ? "var(--green)" : "var(--red)" }}>
                                {money(g.profit)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="text-xs text-[var(--muted)] mt-2">
                        La mano de obra de una referencia puede ser mayor al ingreso del corte cuando se cose mucho que aún no se termina; se compensa en cortes siguientes.
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-lg border border-[var(--card-border)] px-2.5 py-2">
      <div className="text-[11px] text-[var(--muted)]">{label}</div>
      <div className="text-sm font-semibold" style={color ? { color } : undefined}>{value}</div>
    </div>
  );
}

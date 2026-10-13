"use client";

import { useState } from "react";
import type { PeriodProfit, ReferenceTotal } from "@/lib/actions/profitability";

const money = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n || 0)).toLocaleString("es-CO");
function human(iso: string) {
  return new Date(iso + "T00:00:00").toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
}
const color = (n: number) => (n >= 0 ? "var(--green)" : "var(--red)");

export function ProfitabilityClient({ periods, references }: { periods: PeriodProfit[]; references: ReferenceTotal[] }) {
  const [view, setView] = useState<"corte" | "referencia">("corte");
  const [openIds, setOpenIds] = useState<Set<string>>(new Set(periods[0] ? [periods[0].periodId] : []));
  const [openRefs, setOpenRefs] = useState<Set<string>>(new Set());
  const toggle = (set: Set<string>, id: string, setter: (s: Set<string>) => void) => {
    const n = new Set(set);
    n.has(id) ? n.delete(id) : n.add(id);
    setter(n);
  };

  return (
    <div>
      <div className="text-[15px] font-semibold text-[var(--navy)] mb-2">Rentabilidad</div>
      <div className="flex gap-2 mb-3">
        {(["corte", "referencia"] as const).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className="rounded-lg px-3.5 py-2 text-[13px] font-semibold border"
            style={
              view === v
                ? { background: "var(--navy)", color: "white", borderColor: "var(--navy)" }
                : { background: "transparent", color: "var(--muted)", borderColor: "var(--card-border)" }
            }
          >
            {v === "corte" ? "Por corte" : "Por referencia (acumulado)"}
          </button>
        ))}
      </div>

      <div className="text-xs text-[var(--muted)] mb-3.5">
        Ingreso = prendas terminadas (con todas sus operaciones) × precio de venta. Costo = pago por destajo
        {view === "corte" ? " + liquidaciones manuales / personal fijo del corte" : " de la referencia"}. No incluye novedades (daños, préstamos).
      </div>

      {view === "corte" ? (
        <div className="flex flex-col gap-2">
          {periods.length === 0 && <div className="text-center text-sm text-[var(--muted)] py-6">Todavía no hay cortes.</div>}
          {periods.map((p) => {
            const open = openIds.has(p.periodId);
            return (
              <div key={p.periodId} className="app-card">
                <button className="w-full flex justify-between items-center px-3.5 py-3 text-left" onClick={() => toggle(openIds, p.periodId, setOpenIds)}>
                  <div>
                    <div className="text-sm font-semibold">{human(p.startDate)} – {human(p.endDate)}</div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      {p.status === "abierto" ? "En curso" : "Cerrado"} · {p.unitsFinished.toLocaleString("es-CO")} prendas terminadas
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold" style={{ color: color(p.profit) }}>{money(p.profit)}</div>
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
                      <Stat label="Personal fijo / manuales" value={money(p.manualCost)} />
                      <Stat label="Utilidad" value={money(p.profit)} c={color(p.profit)} />
                    </div>

                    {p.missingPriceGarments.length > 0 && (
                      <div className="rounded-lg px-3 py-2 text-xs mb-3 bg-[var(--red-bg)] text-[var(--red)] border border-[#E3BBAB]">
                        Falta el precio de venta de: {p.missingPriceGarments.join(", ")}. Configúralo en Operaciones y tarifas.
                      </div>
                    )}

                    {p.references.length === 0 ? (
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
                            {p.references.map((r) => (
                              <tr key={r.orderId} className="border-t border-[var(--card-border)]">
                                <td className="py-1.5 pr-2">
                                  <div className="font-medium">{r.orderNumber}</div>
                                  <div className="text-[11px] text-[var(--muted)]">{r.garmentName}</div>
                                </td>
                                <td className="py-1.5 pr-2 text-right">{r.unitsFinished.toLocaleString("es-CO")}</td>
                                <td className="py-1.5 pr-2 text-right">{money(r.revenue)}</td>
                                <td className="py-1.5 pr-2 text-right">{money(r.laborCost)}</td>
                                <td className="py-1.5 text-right font-semibold" style={{ color: color(r.profit) }}>{money(r.profit)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="text-xs text-[var(--muted)] mt-2">
                          La mano de obra de una referencia puede superar su ingreso del corte cuando se cose mucho que aún no se termina; se compensa en cortes siguientes (mira la vista “Por referencia”).
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {references.length === 0 && <div className="text-center text-sm text-[var(--muted)] py-6">Todavía no hay producción por referencia.</div>}
          {references.map((r) => {
            const open = openRefs.has(r.orderId);
            return (
              <div key={r.orderId} className="app-card">
                <button className="w-full flex justify-between items-center px-3.5 py-3 text-left" onClick={() => toggle(openRefs, r.orderId, setOpenRefs)}>
                  <div>
                    <div className="text-sm font-semibold">{r.orderNumber} <span className="font-normal text-[var(--muted)]">· {r.garmentName}</span></div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      {r.unitsFinished.toLocaleString("es-CO")} de {r.initialQty.toLocaleString("es-CO")} terminadas
                      {r.status === "cerrada" ? " · orden cerrada" : ""}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold" style={{ color: color(r.profit) }}>{money(r.profit)}</div>
                    <div className="text-xs text-[var(--muted)]">
                      {r.marginPct === null ? "sin ingresos" : `${r.marginPct.toFixed(1)}% margen`} {open ? "▲" : "▼"}
                    </div>
                  </div>
                </button>
                {open && (
                  <div className="px-3.5 pb-3.5 border-t border-[var(--card-border)] pt-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                      <Stat label="Ingreso (terminadas × precio)" value={money(r.revenue)} />
                      <Stat label="Mano de obra acumulada" value={money(r.laborCost)} />
                      <Stat label="Costo por prenda terminada" value={r.costPerFinished === null ? "—" : money(r.costPerFinished)} />
                      <Stat label="Precio de venta" value={r.salePrice ? money(r.salePrice) : "Sin precio"} />
                    </div>
                    {!r.salePrice && (
                      <div className="rounded-lg px-3 py-2 text-xs mb-3 bg-[var(--red-bg)] text-[var(--red)] border border-[#E3BBAB]">
                        Falta el precio de venta de {r.garmentName}.
                      </div>
                    )}
                    <div className="text-xs font-semibold text-[var(--navy)] mb-1">Detalle por corte</div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-xs text-[var(--muted)]">
                            <th className="py-1 pr-2 font-medium">Corte</th>
                            <th className="py-1 pr-2 font-medium text-right">Terminadas</th>
                            <th className="py-1 pr-2 font-medium text-right">Ingreso</th>
                            <th className="py-1 pr-2 font-medium text-right">Mano de obra</th>
                            <th className="py-1 font-medium text-right">Utilidad</th>
                          </tr>
                        </thead>
                        <tbody>
                          {r.perPeriod.map((pp) => (
                            <tr key={pp.periodId} className="border-t border-[var(--card-border)]">
                              <td className="py-1.5 pr-2">{human(pp.startDate)} – {human(pp.endDate)}</td>
                              <td className="py-1.5 pr-2 text-right">{pp.unitsFinished.toLocaleString("es-CO")}</td>
                              <td className="py-1.5 pr-2 text-right">{money(pp.revenue)}</td>
                              <td className="py-1.5 pr-2 text-right">{money(pp.laborCost)}</td>
                              <td className="py-1.5 text-right font-semibold" style={{ color: color(pp.profit) }}>{money(pp.profit)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="text-xs text-[var(--muted)] mt-2">
                      Mientras la orden esté en proceso, la utilidad incluye la mano de obra de prendas aún sin terminar, así que se ve más baja de lo que será al cerrar. No incluye el personal fijo, que es costo general del corte.
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, c }: { label: string; value: string; c?: string }) {
  return (
    <div className="rounded-lg border border-[var(--card-border)] px-2.5 py-2">
      <div className="text-[11px] text-[var(--muted)]">{label}</div>
      <div className="text-sm font-semibold" style={c ? { color: c } : undefined}>{value}</div>
    </div>
  );
}

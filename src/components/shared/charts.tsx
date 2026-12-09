"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/utils/format";

interface Datum { name: string; value: number }
const axis = { stroke: "rgb(100 116 139)", fontSize: 11, tickLine: false, axisLine: false } as const;
const tip = { contentStyle: { background: "rgb(var(--surface))", border: "1px solid rgb(var(--border))", borderRadius: 12, fontSize: 12 } };

export function BarCard({ title, data, prefix = "", suffix = "", currency, empty }: { title: string; data: Datum[]; prefix?: string; suffix?: string; currency?: string; empty?: string }) {
  const valueText = (value: number) => currency ? formatMoney(value, currency) : `${prefix}${value}${suffix}`;
  return (
    <figure className="rounded-2xl border border-border bg-surface p-4 shadow-card">
      <figcaption className="mb-3 text-sm font-bold">{title}</figcaption>
      {data.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">{empty ?? "No data yet"}</p> : (
        <div className="h-48" role="img" aria-label={`${title}: ${data.map((d) => `${d.name} ${valueText(d.value)}`).join(", ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ left: -18, right: 4, top: 4 }}>
              <CartesianGrid vertical={false} stroke="rgb(var(--border))" />
              <XAxis dataKey="name" {...axis} interval="preserveStartEnd" />
              <YAxis {...axis} allowDecimals={false} />
              <Tooltip {...tip} formatter={(v) => valueText(Number(v))} cursor={{ fill: "rgb(var(--muted))" }} />
              <Bar dataKey="value" fill="rgb(5 150 105)" radius={[6, 6, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

export function LineCard({ title, data, suffix = "" }: { title: string; data: Datum[]; suffix?: string }) {
  return (
    <figure className="rounded-2xl border border-border bg-surface p-4 shadow-card">
      <figcaption className="mb-3 text-sm font-bold">{title}</figcaption>
      {data.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No data yet</p> : (
        <div className="h-48" role="img" aria-label={`${title}: ${data.map((d) => `${d.name} ${d.value}${suffix}`).join(", ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ left: -18, right: 8, top: 4 }}>
              <CartesianGrid vertical={false} stroke="rgb(var(--border))" />
              <XAxis dataKey="name" {...axis} interval="preserveStartEnd" />
              <YAxis {...axis} domain={[0, 100]} />
              <Tooltip {...tip} formatter={(v) => `${v}${suffix}`} />
              <Line type="monotone" dataKey="value" stroke="rgb(5 150 105)" strokeWidth={2.5} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

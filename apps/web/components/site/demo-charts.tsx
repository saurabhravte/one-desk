"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "~/components/ui/chart";

/**
 * Three charts for How it works (T9.2). The numbers are made up to show what the
 * product does, and each chart says so in its caption. Every chart has the same
 * numbers as a table for screen readers (DESIGN §8); series differ by more than colour
 * (line style, legend shapes).
 */

const TIME = [
  { week: "Week 1", before: 9.5, after: 9.1 },
  { week: "Week 2", before: 9.8, after: 7.4 },
  { week: "Week 3", before: 9.2, after: 6.2 },
  { week: "Week 4", before: 9.6, after: 5.6 },
];
const timeConfig = {
  before: { label: "Without OneDesk", color: "var(--chart-3)" },
  after: { label: "With OneDesk", color: "var(--chart-1)" },
} satisfies ChartConfig;

const INBOX = [
  { day: "Mon", important: 6, normal: 18, later: 31 },
  { day: "Tue", important: 9, normal: 15, later: 27 },
  { day: "Wed", important: 4, normal: 20, later: 35 },
  { day: "Thu", important: 7, normal: 14, later: 24 },
  { day: "Fri", important: 5, normal: 11, later: 29 },
];
const inboxConfig = {
  important: { label: "Important", color: "var(--chart-1)" },
  normal: { label: "Normal", color: "var(--chart-2)" },
  later: { label: "Later", color: "var(--chart-4)" },
} satisfies ChartConfig;

const ASSIST = [
  { week: "Week 1", approved: 12, edited: 7 },
  { week: "Week 2", approved: 19, edited: 6 },
  { week: "Week 3", approved: 26, edited: 5 },
  { week: "Week 4", approved: 31, edited: 4 },
];
const assistConfig = {
  approved: { label: "Approved as suggested", color: "var(--chart-1)" },
  edited: { label: "Edited first", color: "var(--chart-2)" },
} satisfies ChartConfig;

function ChartCard({
  title,
  children,
  legend,
  table,
}: {
  title: string;
  children: React.ReactNode;
  legend: { label: string; color: string; dashed?: boolean }[];
  table: { head: string[]; rows: (string | number)[][] };
}) {
  return (
    <figure className="bg-card flex flex-col gap-3 rounded-2xl border p-5">
      <h3 className="text-h3">{title}</h3>
      {children}
      <ul className="text-meta text-muted-foreground flex flex-wrap gap-3" aria-hidden>
        {legend.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5">
            <span
              className="h-0.5 w-4"
              style={{
                background: l.dashed
                  ? `repeating-linear-gradient(90deg, ${l.color} 0 4px, transparent 4px 7px)`
                  : l.color,
              }}
            />
            {l.label}
          </li>
        ))}
      </ul>
      <figcaption className="text-meta text-muted-foreground italic">
        Illustrative demo data
      </figcaption>
      <div className="sr-only">
        <table>
          <caption>{title} (illustrative demo data)</caption>
          <thead>
            <tr>
              {table.head.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={String(r[0])}>
                {r.map((cell, i) =>
                  i === 0 ? (
                    <th key={i} scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={i}>{cell}</td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export function DemoCharts() {
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <ChartCard
        title="Hours in email per week"
        legend={[
          { label: "Without OneDesk", color: "var(--chart-3)", dashed: true },
          { label: "With OneDesk", color: "var(--chart-1)" },
        ]}
        table={{
          head: ["Week", "Without OneDesk", "With OneDesk"],
          rows: TIME.map((t) => [t.week, t.before, t.after]),
        }}
      >
        <ChartContainer config={timeConfig} className="aspect-auto h-48 w-full" aria-hidden>
          <LineChart accessibilityLayer={false} data={TIME} margin={{ left: -20, right: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="week" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width={40} domain={[0, 12]} />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Line
              dataKey="before"
              stroke="var(--color-before)"
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
            />
            <Line dataKey="after" stroke="var(--color-after)" strokeWidth={2.5} dot />
          </LineChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        title="Your inbox by importance"
        legend={[
          { label: "Important", color: "var(--chart-1)" },
          { label: "Normal", color: "var(--chart-2)" },
          { label: "Later", color: "var(--chart-4)" },
        ]}
        table={{
          head: ["Day", "Important", "Normal", "Later"],
          rows: INBOX.map((d) => [d.day, d.important, d.normal, d.later]),
        }}
      >
        <ChartContainer config={inboxConfig} className="aspect-auto h-48 w-full" aria-hidden>
          <BarChart accessibilityLayer={false} data={INBOX} margin={{ left: -20, right: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width={40} />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Bar dataKey="important" stackId="a" fill="var(--color-important)" />
            <Bar dataKey="normal" stackId="a" fill="var(--color-normal)" />
            <Bar dataKey="later" stackId="a" fill="var(--color-later)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard
        title="Assistant suggestions"
        legend={[
          { label: "Approved as suggested", color: "var(--chart-1)" },
          { label: "Edited first", color: "var(--chart-2)", dashed: true },
        ]}
        table={{
          head: ["Week", "Approved as suggested", "Edited first"],
          rows: ASSIST.map((a) => [a.week, a.approved, a.edited]),
        }}
      >
        <ChartContainer config={assistConfig} className="aspect-auto h-48 w-full" aria-hidden>
          <LineChart accessibilityLayer={false} data={ASSIST} margin={{ left: -20, right: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="week" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width={40} />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Line dataKey="approved" stroke="var(--color-approved)" strokeWidth={2.5} dot />
            <Line
              dataKey="edited"
              stroke="var(--color-edited)"
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
            />
          </LineChart>
        </ChartContainer>
      </ChartCard>
    </div>
  );
}

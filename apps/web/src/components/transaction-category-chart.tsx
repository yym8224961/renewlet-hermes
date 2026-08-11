/**
 * 月度实际支出分类饼图。
 *
 * 这里刻意只把 expense 放进饼图：收入和退款不是支出分类，若直接合并会让图形把两种相反方向的现金流混成“开销”。
 * 收入、退款和净额会在同页的“流水分类细则”表中按分类分别列出。
 */

import { useMemo } from "react";
import { Cell, Pie, PieChart, Tooltip } from "recharts";
import type { ConfigItem } from "@/types/config";
import type { MonthlyLedgerCategorySummary } from "@/modules/ledger/domain/monthly-ledger-model";
import { RechartsFrame } from "@/components/recharts-frame";
import { useI18n } from "@/i18n/I18nProvider";

interface TransactionCategoryChartProps {
  summaries: readonly MonthlyLedgerCategorySummary[];
  categories: readonly ConfigItem[];
  defaultCurrency: string;
}

const FALLBACK_COLORS = [
  "hsl(160 84% 45%)",
  "hsl(200 80% 50%)",
  "hsl(280 70% 55%)",
  "hsl(35 90% 55%)",
  "hsl(350 75% 55%)",
  "hsl(180 60% 45%)",
  "hsl(45 90% 50%)",
  "hsl(320 70% 55%)",
];

const CHART_HEIGHT = 190;

function fallbackColorAt(index: number): string {
  return FALLBACK_COLORS[index % FALLBACK_COLORS.length] ?? "hsl(160 84% 45%)";
}

type ChartTooltipPayload = { value?: unknown; name?: unknown; payload?: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readTooltipProps(value: unknown): { active: boolean; payload: readonly ChartTooltipPayload[] } {
  if (!isRecord(value)) return { active: false, payload: [] };
  const payload = Array.isArray(value["payload"])
    ? value["payload"].filter(isRecord)
    : [];
  return { active: value["active"] === true, payload };
}

export function TransactionCategoryChart({ summaries, categories, defaultCurrency }: TransactionCategoryChartProps) {
  const { formatCurrency, label } = useI18n();
  const categoryByValue = useMemo(() => new Map(categories.map((category) => [category.value, category])), [categories]);
  const data = useMemo(() => summaries
    .filter((summary) => summary.expense > 0)
    .map((summary, index) => {
      const config = categoryByValue.get(summary.category);
      return {
        name: config ? label(config.labels) : summary.category,
        value: summary.expense,
        color: config?.color ?? fallbackColorAt(index),
        transactionCount: summary.transactionCount,
      };
    }), [categoryByValue, label, summaries]);

  const CustomTooltip = ({ active, payload }: { active: boolean; payload: readonly ChartTooltipPayload[] }) => {
    const first = payload[0];
    if (!active || !first) return null;
    const value = typeof first.value === "number" ? first.value : Number(first.value);
    const name = typeof first.name === "string" || typeof first.name === "number" ? String(first.name) : "";
    const payloadRecord = isRecord(first.payload) ? first.payload : null;
    const count = typeof payloadRecord?.["transactionCount"] === "number" ? payloadRecord["transactionCount"] : null;
    return (
      <div className="rounded-lg border border-border bg-popover px-4 py-3 shadow-lg">
        <p className="font-medium text-foreground">{name}</p>
        <p className="text-sm text-muted-foreground">
          {Number.isFinite(value) ? formatCurrency(value, defaultCurrency) : "—"}
          {count === null ? "" : ` · ${count} 笔支出`}
        </p>
      </div>
    );
  };

  if (data.length === 0) {
    return <div className="flex h-64 items-center justify-center text-muted-foreground">本月暂无实际支出分类。</div>;
  }

  return (
    <div className="grid min-w-0 gap-2" data-testid="transaction-category-chart">
      <RechartsFrame height={CHART_HEIGHT} testId="transaction-category-chart-frame">
        <PieChart
          accessibilityLayer
          margin={{ top: 4, right: 4, bottom: 4, left: 4 }}
          tabIndex={0}
          title="本月支出分类"
        >
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            innerRadius="56%"
            outerRadius="90%"
            paddingAngle={4}
            cornerRadius={4}
            dataKey="value"
            rootTabIndex={-1}
            strokeWidth={0}
            isAnimationActive={false}
          >
            {data.map((entry) => (
              <Cell
                key={entry.name}
                fill={entry.color}
                focusable={false}
                className="transition-all duration-300 hover:opacity-80"
              />
            ))}
          </Pie>
          <Tooltip
            content={(props: unknown) => <CustomTooltip {...readTooltipProps(props)} />}
            isAnimationActive={false}
            offset={12}
            allowEscapeViewBox={{ x: true, y: true }}
            wrapperStyle={{ pointerEvents: "none" }}
          />
        </PieChart>
      </RechartsFrame>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-2" role="list">
        {data.map((entry) => (
          <div key={entry.name} className="flex min-w-0 items-center gap-2" role="listitem">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} aria-hidden="true" />
            <span className="truncate text-sm text-muted-foreground">{entry.name}</span>
            <span className="text-xs text-muted-foreground/80">{formatCurrency(entry.value, defaultCurrency)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

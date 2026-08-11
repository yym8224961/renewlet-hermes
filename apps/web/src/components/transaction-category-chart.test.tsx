import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigItem } from "@/types/config";
import { labels } from "@/i18n/locales";
import type { MonthlyLedgerCategorySummary } from "@/modules/ledger/domain/monthly-ledger-model";
import { TransactionCategoryChart } from "./transaction-category-chart";

const mocks = vi.hoisted(() => ({
  pieProps: [] as Array<Record<string, unknown>>,
  cellProps: [] as Array<Record<string, unknown>>,
}));

vi.mock("recharts", () => ({
  Cell: (props: Record<string, unknown>) => {
    mocks.cellProps.push(props);
    return null;
  },
  Pie: ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => {
    mocks.pieProps.push(props);
    return <div>{children}</div>;
  },
  PieChart: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  ResponsiveContainer: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Tooltip: () => null,
}));

const categories: ConfigItem[] = [
  { id: "food", value: "food", labels: labels("餐饮", "Food"), color: "#f97316" },
  { id: "transport", value: "transport", labels: labels("交通", "Transport"), color: "#38bdf8" },
];

const summaries: MonthlyLedgerCategorySummary[] = [
  { category: "food", transactionCount: 2, expense: 130, income: 0, refund: 20, netCashflow: -110 },
  { category: "transport", transactionCount: 1, expense: 50, income: 0, refund: 0, netCashflow: -50 },
  { category: "salary", transactionCount: 1, expense: 0, income: 300, refund: 0, netCashflow: 300 },
];

describe("TransactionCategoryChart", () => {
  beforeEach(() => {
    mocks.pieProps.length = 0;
    mocks.cellProps.length = 0;
  });

  it("plots only actual expense categories and keeps the legend readable", () => {
    render(<TransactionCategoryChart summaries={summaries} categories={categories} defaultCurrency="CNY" />);

    expect(mocks.pieProps).toEqual([
      expect.objectContaining({
        data: [
          { name: "餐饮", value: 130, color: "#f97316", transactionCount: 2 },
          { name: "交通", value: 50, color: "#38bdf8", transactionCount: 1 },
        ],
        innerRadius: "56%",
        outerRadius: "90%",
      }),
    ]);
    expect(within(screen.getByRole("list")).getByText("餐饮")).toBeInTheDocument();
    expect(within(screen.getByRole("list")).getByText("交通")).toBeInTheDocument();
    expect(screen.queryByText("工资")).not.toBeInTheDocument();
  });
});

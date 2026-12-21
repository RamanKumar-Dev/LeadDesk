import type { AdminStatsData } from "@/types/admin";

interface DashboardStatsProps {
  stats: AdminStatsData | null;
  isLoading: boolean;
}

interface StatCardConfig {
  key: keyof AdminStatsData;
  label: string;
  accent: string;
}

const STAT_CARDS: readonly StatCardConfig[] = [
  { key: "total", label: "Total Leads", accent: "text-slate-900 dark:text-slate-100" },
  { key: "new", label: "New Leads", accent: "text-blue-700 dark:text-blue-300" },
  { key: "contacted", label: "Contacted Leads", accent: "text-amber-700 dark:text-amber-300" },
  { key: "qualified", label: "Qualified Leads", accent: "text-emerald-700 dark:text-emerald-300" },
  { key: "lost", label: "Lost Leads", accent: "text-red-700 dark:text-red-300" },
];

export function DashboardStats({ stats, isLoading }: DashboardStatsProps) {
  return (
    <section
      aria-label="Lead statistics"
      className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5"
    >
      {STAT_CARDS.map((card) => (
        <div
          key={card.key}
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {card.label}
          </p>
          {isLoading || !stats ? (
            <div
              aria-hidden="true"
              className="mt-2 h-8 w-16 animate-pulse rounded bg-slate-200 dark:bg-slate-800"
            />
          ) : (
            <p className={`mt-1.5 text-2xl font-semibold tracking-tight ${card.accent}`}>
              {stats[card.key].toLocaleString()}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}

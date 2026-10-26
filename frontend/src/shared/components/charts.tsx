import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TurnoverPoint } from '@/api/types';
import { formatDateShort, formatMoney, formatMoneyShort } from '@/shared/lib/format';

const axis = { fontSize: 11, fill: 'var(--muted-foreground)' };

function TipBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="text-muted-foreground">{label}</p>
      <p className="font-semibold tnum text-foreground">{value}</p>
    </div>
  );
}

/** Поступления на расчётный счёт по месяцам (одна серия — без легенды, заголовок называет её) */
export function TurnoverChart({ data, height = 180 }: { data: TurnoverPoint[]; height?: number }) {
  const rows = data.map((d) => ({ m: new Date(d.month).toLocaleDateString('ru-RU', { month: 'short' }).replace('.', ''), full: new Date(d.month).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }), v: d.inflow }));
  return (
    <div style={{ height }} role="img" aria-label={`Поступления по месяцам: ${rows.map((r) => `${r.full} ${formatMoneyShort(r.v)}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 0, left: 0, bottom: 0 }} barCategoryGap={4}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
          <XAxis dataKey="m" tickLine={false} axisLine={false} tick={axis} interval="preserveStartEnd" />
          <YAxis tickLine={false} axisLine={false} tick={axis} width={64} tickFormatter={(v: number) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн` : `${Math.round(v / 1e3)} тыс`)} />
          <Tooltip cursor={{ fill: 'var(--muted)' }} content={({ active, payload }) => (active && payload?.[0] ? <TipBox label={payload[0].payload.full} value={formatMoney(payload[0].value as number)} /> : null)} />
          <Bar dataKey="v" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Остаток долга по графику платежей */
export function BalanceChart({ data, height = 200 }: { data: { date: string; balance: number }[]; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label="Остаток долга по графику платежей">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="bal" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.25} />
              <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tick={axis} tickFormatter={(d: string) => formatDateShort(d)} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} tick={axis} width={64} tickFormatter={(v: number) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн` : `${Math.round(v / 1e3)} тыс`)} />
          <Tooltip cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }} content={({ active, payload }) => (active && payload?.[0] ? <TipBox label={formatDateShort(payload[0].payload.date)} value={`Остаток ${formatMoney(payload[0].value as number)}`} /> : null)} />
          <Area type="monotone" dataKey="balance" stroke="var(--chart-2)" strokeWidth={2} fill="url(#bal)" activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

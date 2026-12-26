import {
  BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import GlowCard from '../shared/GlowCard';
import { ChartPinPanel, type ChartPin } from '../shared/chartPin';
import { formatStudyHours } from '../../lib/utils';

const TT = {
  contentStyle: {
    background: 'hsl(var(--card) / 0.95)',
    border: '1px solid hsl(var(--border) / 0.2)',
    borderRadius: 12,
    fontSize: 12,
    color: 'hsl(var(--foreground))',
  },
};

export interface DistSlice {
  name: string;
  value: number;
  color: string;
}

export function DifficultyTimePieGrid({
  diffDist,
  timeDistData,
  mounted,
  pinDiff,
  pinTime,
}: {
  diffDist: DistSlice[];
  timeDistData: DistSlice[];
  mounted: boolean;
  pinDiff: ChartPin;
  pinTime: ChartPin;
}) {
  const diffTotal = diffDist.reduce((a, x) => a + x.value, 0);
  const timeTotal = timeDistData.reduce((a, x) => a + x.value, 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 cv-auto">
      {/* Difficulty Distribution */}
      <GlowCard className="p-4" paper>
        <h3 className="text-xs font-semibold text-foreground mb-2">🎯 Difficulty Distribution</h3>
        <ChartPinPanel
          pin={pinDiff}
          className="mb-1"
          hint="Tap a slice for its numbers"
          describe={(d) => ({
            title: `${d.name} topics`,
            rows: [
              { label: 'Topics', value: `${d.value}`, color: d.color },
              { label: 'Share', value: `${diffTotal > 0 ? Math.round((d.value / diffTotal) * 100) : 0}%` },
            ],
          })}
        />
        <ResponsiveContainer width="100%" height={200}>
          <PieChart>
            <Pie
              data={diffDist}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              outerRadius={56}
              innerRadius={28}
              onClick={pinDiff.onItemClick}
              style={{ cursor: 'pointer' }}
              isAnimationActive={mounted}
              animationBegin={0}
              animationDuration={600}
              label={({ percent }) => (percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : '')}
              labelLine={false}
            >
              {diffDist.map((d, i) => <Cell key={i} fill={d.color} />)}
            </Pie>
            <Tooltip {...TT} />
          </PieChart>
        </ResponsiveContainer>
        <div className="flex flex-wrap justify-center gap-2 mt-2">
          {diffDist.map(d => (
            <span key={d.name} className="flex items-center gap-1 text-xs font-bold">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
              {d.name}: {d.value} ({diffTotal > 0 ? Math.round((d.value / diffTotal) * 100) : 0}%)
            </span>
          ))}
        </div>
      </GlowCard>

      {/* Time Distribution */}
      {timeDistData.length > 0 && (
        <GlowCard className="p-4" paper>
          <h3 className="text-xs font-semibold text-foreground mb-2">⏱️ Time Distribution</h3>
          <ChartPinPanel
            pin={pinTime}
            className="mb-1"
            hint="Tap a slice for its numbers"
            describe={(d) => ({
              title: d.name,
              rows: [
                { label: 'Study time', value: formatStudyHours(d.value), color: d.color },
                { label: 'Share', value: `${timeTotal > 0 ? Math.round((d.value / timeTotal) * 100) : 0}%` },
              ],
            })}
          />
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie
                data={timeDistData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                outerRadius={56}
                innerRadius={28}
                onClick={pinTime.onItemClick}
                style={{ cursor: 'pointer' }}
                isAnimationActive={mounted}
                animationBegin={0}
                animationDuration={600}
                label={({ percent }) => (percent > 0.06 ? `${(percent * 100).toFixed(0)}%` : '')}
                labelLine={false}
              >
                {timeDistData.map((d, i) => <Cell key={i} fill={d.color} />)}
              </Pie>
              <Tooltip {...TT} formatter={(value: any) => [formatStudyHours(Number(value) || 0), 'Study time']} />
            </PieChart>
          </ResponsiveContainer>
          <div className="flex flex-wrap justify-center gap-2 mt-2">
            {timeDistData.map(d => (
              <span key={d.name} className="flex items-center gap-1 text-xs font-bold">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                {d.name}: {formatStudyHours(d.value)}
              </span>
            ))}
          </div>
        </GlowCard>
      )}
    </div>
  );
}

export function SubjectComparisonBarChart({
  data,
  pinSubj,
}: {
  data: { name: string; color: string; Topics: number; total: number; Hours: number }[];
  pinSubj: ChartPin;
}) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1">📊 Topics &amp; Hours by Subject</p>
      <ChartPinPanel
        pin={pinSubj}
        className="mb-1.5"
        hint="Tap a subject's bars for its numbers"
        describe={(d) => ({
          title: d.name,
          rows: [
            { label: 'Study time', value: formatStudyHours(d.Hours), color: 'hsl(var(--primary))' },
            { label: 'Topics', value: `${d.Topics}`, color: 'hsl(var(--secondary))' },
          ],
        })}
      />
      <ResponsiveContainer width="100%" height={Math.max(160, data.length * 34)}>
        <BarChart data={data} layout="vertical" margin={{ left: 4, right: 10 }} onClick={pinSubj.onChartClick} style={{ cursor: 'pointer' }}>
          <XAxis type="number" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} />
          <YAxis type="category" dataKey="name" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} width={68} />
          <Tooltip {...TT} formatter={(value: any, name: any) => [name === 'Hours' ? formatStudyHours(Number(value) || 0) : `${value} topics`, name]} />
          <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="Topics" fill="hsl(var(--secondary))" radius={[0, 4, 4, 0]} barSize={10} />
          <Bar dataKey="Hours" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} barSize={10} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

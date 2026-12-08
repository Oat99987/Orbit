const W = 760;
const H = 260;
const PAD = { left: 38, right: 14, top: 14, bottom: 30 };

function xAt(index, count) {
  const inner = W - PAD.left - PAD.right;
  if (count <= 1) return PAD.left + inner / 2;
  return PAD.left + (index / (count - 1)) * inner;
}

function yAt(value, max) {
  const inner = H - PAD.top - PAD.bottom;
  return PAD.top + inner - (value / max) * inner;
}

function linePath(points) {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
}

function areaPath(points, baseline) {
  if (!points.length) return '';
  return `${linePath(points)} L${points[points.length - 1].x.toFixed(1)} ${baseline} L${points[0].x.toFixed(1)} ${baseline} Z`;
}

export function SeriesChart({ data, lines, labelForDay = (day) => day }) {
  const max = Math.max(1, ...data.flatMap((row) => lines.map((line) => Number(row[line.key]) || 0)));
  const baseline = H - PAD.bottom;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={lines.map((line) => line.label).join(' and ')}>
        <title>{lines.map((line) => line.label).join(' and ')} over time</title>
        {ticks.map((tick) => {
          const y = PAD.top + (1 - tick) * (H - PAD.top - PAD.bottom);
          return (
            <g key={tick}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke="#E2E8F0" strokeWidth="1" strokeDasharray={tick === 0 ? '0' : '3 4'} />
              <text x={PAD.left - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#94A3B8">
                {Math.round(max * tick)}
              </text>
            </g>
          );
        })}

        {lines.map((line) => {
          const points = data.map((row, index) => ({
            x: xAt(index, data.length),
            y: yAt(Number(row[line.key]) || 0, max),
            value: Number(row[line.key]) || 0,
            day: row.day,
          }));
          return (
            <g key={line.key}>
              {line.fill ? <path d={areaPath(points, baseline)} fill={line.color} opacity="0.12" /> : null}
              <path d={linePath(points)} fill="none" stroke={line.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              {points.map((point) => (
                <circle key={`${line.key}-${point.day}`} cx={point.x} cy={point.y} r="2.6" fill="#fff" stroke={line.color} strokeWidth="2">
                  <title>{`${line.label} · ${labelForDay(point.day)}: ${point.value}`}</title>
                </circle>
              ))}
            </g>
          );
        })}

        {data.map((row, index) => {
          if (index % Math.ceil(data.length / 6) !== 0 && index !== data.length - 1) return null;
          return (
            <text key={row.day} x={xAt(index, data.length)} y={H - 8} textAnchor="middle" fontSize="10" fill="#94A3B8">
              {String(row.day).slice(5)}
            </text>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap gap-4">
        {lines.map((line) => (
          <span key={line.key} className="inline-flex items-center gap-1.5 text-xs text-ink-500">
            <span className="h-2 w-2 rounded-full" style={{ background: line.color }} />
            {line.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function HoursChart({ hours }) {
  const max = Math.max(1, ...hours.map((entry) => entry.count));
  return (
    <div className="flex items-end gap-1" style={{ height: 140 }}>
      {hours.map((entry) => {
        const height = Math.max(2, Math.round((entry.count / max) * 120));
        return (
          <div key={entry.hour} className="group flex flex-1 flex-col items-center justify-end gap-1" title={`${entry.hour}:00 — ${entry.count} messages`}>
            <span className="text-[10px] text-ink-400 opacity-0 transition group-hover:opacity-100">{entry.count}</span>
            <div
              className="w-full rounded-t-md bg-gradient-to-t from-brand-400 to-brand-300 transition group-hover:from-brand-500 group-hover:to-brand-400"
              style={{ height }}
            />
            <span className="text-[9px] text-ink-400">{entry.hour}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ChannelBars({ rows }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.id}>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-ink-700">
              <span className="text-ink-400" aria-hidden="true">#</span>
              <span className="truncate">{row.name}</span>
            </span>
            <span className="font-medium tabular-nums text-ink-600">{row.count.toLocaleString('en-US')}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-100">
            <div className="h-full rounded-full bg-brand-400" style={{ width: `${Math.max(3, (row.count / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

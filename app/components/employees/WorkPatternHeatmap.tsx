'use client';

import { InfoTip } from '@/components/InfoTip';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface Props {
  hours: number[];
}

export function WorkPatternHeatmap({ hours }: Props) {
  const max = Math.max(...hours, 0.01);

  return (
    <div>
      <div className="grid grid-cols-7 gap-1">
        {hours.map((value, index) => {
          const intensity = value / max;
          return (
            <div key={DAYS[index]} className="text-center">
              <div className="text-[10px] text-muted mb-1">{DAYS[index]}</div>
              <div
                className="h-10 rounded-md border border-border/50 flex items-center justify-center text-[10px] font-mono tabular-nums"
                style={{
                  backgroundColor: value > 0 ? `rgba(56, 189, 248, ${0.15 + intensity * 0.75})` : 'transparent',
                }}
                title={`${DAYS[index]}: ${value.toFixed(1)} hours`}
              >
                {value > 0 ? value.toFixed(0) : ''}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-muted mt-2 inline-flex items-center gap-1">
        Hours by weekday
        <InfoTip label="Hours by weekday">Shift clock times are not in this file, so hours stay on the day they were worked.</InfoTip>
      </p>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { cn } from '../../lib/utils';

type TimeParts = {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

function computeRemaining(endsAtIso: string): TimeParts {
  const diff = Math.max(0, Date.parse(endsAtIso) - Date.now());
  if (!Number.isFinite(diff) || diff <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { expired: false, days, hours, minutes, seconds };
}

export function PromoCountdown({
  endsAt,
  variant = 'card',
  className,
}: {
  endsAt: string;
  variant?: 'pill' | 'card';
  className?: string;
}) {
  const [remaining, setRemaining] = useState<TimeParts>(() => computeRemaining(endsAt));

  useEffect(() => {
    setRemaining(computeRemaining(endsAt));
    const id = window.setInterval(() => {
      setRemaining(computeRemaining(endsAt));
    }, 1000);
    return () => window.clearInterval(id);
  }, [endsAt]);

  if (remaining.expired) return null;

  const pad = (n: number) => String(n).padStart(2, '0');

  if (variant === 'pill') {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-white',
          className,
        )}
        aria-label={`Offer ends in ${remaining.days} days ${remaining.hours} hours`}
      >
        <Clock className="h-3 w-3 shrink-0" aria-hidden />
        {remaining.days}d : {pad(remaining.hours)}h : {pad(remaining.minutes)}m
      </span>
    );
  }

  return (
    <div
      className={cn('inline-flex items-center gap-2', className)}
      aria-label={`Offer ends in ${remaining.days} days, ${remaining.hours} hours, ${remaining.minutes} minutes`}
    >
      {[
        { label: 'Days', value: pad(remaining.days) },
        { label: 'Hrs', value: pad(remaining.hours) },
        { label: 'Min', value: pad(remaining.minutes) },
        { label: 'Sec', value: pad(remaining.seconds) },
      ].map((slot) => (
        <div
          key={slot.label}
          className="min-w-[54px] rounded-xl bg-white/10 border border-white/20 px-2.5 py-1.5 text-center backdrop-blur-sm"
        >
          <div className="text-lg font-display font-bold tabular-nums text-white leading-none">
            {slot.value}
          </div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-brand-200 mt-1">
            {slot.label}
          </div>
        </div>
      ))}
    </div>
  );
}

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const Clock = createContext(new Date());

// Only timestamp consumers need to update while the inbox sits open.
export function InboxClock({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return <Clock value={now}>{children}</Clock>;
}

const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short" });
const time = new Intl.DateTimeFormat("en-US", { timeStyle: "short" });
const fullDate = new Intl.DateTimeFormat("en-US", { dateStyle: "long" });
const zonedTime = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short",
});
const relative = new Intl.RelativeTimeFormat("en-US");

export function fullTimestamp(date: Date) {
  return fullDate.format(date) + ", " + zonedTime.format(date);
}

function compactLabel(date: Date, now: Date, minutes: number, label: string) {
  if (minutes < 0) return label;
  if (minutes < 1) return "Now";
  if (minutes < 60) return minutes + "m";
  if (date.toDateString() === now.toDateString()) return Math.floor(minutes / 60) + "h";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return date.toDateString() === yesterday.toDateString() ? "Yesterday" : label;
}

function age(date: Date, now: Date, minutes: number) {
  if (minutes < 1) return "just now";
  if (minutes < 60) return relative.format(-minutes, "minute");
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), "hour");
  const months =
    (now.getFullYear() - date.getFullYear()) * 12 +
    now.getMonth() - date.getMonth() - Number(now.getDate() < date.getDate());
  if (months >= 12) return relative.format(-Math.floor(months / 12), "year");
  if (months > 0) return relative.format(-months, "month");
  return relative.format(-Math.floor(minutes / 1440), "day");
}

export function MailTime({ date, compact = false }: { date: Date; compact?: boolean }) {
  const now = useContext(Clock);
  const minutes = Math.trunc((now.getTime() - date.getTime()) / 60_000);
  const year = date.getFullYear();
  const label = monthDay.format(date) + (year === now.getFullYear() ? "" : ", " + year);
  return (
    <time dateTime={date.toISOString()}>
      {compact ? (
        compactLabel(date, now, minutes, label)
      ) : (
        <>
          {weekday.format(date)}, {label}, {time.format(date)}{" "}
          {minutes >= 0 && <span>({age(date, now, minutes)})</span>}
        </>
      )}
    </time>
  );
}

import { useEffect, useState, type ReactNode } from 'react';

// Provisional screen-wide notice until the Command Interface design is settled (D373).
export function Notice({ children }: { children: ReactNode }) {
  return <div className="notice warning" role="status">{children}</div>;
}

export function LostConnectionMessage({ lastUpdatedAt }: { lastUpdatedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - lastUpdatedAt) / 1000));
  return <p>Lost connection to Core, last update <span aria-live="off">{seconds}s ago</span></p>;
}

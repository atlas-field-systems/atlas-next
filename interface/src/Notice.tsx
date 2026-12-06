import type { ReactNode } from 'react';

// Provisional screen-wide notice until the Command Interface design is settled (D373).
export function Notice({ children }: { children: ReactNode }) {
  return <div className="notice warning" role="status">{children}</div>;
}

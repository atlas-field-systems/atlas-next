export type Placement = { before: string } | { after: string };

export function readPlacement(value: unknown): Placement | undefined {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1) return;
  if ('before' in value && typeof value.before === 'string') return { before: value.before };
  if ('after' in value && typeof value.after === 'string') return { after: value.after };
}

export function placed(queue: readonly string[], id: string, placement?: Placement) {
  const order = queue.filter(item => item !== id);
  if (!placement) return [...order, id];
  const anchor = 'before' in placement ? placement.before : placement.after;
  const index = order.indexOf(anchor);
  if (index < 0) return undefined;
  order.splice(index + ('after' in placement ? 1 : 0), 0, id);
  return order;
}

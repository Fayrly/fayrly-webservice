import { Event } from '../models/event.model';

/**
 * Ticket sales stop at the event end, or at the start when `ends_at` is empty.
 * The API enforces the same rule, so keep both in step.
 */
export function isSalesClosed(
  event: Pick<Event, 'starts_at' | 'ends_at'> | null | undefined,
): boolean {
  if (!event) {
    return false;
  }
  const closeAt = event.ends_at ?? event.starts_at;
  return !!closeAt && new Date(closeAt).getTime() <= Date.now();
}

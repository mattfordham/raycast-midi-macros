export interface Destination {
  /** CoreMIDI unique ID: signed, can be negative. */
  uniqueId: number;
  displayName: string;
  isOnline: boolean;
}

/** Checks the untyped value returned by Swift before the rest of the extension relies on it. */
export function parseDestinations(value: unknown): Destination[] {
  if (!Array.isArray(value) || !value.every(isDestination)) {
    throw new Error("Unexpected destination list from Swift");
  }
  return value;
}

/** Finds the one online destination whose name starts with `prefix`. Throws rather than guess. */
export function findOnlyOnlineByPrefix(destinations: Destination[], prefix: string): Destination {
  const matches = destinations.filter(({ displayName, isOnline }) => isOnline && displayName.startsWith(prefix));
  if (matches.length === 0) {
    throw new Error(`${prefix} is not connected`);
  }
  if (matches.length > 1) {
    const names = matches.map(({ displayName }) => displayName).join(", ");
    throw new Error(`${matches.length} destinations match ${prefix}: ${names}`);
  }
  return matches[0];
}

function isDestination(value: unknown): value is Destination {
  if (typeof value !== "object" || value === null) return false;
  const { uniqueId, displayName, isOnline } = value as Record<string, unknown>;
  return Number.isInteger(uniqueId) && typeof displayName === "string" && typeof isOnline === "boolean";
}

import { signal } from '@angular/core';

/** The measures recipes are shown in; `original` leaves each recipe's own. */
export type UnitSystem = 'metric' | 'imperial' | 'original';

const storageKey = 'recipebook:units:v1';
const chosen = signal<UnitSystem>(readUnitSystem());

/** The choice in Settings, kept on this device. Metric until something else is chosen. */
export const unitSystem = chosen.asReadonly();

export function setUnitSystem(next: UnitSystem): void {
  try {
    if (next === 'metric') localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, next);
  } catch {
    // The choice still applies until the page reloads.
  }
  chosen.set(next);
}

function readUnitSystem(): UnitSystem {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored === 'imperial' || stored === 'original' ? stored : 'metric';
  } catch {
    return 'metric';
  }
}

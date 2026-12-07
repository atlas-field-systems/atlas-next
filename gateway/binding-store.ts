import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { commandAvailabilityErrors, isAssetId, isAssetRegistration, type AssetRegistration,
  type CommandAvailability } from '@atlas/protocol';
import { writeFileAtomic } from '../shared/atomic-file.ts';
import { isRecord } from '../shared/record.ts';
import { object } from './json.ts';

export type AssetBinding = AssetRegistration & { assetId: string };
type RegistrationAttempt = AssetRegistration & { key: string };

interface SavedState {
  gatewayId: string;
  assets: Map<string, AssetBinding>;
  attempts: Map<string, RegistrationAttempt>;
}

function* savedEntries(value: unknown, list: string): Generator<[string, Record<string, unknown>]> {
  if (!Array.isArray(value)) throw new Error('Expected a list of ' + list);
  for (const pair of value) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string') throw new Error('Invalid link identity in ' + list);
    yield [pair[0], object(pair[1])];
  }
}

function savedRegistration({ description, availableCommands }: Record<string, unknown>): AssetRegistration {
  const registration = { description, availableCommands };
  if (!isAssetRegistration(registration) || commandAvailabilityErrors(registration.description, registration).length) {
    throw new Error('Invalid saved Asset registration');
  }
  return registration;
}

function load(path: string): SavedState | undefined {
  let contents: string;
  try {
    contents = readFileSync(path, 'utf8');
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') return undefined;
    throw new Error(`Cannot read gateway state from ${path}. ${error instanceof Error ? error.message : String(error)}. ` +
      'Restore access to the file and retry.');
  }
  try {
    return parseSavedState(contents);
  } catch (error) {
    const problem = error instanceof SyntaxError ? 'Malformed JSON' : error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot load gateway state from ${path}. ${problem}. ` +
      "Keep the file and recover the current Run's bindings and pending registration attempts before restarting.");
  }
}

function parseSavedState(contents: string): SavedState {
  const stored = object(JSON.parse(contents));
  if (typeof stored.gatewayId !== 'string') throw new Error('Invalid gateway ID');
  const attempts = new Map<string, RegistrationAttempt>();
  for (const [identity, attempt] of savedEntries(stored.attempts === undefined ? [] : stored.attempts, 'pending registration attempts')) {
    if (attempts.has(identity)) throw new Error('Duplicate link identity in pending registration attempts');
    if (typeof attempt.key !== 'string') throw new Error('Invalid registration key');
    attempts.set(identity, { key: attempt.key, ...savedRegistration(attempt) });
  }
  const assets = new Map<string, AssetBinding>();
  for (const [identity, item] of savedEntries(stored.assets, 'bindings')) {
    if (assets.has(identity)) throw new Error('Duplicate link identity in bindings');
    if (!isAssetId(item.assetId)) throw new Error('Invalid Asset ID');
    assets.set(identity, { assetId: item.assetId, ...savedRegistration(item) });
  }
  return { gatewayId: stored.gatewayId, assets, attempts };
}

function newAttempt({ description, availableCommands }: AssetRegistration): RegistrationAttempt {
  const key = randomUUID();
  return { key, description, availableCommands };
}

function checkDescription(saved: AssetRegistration, description: AssetRegistration['description']) {
  if (!isDeepStrictEqual(saved.description, description)) throw new Error('Asset description changed');
}

export function openBindingStore(path: string, write: (path: string, data: string) => void = writeFileAtomic) {
  let state = load(path);
  const contacts = new Set<string>();

  function registeredState() {
    if (!state) throw new Error('Unknown gateway');
    return state;
  }

  function commit(next: SavedState) {
    const { gatewayId, assets, attempts } = next;
    write(path, JSON.stringify({ gatewayId, assets: [...assets], attempts: [...attempts] }));
    state = next;
  }

  return {
    get gatewayId() { return state?.gatewayId; },
    *entries() { if (state) yield* state.assets; },
    get(identity: string) { return state?.assets.get(identity); },
    bindingForRegistration(identity: string, description: AssetRegistration['description']) {
      const binding = state?.assets.get(identity);
      if (binding) checkDescription(binding, description);
      return binding;
    },
    *pendingIdentities() { if (state) yield* state.attempts.keys(); },
    beginRegistration(identity: string, registration: AssetRegistration) {
      const current = registeredState();
      const attempt = current.attempts.get(identity) ?? newAttempt(registration);
      checkDescription(attempt, registration.description);
      // Persist even a reused attempt before its key can be sent to Core.
      commit({ ...current, attempts: new Map(current.attempts).set(identity, attempt) });
      return attempt;
    },
    finishRegistration(identity: string, binding: AssetBinding) {
      const current = registeredState();
      const attempts = new Map(current.attempts);
      attempts.delete(identity);
      commit({ ...current, assets: new Map(current.assets).set(identity, binding), attempts });
    },
    save() { commit(registeredState()); },
    updateAvailability(identity: string, { availableCommands }: CommandAvailability) {
      const current = registeredState();
      const binding = current.assets.get(identity);
      if (!binding) throw new Error('Unknown Asset');
      if (isDeepStrictEqual(binding.availableCommands, availableCommands)) return;
      commit({ ...current, assets: new Map(current.assets).set(identity, { ...binding, availableCommands }) });
    },
    inContact(identity: string) { return contacts.has(identity); },
    setContact(identity: string, inContact: boolean) {
      if (inContact) contacts.add(identity);
      else contacts.delete(identity);
    },
    startRun(gatewayId: string) {
      const assets = new Map<string, AssetBinding>();
      const attempts = new Map<string, RegistrationAttempt>();
      for (const [identity, binding] of state?.assets ?? []) {
        // Disconnected Assets supply a fresh description if they join this Run.
        if (!contacts.has(identity)) continue;
        assets.set(identity, binding);
        attempts.set(identity, newAttempt(binding));
      }
      commit({ gatewayId, assets, attempts });
    }
  };
}

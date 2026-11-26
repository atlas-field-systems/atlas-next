import manifest from "./package.json" with { type: "json" };
export const protocolVersion = manifest.version;
import { Ajv } from 'ajv';
import command from './command.json' with { type: 'json' };
import assetDescription from './asset-description.json' with { type: 'json' };
import registration from './registration.json' with { type: 'json' };

const ajv = new Ajv({ allErrors: true });
const validators = {
  command: ajv.compile(command),
  assetDescription: ajv.compile(assetDescription),
  registration: ajv.compile(registration),
};

export function validate(kind: keyof typeof validators, record: unknown): string[] {
  const check = validators[kind];
  return check(record) ? [] : (check.errors ?? []).map(error =>
    [error.instancePath, error.message].filter(Boolean).join(' '));
}

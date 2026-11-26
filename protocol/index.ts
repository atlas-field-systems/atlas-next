import observation from './observation.json' with { type: 'json' };
import geoFeature from './geo-feature.json' with { type: 'json' };
import objectDeletedSchema from './object-deleted.json' with { type: 'json' };
import objectSchema from './object.json' with { type: 'json' };
import manifest from "./package.json" with { type: "json" };
export const protocolVersion = manifest.version;
import setting from './setting.json' with { type: 'json' };
import contact from './contact.json' with { type: 'json' };
import battery from './battery.json' with { type: 'json' };
import position from './position.json' with { type: 'json' };
import { Ajv } from 'ajv';
import command from './command.json' with { type: 'json' };
import assetDescription from './asset-description.json' with { type: 'json' };
import registration from './registration.json' with { type: 'json' };
import queueConfirmation from './queue-confirmation.json' with { type: 'json' };
import taskStateReport from './task-state-report.json' with { type: 'json' };
import task from './task.json' with { type: 'json' };
import cancel from './cancel.json' with { type: 'json' };
import queueChangeRequest from './queue-change-request.json' with { type: 'json' };

const ajv = new Ajv({ allErrors: true });
const validators = {
  observation: ajv.compile(observation),
  geoFeature: ajv.compile(geoFeature),
  objectDeleted: ajv.compile(objectDeletedSchema),
  object: ajv.compile(objectSchema),
  setting: ajv.compile(setting),
  contact: ajv.compile(contact),
  battery: ajv.compile(battery),
  position: ajv.compile(position),
  command: ajv.compile(command),
  assetDescription: ajv.compile(assetDescription),
  queueConfirmation: ajv.compile(queueConfirmation),
  taskStateReport: ajv.compile(taskStateReport),
  task: ajv.compile(task),
  cancel: ajv.compile(cancel),
  queueChangeRequest: ajv.compile(queueChangeRequest),
  registration: ajv.compile(registration),
};

export function validate(kind: keyof typeof validators, record: unknown): string[] {
  const check = validators[kind];
  return check(record) ? [] : (check.errors ?? []).map(error =>
    [error.instancePath, error.message].filter(Boolean).join(' '));
}

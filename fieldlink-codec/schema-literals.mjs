// TS widens strings imported from JSON. Preserve Protocol's literals in the codec's public types.
import { mkdirSync, writeFileSync } from 'node:fs';
import command from '../protocol/definitions/tasks/command.json' with { type: 'json' };
import report from '../protocol/definitions/tasks/task-state-report.json' with { type: 'json' };
import task from '../protocol/definitions/tasks/task.json' with { type: 'json' };

const destination = command.oneOf.find(form => form.properties.name.$ref.endsWith('/withDestination'));
const literals = {
  commandNames: command.definitions.name.enum,
  destinationName: command.definitions.withDestination.const,
  requiredDestination: destination.required.filter(key => key !== 'name').sort(),
  optionalDestination: Object.keys(destination.properties).filter(key => !destination.required.includes(key)).sort(),
  reportStates: report.properties.state.enum,
  additionalTaskStates: task.properties.state.oneOf.find(form => form.enum).enum,
};
mkdirSync(new URL('./dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('./dist/schema-literals.ts', import.meta.url),
  Object.entries(literals).map(([name, value]) => `export const ${name} = ${JSON.stringify(value)} as const;\n`).join(''));

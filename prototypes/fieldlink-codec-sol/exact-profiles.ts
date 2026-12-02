// Independent experimental wire formats and the combined format. Each profile is static.
import type { NumberExperiments } from './exact-numbers.ts';

export type ExactProfile = NumberExperiments & {
  epoch?: 35 | 36;
  uuid4?: true;
  lengths?: true;
  tags?: true;
  area?: true;
};

export const exactProfiles = {
  'Atlas exact · decimals': { decimal: true },
  'Atlas exact · Rice widths': { rice: true },
  'Atlas exact · fixed scales': { scaled: true },
  'Atlas exact · error literals': { literals: true },
  'Atlas exact · float exponents': { float: true },
  'Atlas exact · float suffixes': { mantissa: true },
  'Atlas exact · 36-bit time': { epoch: 36 },
  'Atlas exact · 35-bit time': { epoch: 35 },
  'Atlas exact · UUIDv4': { uuid4: true },
  'Atlas exact · gamma lengths': { lengths: true },
  'Atlas exact · presence/tags': { tags: true },
  'Atlas exact · area prefixes': { area: true },
  'Atlas exact v2': { decimal: true, scaled: true, literals: true, float: true, mantissa: true, epoch: 36, uuid4: true, tags: true, area: true },
} satisfies Record<string, ExactProfile>;

export const combinedProfile: ExactProfile = exactProfiles['Atlas exact v2'];

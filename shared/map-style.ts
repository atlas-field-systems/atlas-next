import { latest, validate, validateStyleMin, type StyleSpecification } from '@maplibre/maplibre-gl-style-spec';

export function isMapStyle(style: unknown): style is StyleSpecification {
  if (!style || typeof style !== 'object' || !('version' in style) || style.version !== 8) return false;
  const [error] = validate({ key: '', value: style, valueSpec: latest.$root, styleSpec: latest, style,
    objectElementValidators: { glyphs: validateStyleMin.glyphs, '*': () => [] }
  });
  if (error) throw new Error(error.message);
  return true;
}

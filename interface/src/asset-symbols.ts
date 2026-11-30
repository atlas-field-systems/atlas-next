import type { Properties, Viewport } from '@ridgeline/map';
import { renderSymbol } from 'sidc-kit';
import type { AssetType } from './picture';

export type SelectionState = 'selected' | 'hover';
export type SymbolVariant = { stale?: boolean; attention?: boolean; state?: SelectionState };

// These are stable friendly SIDCs rendered through SIDC Kit. The map chooses
// the platform shape from Protocol's Asset type, while the application owns
// the Asset identity shown beside it.
const sidcs: Record<AssetType, string> = {
  quadcopter: '130301000011030000000000000000',
  'fixed-wing': '130301000011010000000000000000',
  rover: '130315000016040024000000000000',
  sensor: '130315000022010000000000000000'
};

export function assetSymbolKey(type: AssetType, { stale, attention, state }: SymbolVariant = {}) {
  return type + (stale ? '-stale' : '') + (attention ? '-attention' : '') + (state ? '-' + state : '');
}

const urls = new Map<string, string>();
export function assetSymbolUrl(type: AssetType, variant: SymbolVariant = {}) {
  const key = assetSymbolKey(type, variant);
  const cached = urls.get(key);
  if (cached) return cached;
  const symbol = renderSymbol(sidcs[type], { size: 52 });
  const { width, height } = symbol.size ?? { width: 64, height: 64 };
  const badged = variant.stale || variant.attention;
  const badge = `<g transform="translate(${width - 9} 0)"><path d="M7 0l7 14H0z" fill="#edb965"/><path d="M7 4v5m0 1v2" stroke="#292722" stroke-width="2"/></g>`;
  const base = badged
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="${width + 6}" height="${height}" viewBox="0 0 ${width + 6} ${height}">${variant.stale ? `<g opacity=".5">${symbol.svg}</g>` : symbol.svg}${badge}</svg>`
    : symbol.svg;
  const svg = variant.state ? withCornerMarks(base, width + (badged ? 6 : 0), height, variant.state) : base;
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  urls.set(key, url);
  return url;
}

/**
 * Selection draws two corner brackets and hover draws a short underline, so
 * the native SIDC outline stays legible whatever its shape (D248).
 */
function withCornerMarks(svg: string, width: number, height: number, state: SelectionState) {
  const pad = 5;
  const w = width + pad * 2;
  const h = height + pad * 2;
  const selected = state === 'selected';
  const marks = selected
    ? `M14 2H2V14 M${w - 14} ${h - 2}H${w - 2}V${h - 14}`
    : `M${w * 0.28} ${h - 3}H${w * 0.72}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<g transform="translate(${pad} ${pad})">${svg}</g>` +
    `<path d="${marks}" fill="none" stroke="#f5f2e9" stroke-width="${selected ? 3 : 2}" opacity="${selected ? 1 : 0.7}"/></svg>`;
}

/** Registers every Asset symbol variant the map can show. */
export function registerAssetSymbols<P extends Properties>(viewport: Viewport<P>, isCurrent: () => boolean) {
  const variants: SymbolVariant[] = [];
  for (const stale of [false, true]) for (const attention of [false, true])
    for (const state of [undefined, 'selected', 'hover'] as const) variants.push({ stale, attention, state });
  return Promise.all((Object.keys(sidcs) as AssetType[]).flatMap(type => variants.map(async variant => {
    const image = new Image();
    image.src = assetSymbolUrl(type, variant);
    await image.decode();
    if (isCurrent()) viewport.registerIcon(assetSymbolKey(type, variant), { image, url: image.src, pixelRatio: 2 });
  })));
}

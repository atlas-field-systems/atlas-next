export type SelectionTreatment = 'corners' | 'outline';
export type SelectionState = 'selected' | 'hover';

/** Padding leaves room for feedback around the native SIDC frame. */
export function decorateSymbol(
  svg: string,
  width: number,
  height: number,
  treatment: SelectionTreatment,
  state: SelectionState
) {
  const pad = 5;
  const w = width + pad * 2;
  const h = height + pad * 2;
  const selected = state === 'selected';
  let content = `<g transform="translate(${pad} ${pad})">${svg}</g>`;
  if (treatment === 'corners') {
    const marks = selected
      ? `M14 2H2V14 M${w - 14} ${h - 2}H${w - 2}V${h - 14}`
      : `M${w * 0.28} ${h - 3}H${w * 0.72}`;
    content += `<path d="${marks}" fill="none" stroke="#f5f2e9" stroke-width="${selected ? 3 : 2}" opacity="${selected ? 1 : 0.7}"/>`;
  } else {
    content = `<defs><filter id="outline" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">
      <feMorphology in="SourceAlpha" operator="dilate" radius="${selected ? 3 : 1.5}" result="border"/>
      <feFlood flood-color="#f5f2e9" flood-opacity="${selected ? 1 : 0.65}"/>
      <feComposite in2="border" operator="in"/>
      <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter></defs><g filter="url(#outline)">${content}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${content}</svg>`;
}

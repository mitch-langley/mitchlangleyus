import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { renderStaticMap } from './render-static.mjs';

const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const safeID = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const radians = value => value * Math.PI / 180;
const mercator = latitude => Math.log(Math.tan(Math.PI / 4 + radians(latitude) / 2));

export function projection(profile) {
  const { width, height, padding, bounds } = profile;
  if (![width, height, padding, ...Object.values(bounds)].every(Number.isFinite) || width <= 2 * padding || height <= 2 * padding || padding < 0 || bounds.west >= bounds.east || bounds.south >= bounds.north || bounds.south <= -85 || bounds.north >= 85) throw new Error('Invalid regional Mercator profile');
  const left = radians(bounds.west), right = radians(bounds.east);
  const bottom = mercator(bounds.south), top = mercator(bounds.north);
  const scale = Math.min((width - 2 * padding) / (right - left), (height - 2 * padding) / (top - bottom));
  return ([longitude, latitude]) => [
    (width - scale * (right - left)) / 2 + (radians(longitude) - left) * scale,
    (height - scale * (top - bottom)) / 2 + (top - mercator(latitude)) * scale
  ];
}

function validatePosition(position) {
  if (!Array.isArray(position) || position.length < 2 || !position.slice(0, 2).every(Number.isFinite) || Math.abs(position[0]) > 180 || Math.abs(position[1]) >= 85) throw new Error('Expected WGS84 longitude/latitude within regional Mercator limits');
}

export function geometryPath(geometry, project) {
  const point = coordinate => { validatePosition(coordinate); return project(coordinate).map(value => value.toFixed(2)).join(','); };
  const line = coordinates => {
    if (coordinates.length < 2) throw new Error('LineString requires at least two coordinates');
    return coordinates.map((coordinate, i) => `${i ? 'L' : 'M'}${point(coordinate)}`).join('');
  };
  const polygon = rings => rings.map(ring => {
    if (ring.length < 4 || ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) throw new Error('Polygon rings must be closed with at least four coordinates');
    return line(ring) + 'Z';
  }).join('');
  switch (geometry?.type) {
    case 'Polygon': return polygon(geometry.coordinates);
    case 'MultiPolygon': return geometry.coordinates.map(polygon).join('');
    case 'LineString': return line(geometry.coordinates);
    case 'MultiLineString': return geometry.coordinates.map(line).join('');
    case 'Point': { const [x, y] = project(geometry.coordinates); validatePosition(geometry.coordinates); return `M${(x - 3).toFixed(2)},${y.toFixed(2)}a3,3 0 1,0 6,0a3,3 0 1,0 -6,0`; }
    case 'MultiPoint': return geometry.coordinates.map(coordinates => geometryPath({ type: 'Point', coordinates }, project)).join('');
    default: throw new Error(`Unsupported map geometry: ${geometry?.type}`);
  }
}

// Kept inside each SVG so exported files retain exactly the same presentation.
const svgCSS = `
.fn-map-svg { background:var(--surface,#f4f6f8); color:var(--navy,#315571); font-family:'Sitka Text','Sitka',Georgia,'Times New Roman',serif; }
.fn-map-svg path { vector-effect:non-scaling-stroke; }
.fn-map-road,.fn-map-canal,.fn-map-labels,.fn-map-north { pointer-events:none; }
.fn-map-city { fill:#e2e7eb; stroke:#adb9c2; stroke-width:.8; stroke-dasharray:3 3; }
.fn-map-planning { fill:#eaf0f4; stroke:var(--navy,#315571); stroke-width:1.5; }
.fn-map-phase { fill:#afc2d1; stroke:var(--navy,#315571); stroke-width:2; }
.fn-map-road { fill:none; stroke:#8c9daa; stroke-width:.7; }
.fn-map-canal { fill:none; stroke:var(--navy,#315571); stroke-width:1; stroke-dasharray:3 2; }
.fn-map-place { fill:var(--navy,#315571); stroke:var(--surface,#f4f6f8); stroke-width:1.5; }
.fn-map-region.is-active { fill:#c8d7e3; stroke-width:3; }
.fn-map-region.fn-map-phase.is-active { fill:#86a5bb; }
.fn-map-leader { fill:none; stroke:var(--navy,#315571); stroke-width:.7; }
.fn-map-label { fill:var(--navy,#315571); font-size:18px; paint-order:stroke fill; stroke:var(--surface,#f4f6f8); stroke-width:4px; stroke-linejoin:round; }
.fn-map-label--place { font-size:25px; font-weight:600; }
.fn-map-label--area,.fn-map-label--phase { font-weight:600; }
.fn-map-label--road,.fn-map-label--canal { font-size:16px; }
.fn-map-svg--narrow .fn-map-label { font-size:15px; stroke-width:3px; }
.fn-map-svg--narrow .fn-map-label--place { font-size:19px; }
.fn-map-svg--narrow .fn-map-label--road,.fn-map-svg--narrow .fn-map-label--canal { font-size:13px; }
.fn-map-north { fill:var(--navy,#315571); font-size:15px; }
.fn-map-export-title { fill:var(--navy,#315571); font-size:19px; font-weight:600; }
.fn-map-export-note { fill:var(--ink,#282b30); font-size:14px; }
@media print {
  .fn-map-region.is-active { fill:#eaf0f4; stroke-width:1.5; }
  .fn-map-region.fn-map-phase.is-active { fill:#afc2d1; stroke-width:2; }
}
`;

function svg(config, data, variant, prefix, standalone = false) {
  const profile = config.profiles[variant];
  const project = projection(profile);
  const layers = ['city', 'planning', 'road', 'phase', 'canal', 'place'];
  const interactive = new Set(config.areas.map(area => area.id));
  const shapes = layers.map(kind => data.features.filter(feature => feature.properties.kind === kind).map(feature => {
    const id = feature.properties.id;
    const region = interactive.has(id);
    return `<path class="fn-map-${kind}${region ? ' fn-map-region' : ''}"${region ? ` data-map-region="${escape(id)}"` : ''} d="${geometryPath(feature.geometry, project)}" fill-rule="evenodd"/>`;
  }).join('')).join('\n');
  const labels = profile.labels.map(label => {
    validatePosition(label.at);
    const [x, y] = project(label.at);
    const lines = Array.isArray(label.text) ? label.text : [label.text];
    const anchor = label.anchor || 'middle';
    if (!['start', 'middle', 'end'].includes(anchor)) throw new Error('Invalid map label anchor');
    const leader = label.target ? (() => {
      validatePosition(label.target);
      const target = project(label.target);
      return `<path class="fn-map-leader" d="M${target.map(v => v.toFixed(2)).join(',')}L${x.toFixed(2)},${(y + 5).toFixed(2)}"/>`;
    })() : '';
    return `${leader}<text class="fn-map-label fn-map-label--${escape(label.kind || 'area')}" text-anchor="${anchor}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)})${label.rotate ? ` rotate(${Number(label.rotate)})` : ''}">${lines.map((text, i) => `<tspan x="0" dy="${i ? '1.15em' : '0'}">${escape(text)}</tspan>`).join('')}</text>`;
  }).join('\n');
  const titleID = `${prefix}-title`, descriptionID = `${prefix}-description`, clipID = `${prefix}-clip`;
  const wrap = text => String(text).split(/\s+/).reduce((lines, word) => {
    if (lines.at(-1).length + word.length + 1 <= 108) lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + word;
    else lines.push(word);
    return lines;
  }, ['']);
  const notes = [
    ...wrap(config.legend.map(item => `${item.label}: ${item.value}`).join(' · ')).map(text => ({ text })),
    ...wrap(config.accuracy).map(text => ({ text })),
    ...config.sources.flatMap(source => wrap(`Source: ${source.title}`).map(text => ({ text, url: source.url })))
  ];
  const footerHeight = standalone ? 60 + notes.length * 21 : 0;
  const footer = standalone ? `<g transform="translate(24 ${profile.height + 30})"><text class="fn-map-export-title">${escape(config.title)}</text>${notes.map((note, i) => `${note.url ? `<a href="${escape(note.url)}">` : ''}<text y="${29 + i * 21}" class="fn-map-export-note">${escape(note.text)}</text>${note.url ? '</a>' : ''}`).join('')}</g>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="fn-map-svg fn-map-svg--${variant}" viewBox="0 0 ${profile.width} ${profile.height + footerHeight}" role="img" aria-labelledby="${titleID} ${descriptionID}">
<title id="${titleID}">${escape(config.title)}</title><desc id="${descriptionID}">${escape(config.description)}</desc>
<style>${svgCSS}</style>
${standalone ? `<metadata>${escape(JSON.stringify({ sources: config.sources, sourceDate: config.sourceDate, retrieved: config.retrieved, accuracy: config.accuracy }))}</metadata>` : ''}
<defs><clipPath id="${clipID}"><rect width="${profile.width}" height="${profile.height}"/></clipPath></defs>
<g clip-path="url(#${clipID})">${shapes}</g>
<g class="fn-map-labels" aria-hidden="true">${labels}</g>
<g class="fn-map-north" transform="translate(${profile.width - 28} 27)" aria-hidden="true"><text text-anchor="middle">N</text><path d="M0 7L-4 18L0 15L4 18Z" fill="currentColor"/></g>
${footer}</svg>`;
}

export async function renderMap(directory, name, prefix, options = {}) {
  if (!safeID(name) || !safeID(prefix)) throw new Error('Invalid map or instance ID');
  const config = JSON.parse(await readFile(path.join(directory, `${name}.json`), 'utf8'));
  if (config.id !== name || !/^[a-z0-9-]+\.geojson$/.test(config.data)) throw new Error('Invalid map configuration identity or data path');
  const data = JSON.parse(await readFile(path.join(directory, config.data), 'utf8'));
  if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('Expected a GeoJSON FeatureCollection');
  const ids = data.features.map(feature => feature.properties?.id);
  if (ids.some(id => !safeID(id)) || new Set(ids).size !== ids.length) throw new Error('Map features require unique, safe IDs');
  if (data.features.some(feature => !['city', 'planning', 'road', 'phase', 'canal', 'place'].includes(feature.properties.kind))) throw new Error('Unsupported map layer role');
  for (const area of config.areas) if (!ids.includes(area.id) || !area.label || !area.detail) throw new Error('Map area is missing its geometry or details');
  if (new Set(config.areas.map(area => area.id)).size !== config.areas.length) throw new Error('Duplicate interactive map area');
  for (const source of config.sources) if (!/^https:\/\//.test(source.url)) throw new Error('Map source links must use HTTPS');
  const presentation = options.presentation || config.presentation || 'interactive';
  if (presentation === 'static') return renderStaticMap(config, data, name, projection, geometryPath);
  if (presentation !== 'interactive') throw new Error('Unsupported map presentation');
  const panelID = `${prefix}-details`;
  const html = `<div class="fn-map" data-map="${escape(name)}" data-map-overview="${escape(config.overview)}" data-map-title="${escape(config.geography)}">
  <div class="fn-map-frame">${svg(config, data, 'wide', `${prefix}-wide`)}${svg(config, data, 'narrow', `${prefix}-narrow`)}</div>
  <ul class="fn-map-legend" aria-label="Planning-area comparison">${config.legend.map(item => `<li><span class="fn-map-key fn-map-key--${escape(item.kind)}" aria-hidden="true"></span><span><strong>${escape(item.value)}</strong>${escape(item.label)}</span></li>`).join('')}</ul>
  <p class="fn-map-help" hidden data-map-help>Hover or focus to preview an area. Select an area to keep its details open; select it again or press Escape to clear.</p>
  <div class="fn-map-controls" role="group" aria-label="Explore map areas" hidden>${config.areas.map(area => `<button type="button" data-map-area="${escape(area.id)}" data-map-label="${escape(area.label)}" data-map-detail="${escape(area.detail)}" aria-controls="${panelID}" aria-pressed="false">${escape(area.label)}</button>`).join('')}</div>
  <div class="fn-map-details" id="${panelID}" role="status" aria-live="polite" aria-atomic="true"><strong data-map-detail-title>${escape(config.geography)}</strong><p data-map-detail-text>${escape(config.overview)}</p></div>
  <p class="fn-map-download"><a href="../assets/field-notes/maps/${escape(name)}.svg" type="image/svg+xml">Open standalone SVG</a></p>
</div>`;
  return { html, interactive: true, asset: { name: `${name}.svg`, content: svg(config, data, 'wide', `${name}-export`, true) } };
}

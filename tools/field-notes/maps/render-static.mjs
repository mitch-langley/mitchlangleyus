import { createHash } from 'node:crypto';

const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

// The normalized municipal polygon is already clipped to these source bounds.
// Retain its fill, but do not portray the artificial clipping edges as city limits.
export function municipalOutline(geometry, bounds) {
  const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
  const on = (a, b, axis, edge) => Math.abs(a[axis] - edge) < 0.000001 && Math.abs(b[axis] - edge) < 0.000001;
  const coordinates = [];
  for (const polygon of polygons) for (const ring of polygon) {
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      if (on(a, b, 0, bounds.west) || on(a, b, 0, bounds.east) || on(a, b, 1, bounds.south) || on(a, b, 1, bounds.north)) continue;
      coordinates.push([a, b]);
    }
  }
  return { type: 'MultiLineString', coordinates };
}

export function renderStaticMap(config, data, name, projection, geometryPath) {
  const { profile, height, labels, legend } = config.static;
  if (!Number.isFinite(height) || height < profile.height + 170 || !Array.isArray(labels) || !Array.isArray(legend)) throw new Error('Invalid static map profile');
  const project = projection(profile);
  const [left, bottom] = project([profile.bounds.west, profile.bounds.south]);
  const [right, top] = project([profile.bounds.east, profile.bounds.north]);
  const path = geometry => geometryPath(geometry, project);
  const layer = kind => data.features.filter(feature => feature.properties.kind === kind);
  const shapes = ['city', 'planning', 'road', 'phase', 'canal'].map(kind => layer(kind).map(feature => `<path class="map-${kind}" data-feature="${escape(feature.properties.id)}" d="${path(feature.geometry)}" fill-rule="evenodd"/>`).join('\n')).join('\n');
  const municipal = layer('city').map(feature => `<path class="map-city-boundary" d="${path(municipalOutline(feature.geometry, profile.bounds))}"/>`).join('\n');
  const annotations = labels.map(label => {
    const [anchorX, anchorY] = project(label.at);
    const [dx, dy] = label.offset || [0, 0];
    const x = anchorX + dx, y = anchorY + dy;
    const lines = Array.isArray(label.text) ? label.text : [label.text];
    const anchor = label.anchor || 'middle';
    if (!['start', 'middle', 'end'].includes(anchor)) throw new Error('Invalid static label anchor');
    const leader = label.target ? (() => {
      const target = project(label.target);
      const end = label.leaderOffset || [0, 0];
      return `<path class="map-leader" d="M${target.map(v => v.toFixed(2)).join(',')}L${(x + end[0]).toFixed(2)},${(y + end[1]).toFixed(2)}"/>`;
    })() : '';
    return `${leader}<text class="map-label map-label--${escape(label.kind)}" text-anchor="${anchor}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)})${label.rotate ? ` rotate(${Number(label.rotate)})` : ''}">${lines.map((line, i) => `<tspan x="0" dy="${i ? '1.05em' : '0'}">${escape(line)}</tspan>`).join('')}</text>`;
  }).join('\n');
  const assetID = `${name}-static`;
  const titleID = `${assetID}-title`, descID = `${assetID}-description`;
  const metadata = { sources: config.sources, sourceDate: config.sourceDate, retrieved: config.retrieved,
    accuracy: config.accuracy, extent: profile.bounds, projection: 'Regional Mercator, north up',
    geometrySHA256: createHash('sha256').update(JSON.stringify(data)).digest('hex'),
    roles: data.features.map(feature => feature.properties),
    municipalContext: 'Clipped, generalized City GIS municipal limits. Artificial source-clipping edges are not drawn as jurisdictional boundaries. Not a built-up footprint or sphere of influence.' };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="fn-static-map-svg" width="${profile.width}" height="${height}" viewBox="0 0 ${profile.width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="${titleID} ${descID}">
<title id="${titleID}">${escape(config.title)}</title>
<desc id="${descID}">${escape(config.description)}</desc>
<metadata>${escape(JSON.stringify(metadata))}</metadata>
<style>
.fn-static-map-svg{display:block;width:100%;height:auto;background:var(--surface,#f4f6f8);color:var(--navy,#315571);font-family:'Sitka Text',Sitka,Georgia,'Times New Roman',serif}
path{vector-effect:non-scaling-stroke}
.map-city{fill:url(#${assetID}-city-fill);stroke:none}.map-city-boundary{fill:none;stroke:#69707d;stroke-width:1.3}
.map-city-key{stroke:#69707d;stroke-width:1.3}
.map-planning{fill:#eef2f5;stroke:var(--navy,#315571);stroke-width:1.5;stroke-dasharray:6 4}
.map-road{fill:none;stroke:#8c9daa;stroke-width:.8}.map-phase{fill:var(--navy,#315571);stroke:var(--navy,#315571);stroke-width:2}
.map-canal{fill:none;stroke:var(--navy,#315571);stroke-width:1;stroke-dasharray:3 2}.map-leader{fill:none;stroke:var(--navy,#315571);stroke-width:1}
.map-label{fill:var(--navy,#315571);font-size:24px;paint-order:stroke fill;stroke:var(--surface,#f4f6f8);stroke-width:4px;stroke-linejoin:round}
.map-label--place{font-size:28px;font-weight:600}.map-label--area,.map-label--phase,.map-label--inside{font-weight:600}
.map-label--road,.map-label--canal{font-size:22px}.map-label--inside{fill:#fff;stroke:var(--navy,#315571);stroke-width:3px}
.map-legend{fill:var(--ink,#282b30);font-size:24px}.map-credit{fill:var(--ink,#282b30);font-size:20px}.map-north{fill:var(--navy,#315571);font-size:24px}
@media(max-width:420px){.map-label{font-size:30px}.map-label--place{font-size:36px}.map-label--area{font-size:32px}.map-legend{font-size:30px}.map-credit{font-size:24px}}
</style>
<defs><pattern id="${assetID}-city-fill" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="#e2e7eb"/><path d="M-2 2L2-2M0 9L9 0M7 11L11 7" stroke="#c2cbd2" stroke-width=".7"/></pattern><clipPath id="${assetID}-clip"><rect x="${left.toFixed(2)}" y="${top.toFixed(2)}" width="${(right-left).toFixed(2)}" height="${(bottom-top).toFixed(2)}"/></clipPath></defs>
<rect x="${left.toFixed(2)}" y="${top.toFixed(2)}" width="${(right-left).toFixed(2)}" height="${(bottom-top).toFixed(2)}" fill="none" stroke="#ccd2d9" stroke-width="1"/>
<g clip-path="url(#${assetID}-clip)" aria-hidden="true">${shapes}${municipal}</g>
<g class="map-annotations" aria-hidden="true">${annotations}</g>
<g class="map-north" transform="translate(${profile.width - 28} 34)" aria-hidden="true"><text text-anchor="middle">N</text><path d="M0 10L-6 28L0 23L6 28Z" fill="currentColor"/></g>
<g aria-hidden="true">${legend.map((item, i) => `<rect x="26" y="${profile.height + 12 + i * 36}" width="28" height="20" class="map-${item.kind}${item.kind === 'city' ? ' map-city-key' : ''}"/><text class="map-legend" x="68" y="${profile.height + 30 + i * 36}">${escape(item.label)}</text>`).join('\n')}</g>
<text class="map-credit" x="26" y="${height - 43}">Planning boundaries: approximate digitization.</text>
<a href="${escape(config.sources[0].url)}"><text class="map-credit" x="26" y="${height - 14}">City of Fresno: 2026 map and GIS snapshots</text></a>
</svg>`;
  const html = `<div class="fn-map-static"><img class="fn-map-static-image" src="../assets/field-notes/maps/${escape(name)}.svg" width="${profile.width}" height="${height}" alt="${escape(config.description)}" decoding="async"></div>`;
  return { html, interactive: false, asset: { name: `${name}.svg`, content: svg } };
}

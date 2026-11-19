import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { projection, geometryPath, renderMap } from './render.mjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { municipalOutline } from './render-static.mjs';

const directory = fileURLToPath(new URL('./', import.meta.url));
const profile = { width: 800, height: 600, padding: 30, bounds: { west: -120, east: -119, south: 36, north: 37 } };

test('one projection preserves geography across points, lines, and polygons', () => {
  const project = projection(profile);
  assert.ok(project([-119.5, 37])[1] < project([-119.5, 36])[1], 'north is up');
  assert.ok(project([-120, 36.5])[0] < project([-119, 36.5])[0], 'east is right');
  const line = geometryPath({ type: 'LineString', coordinates: [[-120, 36], [-119, 37]] }, project);
  const polygon = geometryPath({ type: 'Polygon', coordinates: [[[-120, 36], [-119, 37], [-119, 36], [-120, 36]]] }, project);
  assert.ok(polygon.startsWith(line), 'shared coordinates produce shared vertices');
  assert.throws(() => projection({ ...profile, bounds: { ...profile.bounds, north: 90 } }));
});

test('polygon holes and multipart geometry remain separate closed paths', () => {
  const outer = [[-120,36],[-119,36],[-119,37],[-120,37],[-120,36]];
  const hole = [[-119.8,36.2],[-119.2,36.2],[-119.2,36.8],[-119.8,36.8],[-119.8,36.2]];
  const data = geometryPath({ type: 'MultiPolygon', coordinates: [[outer, hole], [outer]] }, projection(profile));
  assert.equal((data.match(/M/g) || []).length, 3);
  assert.equal((data.match(/Z/g) || []).length, 3);
  assert.throws(() => geometryPath({ type: 'Polygon', coordinates: [outer.slice(0, -1)] }, projection(profile)), /closed/);
  assert.throws(() => geometryPath({ type: 'LineString', coordinates: [[36,-119], [37,-119]] }, projection(profile)), /WGS84/);
});

test('repeated map instances have distinct accessibility IDs and one stable export', async () => {
  const first = await renderMap(directory, '001-context', 'first-map', { presentation: 'interactive' });
  const second = await renderMap(directory, '001-context', 'second-map', { presentation: 'interactive' });
  const ids = html => [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  const allIDs = [...ids(first.html), ...ids(second.html)];
  assert.equal(new Set(allIDs).size, allIDs.length);
  assert.equal(first.asset.content, second.asset.content);
  assert.ok(first.html.includes('~2,017 acres combined'));
  assert.ok(first.asset.content.includes('Approximate boundaries digitized'));
  assert.ok(first.asset.content.includes('retrieved'));
  assert.ok(first.asset.content.includes('fill-rule="evenodd"'));
  await assert.rejects(renderMap(directory, '../001-context', 'map'), /Invalid/);
});

test('static output retains source paths and needs no interactive runtime', async () => {
  const config = JSON.parse(await readFile(path.join(directory, '001-context.json'), 'utf8'));
  const data = JSON.parse(await readFile(path.join(directory, config.data), 'utf8'));
  const map = await renderMap(directory, '001-context', 'static-map');
  assert.equal(map.interactive, false);
  assert.ok(map.html.includes('<img'));
  assert.ok(!/data-map|<button|<script|aria-live/.test(map.html));
  assert.ok(map.html.includes('municipal limits') && map.html.includes('approximately digitized'));
  assert.ok(map.asset.content.includes('preserveAspectRatio="xMidYMid meet"'));
  for (const feature of data.features) {
    const expected = geometryPath(feature.geometry, projection(config.static.profile));
    assert.ok(map.asset.content.includes(`data-feature="${feature.properties.id}" d="${expected}"`), `Source geometry retained: ${feature.properties.id}`);
  }
  const city = { type: 'Polygon', coordinates: [[[-120,36],[-119,36],[-119,37],[-120,37],[-120,36]]] };
  const outline = municipalOutline(city, { west: -120, east: -118, south: 35, north: 38 });
  assert.equal(outline.coordinates.length, 3, 'Artificial western clipping edge is not a municipal boundary');
});

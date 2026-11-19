import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { renderMap } from './field-notes/maps/render.mjs';

// No packages or runtime service: generated pages are ordinary static HTML.
const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'tools', 'field-notes');
const destination = path.join(root, 'field-notes');
const origin = 'https://mitchlangley.us';
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const render = (template, values) => template.replace(/\{\{([a-z_]+)\}\}/g, (_, key) => {
  if (!(key in values)) throw new Error(`Missing template value: ${key}`);
  return values[key];
});
const jsonScript = data => JSON.stringify(data).replace(/</g, '\\u003c');
const issueLabel = issue => String(issue).padStart(3, '0');
const dateLabel = value => {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(`${value}T00:00:00.000Z`));
};

const pageTemplate = await readFile(path.join(source, 'page.html'), 'utf8');
const articleTemplate = await readFile(path.join(source, 'article.html'), 'utf8');
const files = (await readdir(path.join(source, 'content'))).filter(file => file.endsWith('.json')).sort();
const articles = [];
const mapAssets = new Map();
for (const file of files) {
  const metadata = JSON.parse(await readFile(path.join(source, 'content', file), 'utf8'));
  for (const key of ['slug', 'category', 'title', 'subtitle', 'date', 'geography', 'description']) {
    if (typeof metadata[key] !== 'string' || !metadata[key].trim()) throw new Error(`${file}: missing ${key}`);
  }
  if (!Number.isInteger(metadata.issue) || metadata.issue < 1) throw new Error(`${file}: issue must be a positive integer`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(metadata.slug) || metadata.slug === 'index') throw new Error(`${file}: invalid slug`);
  const publicationDate = new Date(`${metadata.date}T00:00:00.000Z`);
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(metadata.date) || !Number.isFinite(publicationDate.getTime()) || publicationDate.toISOString().slice(0, 10) !== metadata.date) throw new Error(`${file}: date must be a valid YYYY-MM-DD calendar date`);
  let body = await readFile(path.join(source, 'content', file.replace(/\.json$/, '.html')), 'utf8');
  const tokens = [...body.matchAll(/\{\{map:([a-z0-9]+(?:-[a-z0-9]+)*)\}\}/g)];
  // SVG labels and duplicated responsive variants do not inflate reading time.
  const prose = body.replace(/\{\{map:[^}]+\}\}/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').trim();
  const readingTime = Math.max(1, Math.ceil(prose.split(/\s+/).length / 200));
  let hasInteractiveMap = false;
  for (const [index, token] of tokens.entries()) {
    const map = await renderMap(path.join(source, 'maps'), token[1], `fn-map-${metadata.slug}-${index + 1}`);
    body = body.replace(token[0], map.html);
    hasInteractiveMap ||= map.interactive;
    mapAssets.set(map.asset.name, map.asset.content);
  }
  if (body.includes('{{map:')) throw new Error(`${file}: invalid map marker`);
  articles.push({ ...metadata, body, readingTime, hasMap: tokens.length > 0, hasInteractiveMap });
}
articles.sort((a, b) => a.issue - b.issue);
if (!articles.length) throw new Error('Add at least one article before building.');
for (const key of ['issue', 'slug']) {
  if (new Set(articles.map(article => article[key])).size !== articles.length) throw new Error(`Duplicate ${key}`);
}

const outputs = [];
for (const [index, article] of articles.entries()) {
  const canonical = `${origin}/field-notes/${article.slug}.html`;
  const link = (neighbor, relation) => neighbor ? `<a href="${escape(neighbor.slug)}.html" rel="${relation}">${relation === 'prev' ? 'Previous' : 'Next'}: Field Notes ${issueLabel(neighbor.issue)}</a>` : '';
  const content = render(articleTemplate, {
    ...Object.fromEntries(Object.entries(article).filter(([, value]) => typeof value === 'string').map(([key, value]) => [key, escape(value)])),
    article_title: escape(article.title), issue: issueLabel(article.issue), date_label: dateLabel(article.date), reading_time: article.readingTime,
    body: article.body.trimEnd(), canonical, previous: link(articles[index - 1], 'prev'), next: link(articles[index + 1], 'next')
  });
  const structuredData = {
    '@context': 'https://schema.org', '@type': 'Article', headline: article.title, description: article.description,
    author: { '@type': 'Person', name: 'Mitchell Langley', url: `${origin}/` },
    isPartOf: { '@type': 'CreativeWorkSeries', name: 'Field Notes', url: `${origin}/field-notes/` },
    mainEntityOfPage: canonical, inLanguage: 'en-US', spatialCoverage: article.geography, datePublished: article.date
  };
  outputs.push([`${article.slug}.html`, render(pageTemplate, {
    title: escape(`${article.title} | Field Notes ${issueLabel(article.issue)} | Mitchell Langley`), description: escape(article.description), canonical,
    og_type: 'article', structured_data: jsonScript(structuredData), enhancement: '<script defer src="../assets/field-notes.js"></script>' + (article.hasInteractiveMap ? '\n  <script defer src="../assets/field-notes-maps.js"></script>' : ''), index_current: '', content
  })]);
}

const entries = [...articles].reverse().map(article => `      <li>
        <div class="fn-eyebrow"><span>FIELD NOTES ${issueLabel(article.issue)}</span><span class="fn-category">${escape(article.category)}</span></div>
        <h2><a href="${escape(article.slug)}.html">${escape(article.title)}</a></h2>
        <p>${escape(article.subtitle)}</p>
        <p class="fn-index-meta"><time datetime="${article.date}">${dateLabel(article.date)}</time> · ${escape(article.geography)} · ${article.readingTime} min read</p>
      </li>`).join('\n');
const description = 'Notes on land use, infrastructure development, permitting, project feasibility, and development economics by Mitchell Langley.';
outputs.push(['index.html', render(pageTemplate, {
  title: 'Field Notes | Mitchell Langley', description: escape(description), canonical: `${origin}/field-notes/`, og_type: 'website',
  structured_data: jsonScript({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Field Notes', description, url: `${origin}/field-notes/`, inLanguage: 'en-US' }),
  enhancement: '', index_current: ' aria-current="page"',
  content: `    <header class="fn-masthead">
      <p class="fn-eyebrow">LAND USE &amp; INFRASTRUCTURE</p>
      <h1>Field Notes</h1>
      <p class="fn-subtitle">Land use, infrastructure, and the decisions that shape development.</p>
    </header>
    <p class="fn-index-intro">Essays on how public decisions, infrastructure, and investment shape what can be developed, using documented cases to examine the assumptions behind plans and projects.</p>
    <ol class="fn-index-list" aria-label="Field Notes, newest first">
${entries}
    </ol>`
})]);

// Validate the full set before writing, and write only when output changes.
for (const [name, svg] of mapAssets) outputs.push([`../assets/field-notes/maps/${name}`, svg]);
await mkdir(destination, { recursive: true });
let changed = 0;
for (const [file, html] of outputs) {
  const target = path.join(destination, file);
  await mkdir(path.dirname(target), { recursive: true });
  let current = '';
  try { current = await readFile(target, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (current !== html) { await writeFile(target, html, 'utf8'); changed++; }
}
console.log(`Built ${articles.length} Field Notes article(s) and index; ${changed} file(s) changed.`);

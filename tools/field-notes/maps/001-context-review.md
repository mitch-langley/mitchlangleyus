# Figure 01: Static map review

Figure 01 uses one responsive SVG asset generated from the existing normalized GeoJSON, with the shared Mercator projection and a fixed WGS84 extent: longitude -119.742 to -119.603, latitude 36.687 to 36.794. The aspect ratio is preserved. The map distinguishes municipal jurisdiction, proposed planning geography, and initial development subareas through hatching, boundary styles, fills, labels, and a compact legend. A north arrow provides orientation. It depicts no utility alignment or servicing capacity.

## Geographic sources and limitations

| Layer | What it represents | Source and limitation |
| --- | --- | --- |
| `fresno-city` | A portion of Fresno's municipal limits | [City Limits GIS Hub, layer 10](https://services2.arcgis.com/WkBUojyNPhsWOk1W/ArcGIS/rest/services/City_Limits_GIS_Hub/FeatureServer/10), archived November 18, 2026. Official GIS source, normalized, clipped, and generalized for context. It is neither the built-up footprint nor the sphere of influence. |
| `seda` | The overall proposed SEDA planning area | Approximately digitized from the [2026 Modified Consolidated Business Park Alternative Map](https://www.fresno.gov/wp-content/uploads/2026/08/mod-business-park-alt-map.jpg). It is not municipal incorporation geometry or a survey boundary. |
| `east-of-temperance`, `south-of-jensen` | The two initial South SEDA development subareas | Approximately digitized from the same published exhibit. The approximately 2,017-acre label is the published combined total, not a calculated area or a separate total for either polygon. |
| Nine named street features | Orientation street centerlines | [Streets GIS Hub, layer 40](https://services2.arcgis.com/WkBUojyNPhsWOk1W/ArcGIS/rest/services/Streets_GIS_Hub/FeatureServer/40), archived November 18, 2026; the saved context was generalized by 10 feet. |
| `briggs-canal` | A reference canal line from the planning exhibit | Approximate digitization from the 2026 map. It establishes neither a utility alignment nor service capacity. |

The City GIS metadata checked for this review matches the archived municipal metadata. The [Plans In Progress layer](https://services2.arcgis.com/WkBUojyNPhsWOk1W/ArcGIS/rest/services/LRP_Plans_In_Progress/FeatureServer/0) retains its 2022 edit date and 8,770-acre SEDA attribute. It is a cross-check, not the controlling 2026 proposal. The checked Specific Plan Areas and Planned Projects layers contained no SEDA match; the Specific Plan Areas GIS Hub request timed out. Authoritative 2026 planning/subarea GIS polygons were not verified through these checks. The map retains the existing approximate digitized geometry and discloses that status in its image description, visible credits, caption, and metadata.

The archived full municipal export contains a ring self-intersection. The existing preparation unions the polygon parts before clipping and generalizing by 20 feet. The normalized municipal context is valid and reproduces that process within coordinate-rounding tolerance. Artificial source-clipping edges are omitted from the drawn municipal outline, while the underlying polygon fill and genuine boundaries are preserved. The geographic frame and the word "portion" identify the partial view.

The digitization report records a 16.62-meter control-point RMS residual and 28.60-meter maximum residual. These do not establish total boundary accuracy. Published acreage remains independent of geometry-derived measurements. No boundary coordinates are redrawn, snapped to roads, rescaled to acreage, or additionally simplified for this static asset.

## Review results

The cartographic review checks layer roles, the published exhibit, polygon validity, containment of both South SEDA subareas within the planning boundary, and alignment through the same projection for polygons and reference lines. Renderer tests compare every generated geographic path against the unchanged source coordinates. The municipal outline test checks that a clipping edge cannot become an apparent jurisdictional boundary. Label positions are annotations, not geographic boundary edits.

The website review covers the article at 320, 390, 768, 1440, and 1920 pixels, plus the SVG at 280, 350, 544, and 1000 pixels. It checks a loaded image, its aspect ratio and accessible description, label bounds and overlap, JavaScript-disabled display, print, source assets, and deterministic rebuilds. The article has no map controls, live details panel, hover behavior, or map script. The existing interactive renderer and its shared script remain available for other configurations; the script is unchanged.

The analytical and financial review is limited to content preservation. The article source outside Figure 01 and Figures 02, 03, and 04 are unchanged. This pass does not implement the attachment's separate requests concerning Figure 03, the opening, Section 04, or other figures, following the explicit instruction to leave those elements untouched.

The remaining geographic limitation is the lack of verified authoritative 2026 planning/subarea GIS geometry. The approximation statements must accompany the map. No map interaction or additional mapping dependency is required.

## Files changed

| File | Purpose |
| --- | --- |
| `tools/field-notes/content/001-financing-gap.html` | Figure 01 title and source-qualified caption |
| `tools/field-notes/maps/001-context.json` | Static presentation, fixed extent, labels, legend, and geographic description |
| `tools/field-notes/maps/render-static.mjs` | Static SVG asset generation from the existing geometry |
| `tools/field-notes/maps/render.mjs` | Select static or interactive presentation |
| `tools/field-notes/maps/render.test.mjs` | Source-path preservation and clipping-edge checks; retained interactive renderer checks |
| `tools/build-field-notes.mjs` | Load map enhancement only for interactive maps |
| `assets/field-notes.css` | Responsive and print sizing for the static image |
| `assets/field-notes/maps/001-context.svg` | Generated static asset |
| `field-notes/001-financing-gap.html` | Generated article |
| `tools/check-field-notes.mjs` | Browser checks for static map loading, descriptions, labels, and absence of map runtime |
| `tools/field-notes/maps/README.md` | Static authoring and geographic-source verification |
| `tools/field-notes/README.md` | Publication and sizing instructions |
| `tools/field-notes/VERIFICATION.md` | Implementation review results |
| `tools/field-notes/maps/001-context-review.md` | Source roles, limitations, checks, and file inventory |

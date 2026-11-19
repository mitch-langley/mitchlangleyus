"""Reproduce the source-map digitization and its geographic checks offline.

Authoring dependencies: numpy, pyproj, shapely, Pillow. Publication builds use
only the resulting GeoJSON and Node; they never fetch or digitize geography.
"""
from pathlib import Path
import hashlib
import json

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import LineString, Polygon, box, mapping, shape
from shapely.ops import transform, unary_union
from shapely.validation import explain_validity

ROOT = Path(__file__).resolve().parent
SOURCES = ROOT / "sources"
spec = json.loads((SOURCES / "fresno-digitization.json").read_text())
streets = json.loads((SOURCES / "fresno-context-streets.geojson").read_text())
forward = Transformer.from_crs("EPSG:4326", spec["workingCRS"], always_xy=True).transform
inverse = Transformer.from_crs(spec["workingCRS"], "EPSG:4326", always_xy=True).transform
roads = {
    name: unary_union([shape(f["geometry"]) for f in streets["features"] if f["properties"]["RoadName"] == name])
    for name in {f["properties"]["RoadName"] for f in streets["features"]}
}
controls = []
for control in spec["controlPoints"]:
    a, b = control["roads"]
    point = roads[a].intersection(roads[b])
    if point.geom_type != "Point":
        raise ValueError(f"Control point is not a unique intersection: {a}, {b}")
    controls.append({**control, "longitudeLatitude": [point.x, point.y], "projected": list(forward(point.x, point.y))})
pixels = np.array([[*c["pixel"], 1] for c in controls])
targets = np.array([c["projected"] for c in controls])
coefficients, _, _, _ = np.linalg.lstsq(pixels, targets, rcond=None)
errors_m = np.linalg.norm(pixels @ coefficients - targets, axis=1) * 0.3048006096012192
if max(errors_m) > 40:
    raise ValueError(f"Georeferencing control residual exceeds 40 m: {errors_m}")


def from_pixels(vertices):
    return [list(inverse(*np.array([x, y, 1]) @ coefficients)) for x, y in vertices]


def feature(identifier, kind, geometry, **properties):
    if not geometry.is_valid:
        raise ValueError(f"Invalid {identifier}: {explain_validity(geometry)}")
    # Decimal precision is storage precision, not a claim of survey accuracy.
    coordinates = json.loads(json.dumps(mapping(geometry)))

    def rounded(value):
        return [rounded(v) for v in value] if isinstance(value, list) else round(value, 6)

    coordinates["coordinates"] = rounded(coordinates["coordinates"])
    if not shape(coordinates).is_valid:
        raise ValueError(f"Rounding invalidates {identifier}")
    return {"type": "Feature", "id": identifier, "properties": {"id": identifier, "kind": kind, **properties}, "geometry": coordinates}


boundaries = {key: Polygon(from_pixels(vertices)) for key, vertices in spec["rings"].items()}
for key, boundary in boundaries.items():
    if not boundary.is_valid:
        raise ValueError(f"Invalid digitized boundary {key}: {explain_validity(boundary)}")
    if key != "seda" and not boundaries["seda"].buffer(0.000001).covers(boundary):
        raise ValueError(f"{key} extends outside the digitized SEDA boundary")
previous = shape(json.loads((SOURCES / "fresno-seda-2022-city.geojson").read_text())["features"][0]["geometry"])
comparison_a = transform(forward, boundaries["seda"])
comparison_b = transform(forward, previous)
iou = comparison_a.intersection(comparison_b).area / comparison_a.union(comparison_b).area
if iou < 0.95:
    raise ValueError(f"Published outline and older GIS diverge substantially: IoU {iou}")

features = [feature("seda", "planning", boundaries["seda"], source="city-map-2026", accuracy="digitized-approximate")]
features += [feature(key, "phase", boundaries[key], source="city-map-2026", accuracy="digitized-approximate") for key in ("east-of-temperance", "south-of-jensen")]
extent = box(-119.742, 36.687, -119.603, 36.794)
city = unary_union([shape(f["geometry"]) for f in json.loads((SOURCES / "fresno-city-limits.geojson").read_text())["features"]])
city = transform(inverse, transform(forward, city.intersection(extent)).simplify(20, preserve_topology=True))
features.append(feature("fresno-city", "city", city, source="city-limits", accuracy="city-gis-context"))
for name in ["Temperance", "Jensen", "North", "Minnewawa", "Locan", "Highland", "McCall", "Kings Canyon", "Shields"]:
    geometry = transform(inverse, transform(forward, roads[name].intersection(extent)).simplify(10, preserve_topology=True))
    features.append(feature(name.lower().replace(" ", "-"), "road", geometry, name=name, source="city-streets"))
for key, vertices in spec["canals"].items():
    features.append(feature(key, "canal", LineString(from_pixels(vertices)), source="city-map-2026", accuracy="digitized-approximate"))
data = {"type": "FeatureCollection", "name": "Fresno SEDA geographic comparison", "features": features}
(ROOT / "001-context.geojson").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

report = {
    "method": spec["method"], "workingCRS": spec["workingCRS"], "outputCRS": spec["outputCRS"],
    "controlPoints": [{**control, "residualMeters": round(float(error), 2)} for control, error in zip(controls, errors_m)],
    "affinePixelToStatePlaneFeet": coefficients.tolist(),
    "controlRMSEMeters": round(float(np.sqrt(np.mean(errors_m ** 2))), 2),
    "maxControlResidualMeters": round(float(max(errors_m)), 2),
    "olderGISComparisonIntersectionOverUnion": round(iou, 5),
    "olderGISMetadataAcreage": 8770,
    "publishedLabelsAcres": {"seda": "approximately 9,000", "south-seda": "approximately 2,017"},
    "notes": "The 2022 GIS polygon is a comparison, not the source of the 2026 boundaries. Control residuals do not measure total boundary accuracy. Published acreage is not calculated from the digitized geometry. No boundaries were adjusted to force published acreage.",
    "sourceSHA256": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(SOURCES.iterdir()) if p.is_file()},
    "geometryChecks": {"valid": True, "subareasWithinPlanningBoundary": True, "simplification": "No simplification of digitized planning or phase boundaries; 20 ft city context, 10 ft streets."}
}
(ROOT / "001-context-georeferencing.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

# QA overlay is private and intentionally retains the original source image.
qa = ROOT.parents[2] / ".ignore" / "field-notes-qa"
qa.mkdir(parents=True, exist_ok=True)
im = Image.open(SOURCES / spec["image"]).convert("RGB")
draw = ImageDraw.Draw(im)
projected_to_pixel = np.linalg.inv(np.vstack([coefficients.T, [0, 0, 1]]))
old_pixels = [tuple((projected_to_pixel @ [*forward(x, y), 1])[:2]) for x, y in previous.exterior.coords]
draw.line(old_pixels, fill="#0066cc", width=3)
for key, vertices in spec["rings"].items():
    draw.line([tuple(v) for v in vertices], fill="#00b76b" if key == "seda" else "#003399", width=3)
for i, control in enumerate(controls):
    x, y = control["pixel"]
    draw.ellipse((x-7, y-7, x+7, y+7), fill="white", outline="#222222", width=2)
    draw.text((x+9, y-8), str(i+1), fill="#000000", stroke_width=2, stroke_fill="white")
im.save(qa / "fresno-source-overlay.png")
print(json.dumps({"features": len(features), "RMSEMeters": report["controlRMSEMeters"], "maxResidualMeters": report["maxControlResidualMeters"], "olderOutlineIoU": report["olderGISComparisonIntersectionOverUnion"]}))

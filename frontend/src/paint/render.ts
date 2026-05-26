import type { Painting } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";

export function buildPaintingSvg(
  painting: Painting,
  opts: { showSource: boolean; showEdges?: boolean },
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", `0 0 ${painting.width} ${painting.height}`);
  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("width", String(painting.width));
  svg.setAttribute("height", String(painting.height));

  if (opts.showSource) {
    const img = document.createElementNS(SVG_NS, "image");
    img.setAttribute("href", `/api/paintings/${painting.id}/source`);
    img.setAttribute("width", String(painting.width));
    img.setAttribute("height", String(painting.height));
    svg.append(img);
  }

  const fillGroup = document.createElementNS(SVG_NS, "g");
  fillGroup.setAttribute("class", "paint-fill-layer");

  for (const region of painting.regions) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("data-id", region.id);
    path.setAttribute("d", region.d);
    path.setAttribute("fill", region.fill);
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("class", "paint-region");
    fillGroup.append(path);
  }

  svg.append(fillGroup);

  const edgeGroup = document.createElementNS(SVG_NS, "g");
  edgeGroup.setAttribute("class", "paint-edge-layer");
  edgeGroup.setAttribute("stroke", "#222");
  edgeGroup.setAttribute("fill", "none");
  edgeGroup.setAttribute("stroke-width", "1");
  edgeGroup.setAttribute("pointer-events", "none");
  if (opts.showEdges === false) edgeGroup.setAttribute("display", "none");

  for (const region of painting.regions) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", region.d);
    edgeGroup.append(path);
  }

  svg.append(edgeGroup);

  return svg;
}

export function serializePaintingSvg(
  painting: Painting,
  opts: { showSource: boolean; showEdges?: boolean },
): string {
  const svg = buildPaintingSvg(painting, opts);
  return new XMLSerializer().serializeToString(svg);
}

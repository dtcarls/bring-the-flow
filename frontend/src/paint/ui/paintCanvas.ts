import { paintStore } from "../state";
import { buildPaintingSvg } from "../render";

export function mountPaintCanvas(host: HTMLElement, onChange: () => void): void {
  let currentSvg: SVGSVGElement | null = null;

  function buildEmpty(): HTMLElement {
    const el = document.createElement("div");
    el.className = "paint-empty-state";
    el.textContent = "Upload an image to start";
    return el;
  }

  function rebuildSvg(): void {
    host.innerHTML = "";
    if (!paintStore.current) {
      host.append(buildEmpty());
      currentSvg = null;
      return;
    }
    const svg = buildPaintingSvg(paintStore.current, {
      showSource: paintStore.showSource,
      showEdges: paintStore.showEdges,
    });
    svg.style.maxWidth = "100%";
    svg.style.maxHeight = "100%";
    svg.style.cursor = "crosshair";
    host.append(svg);
    currentSvg = svg;
  }

  host.addEventListener("click", (e) => {
    if (!paintStore.current || !currentSvg) return;
    const target = e.target as SVGPathElement;
    if (!target.dataset.id) return;
    const regionId = target.dataset.id;
    paintStore.setRegionColor(regionId, paintStore.activeColor);

    target.setAttribute("fill", paintStore.activeColor);

    debounceAutosave(onChange);
  });

  let autosaveTimer = 0;
  function debounceAutosave(cb: () => void): void {
    clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(cb, 800);
  }

  paintStore.subscribe(() => {
    if (!paintStore.current) {
      rebuildSvg();
      return;
    }
    if (!currentSvg) {
      rebuildSvg();
      return;
    }

    const imgEl = currentSvg.querySelector("image");
    const shouldHaveImage = paintStore.showSource;
    if (shouldHaveImage && !imgEl) {
      rebuildSvg();
    } else if (!shouldHaveImage && imgEl) {
      imgEl.remove();
    }

    const edgeLayer = currentSvg.querySelector(".paint-edge-layer") as SVGGElement | null;
    if (edgeLayer) {
      edgeLayer.setAttribute("display", paintStore.showEdges ? "" : "none");
    }
  });

  rebuildSvg();
}

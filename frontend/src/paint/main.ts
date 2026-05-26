import { paintApi } from "./api";
import { paintStore } from "./state";
import { serializePaintingSvg } from "./render";
import { mountUploadPanel } from "./ui/uploadPanel";
import { mountPaintCanvas } from "./ui/paintCanvas";
import { mountPaintPalette } from "./ui/paintPalette";

let initialized = false;

function setStatus(text: string): void {
  const el = document.getElementById("paint-status");
  if (el) el.textContent = text;
}

async function autosave(): Promise<void> {
  if (!paintStore.current) return;
  try {
    const previewSvg = serializePaintingSvg(paintStore.current, {
      showSource: false,
    });
    await paintApi.updatePainting(paintStore.current.id, {
      regions: paintStore.current.regions,
      showSource: paintStore.showSource,
      previewSvg,
    });
  } catch {
    // autosave errors are silent
  }
}

export async function openPaintExport(): Promise<void> {
  if (!paintStore.current) {
    alert("No painting loaded.");
    return;
  }

  const dialog = document.getElementById("export-dialog") as HTMLDialogElement;
  const form = document.getElementById("export-form") as HTMLFormElement;

  dialog.returnValue = "";
  dialog.showModal();

  dialog.addEventListener(
    "close",
    async () => {
      if (dialog.returnValue !== "confirm") return;
      if (!paintStore.current) return;
      const fd = new FormData(form);
      setStatus("Rendering print-res…");
      try {
        const svg = serializePaintingSvg(paintStore.current, {
          showSource: paintStore.showSource,
          showEdges: paintStore.showEdges,
        });
        const result = await paintApi.exportPainting(paintStore.current.id, {
          svg,
          paperSize: String(fd.get("paperSize")),
          orientation: fd.get("orientation") as "portrait" | "landscape",
          dpi: parseInt(String(fd.get("dpi") || "300"), 10),
          format: fd.get("format") as "png" | "pdf" | "svg",
        });
        setStatus(`Saved ${result.filename} (${(result.bytes / 1024).toFixed(1)} KB)`);
        const a = document.createElement("a");
        a.href = result.url;
        a.download = result.filename;
        a.click();
      } catch (err) {
        setStatus(`Export failed: ${(err as Error).message}`);
      }
    },
    { once: true },
  );
}

export async function initPaintView(): Promise<void> {
  if (initialized) return;
  initialized = true;

  try {
    paintStore.paintings = await paintApi.listPaintings();
    paintStore.emit();
  } catch {
    // backend may not be running during build/dev without server
  }

  const uploadHost = document.getElementById("paint-controls")!;
  const canvasHost = document.getElementById("paint-canvas")!;
  const paletteHost = document.getElementById("paint-palette-panel")!;

  mountUploadPanel(uploadHost, autosave);
  mountPaintCanvas(canvasHost, autosave);
  mountPaintPalette(paletteHost, autosave);
}

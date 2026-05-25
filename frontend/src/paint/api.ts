import type { EdgeParams, Painting, PaintingRegion, PaintingSummary } from "./types";
import type { ExportResult } from "../api";

async function j<T>(p: Promise<Response>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json() as Promise<T>;
}

const jsonHeaders = { "content-type": "application/json" };

export const paintApi = {
  listPaintings: () => j<PaintingSummary[]>(fetch("/api/paintings")),

  getPainting: (id: string) => j<Painting>(fetch(`/api/paintings/${id}`)),

  createPainting: (
    file: File,
    opts: { name?: string } & Partial<EdgeParams>,
  ) => {
    const fd = new FormData();
    fd.append("file", file);
    if (opts.name) fd.append("name", opts.name);
    if (opts.edgeStrength != null) fd.append("edgeStrength", String(opts.edgeStrength));
    if (opts.blurSigma != null) fd.append("blurSigma", String(opts.blurSigma));
    if (opts.minRegionPx != null) fd.append("minRegionPx", String(opts.minRegionPx));
    return j<Painting>(fetch("/api/paintings", { method: "POST", body: fd }));
  },

  updatePainting: (
    id: string,
    body: { name?: string; regions?: PaintingRegion[]; showSource?: boolean; previewSvg?: string },
  ) =>
    j<Painting>(
      fetch(`/api/paintings/${id}`, {
        method: "PUT",
        headers: jsonHeaders,
        body: JSON.stringify(body),
      }),
    ),

  reextract: (id: string, params: EdgeParams) =>
    j<Painting>(
      fetch(`/api/paintings/${id}/reextract`, {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify(params),
      }),
    ),

  deletePainting: (id: string) =>
    fetch(`/api/paintings/${id}`, { method: "DELETE" }).then((r) => {
      if (!r.ok) throw new Error(`${r.status}`);
    }),

  exportPainting: (
    id: string,
    body: {
      svg: string;
      paperSize: string;
      orientation: "portrait" | "landscape";
      dpi: number;
      format: "png" | "pdf" | "svg";
    },
  ) =>
    j<ExportResult>(
      fetch(`/api/paintings/${id}/export`, {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify(body),
      }),
    ),
};

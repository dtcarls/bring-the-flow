"""Painting CRUD + edge-detection pipeline."""
from __future__ import annotations

import io
import secrets
import shutil
from datetime import datetime, timezone
from pathlib import Path

import cairosvg
import cv2
import numpy as np
from fastapi import APIRouter, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image

from .models import (
    EdgeParams,
    ExportRequest,
    ExportResult,
    Painting,
    PaintingRegion,
    PaintingSummary,
    PaintingUpdate,
)
from .storage import PAINTINGS_DIR, ensure_dirs, painting_dir, read_json, safe_id, write_json

router = APIRouter(prefix="/api/paintings", tags=["paintings"])

PAPER_MM: dict[str, tuple[float, float]] = {
    "A5": (148.0, 210.0),
    "A4": (210.0, 297.0),
    "A3": (297.0, 420.0),
    "A2": (420.0, 594.0),
    "Letter": (215.9, 279.4),
    "Legal": (215.9, 355.6),
    "Tabloid": (279.4, 431.8),
    "Square": (300.0, 300.0),
}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ts() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _new_id() -> str:
    return secrets.token_urlsafe(8).replace("_", "-").replace("=", "")


def _mm_to_px(mm: float, dpi: int) -> int:
    return int(round(mm / 25.4 * dpi))


def _load(painting_id: str) -> dict:
    pdir = painting_dir(painting_id)
    pfile = pdir / "painting.json"
    if not pfile.exists():
        raise HTTPException(status_code=404, detail="painting not found")
    return read_json(pfile)


def _run_pipeline(data: bytes, params: EdgeParams) -> tuple[int, int, list[PaintingRegion]]:
    img = Image.open(io.BytesIO(data)).convert("RGB")
    img.thumbnail((1600, 1600), Image.LANCZOS)
    w, h = img.size

    arr = np.array(img)
    gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)

    sigma = params.blurSigma
    ksize = 2 * int(2 * sigma) + 1
    blurred = cv2.GaussianBlur(gray, (ksize, ksize), sigma)

    low = max(1, int(params.edgeStrength * 0.5))
    high = max(low + 1, int(params.edgeStrength * 1.5))
    edges = cv2.Canny(blurred, low, high)

    kernel = np.ones((3, 3), np.uint8)
    edges = cv2.dilate(edges, kernel, iterations=1)

    inverted = cv2.bitwise_not(edges)
    n_labels, labels, stats, _ = cv2.connectedComponentsWithStats(inverted, connectivity=4)

    total_area = w * h
    regions: list[PaintingRegion] = []
    region_idx = 0

    for label in range(1, min(n_labels, 501)):
        area = int(stats[label, cv2.CC_STAT_AREA])
        if area < params.minRegionPx:
            continue

        bx = int(stats[label, cv2.CC_STAT_LEFT])
        by = int(stats[label, cv2.CC_STAT_TOP])
        bw = int(stats[label, cv2.CC_STAT_WIDTH])
        bh = int(stats[label, cv2.CC_STAT_HEIGHT])

        touches_border = bx == 0 or by == 0 or (bx + bw) >= w or (by + bh) >= h
        if touches_border and area > 0.6 * total_area:
            continue

        mask = (labels == label).astype(np.uint8) * 255
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        if not contours:
            continue
        contour = max(contours, key=cv2.contourArea)
        perimeter = cv2.arcLength(contour, True)
        if perimeter < 1:
            continue
        approx = cv2.approxPolyDP(contour, epsilon=0.0015 * perimeter, closed=True)
        pts = approx.reshape(-1, 2)
        if len(pts) < 2:
            continue

        parts = [f"M {pts[0][0]:.1f} {pts[0][1]:.1f}"]
        for pt in pts[1:]:
            parts.append(f"L {pt[0]:.1f} {pt[1]:.1f}")
        parts.append("Z")
        d = " ".join(parts)

        m = cv2.moments(contour)
        if m["m00"] == 0:
            cx = bx + bw / 2
            cy = by + bh / 2
        else:
            cx = m["m10"] / m["m00"]
            cy = m["m01"] / m["m00"]

        region_idx += 1
        regions.append(
            PaintingRegion(
                id=f"r-{region_idx:04d}",
                d=d,
                fill="#ffffff00",
                centroid=(round(cx, 1), round(cy, 1)),
                bbox=(float(bx), float(by), float(bw), float(bh)),
            )
        )
        if region_idx >= 500:
            break

    return w, h, regions


@router.post("", response_model=Painting)
async def create_painting(
    file: UploadFile,
    name: str = Form("Untitled Painting"),
    edgeStrength: int = Form(100),
    blurSigma: float = Form(1.2),
    minRegionPx: int = Form(200),
) -> Painting:
    ensure_dirs()
    if not (file.content_type or "").startswith("image/"):
        raise HTTPException(status_code=400, detail="uploaded file must be an image")
    data = await file.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="image too large (max 10 MB)")

    params = EdgeParams(edgeStrength=edgeStrength, blurSigma=blurSigma, minRegionPx=minRegionPx)
    try:
        w, h, regions = _run_pipeline(data, params)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"could not process image: {exc}") from exc

    pid = _new_id()
    now = _now()
    pdir = painting_dir(pid)
    pdir.mkdir(parents=True, exist_ok=True)
    (pdir / "exports").mkdir(exist_ok=True)

    img = Image.open(io.BytesIO(data)).convert("RGB")
    img.thumbnail((1600, 1600), Image.LANCZOS)
    img.save(pdir / "source.png", format="PNG")

    painting = Painting(
        id=pid,
        name=name,
        width=w,
        height=h,
        edgeParams=params,
        regions=regions,
        showSource=False,
        sourceUrl=f"/api/paintings/{pid}/source",
        createdAt=now,
        updatedAt=now,
    )
    write_json(pdir / "painting.json", painting.model_dump(mode="json"))
    return painting


@router.get("")
def list_paintings() -> list[dict]:
    ensure_dirs()
    out: list[dict] = []
    for child in sorted(PAINTINGS_DIR.iterdir()) if PAINTINGS_DIR.exists() else []:
        pfile = child / "painting.json"
        if pfile.exists():
            try:
                data = read_json(pfile)
                out.append(
                    {
                        "id": data["id"],
                        "name": data["name"],
                        "updatedAt": data["updatedAt"],
                        "sourceUrl": data["sourceUrl"],
                    }
                )
            except Exception:
                continue
    out.sort(key=lambda p: p["updatedAt"], reverse=True)
    return out


@router.get("/{painting_id}", response_model=Painting)
def get_painting(painting_id: str) -> Painting:
    return Painting.model_validate(_load(safe_id(painting_id)))


@router.put("/{painting_id}", response_model=Painting)
def update_painting(painting_id: str, payload: PaintingUpdate) -> Painting:
    pid = safe_id(painting_id)
    data = _load(pid)
    if payload.name is not None:
        data["name"] = payload.name
    if payload.regions is not None:
        data["regions"] = [r.model_dump(mode="json") for r in payload.regions]
    if payload.showSource is not None:
        data["showSource"] = payload.showSource
    data["updatedAt"] = _now()
    pdir = painting_dir(pid)
    write_json(pdir / "painting.json", data)
    if payload.previewSvg is not None:
        (pdir / "preview.svg").write_text(payload.previewSvg)
    return Painting.model_validate(data)


@router.post("/{painting_id}/reextract", response_model=Painting)
def reextract(painting_id: str, params: EdgeParams) -> Painting:
    pid = safe_id(painting_id)
    data = _load(pid)
    pdir = painting_dir(pid)
    source = pdir / "source.png"
    if not source.exists():
        raise HTTPException(status_code=404, detail="source image not found")

    image_data = source.read_bytes()
    try:
        w, h, new_regions = _run_pipeline(image_data, params)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"could not process image: {exc}") from exc

    old_regions: list[dict] = data.get("regions", [])
    old_color_map: dict[tuple[float, float], str] = {}
    for r in old_regions:
        cx, cy = r["centroid"][0], r["centroid"][1]
        old_color_map[(cx, cy)] = r.get("fill", "#ffffff00")

    for region in new_regions:
        cx, cy = region.centroid
        bx, by, bw, bh = region.bbox
        for (ocx, ocy), fill in old_color_map.items():
            if bx <= ocx <= bx + bw and by <= ocy <= by + bh:
                region.fill = fill
                break

    data["edgeParams"] = params.model_dump(mode="json")
    data["regions"] = [r.model_dump(mode="json") for r in new_regions]
    data["width"] = w
    data["height"] = h
    data["updatedAt"] = _now()
    write_json(pdir / "painting.json", data)
    return Painting.model_validate(data)


@router.delete("/{painting_id}")
def delete_painting(painting_id: str) -> dict:
    pid = safe_id(painting_id)
    pdir = painting_dir(pid)
    if not pdir.exists():
        raise HTTPException(status_code=404, detail="painting not found")
    shutil.rmtree(pdir)
    return {"ok": True}


@router.get("/{painting_id}/source")
def get_source(painting_id: str) -> FileResponse:
    pid = safe_id(painting_id)
    source = painting_dir(pid) / "source.png"
    if not source.exists():
        raise HTTPException(status_code=404, detail="source image not found")
    return FileResponse(str(source), media_type="image/png")


@router.post("/{painting_id}/export", response_model=ExportResult)
def export_painting(painting_id: str, req: ExportRequest) -> ExportResult:
    pid = safe_id(painting_id)
    pdir = painting_dir(pid)
    if not (pdir / "painting.json").exists():
        raise HTTPException(status_code=404, detail="painting not found")

    if req.paperSize not in PAPER_MM:
        raise HTTPException(status_code=400, detail=f"unknown paper size: {req.paperSize}")
    w_mm, h_mm = PAPER_MM[req.paperSize]
    if req.orientation == "landscape":
        w_mm, h_mm = h_mm, w_mm

    exports = pdir / "exports"
    exports.mkdir(exist_ok=True)
    base = f"{_ts()}-{req.paperSize.lower()}-{req.orientation}-{req.dpi}dpi"

    if req.format == "svg":
        out = exports / f"{base}.svg"
        out.write_text(req.svg)
    elif req.format == "png":
        out = exports / f"{base}.png"
        px_w = _mm_to_px(w_mm, req.dpi)
        px_h = _mm_to_px(h_mm, req.dpi)
        cairosvg.svg2png(
            bytestring=req.svg.encode("utf-8"),
            write_to=str(out),
            output_width=px_w,
            output_height=px_h,
        )
    elif req.format == "pdf":
        out = exports / f"{base}.pdf"
        cairosvg.svg2pdf(
            bytestring=req.svg.encode("utf-8"),
            write_to=str(out),
            output_width=w_mm * 96.0 / 25.4,
            output_height=h_mm * 96.0 / 25.4,
        )
    else:
        raise HTTPException(status_code=400, detail=f"unknown format: {req.format}")

    return ExportResult(
        filename=out.name,
        url=f"/api/paintings/{pid}/exports/{out.name}",
        bytes=out.stat().st_size,
        format=req.format,
    )


@router.get("/{painting_id}/exports")
def list_exports(painting_id: str) -> list[dict]:
    pid = safe_id(painting_id)
    pdir = painting_dir(pid) / "exports"
    if not pdir.exists():
        return []
    out: list[dict] = []
    for f in sorted(pdir.iterdir(), reverse=True):
        if f.is_file():
            out.append(
                {
                    "filename": f.name,
                    "bytes": f.stat().st_size,
                    "url": f"/api/paintings/{pid}/exports/{f.name}",
                }
            )
    return out


@router.get("/{painting_id}/exports/{filename}")
def download_export(painting_id: str, filename: str) -> FileResponse:
    pid = safe_id(painting_id)
    safe_name = Path(filename).name
    target = painting_dir(pid) / "exports" / safe_name
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="export not found")
    media = {
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".pdf": "application/pdf",
    }.get(target.suffix.lower(), "application/octet-stream")
    return FileResponse(str(target), media_type=media, filename=safe_name)

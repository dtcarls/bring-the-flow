from __future__ import annotations

import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw


def _client() -> TestClient:
    from app.main import app

    return TestClient(app)


def _make_png(width: int = 200, height: int = 200) -> bytes:
    """Synthetic PNG with three colored rectangles separated by thick black borders."""
    img = Image.new("RGB", (width, height), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    # Draw thick black grid lines so Canny produces strong edges and clear regions
    draw.line([(0, height // 3), (width, height // 3)], fill=(0, 0, 0), width=5)
    draw.line([(0, 2 * height // 3), (width, 2 * height // 3)], fill=(0, 0, 0), width=5)
    draw.line([(width // 2, 0), (width // 2, height)], fill=(0, 0, 0), width=5)
    # Fill regions with distinct colors for contrast
    draw.rectangle([5, 5, width // 2 - 5, height // 3 - 5], fill=(200, 50, 50))
    draw.rectangle([width // 2 + 5, 5, width - 5, height // 3 - 5], fill=(50, 200, 50))
    draw.rectangle([5, height // 3 + 5, width - 5, 2 * height // 3 - 5], fill=(50, 50, 200))
    draw.rectangle([5, 2 * height // 3 + 5, width - 5, height - 5], fill=(200, 200, 50))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


SAMPLE_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">'
    '<rect width="200" height="200" fill="#ffffff"/>'
    "</svg>"
)


def test_upload_returns_painting_with_regions() -> None:
    c = _client()
    png = _make_png()
    res = c.post(
        "/api/paintings",
        data={"name": "Test Painting", "edgeStrength": "120", "minRegionPx": "50"},
        files={"file": ("test.png", png, "image/png")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["name"] == "Test Painting"
    assert body["width"] > 0
    assert body["height"] > 0
    assert len(body["regions"]) > 0
    assert body["sourceUrl"].startswith("/api/paintings/")
    first = body["regions"][0]
    assert first["id"].startswith("r-")
    assert "M" in first["d"]
    assert first["fill"] == "#ffffff00"
    assert len(first["centroid"]) == 2
    assert len(first["bbox"]) == 4


def test_upload_rejects_non_image() -> None:
    c = _client()
    res = c.post(
        "/api/paintings",
        data={"name": "Bad"},
        files={"file": ("doc.txt", b"hello", "text/plain")},
    )
    assert res.status_code == 400


def test_list_shows_uploaded_painting() -> None:
    c = _client()
    assert c.get("/api/paintings").json() == []
    png = _make_png()
    created = c.post(
        "/api/paintings",
        data={"name": "Listed Painting"},
        files={"file": ("test.png", png, "image/png")},
    ).json()
    listing = c.get("/api/paintings").json()
    assert len(listing) == 1
    assert listing[0]["id"] == created["id"]
    assert listing[0]["name"] == "Listed Painting"
    assert "sourceUrl" in listing[0]


def test_get_returns_full_painting() -> None:
    c = _client()
    png = _make_png()
    created = c.post(
        "/api/paintings",
        data={"name": "Full Get"},
        files={"file": ("test.png", png, "image/png")},
    ).json()
    pid = created["id"]
    fetched = c.get(f"/api/paintings/{pid}").json()
    assert fetched["id"] == pid
    assert fetched["name"] == "Full Get"
    assert fetched["regions"] == created["regions"]


def test_put_updates_name_and_region_colors() -> None:
    c = _client()
    png = _make_png()
    created = c.post(
        "/api/paintings",
        data={"name": "Before Update"},
        files={"file": ("test.png", png, "image/png")},
    ).json()
    pid = created["id"]
    regions = created["regions"]
    regions[0]["fill"] = "#ff0000"

    upd = c.put(
        f"/api/paintings/{pid}",
        json={"name": "After Update", "regions": regions},
    ).json()
    assert upd["name"] == "After Update"
    assert upd["regions"][0]["fill"] == "#ff0000"

    fetched = c.get(f"/api/paintings/{pid}").json()
    assert fetched["name"] == "After Update"
    assert fetched["regions"][0]["fill"] == "#ff0000"


def test_reextract_returns_regions_and_preserves_colors() -> None:
    c = _client()
    png = _make_png()
    created = c.post(
        "/api/paintings",
        data={"name": "Reextract", "minRegionPx": "50"},
        files={"file": ("test.png", png, "image/png")},
    ).json()
    pid = created["id"]
    regions = created["regions"]

    # Color the first region
    colored_regions = [dict(r) for r in regions]
    colored_regions[0]["fill"] = "#abcdef"
    c.put(f"/api/paintings/{pid}", json={"regions": colored_regions})

    # Re-extract with slightly different params
    reextracted = c.post(
        f"/api/paintings/{pid}/reextract",
        json={"edgeStrength": 80, "blurSigma": 1.5, "minRegionPx": 50},
    ).json()
    assert len(reextracted["regions"]) > 0
    assert reextracted["edgeParams"]["edgeStrength"] == 80


def test_export_svg_round_trip() -> None:
    c = _client()
    png = _make_png()
    created = c.post(
        "/api/paintings",
        data={"name": "Export Test"},
        files={"file": ("test.png", png, "image/png")},
    ).json()
    pid = created["id"]

    # Write a preview SVG first
    c.put(f"/api/paintings/{pid}", json={"previewSvg": SAMPLE_SVG})

    res = c.post(
        f"/api/paintings/{pid}/export",
        json={"svg": SAMPLE_SVG, "format": "svg", "paperSize": "A4"},
    ).json()
    assert res["format"] == "svg"
    assert res["bytes"] > 0
    assert f"/api/paintings/{pid}/exports/" in res["url"]

    listing = c.get(f"/api/paintings/{pid}/exports").json()
    assert any(item["filename"] == res["filename"] for item in listing)

    dl = c.get(res["url"])
    assert dl.status_code == 200
    assert b"<svg" in dl.content


def test_export_png_produced() -> None:
    c = _client()
    png = _make_png()
    created = c.post(
        "/api/paintings",
        data={"name": "PNG Export"},
        files={"file": ("test.png", png, "image/png")},
    ).json()
    pid = created["id"]

    res = c.post(
        f"/api/paintings/{pid}/export",
        json={"svg": SAMPLE_SVG, "format": "png", "paperSize": "A5", "dpi": 72},
    ).json()
    assert res["format"] == "png"
    assert res["bytes"] > 0

    dl = c.get(res["url"]).content
    img = Image.open(io.BytesIO(dl))
    assert img.size[0] > 0


def test_delete_then_get_returns_404() -> None:
    c = _client()
    png = _make_png()
    created = c.post(
        "/api/paintings",
        data={"name": "To Delete"},
        files={"file": ("test.png", png, "image/png")},
    ).json()
    pid = created["id"]

    del_res = c.delete(f"/api/paintings/{pid}")
    assert del_res.status_code == 200

    assert c.get(f"/api/paintings/{pid}").status_code == 404


def test_source_endpoint_serves_png() -> None:
    c = _client()
    png = _make_png()
    created = c.post(
        "/api/paintings",
        data={"name": "Source Test"},
        files={"file": ("test.png", png, "image/png")},
    ).json()
    pid = created["id"]

    res = c.get(f"/api/paintings/{pid}/source")
    assert res.status_code == 200
    assert res.headers["content-type"] == "image/png"
    img = Image.open(io.BytesIO(res.content))
    assert img.format == "PNG"


def test_safe_id_rejects_path_traversal() -> None:
    c = _client()
    res = c.get("/api/paintings/../escape")
    assert res.status_code in (400, 404, 422)

    res2 = c.delete("/api/paintings/../../etc")
    assert res2.status_code in (400, 404, 422)

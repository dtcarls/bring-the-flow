import { paintApi } from "../api";
import { paintStore } from "../state";
import type { EdgeParams } from "../types";

function setStatus(text: string): void {
  const el = document.getElementById("paint-status");
  if (el) el.textContent = text;
}

function edgeSliders(
  host: HTMLElement,
  current: EdgeParams,
): { getParams: () => EdgeParams } {
  const group = document.createElement("div");
  group.className = "control-group";

  const h = document.createElement("h3");
  h.textContent = "Edge Detection";
  group.append(h);

  function makeSlider(
    label: string,
    min: number,
    max: number,
    step: number,
    initial: number,
    onChange: (v: number) => void,
    helpText?: string,
  ): HTMLElement {
    const row = document.createElement("div");
    row.className = "control-row";

    const lbl = document.createElement("label");
    lbl.textContent = label;

    if (helpText) {
      const help = document.createElement("span");
      help.textContent = " ?";
      help.title = helpText;
      help.style.cursor = "help";
      help.style.color = "var(--muted)";
      help.style.fontSize = "10px";
      lbl.append(help);
    }

    const num = document.createElement("input");
    num.type = "number";
    num.className = "slider-num";
    num.min = String(min);
    num.max = String(max);
    num.step = String(step);
    num.value = String(initial);

    const range = document.createElement("input");
    range.type = "range";
    range.min = String(min);
    range.max = String(max);
    range.step = String(step);
    range.value = String(initial);

    range.addEventListener("input", () => {
      const v = parseFloat(range.value);
      num.value = String(v);
      onChange(v);
    });
    num.addEventListener("change", () => {
      let v = parseFloat(num.value);
      if (isNaN(v)) v = initial;
      v = Math.max(min, Math.min(max, v));
      range.value = String(v);
      num.value = String(v);
      onChange(v);
    });

    row.append(lbl, num, range);
    return row;
  }

  let edgeStrength = current.edgeStrength;
  let blurSigma = current.blurSigma;
  let minRegionPx = current.minRegionPx;

  group.append(
    makeSlider("Edge strength", 10, 300, 1, edgeStrength, (v) => { edgeStrength = v; },
      "Canny edge sensitivity. Lower values detect more edges; higher values detect only strong edges."),
    makeSlider("Blur sigma", 0, 5, 0.1, blurSigma, (v) => { blurSigma = v; },
      "Gaussian blur applied before edge detection. Higher values smooth noise but may merge nearby edges."),
    makeSlider("Min region px", 50, 5000, 50, minRegionPx, (v) => { minRegionPx = v; },
      "Minimum region area in pixels. Increase to discard small fragment regions."),
  );

  host.append(group);

  return {
    getParams: () => ({ edgeStrength, blurSigma, minRegionPx }),
  };
}

function renderPaintingsList(listEl: HTMLElement, onChange: () => void): void {
  listEl.innerHTML = "";

  if (paintStore.paintings.length === 0) {
    const empty = document.createElement("div");
    empty.className = "paint-list-empty";
    empty.textContent = "No saved paintings";
    listEl.append(empty);
    return;
  }

  for (const p of paintStore.paintings) {
    const row = document.createElement("div");
    row.className = "painting-list-row";

    const name = document.createElement("button");
    name.className = "painting-list-name";
    name.textContent = p.name;
    name.title = new Date(p.updatedAt).toLocaleString();
    name.addEventListener("click", async () => {
      setStatus("Loading…");
      try {
        const painting = await paintApi.getPainting(p.id);
        paintStore.current = painting;
        paintStore.showSource = painting.showSource;
        paintStore.emit();
        onChange();
        setStatus(`Loaded "${painting.name}"`);
      } catch (err) {
        setStatus(`Load failed: ${(err as Error).message}`);
      }
    });

    const del = document.createElement("button");
    del.className = "danger painting-list-del";
    del.textContent = "×";
    del.title = "Delete painting";
    del.addEventListener("click", async () => {
      if (!confirm(`Delete painting "${p.name}"?`)) return;
      try {
        await paintApi.deletePainting(p.id);
        paintStore.paintings = paintStore.paintings.filter((x) => x.id !== p.id);
        if (paintStore.current?.id === p.id) {
          paintStore.current = null;
          paintStore.emit();
        }
        renderPaintingsList(listEl, onChange);
        onChange();
      } catch (err) {
        setStatus(`Delete failed: ${(err as Error).message}`);
      }
    });

    row.append(name, del);
    listEl.append(row);
  }
}

export function mountUploadPanel(host: HTMLElement, onChange: () => void): void {
  host.innerHTML = "";

  const uploadGroup = document.createElement("div");
  uploadGroup.className = "control-group";

  const h = document.createElement("h3");
  h.textContent = "Upload Image";
  uploadGroup.append(h);

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.style.display = "none";

  const uploadBtn = document.createElement("button");
  uploadBtn.textContent = "Choose image…";
  uploadBtn.style.width = "100%";
  uploadBtn.addEventListener("click", () => fileInput.click());

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.placeholder = "Painting name (optional)";
  nameInput.style.width = "100%";
  nameInput.style.marginTop = "6px";

  uploadGroup.append(uploadBtn, fileInput, nameInput);
  host.append(uploadGroup);

  const defaultEdgeParams: EdgeParams = { edgeStrength: 100, blurSigma: 1.2, minRegionPx: 200 };
  const { getParams } = edgeSliders(host, defaultEdgeParams);

  const reextractBtn = document.createElement("button");
  reextractBtn.textContent = "Re-extract edges";
  reextractBtn.style.width = "100%";
  reextractBtn.style.marginBottom = "12px";
  reextractBtn.disabled = !paintStore.current;

  reextractBtn.addEventListener("click", async () => {
    if (!paintStore.current) return;
    reextractBtn.disabled = true;
    setStatus("Re-extracting edges…");
    try {
      const painting = await paintApi.reextract(paintStore.current.id, getParams());
      paintStore.current = painting;
      paintStore.showSource = painting.showSource;
      paintStore.emit();
      onChange();
      setStatus(`Re-extracted: ${painting.regions.length} regions`);
    } catch (err) {
      setStatus(`Re-extract failed: ${(err as Error).message}`);
    } finally {
      reextractBtn.disabled = false;
    }
  });

  host.append(reextractBtn);

  paintStore.subscribe(() => {
    reextractBtn.disabled = !paintStore.current;
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    uploadBtn.textContent = "Uploading…";
    uploadBtn.disabled = true;
    setStatus("Uploading and processing image…");
    try {
      const painting = await paintApi.createPainting(file, {
        name: nameInput.value.trim() || undefined,
        ...getParams(),
      });
      paintStore.current = painting;
      paintStore.showSource = painting.showSource;
      paintStore.paintings = await paintApi.listPaintings();
      paintStore.emit();
      onChange();
      setStatus(`Uploaded: ${painting.regions.length} regions found`);
      nameInput.value = "";
      renderPaintingsList(listEl, onChange);
    } catch (err) {
      setStatus(`Upload failed: ${(err as Error).message}`);
    } finally {
      uploadBtn.textContent = "Choose image…";
      uploadBtn.disabled = false;
      fileInput.value = "";
    }
  });

  const listGroup = document.createElement("div");
  listGroup.className = "control-group";

  const listH = document.createElement("h3");
  listH.textContent = "Saved Paintings";
  listGroup.append(listH);

  const listEl = document.createElement("div");
  listEl.className = "painting-list";
  listGroup.append(listEl);
  host.append(listGroup);

  paintStore.subscribe(() => renderPaintingsList(listEl, onChange));
  renderPaintingsList(listEl, onChange);
}

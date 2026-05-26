import { store } from "../../state";
import { api } from "../../api";
import { paintStore } from "../state";

export function mountPaintPalette(host: HTMLElement, _onChange: () => void): void {
  function render(): void {
    host.innerHTML = "";

    const h = document.createElement("h3");
    h.textContent = "Color";
    h.style.fontSize = "11px";
    h.style.textTransform = "uppercase";
    h.style.letterSpacing = "0.15em";
    h.style.color = "var(--muted)";
    h.style.margin = "0 0 8px";
    host.append(h);

    const activeRow = document.createElement("div");
    activeRow.className = "paint-active-color-row";

    const activeSwatch = document.createElement("div");
    activeSwatch.className = "paint-swatch paint-swatch-active";
    activeSwatch.style.background = paintStore.activeColor;
    activeSwatch.title = "Active color";

    const colorPicker = document.createElement("input");
    colorPicker.type = "color";
    colorPicker.className = "paint-color-picker";
    colorPicker.value = paintStore.activeColor;
    colorPicker.title = "Pick custom color";
    colorPicker.addEventListener("input", () => {
      paintStore.activeColor = colorPicker.value;
      activeSwatch.style.background = colorPicker.value;
    });

    const activeLabel = document.createElement("span");
    activeLabel.textContent = "Active color";
    activeLabel.style.fontSize = "11px";
    activeLabel.style.color = "var(--muted)";

    activeRow.append(activeSwatch, colorPicker, activeLabel);
    host.append(activeRow);

    if (store.palettes.length > 0) {
      const swatchGroup = document.createElement("div");
      swatchGroup.className = "control-group";

      const swatchH = document.createElement("h3");
      swatchH.textContent = "Palette Swatches";
      swatchGroup.append(swatchH);

      const swatchGrid = document.createElement("div");
      swatchGrid.className = "paint-swatch-grid";

      for (const palette of store.palettes) {
        for (const color of palette.colors) {
          const sw = document.createElement("div");
          sw.className = "paint-swatch";
          if (color.hex === paintStore.activeColor) sw.classList.add("paint-swatch--active");
          sw.style.background = color.hex;
          sw.title = `${palette.name}: ${color.hex}`;
          sw.addEventListener("click", () => {
            paintStore.activeColor = color.hex;
            colorPicker.value = color.hex;
            activeSwatch.style.background = color.hex;
            swatchGrid.querySelectorAll(".paint-swatch--active").forEach((el) =>
              el.classList.remove("paint-swatch--active"),
            );
            sw.classList.add("paint-swatch--active");
          });
          swatchGrid.append(sw);
        }
      }

      swatchGroup.append(swatchGrid);
      host.append(swatchGroup);
    }

    const suggestGroup = document.createElement("div");
    suggestGroup.className = "control-group";

    const suggestH = document.createElement("h3");
    suggestH.textContent = "Extract from Image";
    suggestGroup.append(suggestH);

    const suggestBtn = document.createElement("button");
    suggestBtn.textContent = "Suggest from painting";
    suggestBtn.style.width = "100%";
    suggestBtn.disabled = !paintStore.current;

    suggestBtn.addEventListener("click", async () => {
      if (!paintStore.current) return;
      suggestBtn.disabled = true;
      suggestBtn.textContent = "Extracting…";
      try {
        const resp = await fetch(`/api/paintings/${paintStore.current.id}/source`);
        if (!resp.ok) throw new Error(`${resp.status}`);
        const blob = await resp.blob();
        const file = new File([blob], "source.png", { type: "image/png" });
        const result = await api.extractPaletteFromImage(file);
        const created = await api.createPalette({
          name: paintStore.current.name + " palette",
          colors: result.colors,
          background: result.background,
          inspiredBy: null,
        });
        store.palettes.push(created);
        store.params.style.paletteId = created.id;
        store.emit();
        render();
      } catch (err) {
        alert(`Could not extract palette: ${err}`);
      } finally {
        suggestBtn.textContent = "Suggest from painting";
        suggestBtn.disabled = !paintStore.current;
      }
    });

    suggestGroup.append(suggestBtn);
    host.append(suggestGroup);

    const showGroup = document.createElement("div");
    showGroup.className = "control-group";

    const showRow = document.createElement("div");
    showRow.className = "toggle-row";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = paintStore.showSource;
    cb.addEventListener("change", () => {
      paintStore.setShowSource(cb.checked);
    });
    const lbl = document.createElement("label");
    lbl.append(cb, document.createTextNode(" Show source image"));
    showRow.append(lbl);

    const edgeRow = document.createElement("div");
    edgeRow.className = "toggle-row";
    const edgeCb = document.createElement("input");
    edgeCb.type = "checkbox";
    edgeCb.checked = paintStore.showEdges;
    edgeCb.addEventListener("change", () => {
      paintStore.setShowEdges(edgeCb.checked);
    });
    const edgeLbl = document.createElement("label");
    edgeLbl.append(edgeCb, document.createTextNode(" Show edge lines"));
    edgeRow.append(edgeLbl);

    showGroup.append(showRow, edgeRow);
    host.append(showGroup);

    const actionsGroup = document.createElement("div");
    actionsGroup.className = "control-group";

    const clearBtn = document.createElement("button");
    clearBtn.className = "paint-clear-btn";
    clearBtn.textContent = "Clear all colors";
    clearBtn.style.width = "100%";
    clearBtn.disabled = !paintStore.current;
    clearBtn.addEventListener("click", () => {
      paintStore.clearColors();
      _onChange();
    });

    actionsGroup.append(clearBtn);
    host.append(actionsGroup);
  }

  store.subscribe(render);
  paintStore.subscribe(() => {
    const suggestBtn = host.querySelector("button") as HTMLButtonElement | null;
    if (suggestBtn && suggestBtn.textContent?.includes("painting")) {
      suggestBtn.disabled = !paintStore.current;
    }
    const clearBtn = host.querySelector(".paint-clear-btn") as HTMLButtonElement | null;
    if (clearBtn) clearBtn.disabled = !paintStore.current;
  });

  render();
}

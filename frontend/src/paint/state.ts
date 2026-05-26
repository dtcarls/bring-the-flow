import type { Painting, PaintingSummary } from "./types";

type Listener = () => void;

class PaintStore {
  current: Painting | null = null;
  paintings: PaintingSummary[] = [];
  activeColor: string = "#000000";
  showSource: boolean = false;
  showEdges: boolean = true;
  private listeners: Listener[] = [];

  subscribe(fn: Listener): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  emit(): void {
    for (const l of this.listeners) l();
  }

  setRegionColor(id: string, color: string): void {
    if (!this.current) return;
    const region = this.current.regions.find((r) => r.id === id);
    if (region) {
      region.fill = color;
      this.emit();
    }
  }

  setShowSource(val: boolean): void {
    this.showSource = val;
    if (this.current) this.current.showSource = val;
    this.emit();
  }

  setShowEdges(val: boolean): void {
    this.showEdges = val;
    this.emit();
  }

  clearColors(): void {
    if (!this.current) return;
    for (const region of this.current.regions) {
      region.fill = "#ffffff00";
    }
    this.emit();
  }
}

export const paintStore = new PaintStore();

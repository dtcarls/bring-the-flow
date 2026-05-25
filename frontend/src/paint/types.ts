export interface EdgeParams {
  edgeStrength: number;
  blurSigma: number;
  minRegionPx: number;
}

export interface PaintingRegion {
  id: string;
  d: string;
  fill: string;
  centroid: [number, number];
  bbox: [number, number, number, number];
}

export interface Painting {
  id: string;
  name: string;
  width: number;
  height: number;
  edgeParams: EdgeParams;
  regions: PaintingRegion[];
  showSource: boolean;
  sourceUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaintingSummary {
  id: string;
  name: string;
  updatedAt: string;
  sourceUrl: string;
}

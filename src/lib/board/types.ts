export type Side = "top" | "bottom" | "both";
export type PartKind = "smd" | "th";

export type BoardPoint = { x: number; y: number };

export type BoardPart = {
  name: string;
  side: Side;
  kind: PartKind;
  device?: string;
  center?: BoardPoint;
  rot?: number;
  w?: number;
  h?: number;
};

export type BoardPin = {
  x: number;
  y: number;
  net: string;
  /** Index into `parts`, or -1 if the pin is loose. */
  part: number;
  side: Side;
  name: string;
  /** Copper layers and pad size explicitly present in the source. */
  layers?: string[];
  size?: BoardPoint;
  /** Source copper perimeter(s), relative to the centre, already rotated in board coordinates. */
  copperOutlines?: BoardPoint[][];
};

export type BoardNail = {
  x: number;
  y: number;
  net: string;
  side: Side;
  probe: number;
  /** Via start/end copper layers plus physical diameter, when supplied. */
  layers?: string[];
  diameter?: number;
};

export type BoardSegment = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Source stroke width in board units. */
  width?: number;
  /** Copper face, when provided by the source. */
  side?: Side;
  /** Exact source PCB layer, if supplied. */
  layer?: string;
  /** Net this copper belongs to, when the file says so. */
  net?: string;
};

export type BoardCopperZone = { layer: string; net?: string; points: BoardPoint[] };

export type Board = {
  name: string;
  format: string;
  /** Indicates the KiCad reader preserved pad outlines and removed non-copper records. */
  padGeometryVersion?: 1;
  /** How many file units make one millimeter. */
  unitsPerMm: number;
  outline: BoardPoint[];
  /** Boundary edges when the source does not provide a single closed polygon. */
  outlineSegments?: BoardSegment[];
  segments: BoardSegment[];
  /** Filled copper polygons explicitly stored by the source; never inferred from a boundary. */
  copperZones?: BoardCopperZone[];
  /** Source-defined layer names; empty for formats without layer geometry. */
  availableLayers?: string[];
  /** Ordered physical copper stack, only when supplied by the file format. */
  copperStack?: string[];
  layerAliases?: Record<string,string>;
  /** Copper center height in mm, relative to bare laminate bottom (KiCad GLB export convention). */
  copperHeightsMm?: Record<string,number>;
  /** Declared overall PCB thickness when the source records it. */
  thicknessMm?: number;
  copperThicknessMm?: Record<string,number>;
  parts: BoardPart[];
  pins: BoardPin[];
  nails: BoardNail[];
};

export const MIL_PER_MM = 39.37007874015748;

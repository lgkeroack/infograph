"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { toPng, toJpeg, toSvg } from "html-to-image";

const FLAT_COLORS = [
  "#3498db", "#e74c3c", "#2ecc71", "#f1c40f", "#9b59b6", "#e67e22",
  "#1abc9c", "#e84393", "#00b894", "#6c5ce7", "#fdcb6e", "#d63031",
  "#0984e3", "#00cec9", "#fd79a8", "#636e72",
];

interface RectNode {
  id: string;
  color: string;
  children?: [RectNode, RectNode];
  subset?: RectNode;
  customLabel?: string;
}

interface DataRow {
  id: string;
  label: string;
  customLabel: string;
  color: string;
  depth: number;
  type: "root" | "split" | "subset";
  canSplit: boolean;
  canSubset: boolean;
  hasChildren: boolean;
  parentId: string | null;
}

let nextId = 1;

function makeId() {
  return String(nextId++);
}

function lighten(hex: string, amount: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const lr = Math.min(255, Math.round(r + (255 - r) * amount));
  const lg = Math.min(255, Math.round(g + (255 - g) * amount));
  const lb = Math.min(255, Math.round(b + (255 - b) * amount));
  return `#${lr.toString(16).padStart(2, "0")}${lg.toString(16).padStart(2, "0")}${lb.toString(16).padStart(2, "0")}`;
}

function pickColor(avoid: string[]): string {
  for (const c of FLAT_COLORS) {
    if (!avoid.includes(c)) return c;
  }
  return FLAT_COLORS[0];
}

function gcd(a: number, b: number): number {
  while (b) { [a, b] = [b, a % b]; }
  return a;
}

function ordinalWord(n: number): string {
  const words: Record<number, string> = {
    2: "half", 3: "third", 4: "quarter", 5: "fifth", 6: "sixth",
    7: "seventh", 8: "eighth", 9: "ninth", 10: "tenth",
    12: "twelfth", 16: "sixteenth", 32: "thirty-second", 64: "sixty-fourth",
  };
  return words[n] || `1/${n}`;
}

function numberWord(n: number): string {
  const words: Record<number, string> = {
    1: "One", 2: "Two", 3: "Three", 4: "Four", 5: "Five",
    6: "Six", 7: "Seven", 8: "Eight", 9: "Nine", 10: "Ten",
  };
  return words[n] || String(n);
}

function buildLabel(denominator: number, context: string, selfCustomLabel?: string, siblingCustomLabel?: string): string {
  if (denominator === 1) return context;

  const selfTrimmed = selfCustomLabel?.trim() || "";
  const sibTrimmed = siblingCustomLabel?.trim() || "";
  const selfNum = selfTrimmed ? parseFloat(selfTrimmed) : NaN;
  const sibNum = sibTrimmed ? parseFloat(sibTrimmed) : NaN;
  const selfIsNum = selfTrimmed !== "" && !isNaN(selfNum) && isFinite(selfNum);
  const sibIsNum = sibTrimmed !== "" && !isNaN(sibNum) && isFinite(sibNum);
  const selfHasLabel = selfTrimmed !== "";
  const sibHasLabel = sibTrimmed !== "";

  // Both siblings have numerical labels → percentage
  if (selfIsNum && sibIsNum && (selfNum + sibNum) > 0) {
    const pct = Math.round((selfNum / (selfNum + sibNum)) * 100);
    return `${pct}% of ${context.toLowerCase()}`;
  }

  // Any sibling has a non-numerical label → "a portion"
  if ((selfHasLabel && !selfIsNum) || (sibHasLabel && !sibIsNum)) {
    return `A portion of ${context.toLowerCase()}`;
  }

  // Default: fraction labels
  const g = gcd(1, denominator);
  const d = denominator / g;
  return `A ${ordinalWord(d)} of ${context.toLowerCase()}`;
}

function collectAncestorColors(tree: RectNode, targetId: string, trail: string[] = []): string[] | null {
  if (tree.id === targetId) return trail;
  if (tree.children) {
    for (const child of tree.children) {
      const result = collectAncestorColors(child, targetId, [...trail, tree.color]);
      if (result) return result;
    }
  }
  if (tree.subset) {
    const result = collectAncestorColors(tree.subset, targetId, [...trail, tree.color]);
    if (result) return result;
  }
  return null;
}

function applyToNode(tree: RectNode, targetId: string, fn: (node: RectNode, avoid: string[]) => RectNode, parentColors: string[] = []): RectNode {
  if (tree.id === targetId) return fn(tree, parentColors);
  let changed = false;
  let newChildren = tree.children;
  let newSubset = tree.subset;

  if (tree.children) {
    const c0 = applyToNode(tree.children[0], targetId, fn, [...parentColors, tree.color]);
    const c1 = applyToNode(tree.children[1], targetId, fn, [...parentColors, tree.color]);
    if (c0 !== tree.children[0] || c1 !== tree.children[1]) {
      newChildren = [c0, c1];
      changed = true;
    }
  }
  if (tree.subset) {
    const s = applyToNode(tree.subset, targetId, fn, [...parentColors, tree.color]);
    if (s !== tree.subset) {
      newSubset = s;
      changed = true;
    }
  }
  return changed ? { ...tree, children: newChildren, subset: newSubset } : tree;
}

function splitNode(tree: RectNode, targetId: string): RectNode {
  return applyToNode(tree, targetId, (node, ancestorColors) => {
    const avoid = [...new Set([...ancestorColors, node.color])];
    const newColor = pickColor(avoid);

    // Wrap the entire current node content into the first child
    const firstChild: RectNode = {
      id: makeId(),
      color: node.color,
      children: node.children,
      subset: node.subset,
      customLabel: node.customLabel,
    };

    return {
      id: node.id,
      color: node.color,
      children: [firstChild, { id: makeId(), color: newColor }],
      customLabel: node.customLabel,
    };
  });
}

function updateLabel(tree: RectNode, targetId: string, label: string): RectNode {
  return applyToNode(tree, targetId, (node) => ({
    ...node,
    customLabel: label || undefined,
  }));
}

function subsetNode(tree: RectNode, targetId: string): RectNode {
  return applyToNode(tree, targetId, (node, ancestorColors) => {
    if (node.subset) return node;
    const avoid = [...new Set([...ancestorColors, node.color])];
    const newColor = pickColor(avoid);
    return {
      ...node,
      subset: { id: makeId(), color: newColor },
    };
  });
}

function rightmostLeafColor(node: RectNode): string {
  if (node.children) return rightmostLeafColor(node.children[1]);
  return node.color;
}

function leftmostLeafColor(node: RectNode): string {
  if (node.children) return leftmostLeafColor(node.children[0]);
  return node.color;
}

function recolorRoot(node: RectNode, avoid: string[]): RectNode {
  if (node.children) {
    return { ...node, children: [recolorRoot(node.children[0], avoid), node.children[1]] };
  }
  if (avoid.includes(node.color)) return { ...node, color: pickColor(avoid) };
  return node;
}

function fixColors(node: RectNode, avoid: string[] = []): RectNode {
  if (node.children) {
    const leftEdge = rightmostLeafColor(node.children[0]);
    const rightEdge = leftmostLeafColor(node.children[1]);
    let fixedRight = node.children[1];
    if (rightEdge === leftEdge) {
      fixedRight = recolorRoot(fixedRight, [leftEdge, ...avoid]);
    }
    return {
      ...node,
      children: [fixColors(node.children[0], avoid), fixColors(fixedRight, [leftEdge, ...avoid])],
    };
  }
  return node;
}

const MAX_DEPTH = 6;

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${breakpoint}px)`);
    setIsMobile(mql.matches);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, [breakpoint]);
  return isMobile;
}

function subtreeDepth(node: RectNode): number {
  let max = 0;
  if (node.children) {
    max = Math.max(max, 1 + subtreeDepth(node.children[0]), 1 + subtreeDepth(node.children[1]));
  }
  if (node.subset) {
    max = Math.max(max, 1 + subtreeDepth(node.subset));
  }
  return max;
}

function treeToRows(
  node: RectNode,
  denominator: number,
  depth: number,
  context: string,
  type: "root" | "split" | "subset",
  parentId: string | null,
  siblingCustomLabel?: string,
): DataRow[] {
  const label = buildLabel(denominator, context, node.customLabel, siblingCustomLabel);
  const isLeaf = !node.children;
  const canSplit = depth + subtreeDepth(node) + 1 <= MAX_DEPTH;
  const canSubset = !node.subset && isLeaf && depth + 1 <= MAX_DEPTH;
  const rows: DataRow[] = [
    {
      id: node.id,
      label,
      customLabel: node.customLabel ?? "",
      color: node.color,
      depth,
      type,
      canSplit,
      canSubset,
      hasChildren: !!node.children,
      parentId,
    },
  ];
  if (node.children) {
    rows.push(
      ...treeToRows(node.children[0], denominator * 2, depth + 1, context, "split", node.id, node.children[1].customLabel),
      ...treeToRows(node.children[1], denominator * 2, depth + 1, context, "split", node.id, node.children[0].customLabel),
    );
  }
  if (node.subset) {
    rows.push(
      ...treeToRows(node.subset, 1, depth + 1, `A subset of ${label.toLowerCase()}`, "subset", node.id),
    );
  }
  return rows;
}

function RectView({
  node,
  onSplit,
  onSubset,
  denominator,
  depth,
  context,
  activeMenuId,
  setActiveMenuId,
  onRenameRoot,
  rootName,
  onUpdateLabel,
  onDepthWarning,
  siblingCustomLabel,
}: {
  node: RectNode;
  onSplit: (id: string) => void;
  onSubset: (id: string) => void;
  onUpdateLabel: (id: string, label: string) => void;
  isVertical: boolean;
  denominator: number;
  depth: number;
  context: string;
  activeMenuId: string | null;
  setActiveMenuId: (id: string | null) => void;
  onRenameRoot: (name: string) => void;
  rootName: string;
  onDepthWarning: () => void;
  siblingCustomLabel?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<"h" | "v">("v");
  const [fontSize, setFontSize] = useState(16);
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    const obs = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      setMeasured(width >= height ? "h" : "v");
      const shorter = Math.min(width, height);
      setFontSize(Math.max(6, Math.min(48, shorter * 0.08)));
    });
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);

  const isLeaf = !node.children;
  const canSplit = depth + subtreeDepth(node) + 1 <= MAX_DEPTH;
  const canSubset = !node.subset && isLeaf && depth + 1 <= MAX_DEPTH;
  const label = buildLabel(denominator, context, node.customLabel, siblingCustomLabel);

  if (node.children) {
    const splitDir = measured;
    return (
      <div
        ref={ref}
        className="rounded-2xl w-full h-full overflow-hidden"
        style={{ backgroundColor: node.color }}
      >
      {node.customLabel && (
        <p className={`absolute font-bold z-10 pointer-events-none ${depth === 0 ? "top-2 left-3 text-left" : "bottom-1 right-3 text-right"}`} style={{ fontSize: fontSize * 0.5, color: lighten(node.color, 0.5) }}>
          {node.customLabel}
        </p>
      )}
      <div className={`flex ${splitDir === "h" ? "flex-row" : "flex-col"} w-full h-full gap-2 p-1`}>
        <div className={`${splitDir === "h" ? "w-1/2" : "h-1/2"} min-w-0 min-h-0`}>
          <RectView node={node.children[0]} onSplit={onSplit} onSubset={onSubset} isVertical={splitDir === "v"} denominator={denominator * 2} depth={depth + 1} context={context} activeMenuId={activeMenuId} setActiveMenuId={setActiveMenuId} onRenameRoot={onRenameRoot} rootName={rootName} onUpdateLabel={onUpdateLabel} onDepthWarning={onDepthWarning} siblingCustomLabel={node.children[1].customLabel} />
        </div>
        <div className={`${splitDir === "h" ? "w-1/2" : "h-1/2"} min-w-0 min-h-0`}>
          <RectView node={node.children[1]} onSplit={onSplit} onSubset={onSubset} isVertical={splitDir === "v"} denominator={denominator * 2} depth={depth + 1} context={context} activeMenuId={activeMenuId} setActiveMenuId={setActiveMenuId} onRenameRoot={onRenameRoot} rootName={rootName} onUpdateLabel={onUpdateLabel} onDepthWarning={onDepthWarning} siblingCustomLabel={node.children[0].customLabel} />
        </div>
      </div>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className="rounded-2xl relative cursor-pointer w-full h-full overflow-hidden"
      style={{ backgroundColor: node.color }}
      onClick={(e) => {
        e.stopPropagation();
        if (!canSplit && !canSubset) {
          onDepthWarning();
          return;
        }
        setActiveMenuId(activeMenuId === node.id ? null : node.id);
      }}
    >
      <div
        className="absolute bottom-3 right-4 text-right"
        style={{ fontSize }}
      >
        {editing ? (
          <input
            ref={inputRef}
            className="bg-transparent text-white font-black uppercase drop-shadow-md leading-tight outline-none border-b border-white/50 text-right"
            style={{ fontSize, width: `${Math.max(3, rootName.length + 1)}ch` }}
            defaultValue={rootName}
            autoFocus
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const val = inputRef.current?.value.trim();
                if (val) onRenameRoot(val);
                setEditing(false);
              }
              if (e.key === "Escape") setEditing(false);
            }}
            onBlur={() => {
              const val = inputRef.current?.value.trim();
              if (val) onRenameRoot(val);
              setEditing(false);
            }}
          />
        ) : (
          <p
            className="text-white font-black uppercase drop-shadow-md leading-tight cursor-text"
            onClick={(e) => {
              if (label === rootName) {
                e.stopPropagation();
                setEditing(true);
              }
            }}
          >
            <span className={label === rootName ? "decoration-white/40 underline underline-offset-4 decoration-2" : ""}>
              {label.charAt(0)}
            </span>
            {label.slice(1)}
          </p>
        )}
      </div>

      {/* Custom label input */}
      {node.subset ? (
        <div className={`absolute pointer-events-none ${depth === 0 ? "top-3 left-4" : "bottom-3 right-4"}`} style={depth === 0 ? {} : { paddingBottom: fontSize + 4 }}>
          <input
            type="text"
            value={node.customLabel ?? ""}
            placeholder=""
            className={`bg-transparent font-bold outline-none pointer-events-auto border-b ${depth === 0 ? "text-left" : "text-right"}`}
            style={{ fontSize: fontSize * 0.7, color: lighten(node.color, 0.5), borderColor: lighten(node.color, 0.3) }}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onUpdateLabel(node.id, e.target.value)}
          />
        </div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <input
            type="text"
            value={node.customLabel ?? ""}
            placeholder=""
            className="bg-transparent font-bold text-center outline-none pointer-events-auto border-b"
            style={{ fontSize: fontSize * 1.2, maxWidth: "40%", width: "40%", color: lighten(node.color, 0.5), borderColor: lighten(node.color, 0.3) }}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onUpdateLabel(node.id, e.target.value)}
          />
        </div>
      )}

      {node.subset && (
        <div className="absolute inset-0 flex items-start justify-end pt-[4%] pr-[4%]">
          <div className="w-[70.7%] h-[70.7%]">
            <RectView
              node={node.subset}
              onSplit={onSplit}
              onSubset={onSubset}
              isVertical={true}
              denominator={1}
              depth={depth + 1}
              context={`A subset of ${label.toLowerCase()}`}
              activeMenuId={activeMenuId}
              setActiveMenuId={setActiveMenuId}
              onRenameRoot={onRenameRoot}
              rootName={rootName}
              onUpdateLabel={onUpdateLabel}
              onDepthWarning={onDepthWarning}
            />
          </div>
        </div>
      )}

      {activeMenuId === node.id && (canSplit || canSubset) && (
        <div className="absolute left-0 right-0 bottom-0 flex items-end justify-center z-10 pb-[30%]" style={{ gap: Math.max(4, fontSize * 0.4) }}>
          {canSplit && (
            <button
              className="bg-white text-zinc-800 font-bold rounded-lg shadow-lg hover:bg-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
              style={{ fontSize: Math.max(10, fontSize * 0.8), padding: `${Math.max(4, fontSize * 0.3)}px ${Math.max(8, fontSize * 0.6)}px` }}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuId(null);
                onSplit(node.id);
              }}
            >
              Split
            </button>
          )}
          {canSubset && (
            <button
              className="bg-white text-zinc-800 font-bold rounded-lg shadow-lg hover:bg-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
              style={{ fontSize: Math.max(10, fontSize * 0.8), padding: `${Math.max(4, fontSize * 0.3)}px ${Math.max(8, fontSize * 0.6)}px` }}
              onClick={(e) => {
                e.stopPropagation();
                setActiveMenuId(null);
                onSubset(node.id);
              }}
            >
              Subset
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function DataPanel({
  rows,
  rootName,
  onRootNameChange,
  onUpdateLabel,
  onSplit,
  onSubset,
  onUnsplit,
  onRemoveSubset,
  onClose,
  isMobile,
}: {
  rows: DataRow[];
  rootName: string;
  onRootNameChange: (name: string) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onSplit: (id: string) => void;
  onSubset: (id: string) => void;
  onUnsplit: (parentId: string) => void;
  onRemoveSubset: (parentId: string) => void;
  onClose: () => void;
  isMobile: boolean;
}) {
  const [width, setWidth] = useState(320);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startW = useRef(320);

  const onMouseMove = useCallback((e: MouseEvent) => {
    if (!dragging.current) return;
    const delta = startX.current - e.clientX;
    setWidth(Math.max(240, Math.min(600, startW.current + delta)));
  }, []);

  const onMouseUp = useCallback(() => {
    dragging.current = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
  }, [onMouseMove]);

  const onDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    startX.current = e.clientX;
    startW.current = width;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [width, onMouseMove, onMouseUp]);

  const onTouchMoveHandler = useCallback((e: TouchEvent) => {
    if (!dragging.current) return;
    const delta = startX.current - e.touches[0].clientX;
    setWidth(Math.max(240, Math.min(600, startW.current + delta)));
  }, []);

  const onTouchEndHandler = useCallback(() => {
    dragging.current = false;
    window.removeEventListener("touchmove", onTouchMoveHandler);
    window.removeEventListener("touchend", onTouchEndHandler);
  }, [onTouchMoveHandler]);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    dragging.current = true;
    startX.current = e.touches[0].clientX;
    startW.current = width;
    window.addEventListener("touchmove", onTouchMoveHandler);
    window.addEventListener("touchend", onTouchEndHandler);
  }, [width, onTouchMoveHandler, onTouchEndHandler]);

  const btnClass = isMobile
    ? "px-2.5 py-1.5 rounded text-xs font-medium bg-zinc-700 text-zinc-300 hover:bg-zinc-600 hover:text-white transition-colors cursor-pointer"
    : "px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-700 text-zinc-300 hover:bg-zinc-600 hover:text-white transition-colors cursor-pointer";

  const removeBtnClass = isMobile
    ? "px-2.5 py-1.5 rounded text-xs font-medium bg-red-900/50 text-red-300 hover:bg-red-800/60 hover:text-red-200 transition-colors cursor-pointer"
    : "px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-900/50 text-red-300 hover:bg-red-800/60 hover:text-red-200 transition-colors cursor-pointer";

  return (
    <div
      className={
        isMobile
          ? "fixed inset-0 z-20 bg-zinc-900 text-zinc-100 flex flex-col safe-top safe-bottom"
          : "h-full bg-zinc-900 text-zinc-100 flex flex-col border-l border-zinc-700 shrink-0 relative"
      }
      style={isMobile ? undefined : { width }}
    >
      {!isMobile && (
        <div
          className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-zinc-500/40 transition-colors z-10"
          onMouseDown={onDragStart}
          onTouchStart={onTouchStart}
        />
      )}
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-700">
        <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300">Data</h2>
        <button
          onClick={onClose}
          className="text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer p-1"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width={isMobile ? 20 : 16} height={isMobile ? 20 : 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>

      <div className="px-4 py-3 border-b border-zinc-700">
        <label className="text-xs text-zinc-500 uppercase tracking-wider mb-1 block">Unit</label>
        <input
          type="text"
          value={rootName}
          onChange={(e) => onRootNameChange(e.target.value)}
          placeholder="The whole"
          className={`w-full bg-zinc-800 text-zinc-100 rounded-md px-3 outline-none border border-zinc-700 focus:border-zinc-500 transition-colors ${isMobile ? "text-base py-2.5" : "text-sm py-1.5"}`}
        />
      </div>

      <div className="flex-1 overflow-y-auto">
        <table className={`w-full ${isMobile ? "text-sm" : "text-xs"}`}>
          <thead>
            <tr className="text-zinc-500 uppercase tracking-wider border-b border-zinc-700">
              <th className="text-left px-4 py-2 font-medium">Label</th>
              <th className="text-left px-2 py-2 font-medium">Value</th>
              <th className="text-right px-4 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={`border-b border-zinc-800 hover:bg-zinc-800/50 ${isMobile ? "min-h-[44px]" : ""}`}>
                <td className={`px-4 ${isMobile ? "py-2.5" : "py-1.5"}`}>
                  <div className="flex items-center gap-1.5" style={{ paddingLeft: row.depth * (isMobile ? 16 : 12) }}>
                    <span
                      className={`${isMobile ? "w-3 h-3" : "w-2.5 h-2.5"} rounded-sm shrink-0`}
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="text-zinc-300 truncate" title={row.label}>
                      {row.label}
                    </span>
                  </div>
                </td>
                <td className={`px-2 ${isMobile ? "py-2.5" : "py-1.5"}`}>
                  <input
                    type="text"
                    value={row.customLabel}
                    onChange={(e) => onUpdateLabel(row.id, e.target.value)}
                    placeholder="—"
                    className={`w-full bg-transparent text-zinc-200 outline-none border-b border-transparent focus:border-zinc-600 transition-colors ${isMobile ? "text-base py-1" : ""}`}
                  />
                </td>
                <td className={`px-4 ${isMobile ? "py-2.5" : "py-1.5"}`}>
                  <div className={`flex items-center justify-end ${isMobile ? "gap-1.5" : "gap-1"}`}>
                    {row.canSplit && (
                      <button
                        onClick={() => onSplit(row.id)}
                        className={btnClass}
                        title="Split"
                      >
                        Split
                      </button>
                    )}
                    {row.canSubset && (
                      <button
                        onClick={() => onSubset(row.id)}
                        className={btnClass}
                        title="Subset"
                      >
                        Sub
                      </button>
                    )}
                    {row.hasChildren && (
                      <button
                        onClick={() => onUnsplit(row.id)}
                        className={btnClass}
                        title="Merge children"
                      >
                        Merge
                      </button>
                    )}
                    {row.type === "subset" && row.parentId && (
                      <button
                        onClick={() => onRemoveSubset(row.parentId!)}
                        className={removeBtnClass}
                        title="Remove subset"
                      >
                        &times;
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Home() {
  const isMobile = useIsMobile();
  const [tree, setTree] = useState<RectNode>({
    id: "0",
    color: FLAT_COLORS[0],
  });
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [rootName, setRootName] = useState("The whole");
  const [showHelp, setShowHelp] = useState(false);
  const [showDataPanel, setShowDataPanel] = useState(false);
  const [depthWarning, setDepthWarning] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const warningTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showExportMenu) return;
    function handleClickOutside(e: MouseEvent | TouchEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [showExportMenu]);

  function downloadDataUrl(dataUrl: string, filename: string) {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    a.click();
  }

  function handleExportPNG() {
    if (!chartRef.current) return;
    setShowExportMenu(false);
    toPng(chartRef.current, { pixelRatio: 3 }).then((dataUrl) => {
      downloadDataUrl(dataUrl, "infograph.png");
    });
  }

  function handleExportJPEG() {
    if (!chartRef.current) return;
    setShowExportMenu(false);
    toJpeg(chartRef.current, { pixelRatio: 3, quality: 0.95, backgroundColor: "#ffffff" }).then((dataUrl) => {
      downloadDataUrl(dataUrl, "infograph.jpg");
    });
  }

  function handleExportSVG() {
    if (!chartRef.current) return;
    setShowExportMenu(false);
    toSvg(chartRef.current).then((dataUrl) => {
      downloadDataUrl(dataUrl, "infograph.svg");
    });
  }

  function handleDepthWarning() {
    setActiveMenuId(null);
    setDepthWarning(true);
    if (warningTimer.current) clearTimeout(warningTimer.current);
    warningTimer.current = setTimeout(() => setDepthWarning(false), 2500);
  }

  function handleSplit(id: string) {
    setTree((prev) => fixColors(splitNode(prev, id)));
    setActiveMenuId(null);
  }

  function handleSubset(id: string) {
    setTree((prev) => fixColors(subsetNode(prev, id)));
    setActiveMenuId(null);
  }

  function handleUpdateLabel(id: string, label: string) {
    setTree((prev) => updateLabel(prev, id, label));
  }

  function handleRemoveSubset(parentId: string) {
    setTree((prev) =>
      applyToNode(prev, parentId, (node) => {
        const { subset: _, ...rest } = node;
        return rest as RectNode;
      }),
    );
    setActiveMenuId(null);
  }

  function handleUnsplit(parentId: string) {
    setTree((prev) =>
      applyToNode(prev, parentId, (node) => {
        if (!node.children) return node;
        const first = node.children[0];
        return {
          ...node,
          children: first.children,
          subset: first.subset,
          customLabel: first.customLabel ?? node.customLabel,
        };
      }),
    );
    setActiveMenuId(null);
  }

  function handleReset() {
    nextId = 1;
    setTree({ id: "0", color: FLAT_COLORS[0] });
    setActiveMenuId(null);
  }

  const hasChanges = !!tree.children || !!tree.subset;
  const dataRows = treeToRows(tree, 1, 0, rootName || "The whole", "root", null);

  return (
    <main className="h-screen bg-white flex overflow-hidden relative">
      <div className="flex-1 flex flex-col min-w-0 relative">
        <div className="flex items-start justify-between px-3 sm:px-6 pt-3 sm:pt-4 pb-2 shrink-0">
          <div className="pointer-events-none min-w-0 flex-1 mr-2">
            <h1 className="text-black text-xs sm:text-lg uppercase leading-tight truncate" style={{ fontFamily: "Impact, 'Arial Black', sans-serif" }}>
              a subset of a segment of a slice
            </h1>
            <p className="text-zinc-500 text-[10px] sm:text-xs mt-0.5">organize your thoughts</p>
          </div>
          <div className="flex flex-row sm:flex-col items-center gap-1.5 sm:gap-2 shrink-0">
          {hasChanges && (
            <button
              onClick={handleReset}
              className="w-9 h-9 flex items-center justify-center rounded-lg bg-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-700 transition-colors cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/>
                <path d="M21 3v5h-5"/>
              </svg>
            </button>
          )}
          <button
            onClick={() => setShowDataPanel((p) => !p)}
            className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${showDataPanel ? "bg-zinc-600 text-white" : "bg-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-700"}`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 3v18h18"/>
              <rect x="7" y="13" width="3" height="7" rx="1"/>
              <rect x="14" y="7" width="3" height="13" rx="1"/>
            </svg>
          </button>
          <div className="relative" ref={exportMenuRef}>
            <button
              onClick={() => setShowExportMenu((p) => !p)}
              className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${showExportMenu ? "bg-zinc-600 text-white" : "bg-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-700"}`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
            </button>
            {showExportMenu && (
              <div className="absolute right-0 mt-1 bg-zinc-800 rounded-lg shadow-lg border border-zinc-700 overflow-hidden min-w-[120px] z-20">
                <button onClick={handleExportPNG} className="w-full text-left px-4 py-2.5 sm:py-2 text-sm text-zinc-300 hover:bg-zinc-700 hover:text-white transition-colors cursor-pointer">PNG</button>
                <button onClick={handleExportJPEG} className="w-full text-left px-4 py-2.5 sm:py-2 text-sm text-zinc-300 hover:bg-zinc-700 hover:text-white transition-colors cursor-pointer">JPEG</button>
                <button onClick={handleExportSVG} className="w-full text-left px-4 py-2.5 sm:py-2 text-sm text-zinc-300 hover:bg-zinc-700 hover:text-white transition-colors cursor-pointer">SVG</button>
              </div>
            )}
          </div>
          <button
            onClick={() => setShowHelp(true)}
            className="w-9 h-9 flex items-center justify-center rounded-lg bg-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-700 transition-colors cursor-pointer"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
              <line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
          </button>
        </div>
        </div>

        <div className="flex-1 flex items-center justify-center px-3 pb-3 sm:px-8 sm:pb-8 min-h-0">
          <div
            ref={chartRef}
            style={{
              width: "100%",
              height: "100%",
              maxWidth: isMobile ? "100%" : "calc(100% * 8.5 / 11)",
              maxHeight: "100%",
            }}
          >
            <RectView node={tree} onSplit={handleSplit} onSubset={handleSubset} onUpdateLabel={handleUpdateLabel} isVertical={true} denominator={1} depth={0} context={rootName || "The whole"} activeMenuId={activeMenuId} setActiveMenuId={setActiveMenuId} onRenameRoot={setRootName} rootName={rootName} onDepthWarning={handleDepthWarning} />
          </div>
        </div>
      </div>

      {showDataPanel && (
        <DataPanel
          rows={dataRows}
          rootName={rootName}
          onRootNameChange={setRootName}
          onUpdateLabel={handleUpdateLabel}
          onSplit={handleSplit}
          onSubset={handleSubset}
          onUnsplit={handleUnsplit}
          onRemoveSubset={handleRemoveSubset}
          onClose={() => setShowDataPanel(false)}
          isMobile={isMobile}
        />
      )}

      {showHelp && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-30 p-4" onClick={() => setShowHelp(false)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-6 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base sm:text-lg font-bold text-zinc-900">How to use this tool</h2>
              <button onClick={() => setShowHelp(false)} className="text-zinc-400 hover:text-zinc-600 cursor-pointer p-1 -mr-1">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <p className="text-sm text-zinc-500 mb-4">This is a small tool which lets you graph and organize your thoughts around subsets of wholes. How many users are you actually thinking of? How are your sets organized within each other? Sometimes it&apos;s easier to discuss these concepts with visuals.</p>
            <div className="space-y-3 text-sm text-zinc-600">
              <div className="flex gap-3">
                <span className="text-zinc-400 font-mono text-xs mt-0.5 shrink-0">1</span>
                <p><strong>Tap a rectangle</strong> to see options: Split divides it in two, Subset nests a smaller rectangle inside.</p>
              </div>
              <div className="flex gap-3">
                <span className="text-zinc-400 font-mono text-xs mt-0.5 shrink-0">2</span>
                <p><strong>Add custom labels</strong> by typing in the line at the center of any rectangle.</p>
              </div>
              <div className="flex gap-3">
                <span className="text-zinc-400 font-mono text-xs mt-0.5 shrink-0">3</span>
                <p><strong>Rename the root</strong> by tapping the underlined title text on the main rectangle.</p>
              </div>
              <div className="flex gap-3">
                <span className="text-zinc-400 font-mono text-xs mt-0.5 shrink-0">4</span>
                <p><strong>Keep going</strong> — splits and subsets are recursive up to 6 levels deep.</p>
              </div>
              <div className="flex gap-3">
                <span className="text-zinc-400 font-mono text-xs mt-0.5 shrink-0">5</span>
                <p><strong>Reset</strong> with the arrow button in the top right to start over.</p>
              </div>
              <div className="flex gap-3">
                <span className="text-zinc-400 font-mono text-xs mt-0.5 shrink-0">6</span>
                <p><strong>Open the data panel</strong> with the bar chart button to view and edit the hierarchy as a table.</p>
              </div>
            </div>
            <p className="text-xs text-zinc-400 mt-4">another project by <a href="https://gabs.ventures" target="_blank" rel="noopener noreferrer" className="underline hover:text-zinc-600 transition-colors">gabs</a></p>
          </div>
        </div>
      )}

      {depthWarning && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 bg-zinc-900 text-white text-xs sm:text-sm font-medium px-4 py-2.5 sm:px-5 sm:py-3 rounded-xl shadow-lg animate-[fadeIn_0.15s_ease-out] max-w-[90vw] text-center safe-bottom">
          Maximum depth of {MAX_DEPTH} levels reached
        </div>
      )}
    </main>
  );
}

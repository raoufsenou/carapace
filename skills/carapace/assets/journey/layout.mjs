import path from 'node:path';
import { inspectImage } from './image.mjs';

const DEFAULT_MOBILE_W = 200;
const DEFAULT_DESKTOP_W = 440;
const DEFAULT_DECISION_W = 160;
const DEFAULT_TEXT_W = 220;
const SCREEN_BORDER_H = 2;
const DECISION_H = 76;
const TEXT_H = 88;
const SPINE_GAP = 104;
const BRANCH_COL_GAP = 56;
const BRANCH_LABELED_COL_GAP = 104;
const BRANCH_ROW_GAP = 60;
const BRANCH_LABELED_ROW_GAP = 76;
const BRANCH_PAD_X = 28;
const BRANCH_PAD_TOP = 36;
const BRANCH_PAD_BOTTOM = 28;
const BRANCH_SIBLING_GAP = 36;
const BRANCH_TOP_GAP = 88;
const BRANCH_LANE_STEP = 24;
const BRANCH_TRIGGER_TOP = 16;
const BRANCH_TRIGGER_GAP = 8;
const BRANCH_TRIGGER_H = 36;
const BRANCH_ENTRY_CLEARANCE = 8;
const CANVAS_PAD_X = 56;
const CANVAS_PAD_Y = 56;

const VALID_THEMES = new Set(['light', 'dark']);
const NARROW_CHARS = new Set("ilIjtfr.,;:'|![]()/\\ ");
const WIDE_CHARS = new Set('MWGOQDmw@%&#_→←×—–');

/**
 * Identity helper for strongly typed Journey v2 specs in TypeScript / JSDoc.
 * @template T
 * @param {T} spec
 * @returns {T}
 */
export function defineJourney(spec) {
  return spec;
}

function charWidthUnits(ch, fontSize, weight = 400) {
  const code = ch.codePointAt(0) || 0;
  let factor = 56;
  if (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef) ||
    code >= 0x1f300
  ) {
    factor = 102;
  } else if (NARROW_CHARS.has(ch)) {
    factor = 42;
  } else if (WIDE_CHARS.has(ch)) {
    factor = 80;
  } else if ((code >= 65 && code <= 90) || (code >= 48 && code <= 57) || '+-=<>'.includes(ch)) {
    factor = 65;
  }
  const weightBoost = weight >= 500 ? 104 : 100;
  return Math.round(fontSize * factor * weightBoost);
}

function estimateTextWidthUnits(text, fontSize, weight = 400) {
  let width = 0;
  for (const ch of String(text || '')) {
    width += charWidthUnits(ch, fontSize, weight);
  }
  return width;
}

function ceilUnits(units) {
  return Math.floor((units + 9999) / 10000);
}

function estimateTextLines(text, maxWidth, fontSize, weight = 400) {
  const raw = String(text || '');
  if (!raw) return 1;
  const limit = Math.round(Math.max(40, maxWidth) * 10000);
  const spaceW = charWidthUnits(' ', fontSize, weight);
  let totalLines = 0;
  for (const paragraph of raw.split('\n')) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      totalLines += 1;
      continue;
    }
    let paraLines = 1;
    let curW = 0;
    for (const word of trimmed.split(/\s+/)) {
      const wordW = estimateTextWidthUnits(word, fontSize, weight);
      if (curW > 0 && curW + spaceW + wordW <= limit) {
        curW += spaceW + wordW;
      } else {
        if (curW > 0) paraLines += 1;
        if (wordW <= limit) {
          curW = wordW;
        } else {
          const extra = Math.floor((wordW + limit - 1) / limit) - 1;
          paraLines += extra;
          curW = wordW - extra * limit;
        }
      }
    }
    totalLines += paraLines;
  }
  return Math.max(1, totalLines);
}

function estimateEdgeLabelSize(label) {
  const lines = String(label || '').split('\n');
  const maxLineUnits = Math.max(0, ...lines.map(line => estimateTextWidthUnits(line, 12, 400)));
  return {
    width: ceilUnits(maxLineUnits) + 16,
    height: Math.floor((lines.length * 174 + 9) / 10) + 8,
  };
}

function edgeGapForLabel(label, baseGap) {
  if (!label) return baseGap;
  const { width } = estimateEdgeLabelSize(label);
  return Math.max(baseGap, width + 40);
}

function rowGapForLabel(label) {
  return label
    ? Math.max(estimateEdgeLabelSize(label).height * 2 + 28, BRANCH_LABELED_ROW_GAP)
    : BRANCH_ROW_GAP;
}

function horizontalLabelY(lineY, label) {
  const { height } = estimateEdgeLabelSize(label);
  return lineY - Math.ceil(height / 2) - 7;
}

function estimateScreenHeight(screen, width, node = null, { isBranch = false } = {}) {
  const v = screen?.variants?.light ?? screen?.variants?.dark;
  const aspect = v?.width && v?.height ? v.height / v.width : (screen?.platform === 'mobile' ? 2.15 : 0.64);
  const titleLines = estimateTextLines(node?.title || '', width, 13, 500);
  const versionSuffix = screen?.historical && screen?.versionLabel ? ` · ${screen.versionLabel}` : '';
  const stateText = `${node?.state || ''}${versionSuffix}`;
  const stateLines = stateText ? estimateTextLines(stateText, width, 11, 400) : 1;
  const titleH = titleLines * 19 + 4;
  const stateMin = isBranch ? 40 : 24;
  const stateH = Math.max(stateMin, stateLines * 17) + 22;
  return titleH + stateH + Math.round(width * aspect) + SCREEN_BORDER_H;
}

function defaultWidthForNode(node, screens, defaultPlatform) {
  if (node.width) return node.width;
  if (node.kind === 'decision') return DEFAULT_DECISION_W;
  if (node.kind === 'text') return DEFAULT_TEXT_W;
  const screen = screens[node.screen];
  const platform = screen?.platform ?? defaultPlatform ?? 'desktop-web';
  return platform === 'mobile' ? DEFAULT_MOBILE_W : DEFAULT_DESKTOP_W;
}

function estimateNodeHeight(node, screens, width, { isBranch = false } = {}) {
  if (node.kind === 'decision') {
    const lines = estimateTextLines(node.title || '', Math.max(40, width - 36), 13, 500);
    return Math.max(DECISION_H, lines * 19 + 24);
  }
  if (node.kind === 'text') {
    const titleLines = estimateTextLines(node.title || '', Math.max(40, width - 24), 13, 500);
    const state = node.state || '';
    const stateLines = state ? estimateTextLines(state, Math.max(40, width - 24), 12, 400) : 0;
    return Math.max(TEXT_H, 38 + titleLines * 19 + (stateLines ? 4 + stateLines * 18 : 0));
  }
  return estimateScreenHeight(screens[node.screen], width, node, { isBranch });
}

function estimateBranchTriggersHeight(actions, nodeWidth) {
  if (!actions || actions.length === 0) return 0;
  const rows = [];
  let curW = 0;
  let curH = 0;
  const textMaxW = Math.max(40, nodeWidth - 46);
  for (const action of actions) {
    const lines = String(action || '').split('\n');
    const maxLineUnits = Math.max(0, ...lines.map(line => estimateTextWidthUnits(line, 12, 500)));
    const pillW = Math.min(nodeWidth, ceilUnits(maxLineUnits) + 46);
    const pillLines = estimateTextLines(action, textMaxW, 12, 500);
    const pillH = Math.max(BRANCH_TRIGGER_H, pillLines * 17 + 12);
    if (curW > 0 && curW + BRANCH_TRIGGER_GAP + pillW > nodeWidth) {
      rows.push(curH);
      curW = pillW;
      curH = pillH;
    } else {
      curW = curW === 0 ? pillW : curW + BRANCH_TRIGGER_GAP + pillW;
      curH = Math.max(curH, pillH);
    }
  }
  if (curH > 0) rows.push(curH);
  return (
    BRANCH_TRIGGER_TOP +
    rows.reduce((sum, h) => sum + h, 0) +
    Math.max(0, rows.length - 1) * BRANCH_TRIGGER_GAP
  );
}

async function hydrateScreens(rawScreens, { baseDir, defaultProvenance }) {
  const screens = {};
  for (const [key, screen] of Object.entries(rawScreens || {})) {
    const rawVariants = screen?.variants;
    if (!rawVariants || typeof rawVariants !== 'object' || Array.isArray(rawVariants)) {
      throw new Error(`${key}: variants must be an object with light and/or dark entries`);
    }
    const themeKeys = Object.keys(rawVariants);
    if (themeKeys.length === 0) {
      throw new Error(`${key}: at least one theme variant (light or dark) is required`);
    }
    for (const theme of themeKeys) {
      if (!VALID_THEMES.has(theme)) {
        throw new Error(`${key}: unknown theme variant "${theme}" (expected light or dark)`);
      }
    }

    const variants = {};
    for (const theme of ['light', 'dark'].filter(t => Object.hasOwn(rawVariants, t))) {
      const raw = rawVariants[theme];
      if (!raw || typeof raw !== 'object') {
        throw new Error(`${key}/${theme}: invalid variant`);
      }
      if (typeof raw.src !== 'string' || raw.src.trim() === '') {
        throw new Error(`${key}/${theme}: missing variant src`);
      }
      if (raw.provenance && raw.provenance.theme !== undefined && raw.provenance.theme !== theme) {
        throw new Error(`${key}/${theme}: provenance.theme mismatch ("${raw.provenance.theme}")`);
      }
      let width = raw.width;
      let height = raw.height;
      let sha256 = raw.sha256;
      if (baseDir && (!width || !height || !sha256)) {
        const info = await inspectImage(path.resolve(baseDir, raw.src));
        width = width ?? info.width;
        height = height ?? info.height;
        sha256 = sha256 ?? info.sha256;
      }
      const provenance = {
        ...(defaultProvenance || {}),
        ...(raw.provenance || {}),
        theme,
      };
      variants[theme] = {
        src: raw.src,
        width,
        height,
        sha256,
        provenance,
      };
    }
    const { variants: _ignored, ...rest } = screen;
    screens[key] = { ...rest, variants };
  }
  return screens;
}

function routeBranchEdge(
  fromItem,
  toItem,
  {
    isFromSpine = false,
    isToSpine = false,
    fromRow = 0,
    toRow = 0,
    branchBounds = null,
    rowGutterY = null,
    toHasBranches = false,
    laneY = undefined,
    retY = undefined,
    label = '',
  } = {},
) {
  const fromNode = fromItem.node;
  const fromH = fromItem.height;
  const toNode = toItem.node;
  const toH = toItem.height;

  if (isFromSpine) {
    const ax = Math.round(fromNode.x + fromNode.width / 2);
    const ay = fromNode.y + (fromItem.totalHeight ?? fromH) + BRANCH_ENTRY_CLEARANCE;
    const bx = Math.round(toNode.x + toNode.width / 2);
    const boxY = branchBounds?.y ?? toNode.y;
    const by = toRow === 0 ? boxY : toNode.y;
    const defaultMid = Math.round((ay + boxY) / 2);
    const midY =
      laneY !== undefined && boxY > ay + 40
        ? Math.min(boxY - 20, Math.max(ay + 20, laneY))
        : defaultMid;
    if (toRow > 0 && branchBounds) {
      const sideX = ax <= branchBounds.x + branchBounds.width / 2
        ? branchBounds.x - 14
        : branchBounds.x + branchBounds.width + 14;
      const gutterY = rowGutterY ?? Math.round((boxY + by) / 2);
      const points = ax === sideX
        ? [[ax, ay], [ax, gutterY], [bx, gutterY], [bx, by]]
        : [[ax, ay], [ax, midY], [sideX, midY], [sideX, gutterY], [bx, gutterY], [bx, by]];
      const labelAt = ax !== sideX && Math.abs(ax - sideX) >= Math.abs(sideX - bx)
        ? [Math.round((ax + sideX) / 2), horizontalLabelY(midY, label)]
        : [Math.round((sideX + bx) / 2), horizontalLabelY(gutterY, label)];
      return { points, labelAt };
    }
    const points = ax === bx ? [[ax, ay], [bx, by]] : [[ax, ay], [ax, midY], [bx, midY], [bx, by]];
    const labelY = laneY !== undefined && boxY > ay + 40 ? horizontalLabelY(midY, label) : defaultMid;
    const labelAt = [Math.round((ax + bx) / 2), ax === bx ? labelY : horizontalLabelY(midY, label)];
    return { points, labelAt };
  }

  if (isToSpine && branchBounds) {
    const ax = Math.round(fromNode.x + fromNode.width / 2);
    const ay = fromNode.y;
    const bxCenter = Math.round(toNode.x + toNode.width / 2);
    const leftX = branchBounds.x - 14;
    const rightX = branchBounds.x + branchBounds.width + 14;
    const sideX =
      Math.abs(ax - leftX) + Math.abs(leftX - bxCenter) <= Math.abs(ax - rightX) + Math.abs(rightX - bxCenter)
        ? leftX
        : rightX;
    const bx = toHasBranches ? bxCenter + (sideX <= bxCenter ? -18 : 18) : bxCenter;
    const by = toNode.y + (toItem.totalHeight ?? toH) + BRANCH_ENTRY_CLEARANCE;
    const laneRetY = retY !== undefined && branchBounds.y > by + 32
      ? Math.max(by + 20, retY)
      : (branchBounds.y > by + 32 ? branchBounds.y - 20 : Math.round((ay + by) / 2));
    const escapeY = fromRow > 0
      ? (rowGutterY ?? Math.round((fromNode.y - BRANCH_ROW_GAP + fromNode.y) / 2))
      : branchBounds.y + 52;
    const points = [[ax, ay], [ax, escapeY], [sideX, escapeY], [sideX, laneRetY], [bx, laneRetY], [bx, by]];
    const labelAt = fromRow > 0 && Math.abs(ax - sideX) >= Math.abs(sideX - bx)
      ? [Math.round((ax + sideX) / 2), escapeY]
      : [Math.round((sideX + bx) / 2), laneRetY];
    return { points, labelAt };
  }

  const overlapTop = Math.max(fromNode.y, toNode.y);
  const overlapBot = Math.min(fromNode.y + fromH, toNode.y + toH);
  if (overlapTop < overlapBot && (fromNode.x + fromNode.width <= toNode.x || toNode.x + toNode.width <= fromNode.x)) {
    const midY = Math.round((overlapTop + overlapBot) / 2);
    const [x1, x2] = fromNode.x + fromNode.width <= toNode.x
      ? [fromNode.x + fromNode.width, toNode.x]
      : [fromNode.x, toNode.x + toNode.width];
    return {
      points: [[x1, midY], [x2, midY]],
      labelAt: [Math.round((x1 + x2) / 2), horizontalLabelY(midY, label)],
    };
  }

  if (toNode.y + toH <= fromNode.y) {
    const ax = Math.round(fromNode.x + fromNode.width / 2);
    const ay = fromNode.y;
    const bx = Math.round(toNode.x + toNode.width / 2);
    const by = toNode.y + (toItem.totalHeight ?? toH);
    const gutterTop = Math.max(by, toItem.rowBottom ?? by);
    const midY = Math.round((ay + gutterTop) / 2);
    const points = ax === bx ? [[ax, ay], [bx, by]] : [[ax, ay], [ax, midY], [bx, midY], [bx, by]];
    return { points, labelAt: [Math.round((ax + bx) / 2), midY] };
  }

  const ax = Math.round(fromNode.x + fromNode.width / 2);
  const ay = fromNode.y + fromH;
  const bx = Math.round(toNode.x + toNode.width / 2);
  const by = toNode.y;
  const gutterTop = Math.max(ay, fromItem.rowBottom ?? ay);
  const midY = Math.round((gutterTop + by) / 2);
  const points = ax === bx ? [[ax, ay], [bx, by]] : [[ax, ay], [ax, midY], [bx, midY], [bx, by]];
  return { points, labelAt: [Math.round((ax + bx) / 2), midY] };
}

/**
 * Automatically compute non-overlapping spine, edge, and collapsible-branch coordinates
 * (and optionally hydrate PNG/JPEG/WebP dimensions & SHA-256 checksums from `baseDir`).
 *
 * @param {Record<string, any>} spec
 * @param {{ baseDir?: string, defaultProvenance?: Record<string, any>, spineGap?: number, maxBranchCols?: number }} [options]
 */
export async function layoutJourney(spec, options = {}) {
  const spineGap = options.spineGap ?? SPINE_GAP;
  const defaultPlatform = spec.platform ?? 'desktop-web';
  const defaultProvenance =
    spec.defaultProvenance || options.defaultProvenance
      ? { ...(spec.defaultProvenance || {}), ...(options.defaultProvenance || {}) }
      : undefined;
  const screens = await hydrateScreens(spec.screens, {
    baseDir: options.baseDir,
    defaultProvenance,
  });

  const spineSpec = spec.nodes || spec.graph?.nodes || [];
  if (!spineSpec.length) throw new Error('layoutJourney requires at least one main-spine node');

  const rawMainEdges = spec.edges || spec.graph?.edges;
  const actionsBySpineId = new Map();
  for (const branch of spec.branches || []) {
    const list = actionsBySpineId.get(branch.from) || [];
    list.push(branch.action || '');
    actionsBySpineId.set(branch.from, list);
  }

  // Measure spine card heights for horizontal alignment, plus wrapped branch trigger heights below cards.
  const measuredSpine = spineSpec.map(node => {
    const width = defaultWidthForNode(node, screens, defaultPlatform);
    const cardHeight = estimateNodeHeight(node, screens, width, { isBranch: false });
    const triggersHeight = node.kind === 'screen'
      ? estimateBranchTriggersHeight(actionsBySpineId.get(node.id) || [], width)
      : 0;
    return { node, width, cardHeight, totalHeight: cardHeight + triggersHeight };
  });

  const maxSpineH = Math.max(...measuredSpine.map(m => m.cardHeight));
  const spineCenterY = CANVAS_PAD_Y + Math.round(maxSpineH / 2);

  let cursorX = CANVAS_PAD_X;
  const placedSpine = [];
  const spineById = new Map();

  for (let i = 0; i < measuredSpine.length; i++) {
    const item = measuredSpine[i];
    const x = item.node.x ?? cursorX;
    const y = item.node.y ?? Math.max(CANVAS_PAD_Y, spineCenterY - Math.round(item.cardHeight / 2));
    const placed = {
      ...item.node,
      x,
      y,
      width: item.width,
    };
    placedSpine.push(placed);
    spineById.set(placed.id, { node: placed, height: item.cardHeight, totalHeight: item.totalHeight });

    let stepGap = spineGap;
    if (i < measuredSpine.length - 1) {
      const nextNode = measuredSpine[i + 1].node;
      if (Array.isArray(rawMainEdges)) {
        for (const edge of rawMainEdges) {
          if (
            edge.label &&
            ((edge.from === item.node.id && edge.to === nextNode.id) ||
              (edge.from === nextNode.id && edge.to === item.node.id))
          ) {
            stepGap = Math.max(stepGap, edgeGapForLabel(edge.label, spineGap));
          }
        }
      } else if (item.node.nextLabel) {
        stepGap = edgeGapForLabel(item.node.nextLabel, spineGap);
      }
    }
    cursorX = x + item.width + stepGap;
  }

  // Route main-spine edges: explicit edges if provided, else sequential links along spine.
  const spineEdges = [];
  if (Array.isArray(rawMainEdges)) {
    for (const edge of rawMainEdges) {
      if (Array.isArray(edge.points) && edge.points.length >= 2) {
        spineEdges.push(edge);
        continue;
      }
      const from = spineById.get(edge.from);
      const to = spineById.get(edge.to);
      if (!from || !to) throw new Error(`Edge references unknown node: ${edge.from} -> ${edge.to}`);
      const x1 = from.node.x + from.node.width;
      const x2 = to.node.x;
      const overlapTop = Math.max(from.node.y, to.node.y);
      const overlapBot = Math.min(from.node.y + from.height, to.node.y + to.height);
      const y = overlapTop < overlapBot ? Math.round((overlapTop + overlapBot) / 2) : spineCenterY;
      const built = {
        ...edge,
        points: [[x1, y], [x2, y]],
      };
      if (edge.label && !edge.labelAt) {
        built.labelAt = [Math.round((x1 + x2) / 2), horizontalLabelY(y, edge.label)];
      }
      spineEdges.push(built);
    }
  } else {
    for (let i = 0; i < placedSpine.length - 1; i++) {
      const a = placedSpine[i];
      const b = placedSpine[i + 1];
      const x1 = a.x + a.width;
      const x2 = b.x;
      const y = spineCenterY;
      const label = a.nextLabel;
      const edge = { from: a.id, to: b.id, points: [[x1, y], [x2, y]] };
      if (label) {
        edge.label = label;
        edge.labelAt = [Math.round((x1 + x2) / 2), horizontalLabelY(y, label)];
      }
      spineEdges.push(edge);
    }
  }

  // Strip helper-only `nextLabel` if present.
  const cleanSpineNodes = placedSpine.map(({ nextLabel: _n, ...rest }) => rest);

  // Place collapsible branches below the main spine (clearing all trigger pills and separating origin lanes).
  const spineBottom = Math.max(...placedSpine.map(n => n.y + spineById.get(n.id).totalHeight));
  const originLaneById = new Map();
  let maxEntryLabelH = 0;
  let maxReturnLabelH = 0;
  for (const branch of spec.branches || []) {
    const branchNodeIds = new Set((branch.nodes || []).map(n => n.id));
    if (branch.from && !originLaneById.has(branch.from)) originLaneById.set(branch.from, originLaneById.size);
    for (const edge of branch.edges || []) {
      if (spineById.has(edge.from) && !branchNodeIds.has(edge.from)) {
        if (!originLaneById.has(edge.from)) originLaneById.set(edge.from, originLaneById.size);
        if (edge.label) maxEntryLabelH = Math.max(maxEntryLabelH, estimateEdgeLabelSize(edge.label).height);
      } else if (spineById.has(edge.to) && branchNodeIds.has(edge.from) && edge.label) {
        maxReturnLabelH = Math.max(maxReturnLabelH, estimateEdgeLabelSize(edge.label).height);
      }
    }
  }
  const laneStep = maxEntryLabelH > 0 ? Math.max(BRANCH_LANE_STEP, maxEntryLabelH + 18) : BRANCH_LANE_STEP;
  const lane0Offset = maxEntryLabelH > 0 ? Math.max(42, maxEntryLabelH + BRANCH_ENTRY_CLEARANCE + 18) : 42;
  const laneCount = originLaneById.size;
  const retOffset = maxReturnLabelH > 0 ? Math.max(20, Math.ceil(maxReturnLabelH / 2) + 12) : 20;
  const returnClearance = maxReturnLabelH > 0 ? Math.max(46, retOffset + Math.ceil(maxReturnLabelH / 2) + 16) : 46;
  const branchTopGap = Math.max(
    BRANCH_TOP_GAP + Math.max(0, laneCount - 1) * laneStep,
    lane0Offset + Math.max(0, laneCount - 1) * laneStep + returnClearance,
  );
  const branchTopY = spineBottom + branchTopGap;
  const retY = branchTopY - retOffset;
  const placedBranches = [];
  let minAllowedBoxX = CANVAS_PAD_X;
  const canvasMaxX = Math.max(...placedSpine.map(n => n.x + n.width)) + CANVAS_PAD_X;
  const canvasMaxY = spineBottom + CANVAS_PAD_Y;

  for (const branch of spec.branches || []) {
    const anchor = spineById.get(branch.from);
    if (!anchor) throw new Error(`Branch ${branch.id} references unknown spine screen: ${branch.from}`);

    const branchNodesSpec = branch.nodes || [];
    if (!branchNodesSpec.length) throw new Error(`Branch ${branch.id} requires at least one node`);
    const measured = branchNodesSpec.map(n => {
      const width = defaultWidthForNode(n, screens, defaultPlatform);
      const height = estimateNodeHeight(n, screens, width, { isBranch: true });
      return { node: n, width, height };
    });

    const rawBranchEdges = branch.edges;
    const hasBranchLabels =
      branchNodesSpec.some(n => Boolean(n.nextLabel)) ||
      (Array.isArray(rawBranchEdges) && rawBranchEdges.some(e => Boolean(e.label)));
    const baseColGap = hasBranchLabels ? BRANCH_LABELED_COL_GAP : BRANCH_COL_GAP;

    const cols = Math.min(measured.length, branch.cols ?? options.maxBranchCols ?? 3);
    const colWidths = Array.from({ length: cols }, () => 0);
    const rows = Math.ceil(measured.length / cols);
    const rowHeights = Array.from({ length: rows }, () => 0);
    const gridPosById = new Map();

    measured.forEach((m, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      colWidths[c] = Math.max(colWidths[c], m.width);
      rowHeights[r] = Math.max(rowHeights[r], m.height);
      gridPosById.set(m.node.id, { c, r });
    });

    const colGaps = Array.from({ length: Math.max(0, cols - 1) }, () => baseColGap);
    const rowGaps = Array.from({ length: Math.max(0, rows - 1) }, () => BRANCH_ROW_GAP);
    let wrapLabelMinW = 0;

    if (Array.isArray(rawBranchEdges) && rawBranchEdges.length > 0) {
      for (const edge of rawBranchEdges) {
        const p1 = gridPosById.get(edge.from);
        const p2 = gridPosById.get(edge.to);
        if (!p2) {
          if (p1 && p1.r > 0 && rowGaps[p1.r - 1] !== undefined) {
            rowGaps[p1.r - 1] = Math.max(rowGaps[p1.r - 1], rowGapForLabel(edge.label));
            if (edge.label) wrapLabelMinW = Math.max(wrapLabelMinW, estimateEdgeLabelSize(edge.label).width + 24);
          }
          continue;
        }
        if (!p1) {
          if (p2.r > 0 && rowGaps[p2.r - 1] !== undefined) {
            rowGaps[p2.r - 1] = Math.max(rowGaps[p2.r - 1], rowGapForLabel(edge.label));
            if (edge.label) wrapLabelMinW = Math.max(wrapLabelMinW, estimateEdgeLabelSize(edge.label).width + 24);
          }
          continue;
        }
        if (p1.r === p2.r && Math.abs(p1.c - p2.c) === 1 && edge.label) {
          const c = Math.min(p1.c, p2.c);
          colGaps[c] = Math.max(colGaps[c], edgeGapForLabel(edge.label, baseColGap));
        } else if (p1.r !== p2.r) {
          const minR = Math.min(p1.r, p2.r);
          const maxR = Math.max(p1.r, p2.r);
          if (maxR - minR === 1) {
            rowGaps[minR] = Math.max(rowGaps[minR], rowGapForLabel(edge.label));
          }
          if (edge.label) wrapLabelMinW = Math.max(wrapLabelMinW, estimateEdgeLabelSize(edge.label).width + 24);
        }
      }
    } else {
      for (let idx = 0; idx < measured.length - 1; idx++) {
        const r1 = Math.floor(idx / cols);
        const r2 = Math.floor((idx + 1) / cols);
        const c1 = idx % cols;
        const label = measured[idx].node.nextLabel;
        if (r1 === r2 && c1 < cols - 1) {
          if (label) colGaps[c1] = Math.max(colGaps[c1], edgeGapForLabel(label, baseColGap));
        } else if (r2 === r1 + 1) {
          rowGaps[r1] = Math.max(rowGaps[r1], rowGapForLabel(label));
          if (label) wrapLabelMinW = Math.max(wrapLabelMinW, estimateEdgeLabelSize(label).width + 24);
        }
      }
    }

    const innerW = colWidths.reduce((sum, w) => sum + w, 0) + colGaps.reduce((sum, g) => sum + g, 0);
    const innerH = rowHeights.reduce((sum, h) => sum + h, 0) + rowGaps.reduce((sum, g) => sum + g, 0);
    const boxW = Math.max(innerW + BRANCH_PAD_X * 2, wrapLabelMinW);
    const boxH = innerH + BRANCH_PAD_TOP + BRANCH_PAD_BOTTOM;
    const sidePad = Math.max(BRANCH_PAD_X, Math.ceil((wrapLabelMinW - innerW) / 2));

    const desiredBoxX = Math.max(CANVAS_PAD_X, anchor.node.x - BRANCH_PAD_X);
    const boxX = Math.max(desiredBoxX, minAllowedBoxX);
    const boxY = branchTopY;
    minAllowedBoxX = boxX + boxW + BRANCH_SIBLING_GAP;

    const colX = [boxX + sidePad];
    for (let c = 0; c < cols - 1; c++) colX.push(colX[c] + colWidths[c] + colGaps[c]);
    const rowY = [boxY + BRANCH_PAD_TOP];
    for (let r = 0; r < rows - 1; r++) rowY.push(rowY[r] + rowHeights[r] + rowGaps[r]);

    const nodes = [];
    const branchNodeById = new Map();
    measured.forEach((m, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const nx = colX[c];
      const ny = rowY[r];
      const placed = { ...m.node, x: m.node.x ?? nx, y: m.node.y ?? ny, width: m.width };
      nodes.push(placed);
      branchNodeById.set(placed.id, {
        node: placed,
        height: m.height,
        rowBottom: rowY[r] + rowHeights[r],
      });
    });

    const bounds = branch.bounds ?? { x: boxX, y: boxY, width: boxW, height: boxH };
    const laneForOrigin = id => spineBottom + lane0Offset + (originLaneById.get(id) ?? 0) * laneStep;
    const edges = [];
    if (Array.isArray(rawBranchEdges) && rawBranchEdges.length > 0) {
      for (const edge of rawBranchEdges) {
        if (Array.isArray(edge.points) && edge.points.length >= 2) {
          edges.push(edge);
          continue;
        }
        const fromSpine = spineById.get(edge.from);
        const from = branchNodeById.get(edge.from) || fromSpine;
        const to = branchNodeById.get(edge.to) || spineById.get(edge.to);
        if (!from || !to) throw new Error(`Branch ${branch.id} edge references unknown node: ${edge.from} -> ${edge.to}`);
        const isFromSpine = Boolean(fromSpine && !branchNodeById.has(edge.from));
        const toSpine = spineById.get(edge.to);
        const isToSpine = Boolean(toSpine && !branchNodeById.has(edge.to));
        const fromGrid = gridPosById.get(edge.from);
        const toGrid = gridPosById.get(edge.to);
        const fromRow = fromGrid?.r ?? 0;
        const toRow = toGrid?.r ?? 0;
        const gutterRow = isToSpine ? fromRow : toRow;
        const rowGutterY = gutterRow > 0
          ? rowY[gutterRow] - Math.round((rowGaps[gutterRow - 1] ?? BRANCH_ROW_GAP) / 2)
          : null;
        const routed = routeBranchEdge(from, to, {
          isFromSpine,
          isToSpine,
          fromRow,
          toRow,
          branchBounds: bounds,
          rowGutterY,
          toHasBranches: isToSpine && (actionsBySpineId.get(edge.to) || []).length > 0,
          laneY: isFromSpine ? laneForOrigin(edge.from) : undefined,
          retY: isToSpine ? retY : undefined,
          label: edge.label || '',
        });
        const built = { ...edge, points: routed.points };
        if (edge.label && !edge.labelAt) built.labelAt = routed.labelAt;
        edges.push(built);
      }
    } else if (nodes.length > 0) {
      const entry = routeBranchEdge(anchor, branchNodeById.get(nodes[0].id), {
        isFromSpine: true,
        toRow: 0,
        branchBounds: bounds,
        laneY: laneForOrigin(branch.from),
      });
      edges.push({ from: branch.from, to: nodes[0].id, points: entry.points });
      for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i];
        const b = nodes[i + 1];
        const routed = routeBranchEdge(branchNodeById.get(a.id), branchNodeById.get(b.id), {
          label: a.nextLabel || '',
        });
        const edge = { from: a.id, to: b.id, points: routed.points };
        if (a.nextLabel) {
          edge.label = a.nextLabel;
          edge.labelAt = routed.labelAt;
        }
        edges.push(edge);
      }
    }

    const cleanBranchNodes = nodes.map(({ nextLabel: _n, ...rest }) => rest);
    const { cols: _c, ...restBranch } = branch;
    placedBranches.push({
      ...restBranch,
      bounds,
      nodes: cleanBranchNodes,
      edges,
    });
  }

  const out = {
    schemaVersion: 2,
    id: spec.id,
    title: spec.title,
    ...(spec.subtitle !== undefined ? { subtitle: spec.subtitle } : {}),
    ...(spec.platform !== undefined ? { platform: spec.platform } : {}),
    ...(spec.install !== undefined ? { install: spec.install } : {}),
    ...(spec.repo !== undefined ? { repo: spec.repo } : {}),
    screens,
    graph: {
      width: spec.graph?.width ?? canvasMaxX,
      height: spec.graph?.height ?? canvasMaxY,
      nodes: cleanSpineNodes,
      edges: spineEdges,
    },
    ...(placedBranches.length ? { branches: placedBranches } : {}),
    ...(spec.nodeAliases ? { nodeAliases: spec.nodeAliases } : {}),
  };

  return out;
}

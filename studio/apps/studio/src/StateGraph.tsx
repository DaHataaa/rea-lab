import { useEffect, useRef, useState } from "react";
import cytoscape from "cytoscape";
import type { StateSpaceResult } from "@rea/protocol";
import { useI18n } from "./i18n";
import { ZoomPanel } from "./ZoomPanel";

const MIN_ZOOM = 0.08;
const MAX_ZOOM = 4;

interface StateGraphProps {
  space: StateSpaceResult;
  selected: number | null;
  onSelect: (id: number) => void;
  highlightNodes: number[];
  highlightEdges: number[];
}

const stateStyle: cytoscape.StylesheetJson = [
  {
    selector: 'node[kind = "initial"]',
    style: {
      "background-color": "#34d399",
      "border-color": "#065f46",
    },
  },
  {
    selector: 'node[kind = "normal"]',
    style: {
      "background-color": "#4cc9f0",
      "border-color": "#164e63",
    },
  },
  {
    selector: 'node[kind = "deadlock"]',
    style: {
      "background-color": "#fb7185",
      "border-color": "#881337",
    },
  },
  {
    selector: "node",
    style: {
      label: "data(label)",
      color: "#dcecff",
      "font-size": 10,
      "font-weight": 600,
      "min-zoomed-font-size": 7,
      "text-valign": "bottom",
      "text-margin-y": 5,
      width: 28,
      height: 28,
      "border-width": 2,
      "border-color": "#1e3a5f",
      "text-background-color": "#0a1017",
      "text-background-opacity": 0.7,
      "text-background-padding": "1px",
    },
  },
  {
    selector: "node.hover",
    style: {
      "border-width": 3,
      "border-color": "#9be7ff",
      "overlay-color": "#4cc9f0",
      "overlay-opacity": 0.15,
      "overlay-padding": 7,
      "z-index": 15,
    },
  },
  {
    selector: "node.pressed",
    style: {
      "border-width": 4,
      "border-color": "#ffffff",
      "overlay-color": "#7dd3fc",
      "overlay-opacity": 0.27,
      "overlay-padding": 7,
      "z-index": 16,
    },
  },
  {
    selector: "node:selected",
    style: {
      "border-width": 4,
      "border-color": "#ffffff",
      width: 34,
      height: 34,
      "z-index": 20,
    },
  },
  {
    selector: "edge",
    style: {
      width: 1.8,
      "line-color": "#3d5268",
      "target-arrow-color": "#3d5268",
      "target-arrow-shape": "triangle",
      "curve-style": "bezier",
      label: "data(label)",
      "font-size": 8,
      "min-zoomed-font-size": 5.5,
      color: "#8fa8c1",
      "text-background-color": "#0a1017",
      "text-background-opacity": 0.75,
      "text-background-padding": "1px",
      "text-rotation": "autorotate",
    },
  },
  {
    selector: "node.highlight",
    style: {
      "border-width": 4,
      "border-color": "#fbbf24",
      "z-index": 12,
    },
  },
  {
    selector: "node.highlight:selected",
    style: {
      "border-color": "#ffffff",
    },
  },
  {
    selector: "edge.highlight",
    style: {
      width: 3.2,
      "line-color": "#fbbf24",
      "target-arrow-color": "#fbbf24",
      "z-index": 11,
      opacity: 1,
    },
  },
];

export function StateGraph({
  space,
  selected,
  onSelect,
  highlightNodes,
  highlightEdges,
}: StateGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const onSelectRef = useRef(onSelect);
  const [zoom, setZoom] = useState(1);
  const { t } = useI18n();
  onSelectRef.current = onSelect;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const compact = space.states.length <= 450;
    const showEdges = space.edges.length <= 900;
    const elements: cytoscape.ElementDefinition[] = [];
    for (const node of space.states) {
      const kind =
        node.id === space.initial ? "initial" : node.deadlock ? "deadlock" : "normal";
      elements.push({
        data: {
          id: `n${node.id}`,
          label: compact ? node.state.join(",") : `${node.id}`,
          kind,
        },
      });
    }
    for (let i = 0; i < space.edges.length; i++) {
      const edge = space.edges[i];
      elements.push({
        data: {
          id: `e${i}`,
          source: `n${edge.source}`,
          target: `n${edge.target}`,
          label: showEdges ? edge.reactionName : "",
        },
      });
    }
    const hasSelfLoop = space.edges.some((e) => e.source === e.target);
    const cy = cytoscape({
      container,
      elements,
      style: stateStyle,
      layout: {
        name: hasSelfLoop || space.states.length <= 3 ? "circle" : "cose",
        animate: false,
        padding: 36,
        idealEdgeLength: () => 82,
        nodeRepulsion: () => 4200,
        gravity: 70,
      },
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      wheelSensitivity: 4.5,
    });
    cyRef.current = cy;

    // Keep the Cytoscape canvas in sync with resizable panels and maximise,
    // re-fitting (with a zoom cap for tiny graphs) so nothing gets clipped.
    const fitCapped = () => {
      cy.fit(undefined, 36);
      if (cy.zoom() > 1.5) {
        cy.zoom(1.5);
        cy.center();
      } else if (space.states.length <= 8 && cy.zoom() < 1) {
        // Tiny graphs are still readable at 100%: don't let auto-fit shrink them.
        cy.zoom(1);
        cy.center();
      }
    };

    cy.on("zoom", () => setZoom(cy.zoom()));
    cy.on("mouseover", "node", (evt) => {
      evt.target.addClass("hover");
      container.style.cursor = "pointer";
    });
    cy.on("mouseout", "node", (evt) => {
      evt.target.removeClass("hover").removeClass("pressed");
      container.style.cursor = "";
    });
    cy.on("mousedown", "node", (evt) => {
      evt.target.addClass("pressed");
    });
    cy.on("mouseup", "node", (evt) => {
      evt.target.removeClass("pressed");
    });
    cy.on("tap", "node", (evt) => {
      const id = evt.target.id();
      onSelectRef.current(Number(id.slice(1)));
    });
    // Double-click background = fit; double-click a state = centre & zoom to it.
    cy.on("dbltap", (evt) => {
      if (evt.target === cy) {
        fitCapped();
        return;
      }
      const target = evt.target;
      const level = Math.min(MAX_ZOOM, Math.max(cy.zoom(), 1.35));
      cy.zoom(level);
      cy.center(target);
    });

    fitCapped();
    setZoom(cy.zoom());
    const observer = new ResizeObserver(() => {
      cy.resize();
      fitCapped();
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      container.style.cursor = "";
      cy.destroy();
      cyRef.current = null;
    };
  }, [space]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements("node").unselect();
    if (selected !== null) {
      const node = cy.getElementById(`n${selected}`);
      if (node.length) node.select();
    }
  }, [selected, space]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass("highlight");
    for (const id of highlightNodes) {
      const node = cy.getElementById(`n${id}`);
      if (node.length) node.addClass("highlight");
    }
    for (const ei of highlightEdges) {
      const edge = cy.getElementById(`e${ei}`);
      if (edge.length) edge.addClass("highlight");
    }
  }, [highlightNodes, highlightEdges, space]);

  const zoomTo = (level: number) => {
    const cy = cyRef.current;
    const container = containerRef.current;
    if (!cy || !container) return;
    const rect = container.getBoundingClientRect();
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, level));
    cy.zoom({
      level: clamped,
      renderedPosition: { x: rect.width / 2, y: rect.height / 2 },
    });
  };

  const zoomBy = (factor: number) => {
    const cy = cyRef.current;
    if (!cy) return;
    zoomTo(cy.zoom() * factor);
  };

  const resetZoom = () => zoomTo(1);

  const fitGraph = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.fit(undefined, 36);
    if (cy.zoom() > 1.5) {
      cy.zoom(1.5);
      cy.center();
    } else if (space.states.length <= 8 && cy.zoom() < 1) {
      cy.zoom(1);
      cy.center();
    }
  };

  const focusSelected = () => {
    const cy = cyRef.current;
    if (!cy || selected === null) return;
    const node = cy.getElementById(`n${selected}`);
    if (!node.length) return;
    if (cy.zoom() < 1.35) cy.zoom(1.35);
    cy.center(node);
  };

  return (
    <div className="state-graph-wrap">
      <div ref={containerRef} className="state-graph-canvas interactive" />
      {space.states.length > 0 && (
        <ZoomPanel
          zoomPercent={zoom * 100}
          onZoomIn={() => zoomBy(1.3)}
          onZoomOut={() => zoomBy(1 / 1.3)}
          onReset={resetZoom}
          onFit={fitGraph}
          onFocus={focusSelected}
          focusDisabled={selected === null}
          ariaLabel={t("Масштаб графа состояний")}
          hint={t(
            "Колесо мыши — масштаб, перетаскивание — панорама, двойной клик по фону — вписать",
          )}
        />
      )}
    </div>
  );
}

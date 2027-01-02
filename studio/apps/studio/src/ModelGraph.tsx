import { useEffect, useRef, useState } from "react";
import cytoscape from "cytoscape";
import type { ParseResult } from "@rea/protocol";
import { useI18n } from "./i18n";
import { ZoomPanel } from "./ZoomPanel";

const MIN_ZOOM = 0.08;
const MAX_ZOOM = 4;

interface ModelGraphProps {
  analysis: ParseResult | null;
}

const graphStyle: cytoscape.StylesheetJson = [
  {
    selector: 'node[kind = "species"]',
    style: {
      "background-color": "#4cc9f0",
      label: "data(label)",
      color: "#dbeafe",
      "font-size": 12,
      "font-weight": 600,
      "min-zoomed-font-size": 7,
      "text-valign": "bottom",
      "text-margin-y": 7,
      width: 30,
      height: 30,
      "border-width": 2,
      "border-color": "#1e3a5f",
    },
  },
  {
    selector: 'node[kind = "reaction"]',
    style: {
      "background-color": "#f472b6",
      shape: "round-rectangle",
      label: "data(label)",
      color: "#fce7f3",
      "font-size": 11,
      "min-zoomed-font-size": 6.5,
      "text-valign": "center",
      "text-halign": "center",
      width: 72,
      height: 30,
      "border-width": 1,
      "border-color": "#9d174d",
    },
  },
  {
    selector: 'node[kind = "candidate"]',
    style: {
      "background-color": "#fbbf24",
      shape: "round-rectangle",
      label: "data(label)",
      color: "#1f2937",
      "font-size": 11,
      "min-zoomed-font-size": 6.5,
      "text-valign": "center",
      "text-halign": "center",
      width: 72,
      height: 30,
      "border-width": 1,
      "border-style": "dashed",
      "border-color": "#92400e",
    },
  },
  {
    selector: 'edge[kind = "reactant"]',
    style: {
      width: 2,
      "line-color": "#64748b",
      "target-arrow-color": "#64748b",
      "target-arrow-shape": "triangle",
      "curve-style": "bezier",
      opacity: 0.9,
    },
  },
  {
    selector: 'edge[kind = "product"]',
    style: {
      width: 2,
      "line-color": "#34d399",
      "target-arrow-color": "#34d399",
      "target-arrow-shape": "triangle",
      "curve-style": "bezier",
      opacity: 0.9,
    },
  },
  {
    selector: "node.hover",
    style: {
      "border-width": 3,
      "border-color": "#e6f7ff",
      "overlay-color": "#4cc9f0",
      "overlay-opacity": 0.15,
      "overlay-padding": 8,
      "z-index": 10,
    },
  },
  {
    selector: "node.pressed",
    style: {
      "border-width": 3,
      "border-color": "#ffffff",
      "overlay-color": "#7dd3fc",
      "overlay-opacity": 0.27,
      "overlay-padding": 8,
      "z-index": 11,
    },
  },
];

export function ModelGraph({ analysis }: ModelGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const [zoom, setZoom] = useState(1);
  const { t } = useI18n();

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !analysis) return;
    const species = analysis.species;
    const reactions = [...analysis.reactions, ...analysis.candidates];
    const elements: cytoscape.ElementDefinition[] = [];
    for (const s of species) {
      elements.push({ data: { id: `s:${s}`, label: s, kind: "species" } });
    }
    for (const rxn of reactions) {
      const rid = `r:${rxn.name}`;
      elements.push({
        data: {
          id: rid,
          label: rxn.name,
          kind: rxn.candidate ? "candidate" : "reaction",
        },
      });
      rxn.reactants.forEach((s, i) => {
        elements.push({
          data: {
            id: `e:${rid}:in:${s}:${i}`,
            source: `s:${s}`,
            target: rid,
            kind: "reactant",
          },
        });
      });
      rxn.products.forEach((s, i) => {
        elements.push({
          data: {
            id: `e:${rid}:out:${s}:${i}`,
            source: rid,
            target: `s:${s}`,
            kind: "product",
          },
        });
      });
    }
    const cy = cytoscape({
      container,
      elements,
      style: graphStyle,
      layout: {
        name: "cose",
        animate: false,
        padding: 32,
        idealEdgeLength: () => 90,
        nodeRepulsion: () => 5000,
        gravity: 60,
      },
      wheelSensitivity: 4.5,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
    });
    cyRef.current = cy;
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
    // Small graphs would otherwise be zoomed to 300%+ when the panel is
    // expanded; cap the automatic fit so nodes keep a comfortable size.
    const fitCapped = () => {
      cy.fit(undefined, 36);
      if (cy.zoom() > 1.35) {
        cy.zoom(1.35);
        cy.center();
      }
    };
    fitCapped();
    setZoom(cy.zoom());
    cy.on("dbltap", (evt) => {
      if (evt.target === cy) fitCapped();
    });
    // Cytoscape uses a fixed pixel canvas; without resize()+fit it stays
    // clipped or mis-centred after dragging the editor split or maximising.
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
  }, [analysis]);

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
    if (cy.zoom() > 1.35) {
      cy.zoom(1.35);
      cy.center();
    }
  };

  const empty = !analysis || analysis.species.length === 0;
  return (
    <div className="graph-wrap">
      <div
        ref={containerRef}
        className={`graph-canvas ${empty ? "" : "interactive"}`}
      />
      {empty && (
        <div className="graph-empty">
          {t("Откройте Rea-модель, чтобы построить граф species–reaction")}
        </div>
      )}
      {!empty && (
        <ZoomPanel
          zoomPercent={zoom * 100}
          onZoomIn={() => zoomBy(1.3)}
          onZoomOut={() => zoomBy(1 / 1.3)}
          onReset={resetZoom}
          onFit={fitGraph}
          ariaLabel={t("Масштаб графа модели")}
          hint={t(
            "Колесо мыши — масштаб, перетаскивание — панорама, двойной клик по фону — вписать",
          )}
        />
      )}
      {!empty && (
        <div className="graph-legend">
          <span><i className="dot species" /> species</span>
          <span><i className="dot reaction" /> reaction</span>
          <span><i className="dot candidate" /> candidate</span>
          <span><i className="line reactant" /> reactant</span>
          <span><i className="line product" /> product</span>
        </div>
      )}
    </div>
  );
}

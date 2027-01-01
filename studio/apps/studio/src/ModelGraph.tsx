import { useEffect, useRef } from "react";
import cytoscape from "cytoscape";
import { Maximize2, Minus, Plus } from "lucide-react";
import type { ParseResult } from "@rea/protocol";
import { useI18n } from "./i18n";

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
];

export function ModelGraph({ analysis }: ModelGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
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
      wheelSensitivity: 0.32,
      minZoom: 0.08,
      maxZoom: 4,
    });
    cyRef.current = cy;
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
      cy.destroy();
      cyRef.current = null;
    };
  }, [analysis]);

  const zoomBy = (factor: number) => {
    const cy = cyRef.current;
    const container = containerRef.current;
    if (!cy || !container) return;
    const rect = container.getBoundingClientRect();
    const level = Math.min(3.5, Math.max(0.12, cy.zoom() * factor));
    cy.zoom({ level, renderedPosition: { x: rect.width / 2, y: rect.height / 2 } });
  };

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
      <div ref={containerRef} className="graph-canvas" />
      {empty && (
        <div className="graph-empty">
          {t("Откройте Rea-модель, чтобы построить граф species–reaction")}
        </div>
      )}
      {!empty && (
        <div
          className="graph-controls"
          role="group"
          aria-label={t("Масштаб графа модели")}
          title={t(
            "Колесо мыши — масштаб, перетаскивание — панорама, двойной клик по фону — вписать",
          )}
        >
          <button
            type="button"
            className="graph-ctl"
            onClick={() => zoomBy(1.2)}
            title={t("Приблизить")}
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            className="graph-ctl"
            onClick={() => zoomBy(1 / 1.2)}
            title={t("Отдалить")}
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            className="graph-ctl"
            onClick={fitGraph}
            title={t("Вписать граф в панель")}
          >
            <Maximize2 size={12} />
          </button>
        </div>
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

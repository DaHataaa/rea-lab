import { useEffect, useRef } from "react";
import cytoscape from "cytoscape";
import type { ParseResult } from "@rea/protocol";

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
      wheelSensitivity: 0.2,
    });
    return () => cy.destroy();
  }, [analysis]);

  const empty = !analysis || analysis.species.length === 0;
  return (
    <div className="graph-wrap">
      <div ref={containerRef} className="graph-canvas" />
      {empty && (
        <div className="graph-empty">
          Open a Rea model to build the species–reaction hypergraph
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

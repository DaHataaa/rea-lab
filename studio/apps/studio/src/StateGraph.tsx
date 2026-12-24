import { useEffect, useRef } from "react";
import cytoscape from "cytoscape";
import type { StateSpaceResult } from "@rea/protocol";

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
      "font-size": 9,
      "font-weight": 600,
      "text-valign": "bottom",
      "text-margin-y": 5,
      width: 26,
      height: 26,
      "border-width": 2,
      "border-color": "#1e3a5f",
      "text-background-color": "#0a1017",
      "text-background-opacity": 0.7,
      "text-background-padding": "1px",
    },
  },
  {
    selector: "node:selected",
    style: {
      "border-width": 4,
      "border-color": "#ffffff",
      width: 32,
      height: 32,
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
      "font-size": 7.5,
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
      "background-color": "#fbbf24",
      color: "#0b1118",
      "z-index": 12,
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
      wheelSensitivity: 0.2,
    });
    cy.on("tap", "node", (evt) => {
      const id = evt.target.id();
      onSelectRef.current(Number(id.slice(1)));
    });
    cyRef.current = cy;
    return () => {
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

  return <div ref={containerRef} className="state-graph-canvas" />;
}

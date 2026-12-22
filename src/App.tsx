import { useCallback, useMemo, useRef, useState } from "react";
import {
  Background, Controls, Handle, MiniMap, MarkerType, Position, ReactFlow,
  addEdge, useEdgesState, useNodesState,
  type Connection, type Edge, type Node, type NodeProps, type NodeTypes, type ReactFlowInstance,
} from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import { Download, Github, LayoutGrid, Plus, Sparkles, Trash2, Upload, Workflow, WandSparkles, RefreshCw } from "lucide-react";

type NodeData = { label: string; details?: string; category?: string };
type ConnectNode = Node<NodeData>;
type DiagramFile = {
  schemaVersion: "1.0";
  id: string;
  title: string;
  diagramType: "flowchart" | "knowledge-graph";
  graph: { nodes: ConnectNode[]; edges: Edge[] };
  layout: { mode: "automatic" | "manual" | "hybrid"; direction: "DOWN" | "RIGHT" };
  viewport?: { x: number; y: number; zoom: number };
};
type GeneratedDiagram = {
  title: string;
  summary: string;
  nodes: Array<{ id: string; label: string; details: string; category: string }>;
  edges: Array<{ source: string; target: string; label: string }>;
};

const elk = new ELK();

const categoryClass = (category?: string) =>
  (category || "concept").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function KnowledgeNode({ data, selected }: NodeProps<ConnectNode>) {
  return (
    <div className={"knowledge-node " + categoryClass(data.category) + (selected ? " selected" : "")}>
      <Handle type="target" position={Position.Left} />
      <div className="knowledge-category">{data.category || "CONCEPT"}</div>
      <div className="knowledge-title">{data.label}</div>
      {data.details ? <div className="knowledge-details">{data.details}</div> : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes: NodeTypes = { knowledge: KnowledgeNode };

const initialNodes: ConnectNode[] = [
  { id: "root", type: "knowledge", position: { x: 260, y: 80 }, data: { label: "Your topic goes here", details: "Enter a topic or paste notes in Connect AI to generate a complete graph.", category: "Core" } },
  { id: "branch-a", type: "knowledge", position: { x: 650, y: -70 }, data: { label: "Key concepts", details: "The important ideas and terminology.", category: "Concepts" } },
  { id: "branch-b", type: "knowledge", position: { x: 650, y: 160 }, data: { label: "How it works", details: "Mechanisms, processes and relationships.", category: "Mechanism" } },
  { id: "branch-c", type: "knowledge", position: { x: 650, y: 390 }, data: { label: "Applications", details: "Clinical relevance, examples and outcomes.", category: "Applications" } },
];
const initialEdges: Edge[] = [
  { id: "e-root-a", source: "root", target: "branch-a", label: "includes", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
  { id: "e-root-b", source: "root", target: "branch-b", label: "explained by", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
  { id: "e-root-c", source: "root", target: "branch-c", label: "applied to", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
];

async function arrangeGraph(nodes: ConnectNode[], edges: Edge[]): Promise<ConnectNode[]> {
  if (nodes.length < 2) return nodes;
  const layout = await elk.layout({
    id: "connect-layout",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.nodeNode": "46",
      "elk.layered.spacing.nodeNodeBetweenLayers": "82",
      "elk.layered.spacing.edgeNodeBetweenLayers": "28",
    },
    children: nodes.map((node) => ({ id: node.id, width: 250, height: 142 })),
    edges: edges.map((edge, index) => ({
      id: edge.id || "edge-" + index,
      sources: [edge.source],
      targets: [edge.target],
    })),
  });
  const positions = new Map(
    (layout.children || []).map((child) => [child.id, { x: child.x ?? 0, y: child.y ?? 0 }])
  );
  return nodes.map((node) => ({ ...node, position: positions.get(node.id) || node.position }));
}

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<ConnectNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);
  const [title, setTitle] = useState("My first Connect diagram");
  const [diagramType, setDiagramType] = useState<DiagramFile["diagramType"]>("knowledge-graph");
  const [layoutMode, setLayoutMode] = useState<DiagramFile["layout"]["mode"]>("manual");
  const [command, setCommand] = useState("");
  const [summary, setSummary] = useState("Start with a topic, a question, or your class notes. Connect will build the map for you.");
  const [notice, setNotice] = useState("Ready when you are");
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const flowRef = useRef<ReactFlowInstance<ConnectNode, Edge> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fileData = useMemo<DiagramFile>(() => ({
    schemaVersion: "1.0",
    id: "connect-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    title,
    diagramType,
    graph: { nodes, edges },
    layout: { mode: layoutMode, direction: "RIGHT" },
    viewport: flowRef.current?.getViewport() ?? { x: 0, y: 0, zoom: 1 },
  }), [title, diagramType, layoutMode, nodes, edges]);

  const onConnect = useCallback((connection: Connection) => {
    setEdges((current) => addEdge({
      ...connection,
      id: "edge-" + crypto.randomUUID().slice(0, 8),
      type: "smoothstep",
      markerEnd: { type: MarkerType.ArrowClosed },
    }, current));
    setNotice("Connection added");
  }, [setEdges]);

  const addNode = () => {
    const id = "node-" + crypto.randomUUID().slice(0, 8);
    const position = flowRef.current?.screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    }) ?? { x: 300, y: 250 };
    setNodes((current) => [...current, {
      id,
      type: "knowledge",
      position,
      data: { label: "New concept", details: "Add a short explanation here.", category: "Concept" },
    }]);
    setSelectedNode(id);
    setNotice("Node added · edit it in the inspector");
  };

  const generateDiagram = async () => {
    if (!command.trim()) {
      setNotice("Enter a topic or paste notes first");
      return;
    }
    setLoading(true);
    setNotice("Building your knowledge graph…");
    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: command.trim() }),
      });
      const result = await response.json() as GeneratedDiagram & { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not generate this diagram.");

      const nextNodes: ConnectNode[] = result.nodes.map((node) => ({
        id: node.id,
        type: "knowledge",
        position: { x: 0, y: 0 },
        data: { label: node.label, details: node.details, category: node.category },
      }));
      const nextEdges: Edge[] = result.edges.map((edge, index) => ({
        id: "edge-" + index + "-" + edge.source + "-" + edge.target,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        type: "smoothstep",
        markerEnd: { type: MarkerType.ArrowClosed },
      }));
      const laidOutNodes = await arrangeGraph(nextNodes, nextEdges);
      setNodes(laidOutNodes);
      setEdges(nextEdges);
      setTitle(result.title);
      setSummary(result.summary);
      setDiagramType("knowledge-graph");
      setLayoutMode("automatic");
      setSelectedNode(null);
      setNotice("Generated " + nextNodes.length + " concepts · " + nextEdges.length + " relationships");
      window.setTimeout(() => flowRef.current?.fitView({ padding: 0.18, duration: 500 }), 80);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const autoArrange = async () => {
    setNotice("Arranging diagram…");
    try {
      setNodes(await arrangeGraph(nodes, edges));
      setLayoutMode("automatic");
      window.setTimeout(() => flowRef.current?.fitView({ padding: 0.18, duration: 400 }), 80);
      setNotice("Diagram arranged");
    } catch {
      setNotice("Could not arrange this diagram");
    }
  };

  const updateSelected = (field: "label" | "details" | "category", value: string) => {
    if (!selectedNode) return;
    setNodes((current) => current.map((node) => node.id === selectedNode
      ? { ...node, data: { ...node.data, [field]: value } }
      : node));
  };

  const deleteSelected = () => {
    if (!selectedNode) return;
    setNodes((current) => current.filter((node) => node.id !== selectedNode));
    setEdges((current) => current.filter((edge) => edge.source !== selectedNode && edge.target !== selectedNode));
    setSelectedNode(null);
    setNotice("Node deleted");
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(fileData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileData.id + ".json";
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice("Diagram exported as JSON");
  };

  const importJson = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as DiagramFile;
      if (parsed.schemaVersion !== "1.0" || !Array.isArray(parsed.graph?.nodes) || !Array.isArray(parsed.graph?.edges)) {
        throw new Error("Unsupported or invalid Connect diagram JSON");
      }
      const ids = new Set(parsed.graph.nodes.map((node) => node.id));
      if (parsed.graph.edges.some((edge) => !ids.has(edge.source) || !ids.has(edge.target))) {
        throw new Error("One or more connections reference missing concepts");
      }
      setNodes(parsed.graph.nodes.map((node) => ({
        ...node,
        type: "knowledge",
        data: { ...node.data, label: String(node.data.label || "Untitled") },
      })));
      setEdges(parsed.graph.edges);
      setTitle(parsed.title || "Imported diagram");
      setDiagramType(parsed.diagramType || "knowledge-graph");
      setLayoutMode(parsed.layout?.mode || "manual");
      setSummary("Imported diagram. Select any concept to edit its title and notes.");
      setSelectedNode(null);
      setNotice("Imported " + file.name);
      window.setTimeout(() => flowRef.current?.fitView({ padding: 0.18 }), 80);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not import this file");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const selected = nodes.find((node) => node.id === selectedNode);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Workflow size={19} /></div>
          <div><strong>connect</strong><span>AI KNOWLEDGE WORKSPACE</span></div>
        </div>
        <div className="top-actions">
          <span className="save-state"><i className={loading ? "pulse-dot" : ""} />{notice}</span>
          <a className="icon-button" href="https://github.com/iamnoob1136/connect" target="_blank" rel="noreferrer" title="Open GitHub repository"><Github size={17} /></a>
        </div>
      </header>

      <section className="workspace">
        <aside className="sidebar left-sidebar">
          <div className="section-label">WORKSPACE</div>
          <button className="side-link active"><LayoutGrid size={16} /> Canvas</button>
          <div className="sidebar-divider" />
          <div className="section-label">DIAGRAM</div>
          <label className="field-label" htmlFor="diagram-title">Title</label>
          <input id="diagram-title" className="text-field" value={title} onChange={(event) => setTitle(event.target.value)} />
          <label className="field-label" htmlFor="diagram-type">Diagram type</label>
          <select id="diagram-type" className="text-field" value={diagramType} onChange={(event) => setDiagramType(event.target.value as DiagramFile["diagramType"])}>
            <option value="knowledge-graph">Knowledge graph</option>
            <option value="flowchart">Flowchart</option>
          </select>
          <div className="sidebar-divider" />
          <button className="side-link" onClick={addNode}><Plus size={16} /> Add concept</button>
          <button className="side-link" onClick={autoArrange}><RefreshCw size={16} /> Auto arrange</button>
          <button className="side-link" onClick={() => fileInputRef.current?.click()}><Upload size={16} /> Import JSON</button>
          <button className="side-link" onClick={exportJson}><Download size={16} /> Export JSON</button>
          <input ref={fileInputRef} type="file" accept="application/json,.json" hidden onChange={(event) => void importJson(event.target.files?.[0])} />
          <div className="sidebar-foot"><span className="tiny-dot" /> Autosized · editable canvas</div>
        </aside>

        <section className="canvas-column">
          <div className="canvas-toolbar">
            <div><span className="eyebrow">YOUR KNOWLEDGE MAP</span><h1>{title}</h1></div>
            <button className="primary-button" onClick={autoArrange}><RefreshCw size={15} /> Arrange</button>
          </div>
          <div className="canvas-wrap">
            <ReactFlow<ConnectNode, Edge>
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onInit={(instance) => { flowRef.current = instance; }}
              onNodeClick={(_, node) => setSelectedNode(node.id)}
              onPaneClick={() => setSelectedNode(null)}
              fitView
              fitViewOptions={{ padding: 0.18 }}
              proOptions={{ hideAttribution: true }}
            >
              <Background color="#333b4b" gap={22} size={1} />
              <MiniMap pannable zoomable nodeColor={(node) => node.id === "root" ? "#7189d8" : "#4f8b7c"} />
              <Controls />
            </ReactFlow>
          </div>
          <div className="canvas-footer"><span>{nodes.length} concepts</span><span>{edges.length} relationships</span><span>Drag to move · drag handles to connect · select to edit</span></div>
        </section>

        <aside className="sidebar right-sidebar">
          <div className="assistant-heading">
            <div className="assistant-icon"><WandSparkles size={17} /></div>
            <div><strong>Build with AI</strong><span>TOPIC → KNOWLEDGE GRAPH</span></div>
          </div>
          <p className="helper-copy">Type a topic, ask a question, or paste your lecture notes. Connect turns it into a connected, editable map.</p>
          <label className="field-label" htmlFor="command">WHAT SHOULD WE MAP?</label>
          <textarea
            id="command"
            className="command-box"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            placeholder={"Enterohemorrhagic E. coli (EHEC)

or paste your class notes here…"}
          />
          <div className="prompt-examples">
            <button onClick={() => setCommand("Enterohemorrhagic E. coli (EHEC): microbiology, virulence factors, pathogenesis, clinical features, HUS, diagnosis and treatment.")}>EHEC</button>
            <button onClick={() => setCommand("Nephrotic syndrome: definition, causes, pathophysiology, clinical features, investigations, complications and management.")}>Nephrotic syndrome</button>
          </div>
          <button className="primary-button full-button generate-button" onClick={() => void generateDiagram()} disabled={loading}>
            {loading ? <><RefreshCw size={16} className="spin-icon" /> Building your map…</> : <><Sparkles size={16} /> Generate knowledge graph</>}
          </button>
          <div className="generation-summary">
            <div className="section-label">MAP OVERVIEW</div>
            <p>{summary}</p>
          </div>
          <div className="sidebar-divider" />
          <div className="section-label">CONCEPT INSPECTOR</div>
          {selected ? (
            <div className="inspector">
              <label className="field-label" htmlFor="node-label">Concept name</label>
              <input id="node-label" className="text-field" value={selected.data.label} onChange={(event) => updateSelected("label", event.target.value)} />
              <label className="field-label" htmlFor="node-category">Category</label>
              <input id="node-category" className="text-field" value={selected.data.category || ""} onChange={(event) => updateSelected("category", event.target.value)} />
              <label className="field-label" htmlFor="node-details">Study notes</label>
              <textarea id="node-details" className="command-box node-notes" value={selected.data.details || ""} onChange={(event) => updateSelected("details", event.target.value)} placeholder="Add details…" />
              <button className="danger-button" onClick={deleteSelected}><Trash2 size={14} /> Delete concept</button>
            </div>
          ) : <p className="helper-copy">Select any concept on the canvas to edit its title, category and study notes.</p>}
        </aside>
      </section>
    </main>
  );
}

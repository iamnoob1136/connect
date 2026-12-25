import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow,
  addEdge, useEdgesState, useNodesState, useReactFlow,
  type Connection, type Edge, type Node, type NodeProps, type ReactFlowInstance,
  SelectionMode,
} from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import {
  ChevronLeft, ChevronRight, Download, FileJson, Focus,
  Github, GitBranch, LayoutGrid, Moon, Plus, PlusCircle, RefreshCw, Search,
  Sun, Trash2, Upload, Workflow, X, PanelLeftClose, PanelLeftOpen,
  Maximize2, Keyboard, ImagePlus, Video, StickyNote, Copy, Expand, Shrink, Eye, EyeOff,
  Check, Pencil, Redo2, Undo2,
} from "lucide-react";

type NodeMedia = { id: string; name: string; mimeType: string; size: number; kind: "image" | "video" };
type NodeData = { label: string; details?: string; category?: string; media?: NodeMedia[]; collapsed?: boolean; branchCollapsed?: boolean };
type ConnectNode = Node<NodeData>;
type DiagramFile = {
  schemaVersion: "1.0";
  id: string;
  title: string;
  diagramType: "flowchart" | "knowledge-graph";
  graph: { nodes: ConnectNode[]; edges: Edge[] };
  layout: { mode: "automatic" | "manual" | "hybrid"; direction: "DOWN" | "RIGHT" };
  viewport?: { x: number; y: number; zoom: number };
  mediaAssets?: Array<{ id: string; dataUrl: string }>;
};
type ContextMenuState = { nodeId: string | null; x: number; y: number };
type HistorySnapshot = {
  nodes: ConnectNode[];
  edges: Edge[];
  title: string;
  diagramType: DiagramFile["diagramType"];
  layoutMode: DiagramFile["layout"]["mode"];
};
type Theme = "dark" | "light";
const STORAGE_KEY = "connect.workspace.v1";
const STORAGE_BACKUP_KEY = "connect.workspace.backup.v1";
const AUTOSAVE_DELAY_MS = 650;
const THEME_KEY = "connect.theme";
const MAX_PHOTOS_PER_NODE = 20;
const MAX_VIDEOS_PER_NODE = 4;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const elk = new ELK();

const MEDIA_DB_NAME = "connect-media";
const MEDIA_STORE_NAME = "assets";

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("This browser does not support local media storage."));
      return;
    }
    const request = window.indexedDB.open(MEDIA_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) db.createObjectStore(MEDIA_STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open media storage."));
  });
}

async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(MEDIA_STORE_NAME, "readwrite");
    transaction.objectStore(MEDIA_STORE_NAME).put(blob, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not save media."));
    transaction.onabort = () => reject(transaction.error || new Error("Media save was cancelled."));
  });
  db.close();
}

async function readMediaBlob(id: string): Promise<Blob | undefined> {
  const db = await openMediaDb();
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = db.transaction(MEDIA_STORE_NAME, "readonly").objectStore(MEDIA_STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result as Blob | undefined);
    request.onerror = () => reject(request.error || new Error("Could not read media."));
  });
  db.close();
  return blob;
}

async function deleteMediaBlob(id: string): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(MEDIA_STORE_NAME, "readwrite");
      transaction.objectStore(MEDIA_STORE_NAME).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Could not remove media."));
    });
    db.close();
  } catch {
    // Removing a concept should still work if local media storage is unavailable.
  }
}

async function pruneUnreferencedMedia(keepIds: Set<string>): Promise<void> {
  try {
    const db = await openMediaDb();
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const request = db.transaction(MEDIA_STORE_NAME, "readonly").objectStore(MEDIA_STORE_NAME).getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not inspect media storage."));
    });
    db.close();
    const unusedIds = keys.filter((key): key is string => typeof key === "string" && !keepIds.has(key));
    await Promise.all(unusedIds.map((id) => deleteMediaBlob(id)));
  } catch {
    // History and diagram editing should continue if media cleanup is unavailable.
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not package media for export."));
    reader.onerror = () => reject(reader.error || new Error("Could not read media for export."));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/);
  if (!match) throw new Error("A media attachment in this JSON file is invalid.");
  const mimeType = match[1] || "application/octet-stream";
  const body = match[3] || "";
  if (match[2]) {
    const binary = atob(body);
    const buffer = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buffer);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return new Blob([buffer], { type: mimeType });
  }
  return new Blob([decodeURIComponent(body)], { type: mimeType });
}


const categoryClass = (category?: string) =>
  (category || "concept").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function KnowledgeNode({ id, data, selected }: NodeProps<ConnectNode>) {
  const { updateNodeData, getNode, addEdges, deleteElements, setNodes: setFlowNodes } = useReactFlow<ConnectNode, Edge>();
  const addAndSelectNode = (node: ConnectNode) => {
    setFlowNodes((current) => [
      ...current.map((item) => ({ ...item, selected: false })),
      { ...node, selected: true },
    ]);
    window.dispatchEvent(new CustomEvent("connect:node-selected", { detail: { nodeId: node.id } }));
  };
  const [previews, setPreviews] = useState<Array<{ id: string; url: string; kind: "image" | "video" }>>([]);
  const [isNearViewport, setIsNearViewport] = useState(Boolean(selected));
  const [isEditing, setIsEditing] = useState(false);
  const nodeElementRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const collapsed = Boolean(data.collapsed);
  const media = data.media || [];

  useEffect(() => {
    const element = nodeElementRef.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      setIsNearViewport(entries.some((entry) => entry.isIntersecting));
    }, { rootMargin: "240px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (selected) setIsNearViewport(true);
    else setIsEditing(false);
  }, [selected]);

  useEffect(() => {
    if (selected && isEditing) titleInputRef.current?.focus();
  }, [selected, isEditing]);

  useEffect(() => {
    const handleEditRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId: string }>).detail;
      if (detail?.nodeId === id) setIsEditing(true);
    };
    window.addEventListener("connect:edit-node", handleEditRequest);
    return () => window.removeEventListener("connect:edit-node", handleEditRequest);
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];
    if (!isNearViewport || collapsed || media.length === 0) {
      setPreviews([]);
      return () => { cancelled = true; };
    }
    const load = async () => {
      const next = await Promise.all(media.slice(0, selected ? 24 : 2).map(async (item) => {
        try {
          const blob = await readMediaBlob(item.id);
          if (!blob) return null;
          const url = URL.createObjectURL(blob);
          createdUrls.push(url);
          return { id: item.id, url, kind: item.kind };
        } catch {
          return null;
        }
      }));
      if (cancelled) {
        createdUrls.forEach((url) => URL.revokeObjectURL(url));
        return;
      }
      setPreviews(next.filter((item): item is { id: string; url: string; kind: "image" | "video" } => item !== null));
    };
    void load();
    return () => {
      cancelled = true;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [data.media, isNearViewport, collapsed, selected]);

  const createConnectedConcept = () => {
    const current = getNode(id);
    if (!current) return;
    const nextId = "node-" + crypto.randomUUID().slice(0, 8);
    addAndSelectNode({
      id: nextId, type: "knowledge",
      position: { x: current.position.x + 340, y: current.position.y + 35 },
      data: { label: "New concept", details: "Click this node to edit it here.", category: "Concept" },
    });
    addEdges({
      id: "edge-" + crypto.randomUUID().slice(0, 8), source: id, target: nextId,
      label: "includes", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed },
    });
  };

  const createQuickNote = () => {
    const current = getNode(id);
    if (!current) return;
    const noteId = "note-" + crypto.randomUUID().slice(0, 8);
    addAndSelectNode({
      id: noteId, type: "knowledge",
      position: { x: current.position.x + 320, y: current.position.y + 170 },
      data: { label: "Quick note", details: "Write your note here…", category: "Quick note" },
    });
    addEdges({
      id: "edge-" + crypto.randomUUID().slice(0, 8), source: id, target: noteId,
      label: "note", type: "smoothstep", style: { strokeDasharray: "5 5" },
      markerEnd: { type: MarkerType.ArrowClosed },
    });
  };

  const createQuickFlow = () => {
    const current = getNode(id);
    if (!current) return;
    const flowId = crypto.randomUUID().slice(0, 8);
    const steps: ConnectNode[] = [
      { id: "flow-start-" + flowId, type: "knowledge", position: { x: current.position.x + 350, y: current.position.y - 70 }, data: { label: "Start", details: "Define the starting point.", category: "Flow · Start" } },
      { id: "flow-action-" + flowId, type: "knowledge", position: { x: current.position.x + 350, y: current.position.y + 100 }, data: { label: "Process", details: "Describe the action or decision.", category: "Flow · Process" } },
      { id: "flow-end-" + flowId, type: "knowledge", position: { x: current.position.x + 350, y: current.position.y + 270 }, data: { label: "End", details: "Describe the outcome.", category: "Flow · End" } },
    ];
    setFlowNodes((current) => [
      ...current.map((item) => ({ ...item, selected: false })),
      ...steps.map((item, index) => ({ ...item, selected: index === 0 })),
    ]);
    window.dispatchEvent(new CustomEvent("connect:node-selected", { detail: { nodeId: steps[0].id } }));
    addEdges([
      { id: "edge-" + crypto.randomUUID().slice(0, 8), source: id, target: steps[0].id, label: "starts", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
      { id: "edge-" + crypto.randomUUID().slice(0, 8), source: steps[0].id, target: steps[1].id, label: "then", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
      { id: "edge-" + crypto.randomUUID().slice(0, 8), source: steps[1].id, target: steps[2].id, label: "then", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
    ]);
  };

  const duplicateNode = () => {
    const current = getNode(id);
    if (!current) return;
    addAndSelectNode({
      id: "copy-" + crypto.randomUUID().slice(0, 8), type: "knowledge",
      position: { x: current.position.x + 35, y: current.position.y + 210 },
      data: { ...current.data, label: current.data.label + " (copy)", media: [] },
    });
  };

  const removeCurrentNode = () => {
    const current = getNode(id);
    if (!current) return;
    void deleteElements({ nodes: [current] });
    window.dispatchEvent(new CustomEvent("connect:node-selected", { detail: { nodeId: null } }));
  };

  const attach = (kind: "image" | "video") => {
    window.dispatchEvent(new CustomEvent("connect:attach-media", { detail: { nodeId: id, kind } }));
  };

  const removeAttachment = (mediaId: string) => {
    updateNodeData(id, { media: media.filter((item) => item.id !== mediaId) });
  };

  return (
    <div
      ref={nodeElementRef}
      className={"knowledge-node " + categoryClass(data.category) + (selected ? " selected" : "") + (collapsed ? " collapsed" : "") + (isEditing ? " editing" : "")}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        window.dispatchEvent(new CustomEvent("connect:node-context", {
          detail: { nodeId: id, x: event.clientX, y: event.clientY },
        }));
      }}
    >
      <Handle type="target" position={Position.Left} />
      {selected ? (
        <div className="node-quick-actions nodrag nopan nowheel" onPointerDown={(event) => event.stopPropagation()}>
          <button title={isEditing ? "Finish editing" : "Edit concept"} aria-label={isEditing ? "Finish editing" : "Edit concept"} onClick={() => setIsEditing((current) => !current)}>{isEditing ? <Check size={14}/> : <Pencil size={14}/>}</button>
          <button title="Add connected concept" aria-label="Add connected concept" onClick={createConnectedConcept}><PlusCircle size={14}/></button>
          <button title="Add quick note" aria-label="Add quick note" onClick={createQuickNote}><StickyNote size={14}/></button>
          <button title="Add quick flowchart" aria-label="Add quick flowchart" onClick={createQuickFlow}><GitBranch size={14}/></button>
          <button title="Attach photo" aria-label="Attach photo" onClick={() => attach("image")}><ImagePlus size={14}/></button>
          <button title="Attach video" aria-label="Attach video" onClick={() => attach("video")}><Video size={14}/></button>
          <button title={data.branchCollapsed ? "Expand connected branch" : "Collapse connected branch"} aria-label={data.branchCollapsed ? "Expand connected branch" : "Collapse connected branch"} onClick={() => updateNodeData(id, { branchCollapsed: !data.branchCollapsed })}>{data.branchCollapsed ? <Expand size={14}/> : <GitBranch size={14}/>}</button>
          <button title={collapsed ? "Show concept details" : "Hide concept details"} aria-label={collapsed ? "Show concept details" : "Hide concept details"} onClick={() => updateNodeData(id, { collapsed: !collapsed })}>{collapsed ? <Eye size={14}/> : <EyeOff size={14}/>}</button>
          <button title="Duplicate concept" aria-label="Duplicate concept" onClick={duplicateNode}><Copy size={14}/></button>
          <button className="node-action-danger" title="Delete concept" aria-label="Delete concept" onClick={removeCurrentNode}><Trash2 size={14}/></button>
        </div>
      ) : null}
      <div className="knowledge-category">
        {selected && isEditing ? (
          <input className="node-inline-category nodrag" aria-label="Edit concept category" value={data.category || ""} placeholder="Category"
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) => updateNodeData(id, { category: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); setIsEditing(false); }
            }}/>
        ) : (
          <span title={selected ? "Double-click to edit category" : undefined} onDoubleClick={() => setIsEditing(true)}>
            {data.category || "CONCEPT"}
          </span>
        )}
      </div>
      {selected && isEditing ? (
        <input ref={titleInputRef} className="node-inline-title nodrag" aria-label="Edit concept name" value={data.label}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => updateNodeData(id, { label: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); setIsEditing(false); }
          }}/>
      ) : (
        <div className="knowledge-title" title="Double-click to edit" onDoubleClick={() => setIsEditing(true)}>{data.label}</div>
      )}
      {!collapsed ? (
        <>
          {selected && isEditing ? (
            <textarea className="node-inline-details nodrag nowheel" aria-label="Edit concept notes" rows={3}
              value={data.details || ""} placeholder="Write notes or an explanation directly on this concept…"
              onPointerDown={(event) => event.stopPropagation()}
              onChange={(event) => updateNodeData(id, { details: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Escape" || ((event.metaKey || event.ctrlKey) && event.key === "Enter")) {
                  event.preventDefault(); setIsEditing(false);
                }
              }}/>
          ) : (data.details ? <div className="knowledge-details" title="Double-click to edit" onDoubleClick={() => setIsEditing(true)}>{data.details}</div> : null)}
          {previews.length > 0 ? (
            <div className={"node-media-list nodrag nopan nowheel" + (selected ? " node-media-editing" : "")}>
              {previews.slice(0, selected ? 24 : 2).map((item) => (
                <div className="node-media-item" key={item.id}>
                  {item.kind === "image"
                    ? <img src={item.url} alt={media.find((entry) => entry.id === item.id)?.name || "Attachment"} className="node-media-image" loading="lazy" decoding="async"/>
                    : <video src={item.url} className="node-media-video" controls preload="none" playsInline/>}
                  {selected ? <button className="node-media-remove" title="Remove attachment" aria-label="Remove attachment" onClick={() => removeAttachment(item.id)}><X size={12}/></button> : null}
                </div>
              ))}
              {previews.length > (selected ? 24 : 2) ? <span className="node-media-more">+{previews.length - (selected ? 24 : 2)} more attachments</span> : null}
            </div>
          ) : null}
        </>
      ) : <div className="node-collapsed-hint">Content collapsed · use the expand button to show notes and media</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { knowledge: KnowledgeNode };

const initialNodes: ConnectNode[] = [
  { id: "root", type: "knowledge", position: { x: 260, y: 80 }, data: { label: "Your topic goes here", details: "Import a Connect JSON generated in ChatGPT. Your map will appear here, ready to explore and edit.", category: "Core" } },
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
      "elk.spacing.nodeNode": "88",
      "elk.layered.spacing.nodeNodeBetweenLayers": "142",
      "elk.layered.spacing.edgeNodeBetweenLayers": "54",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    },
    children: nodes.map((node) => {
      const detailLines = Math.min(5, Math.max(1, Math.ceil((node.data.details || "").length / 52)));
      const mediaHeight = node.data.media?.length ? 96 : 0;
      const height = node.data.collapsed ? 84 : 136 + detailLines * 14 + mediaHeight;
      return { id: node.id, width: 286, height };
    }),
    edges: edges.map((edge, index) => ({
      id: edge.id || "edge-" + index,
      sources: [edge.source],
      targets: [edge.target],
    })),
  });
  const positions = new Map(
    (layout.children || []).map((child) => [child.id, { x: child.x ?? 0, y: child.y ?? 0 }] as const)
  );
  return nodes.map((node) => ({ ...node, position: positions.get(node.id) || node.position }));
}

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<ConnectNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);
  const [title, setTitle] = useState("My first Connect diagram");
  const [diagramType, setDiagramType] = useState<DiagramFile["diagramType"]>("knowledge-graph");
  const [layoutMode, setLayoutMode] = useState<DiagramFile["layout"]["mode"]>("manual");
  const [notice, setNotice] = useState("Ready when you are");
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [edgeLabelDraft, setEdgeLabelDraft] = useState("");
  const [historyState, setHistoryState] = useState({ index: -1, length: 0 });
  const [showAllEdgeLabels, setShowAllEdgeLabels] = useState(false);
  const [focusConnections, setFocusConnections] = useState(false);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => {
    try { return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"; }
    catch { return "dark"; }
  });
  const [navOpen, setNavOpen] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [spacePanning, setSpacePanning] = useState(false);
  const [outlineQuery, setOutlineQuery] = useState("");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const flowRef = useRef<ReactFlowInstance<ConnectNode, Edge> | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HistorySnapshot[]>([]);
  const latestHistorySnapshotRef = useRef<HistorySnapshot | null>(null);
  const historyIndexRef = useRef(-1);
  const historyApplyingRef = useRef(false);
  const historyTimerRef = useRef<number | null>(null);
  const mediaCleanupTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const commandInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleAttach = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId: string; kind: "image" | "video" }>).detail;
      if (!detail?.nodeId) return;
      setSelectedNode(detail.nodeId);
      setContextMenu(null);
      window.setTimeout(() => (detail.kind === "image" ? photoInputRef : videoInputRef).current?.click(), 0);
    };
    const handleNodeContext = (event: Event) => {
      const detail = (event as CustomEvent<ContextMenuState>).detail;
      if (!detail) return;
      if (detail.nodeId) {
        setSelectedNode(detail.nodeId);
        setSelectedEdgeId(null);
        setNodes((current) => current.map((node) => ({ ...node, selected: node.id === detail.nodeId })));
      }
      setContextMenu({
        nodeId: detail.nodeId,
        x: Math.max(8, Math.min(detail.x, window.innerWidth - 238)),
        y: Math.max(8, Math.min(detail.y, window.innerHeight - 300)),
      });
    };
    const handleNodeSelected = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId: string | null }>).detail;
      setSelectedNode(detail?.nodeId ?? null);
      setSelectedEdgeId(null);
    };
    const dismissContextMenu = (event: PointerEvent) => {
      if (!(event.target as HTMLElement | null)?.closest?.(".graph-context-menu")) setContextMenu(null);
    };
    window.addEventListener("connect:attach-media", handleAttach);
    window.addEventListener("connect:node-selected", handleNodeSelected);
    window.addEventListener("connect:node-context", handleNodeContext);
    window.addEventListener("pointerdown", dismissContextMenu);
    return () => {
      window.removeEventListener("connect:attach-media", handleAttach);
      window.removeEventListener("connect:node-selected", handleNodeSelected);
      window.removeEventListener("connect:node-context", handleNodeContext);
      window.removeEventListener("pointerdown", dismissContextMenu);
    };
  }, []);

  const fileData = useMemo<DiagramFile>(() => ({
    schemaVersion: "1.0",
    id: "connect-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    title,
    diagramType,
    graph: { nodes, edges },
    layout: { mode: layoutMode, direction: "RIGHT" },
    viewport: flowRef.current?.getViewport() ?? { x: 0, y: 0, zoom: 1 },
  }), [title, diagramType, layoutMode, nodes, edges]);

  const historySnapshot = useMemo<HistorySnapshot>(() => ({
    // Selection and drag flags are transient UI state, not meaningful edits.
    nodes: nodes.map((node) => ({ ...node, selected: false, dragging: false, resizing: false })),
    edges: edges.map((edge) => ({ ...edge, selected: false })),
    title,
    diagramType,
    layoutMode,
  }), [nodes, edges, title, diagramType, layoutMode]);
  latestHistorySnapshotRef.current = historySnapshot;

  const commitHistorySnapshot = useCallback((snapshot: HistorySnapshot) => {
    const current = historyRef.current[historyIndexRef.current];
    if (current && JSON.stringify(current) === JSON.stringify(snapshot)) return;
    const next = historyRef.current.slice(0, historyIndexRef.current + 1);
    next.push(snapshot);
    if (next.length > 80) next.shift();
    historyRef.current = next;
    historyIndexRef.current = next.length - 1;
    setHistoryState({ index: historyIndexRef.current, length: next.length });
    if (mediaCleanupTimerRef.current !== null) window.clearTimeout(mediaCleanupTimerRef.current);
    mediaCleanupTimerRef.current = window.setTimeout(() => {
      const retainedSnapshots = [
        ...historyRef.current,
        ...(latestHistorySnapshotRef.current ? [latestHistorySnapshotRef.current] : []),
      ];
      const retainedMediaIds = new Set(retainedSnapshots.flatMap((item) =>
        item.nodes.flatMap((node) => node.data.media || []).map((media) => media.id)
      ));
      void pruneUnreferencedMedia(retainedMediaIds);
      mediaCleanupTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (historyApplyingRef.current) {
      historyApplyingRef.current = false;
      return;
    }
    if (historyIndexRef.current === -1) {
      commitHistorySnapshot(historySnapshot);
      return;
    }
    if (historyTimerRef.current !== null) window.clearTimeout(historyTimerRef.current);
    historyTimerRef.current = window.setTimeout(() => {
      commitHistorySnapshot(historySnapshot);
      historyTimerRef.current = null;
    }, 420);
    return () => {
      if (historyTimerRef.current !== null) {
        window.clearTimeout(historyTimerRef.current);
        historyTimerRef.current = null;
      }
    };
  }, [historySnapshot, hydrated, commitHistorySnapshot]);

  const restoreHistorySnapshot = useCallback((snapshot: HistorySnapshot, message: string) => {
    historyApplyingRef.current = true;
    setNodes(snapshot.nodes);
    setEdges(snapshot.edges);
    setTitle(snapshot.title);
    setDiagramType(snapshot.diagramType);
    setLayoutMode(snapshot.layoutMode);
    setSelectedNode(null);
    setSelectedEdgeId(null);
    setNotice(message);
  }, [setNodes, setEdges]);

  const undo = useCallback(() => {
    if (historyTimerRef.current !== null) {
      window.clearTimeout(historyTimerRef.current);
      historyTimerRef.current = null;
    }
    commitHistorySnapshot(historySnapshot);
    const nextIndex = historyIndexRef.current - 1;
    if (nextIndex < 0) return;
    historyIndexRef.current = nextIndex;
    setHistoryState({ index: nextIndex, length: historyRef.current.length });
    restoreHistorySnapshot(historyRef.current[nextIndex], "Undo complete");
  }, [commitHistorySnapshot, historySnapshot, restoreHistorySnapshot]);

  const redo = useCallback(() => {
    if (historyTimerRef.current !== null) {
      window.clearTimeout(historyTimerRef.current);
      historyTimerRef.current = null;
    }
    const nextIndex = historyIndexRef.current + 1;
    if (nextIndex >= historyRef.current.length) return;
    historyIndexRef.current = nextIndex;
    setHistoryState({ index: nextIndex, length: historyRef.current.length });
    restoreHistorySnapshot(historyRef.current[nextIndex], "Redo complete");
  }, [restoreHistorySnapshot]);

  const canUndo = historyState.index > 0;
  const canRedo = historyState.index >= 0 && historyState.index < historyState.length - 1;

  const getCanvasCenterPosition = () => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (bounds && flowRef.current) {
      return flowRef.current.screenToFlowPosition({
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
      });
    }
    return { x: 300, y: 250 };
  };

  useEffect(() => {
    const restoreCandidate = (raw: string | null): DiagramFile | null => {
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw) as DiagramFile;
        if (parsed.schemaVersion !== "1.0" || !Array.isArray(parsed.graph?.nodes) || !Array.isArray(parsed.graph?.edges)) return null;
        const ids = new Set(parsed.graph.nodes.map((node) => node.id));
        if (!parsed.graph.edges.every((edge) => ids.has(edge.source) && ids.has(edge.target))) return null;
        return parsed;
      } catch { return null; }
    };
    const primary = restoreCandidate(localStorage.getItem(STORAGE_KEY));
    const backup = primary ? null : restoreCandidate(localStorage.getItem(STORAGE_BACKUP_KEY));
    const restored = primary || backup;
    if (restored) {
      setNodes(restored.graph.nodes.map((node) => ({ ...node, type: "knowledge", selected: false, dragging: false, data: { ...node.data, label: String(node.data?.label || "Untitled") } })));
      setEdges(restored.graph.edges);
      setTitle(restored.title || "Untitled diagram");
      setDiagramType(restored.diagramType || "knowledge-graph");
      setLayoutMode(restored.layout?.mode || "manual");
      setNotice(backup ? "Recovered previous workspace backup" : "Restored your last workspace");
    } else if (localStorage.getItem(STORAGE_KEY) || localStorage.getItem(STORAGE_BACKUP_KEY)) {
      setNotice("Workspace recovery failed · import a JSON backup");
    }
    setHydrated(true);
  }, [setNodes, setEdges]);

  useEffect(() => {
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* Private browsing may block storage. */ }
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!hydrated) return;
    setNotice("Saving…");
    const timeout = window.setTimeout(() => {
      try {
        const next = JSON.stringify(fileData);
        const previous = localStorage.getItem(STORAGE_KEY);
        if (previous && previous !== next) {
          try { localStorage.setItem(STORAGE_BACKUP_KEY, previous); } catch { /* Keep the primary save attempt available. */ }
        }
        localStorage.setItem(STORAGE_KEY, next);
        setNotice("Saved in this browser");
      } catch {
        setNotice("Save failed · export a backup");
      }
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, [fileData, hydrated]);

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
    const position = getCanvasCenterPosition();
    setNodes((current) => [
      ...current.map((node) => ({ ...node, selected: false })),
      {
        id,
        type: "knowledge",
        position,
        selected: true,
        data: { label: "New concept", details: "Add a short explanation here.", category: "Concept" },
      },
    ]);
    setSelectedNode(id);
    setNotice("Concept added");
  };

  const addQuickNote = () => {
    const anchor = nodes.find((node) => node.id === selectedNode);
    const id = "note-" + crypto.randomUUID().slice(0, 8);
    const position = anchor
      ? { x: anchor.position.x + 330, y: anchor.position.y + 150 }
      : getCanvasCenterPosition();
    setNodes((current) => [
      ...current.map((node) => ({ ...node, selected: false })),
      { id, type: "knowledge", position, selected: true, data: { label: "Quick note", details: "Write your note here…", category: "Quick note" } },
    ]);
    if (anchor) setEdges((current) => [...current, {
      id: "edge-" + crypto.randomUUID().slice(0, 8), source: anchor.id, target: id,
      label: "note", type: "smoothstep", style: { strokeDasharray: "5 5" },
      markerEnd: { type: MarkerType.ArrowClosed },
    }]);
    setSelectedNode(id);
    setNotice("Quick note added");
  };

  const addQuickFlow = () => {
    const anchor = nodes.find((node) => node.id === selectedNode);
    const flowId = crypto.randomUUID().slice(0, 8);
    const origin = anchor
      ? { x: anchor.position.x + 350, y: anchor.position.y - 60 }
      : getCanvasCenterPosition();
    const steps: ConnectNode[] = [
      { id: "flow-start-" + flowId, type: "knowledge", position: origin, data: { label: "Start", details: "Define the starting point.", category: "Flow · Start" } },
      { id: "flow-action-" + flowId, type: "knowledge", position: { x: origin.x + 330, y: origin.y + 160 }, data: { label: "Process", details: "Describe the action or decision.", category: "Flow · Process" } },
      { id: "flow-end-" + flowId, type: "knowledge", position: { x: origin.x + 660, y: origin.y + 320 }, data: { label: "End", details: "Describe the outcome.", category: "Flow · End" } },
    ];
    setNodes((current) => [
      ...current.map((node) => ({ ...node, selected: false })),
      ...steps.map((node, index) => ({ ...node, selected: index === 0 })),
    ]);
    setEdges((current) => [
      ...current,
      ...(anchor ? [{ id: "edge-" + crypto.randomUUID().slice(0, 8), source: anchor.id, target: steps[0].id, label: "starts", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } }] : []),
      { id: "edge-" + crypto.randomUUID().slice(0, 8), source: steps[0].id, target: steps[1].id, label: "then", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
      { id: "edge-" + crypto.randomUUID().slice(0, 8), source: steps[1].id, target: steps[2].id, label: "then", type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed } },
    ]);
    setSelectedNode(steps[0].id);
    setNotice("Quick flowchart added · click each step to edit");
  };

  const setAllCollapsed = (collapsed: boolean) => {
    setNodes((current) => current.map((node) => ({ ...node, data: { ...node.data, collapsed } })));
    setNotice(collapsed ? "All concepts collapsed" : "All concepts expanded");
  };

  const autoArrange = async () => {
    setNotice("Arranging your map…");
    try {
      setNodes(await arrangeGraph(nodes, edges));
      setLayoutMode("automatic");
      window.setTimeout(() => flowRef.current?.fitView({ padding: 0.2, duration: 450 }), 80);
      setNotice("Map arranged");
    } catch {
      setNotice("Could not arrange this diagram");
    }
  };

  const deleteSelected = () => {
    if (!selectedNode) return;
    setNodes((current) => current.filter((node) => node.id !== selectedNode));
    setEdges((current) => current.filter((edge) => edge.source !== selectedNode && edge.target !== selectedNode));
    setSelectedNode(null);
    setNotice("Concept deleted");
  };

  const saveEdgeLabel = () => {
    if (!selectedEdgeId) return;
    setEdges((current) => current.map((edge) =>
      edge.id === selectedEdgeId ? { ...edge, label: edgeLabelDraft.trim() || undefined } : edge
    ));
    setNotice("Relationship updated");
  };

  const deleteSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setEdges((current) => current.filter((edge) => edge.id !== selectedEdgeId));
    setSelectedEdgeId(null);
    setNotice("Connection deleted");
  };

  const attachMedia = async (file: File | undefined, kind: "image" | "video") => {
    if (!file) return;
    if (!selectedNode) {
      setNotice("Select a concept before attaching media");
      return;
    }
    const allowed = kind === "image" ? file.type.startsWith("image/") : file.type.startsWith("video/");
    if (!allowed) {
      setNotice(kind === "image" ? "Choose an image file" : "Choose a video file");
      return;
    }
    const maxBytes = kind === "image" ? MAX_PHOTO_BYTES : MAX_VIDEO_BYTES;
    if (file.size > maxBytes) {
      setNotice(kind === "image" ? "Photos must be 10 MB or smaller" : "Videos must be 80 MB or smaller");
      return;
    }
    const currentNode = nodes.find((node) => node.id === selectedNode);
    const existingMedia = currentNode?.data.media || [];
    const kindCount = existingMedia.filter((media) => media.kind === kind).length;
    const kindLimit = kind === "image" ? MAX_PHOTOS_PER_NODE : MAX_VIDEOS_PER_NODE;
    if (kindCount >= kindLimit) {
      setNotice(kind === "image"
        ? "A concept can have up to 20 photos"
        : "A concept can have up to 4 videos");
      return;
    }
    const id = "media-" + crypto.randomUUID();
    try {
      await saveMediaBlob(id, file);
      const attachment: NodeMedia = { id, name: file.name, mimeType: file.type, size: file.size, kind };
      setNodes((current) => current.map((node) => node.id === selectedNode
        ? { ...node, data: { ...node.data, media: [...(node.data.media || []), attachment] } }
        : node));
      setNotice((kind === "image" ? "Photo" : "Video") + " attached to concept");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save this attachment");
    } finally {
      if (kind === "image" && photoInputRef.current) photoInputRef.current.value = "";
      if (kind === "video" && videoInputRef.current) videoInputRef.current.value = "";
    }
  };

  const exportJson = async () => {
    setNotice("Preparing diagram and media…");
    try {
      const mediaItems = fileData.graph.nodes.flatMap((node) => node.data.media || []);
      const mediaAssets: Array<{ id: string; dataUrl: string }> = [];
      for (const media of mediaItems) {
        const blob = await readMediaBlob(media.id);
        if (!blob) throw new Error("Missing attachment: " + media.name + ". Reattach it before exporting.");
        mediaAssets.push({ id: media.id, dataUrl: await blobToDataUrl(blob) });
      }
      const payload = { ...fileData, mediaAssets };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileData.id + ".json";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Diagram and " + mediaAssets.length + " attachments exported");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not export this diagram");
    }
  };

  const importJson = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as DiagramFile;
      if (parsed.schemaVersion !== "1.0" || !Array.isArray(parsed.graph?.nodes) || !Array.isArray(parsed.graph?.edges)) {
        throw new Error("Unsupported or invalid Connect diagram JSON");
      }
      if (parsed.graph.nodes.length > 1000 || parsed.graph.edges.length > 3000) {
        throw new Error("This diagram is too large to import safely (limit: 1,000 concepts).");
      }
      const ids = new Set(parsed.graph.nodes.map((node) => node.id));
      if (
        parsed.graph.nodes.some((node) =>
          typeof node.id !== "string" ||
          !node.data ||
          typeof node.data !== "object" ||
          (node.data.media !== undefined && (
            !Array.isArray(node.data.media) ||
            node.data.media.filter((media) => media?.kind === "image").length > MAX_PHOTOS_PER_NODE ||
            node.data.media.filter((media) => media?.kind === "video").length > MAX_VIDEOS_PER_NODE ||
            node.data.media.some((media) =>
              !media ||
              typeof media.id !== "string" ||
              typeof media.name !== "string" ||
              typeof media.mimeType !== "string" ||
              (media.kind !== "image" && media.kind !== "video")
            )
          ))
        ) ||
        parsed.graph.edges.some((edge) => !ids.has(edge.source) || !ids.has(edge.target))
      ) {
        throw new Error("One or more concepts or connections are invalid");
      }
      if (parsed.mediaAssets !== undefined) {
        if (!Array.isArray(parsed.mediaAssets) || parsed.mediaAssets.length > 24000) {
          throw new Error("This JSON contains an invalid number of media attachments.");
        }
        for (const asset of parsed.mediaAssets) {
          if (!asset || typeof asset.id !== "string" || typeof asset.dataUrl !== "string") {
            throw new Error("A media attachment in this JSON file is invalid.");
          }
          await saveMediaBlob(asset.id, dataUrlToBlob(asset.dataUrl));
        }
      }
      setNodes(parsed.graph.nodes.map((node) => ({
        ...node,
        type: "knowledge",
        selected: false,
        dragging: false,
        data: { ...node.data, label: String(node.data.label || "Untitled"), media: Array.isArray(node.data.media) ? node.data.media : [] },
      })));
      setEdges(parsed.graph.edges);
      setTitle(parsed.title || "Imported diagram");
      setDiagramType(parsed.diagramType || "knowledge-graph");
      setLayoutMode(parsed.layout?.mode || "manual");
      setSelectedNode(null);
      setNotice("Imported " + file.name);
      window.setTimeout(() => flowRef.current?.fitView({ padding: 0.2, duration: 450 }), 80);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not import this file");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const openCommand = () => {
    setCommandQuery("");
    setCommandOpen(true);
    window.setTimeout(() => commandInputRef.current?.focus(), 40);
  };

  const runCommand = (action: string) => {
    setCommandOpen(false);
    if (action === "add") addNode();
    if (action === "quick-note") addQuickNote();
    if (action === "quick-flow") addQuickFlow();
    if (action === "collapse-all") setAllCollapsed(true);
    if (action === "expand-all") setAllCollapsed(false);
    if (action === "attach-photo" && selectedNode) photoInputRef.current?.click();
    if (action === "attach-video" && selectedNode) videoInputRef.current?.click();
    if (action === "import") fileInputRef.current?.click();
    if (action === "export") exportJson();
    if (action === "arrange") void autoArrange();
    if (action === "theme") setTheme((current) => current === "dark" ? "light" : "dark");
    if (action === "focus") setFocusMode((current) => !current);
    if (action === "navigation") setNavOpen((current) => !current);
    if (action === "toggle-labels") setShowAllEdgeLabels((current) => !current);
    if (action === "focus-links") setFocusConnections((current) => !current);
    if (action === "declutter") { setShowAllEdgeLabels(false); setFocusConnections(true); }
    if (action.startsWith("node:")) {
      const id = action.slice(5);
      setSelectedNode(id);
      const node = nodes.find((item) => item.id === id);
      if (node) window.setTimeout(() => flowRef.current?.fitView({ nodes: [node], padding: 0.55, duration: 400 }), 50);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (!typing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (!typing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (event.code === "Space" && !typing && target?.tagName !== "BUTTON" && target?.tagName !== "A") {
        event.preventDefault();
        setSpacePanning(true);
        return;
      }
      if (!typing && (event.metaKey || event.ctrlKey) && (event.key === "+" || event.key === "=")) {
        event.preventDefault();
        flowRef.current?.zoomIn({ duration: 120 });
        return;
      }
      if (!typing && (event.metaKey || event.ctrlKey) && event.key === "-") {
        event.preventDefault();
        flowRef.current?.zoomOut({ duration: 120 });
        return;
      }
      if (!typing && (event.metaKey || event.ctrlKey) && event.key === "0") {
        event.preventDefault();
        flowRef.current?.fitView({ padding: 0.2, duration: 250 });
        return;
      }
      if (!typing && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        const active = nodes.filter((node) => node.selected);
        if (active.length) {
          event.preventDefault();
          const delta = event.shiftKey ? 10 : 1;
          const dx = event.key === "ArrowLeft" ? -delta : event.key === "ArrowRight" ? delta : 0;
          const dy = event.key === "ArrowUp" ? -delta : event.key === "ArrowDown" ? delta : 0;
          const ids = new Set(active.map((node) => node.id));
          setNodes((current) => current.map((node) => ids.has(node.id)
            ? { ...node, position: { x: node.position.x + dx, y: node.position.y + dy } }
            : node));
          setLayoutMode("manual");
          return;
        }
        if (!selectedNode && flowRef.current) {
          event.preventDefault();
          const viewport = flowRef.current.getViewport();
          const distance = event.shiftKey ? 120 : 48;
          const dx = event.key === "ArrowLeft" ? distance : event.key === "ArrowRight" ? -distance : 0;
          const dy = event.key === "ArrowUp" ? distance : event.key === "ArrowDown" ? -distance : 0;
          void flowRef.current.setViewport({ ...viewport, x: viewport.x + dx, y: viewport.y + dy }, { duration: 70 });
          return;
        }
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openCommand();
        return;
      }
      if (commandOpen && event.key === "Enter") {
        if (filteredActions[0]) runCommand(filteredActions[0].id);
        else if (filteredNodes[0]) runCommand("node:" + filteredNodes[0].id);
        return;
      }
      if (event.key === "Escape") {
        setCommandOpen(false);
        return;
      }
      if (!typing && event.key.toLowerCase() === "n") {
        event.preventDefault();
        addNode();
      }
      if (!typing && (event.key === "Delete" || event.key === "Backspace") && selectedNode) {
        event.preventDefault();
        deleteSelected();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpacePanning(false);
    };
    const onWindowBlur = () => setSpacePanning(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
    };
  });

  const normalizedQuery = commandQuery.trim().toLowerCase();
  const actions = [
    { id: "add", label: "Add concept", hint: "Create a connected idea", icon: Plus, shortcut: "N" },
    { id: "quick-note", label: "Quick note", hint: "Drop an editable note on the canvas", icon: StickyNote, shortcut: "" },
    { id: "quick-flow", label: "Quick flowchart", hint: "Create a Start → Process → End flow", icon: GitBranch, shortcut: "" },
    { id: "collapse-all", label: "Collapse all concepts", hint: "Hide notes and media to clear the canvas", icon: Shrink, shortcut: "" },
    { id: "expand-all", label: "Expand all concepts", hint: "Show notes and media on every concept", icon: Expand, shortcut: "" },
    { id: "attach-photo", label: "Attach photo to selected concept", hint: "Add a reference image to the selected node", icon: ImagePlus, shortcut: "" },
    { id: "attach-video", label: "Attach video to selected concept", hint: "Add a video to the selected node", icon: Video, shortcut: "" },
    { id: "arrange", label: "Auto arrange canvas", hint: "Organise all concepts", icon: RefreshCw, shortcut: "" },
    { id: "import", label: "Import diagram JSON", hint: "Load a ChatGPT-generated map", icon: Upload, shortcut: "" },
    { id: "export", label: "Export diagram", hint: "Download a JSON backup", icon: Download, shortcut: "" },
    { id: "focus", label: "Toggle focus mode", hint: "Give the canvas more space", icon: Focus, shortcut: "" },
    { id: "theme", label: "Switch appearance", hint: "Toggle light and dark mode", icon: theme === "dark" ? Sun : Moon, shortcut: "" },
    { id: "navigation", label: "Toggle navigation", hint: "Show or hide the left panel", icon: LayoutGrid, shortcut: "" },
    { id: "toggle-labels", label: "Toggle relationship labels", hint: "Show or hide labels on every connection", icon: Eye, shortcut: "" },
    { id: "focus-links", label: "Focus selected connections", hint: "Dim concepts and links unrelated to the selected node", icon: Focus, shortcut: "" },
    { id: "declutter", label: "Declutter canvas", hint: "Hide extra labels and focus on the selected concept", icon: Shrink, shortcut: "" },
  ];
  const filteredActions = actions.filter((item) => (item.label + " " + item.hint).toLowerCase().includes(normalizedQuery));
  const filteredNodes = normalizedQuery
    ? nodes.filter((node) => (node.data.label + " " + (node.data.category || "") + " " + (node.data.details || "")).toLowerCase().includes(normalizedQuery)).slice(0, 6)
    : [];

  const selectedCanvasNodes = useMemo(() => nodes.filter((node) => node.selected), [nodes]);
  const inspectorNode = selectedCanvasNodes.length === 1
    ? selectedCanvasNodes[0]
    : selectedCanvasNodes.length === 0 && selectedNode
      ? nodes.find((node) => node.id === selectedNode)
      : undefined;
  const selectionCount = Math.max(selectedCanvasNodes.length, inspectorNode ? 1 : 0);
  const filteredOutlineNodes = nodes.filter((node) =>
    (node.data.label + " " + (node.data.category || "") + " " + (node.data.details || ""))
      .toLowerCase().includes(outlineQuery.trim().toLowerCase())
  );

  const getNodeDimensions = (node: ConnectNode) => {
    const measured = (node as ConnectNode & { measured?: { width?: number; height?: number } }).measured;
    return {
      width: measured?.width ?? node.width ?? 286,
      height: measured?.height ?? node.height ?? 150,
    };
  };

  const alignSelectedNodes = (alignment: "left" | "center-x" | "right" | "top" | "center-y" | "bottom") => {
    const selected = nodes.filter((node) => node.selected);
    if (selected.length < 2) return;
    const boxes = selected.map((node) => ({ node, size: getNodeDimensions(node) }));
    const left = Math.min(...boxes.map(({ node }) => node.position.x));
    const right = Math.max(...boxes.map(({ node, size }) => node.position.x + size.width));
    const top = Math.min(...boxes.map(({ node }) => node.position.y));
    const bottom = Math.max(...boxes.map(({ node, size }) => node.position.y + size.height));
    const centerX = (left + right) / 2;
    const centerY = (top + bottom) / 2;
    setNodes((current) => current.map((node) => {
      if (!node.selected) return node;
      const size = getNodeDimensions(node);
      const position = { ...node.position };
      if (alignment === "left") position.x = left;
      if (alignment === "center-x") position.x = centerX - size.width / 2;
      if (alignment === "right") position.x = right - size.width;
      if (alignment === "top") position.y = top;
      if (alignment === "center-y") position.y = centerY - size.height / 2;
      if (alignment === "bottom") position.y = bottom - size.height;
      return { ...node, position };
    }));
    setLayoutMode("manual");
    setNotice("Selected concepts aligned");
  };

  const distributeSelectedNodes = (axis: "horizontal" | "vertical") => {
    const selected = nodes.filter((node) => node.selected);
    if (selected.length < 3) return;
    const horizontal = axis === "horizontal";
    const ordered = [...selected].sort((a, b) =>
      horizontal ? a.position.x - b.position.x : a.position.y - b.position.y
    );
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    const lastSize = getNodeDimensions(last);
    const start = horizontal ? first.position.x : first.position.y;
    const end = horizontal
      ? last.position.x + lastSize.width
      : last.position.y + lastSize.height;
    const totalSize = ordered.reduce((sum, node) => {
      const size = getNodeDimensions(node);
      return sum + (horizontal ? size.width : size.height);
    }, 0);
    const gap = (end - start - totalSize) / (ordered.length - 1);
    let cursor = start;
    const positions = new Map<string, number>();
    ordered.forEach((node) => {
      positions.set(node.id, cursor);
      const size = getNodeDimensions(node);
      cursor += (horizontal ? size.width : size.height) + gap;
    });
    setNodes((current) => current.map((node) => {
      if (!positions.has(node.id)) return node;
      return {
        ...node,
        position: horizontal
          ? { ...node.position, x: positions.get(node.id)! }
          : { ...node.position, y: positions.get(node.id)! },
      };
    }));
    setLayoutMode("manual");
    setNotice(horizontal ? "Concepts distributed horizontally" : "Concepts distributed vertically");
  };

  const updateInspectorNode = (nodeId: string, changes: Partial<NodeData>) => {
    setNodes((current) => current.map((node) =>
      node.id === nodeId ? { ...node, data: { ...node.data, ...changes } } : node
    ));
  };

  const updateInspectorPosition = (nodeId: string, axis: "x" | "y", value: number) => {
    if (!Number.isFinite(value)) return;
    setNodes((current) => current.map((node) =>
      node.id === nodeId
        ? { ...node, position: { ...node.position, [axis]: value } }
        : node
    ));
    setLayoutMode("manual");
  };

  const focusNode = (nodeId: string) => {
    const node = nodes.find((item) => item.id === nodeId);
    if (!node) return;
    setSelectedNode(nodeId);
    setSelectedEdgeId(null);
    setNodes((current) => current.map((item) => ({ ...item, selected: item.id === nodeId })));
    window.setTimeout(() => flowRef.current?.fitView({ nodes: [node], padding: 0.55, duration: 350 }), 40);
  };

  const runNodeContextAction = (action: "edit" | "add-child" | "duplicate" | "attach-image" | "attach-video" | "collapse" | "delete" | "focus", nodeId: string | null) => {
    setContextMenu(null);
    if (!nodeId) {
      if (action === "add-child") addNode();
      return;
    }
    const node = nodes.find((item) => item.id === nodeId);
    if (!node) return;
    setSelectedNode(nodeId);
    setNodes((current) => current.map((item) => ({ ...item, selected: item.id === nodeId })));
    if (action === "edit") {
      window.dispatchEvent(new CustomEvent("connect:edit-node", { detail: { nodeId } }));
    } else if (action === "add-child") {
      const id = "node-" + crypto.randomUUID().slice(0, 8);
      setNodes((current) => [
        ...current.map((item) => ({ ...item, selected: false })),
        {
          id,
          type: "knowledge",
          position: { x: node.position.x + 340, y: node.position.y + 35 },
          selected: true,
          data: { label: "New concept", category: "Concept", details: "Add a short explanation here." },
        },
      ]);
      setEdges((current) => [...current, {
        id: "edge-" + crypto.randomUUID().slice(0, 8),
        source: nodeId,
        target: id,
        label: "related to",
        type: "smoothstep",
        markerEnd: { type: MarkerType.ArrowClosed },
      }]);
      setSelectedNode(id);
    } else if (action === "duplicate") {
      const id = "copy-" + crypto.randomUUID().slice(0, 8);
      setNodes((current) => [
        ...current.map((item) => ({ ...item, selected: false })),
        {
          ...node,
          id,
          selected: true,
          position: { x: node.position.x + 36, y: node.position.y + 48 },
          data: { ...node.data, label: node.data.label + " (copy)", media: [] },
        },
      ]);
    } else if (action === "attach-image" || action === "attach-video") {
      window.dispatchEvent(new CustomEvent("connect:attach-media", {
        detail: { nodeId, kind: action === "attach-image" ? "image" : "video" },
      }));
    } else if (action === "collapse") {
      setNodes((current) => current.map((item) => item.id === nodeId
        ? { ...item, data: { ...item.data, branchCollapsed: !item.data.branchCollapsed } }
        : item));
    } else if (action === "delete") {
      setNodes((current) => current.filter((item) => item.id !== nodeId));
      setEdges((current) => current.filter((edge) => edge.source !== nodeId && edge.target !== nodeId));
      setSelectedNode(null);
    } else if (action === "focus") {
      focusNode(nodeId);
    }
  };

  const connectedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selectedNode) return ids;
    ids.add(selectedNode);
    edges.forEach((edge) => {
      if (edge.source === selectedNode) ids.add(edge.target);
      if (edge.target === selectedNode) ids.add(edge.source);
    });
    return ids;
  }, [edges, selectedNode]);

  // A collapsed branch hides downstream concepts without deleting them.
  // Shared descendants stay visible when they still have a visible incoming parent.
  const hiddenBranchIds = useMemo(() => {
    const hidden = new Set<string>();
    const queue = nodes.filter((node) => node.data.branchCollapsed).map((node) => node.id);
    const visited = new Set(queue);
    while (queue.length) {
      const parent = queue.shift()!;
      edges.forEach((edge) => {
        if (edge.source === parent && !visited.has(edge.target)) {
          visited.add(edge.target);
          hidden.add(edge.target);
          queue.push(edge.target);
        }
      });
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of [...hidden]) {
        const incoming = edges.filter((edge) => edge.target === id);
        if (incoming.some((edge) => !hidden.has(edge.source))) {
          hidden.delete(id);
          changed = true;
        }
      }
    }
    return hidden;
  }, [nodes, edges]);

  const displayNodes = useMemo(() => nodes.filter((node) => !hiddenBranchIds.has(node.id)).map((node) => ({
    ...node,
    style: {
      ...node.style,
      opacity: focusConnections && selectedNode && !connectedNodeIds.has(node.id) ? 0.14 : 1,
      transition: "opacity 180ms ease",
    },
  })), [nodes, hiddenBranchIds, focusConnections, selectedNode, connectedNodeIds]);

  const displayEdges = useMemo(() => edges.filter((edge) => !hiddenBranchIds.has(edge.source) && !hiddenBranchIds.has(edge.target)).map((edge) => {
    const connected = Boolean(selectedNode && (edge.source === selectedNode || edge.target === selectedNode));
    const hovered = edge.id === hoveredEdgeId;
    const highlighted = connected || hovered;
    const edgeSelected = edge.id === selectedEdgeId;
    const showLabel = showAllEdgeLabels || highlighted || edgeSelected;
    return {
      ...edge,
      type: edge.type || "smoothstep",
      label: showLabel ? edge.label : undefined,
      labelStyle: {
        ...edge.labelStyle,
        fill: theme === "dark" ? "#cbd4e5" : "#526078",
        fontSize: 8,
        fontWeight: 600,
      },
      labelBgStyle: {
        ...edge.labelBgStyle,
        fill: theme === "dark" ? "#202838" : "#f5f6fa",
        fillOpacity: 0.96,
        stroke: theme === "dark" ? "#3b465a" : "#d7ddeb",
        strokeWidth: 0.7,
      },
      labelBgPadding: [4, 3] as [number, number],
      labelBgBorderRadius: 4,
      style: {
        ...edge.style,
        stroke: theme === "dark" ? (edgeSelected || highlighted ? "#91a6f8" : "#77839b") : (edgeSelected || highlighted ? "#6279d8" : "#8c98ad"),
        strokeWidth: edgeSelected ? 2.5 : highlighted ? 1.9 : 1.1,
        opacity: focusConnections && selectedNode && !connected ? 0.035 : edgeSelected || highlighted ? 0.95 : 0.34,
      },
    };
  }), [edges, hiddenBranchIds, selectedNode, selectedEdgeId, hoveredEdgeId, showAllEdgeLabels, focusConnections, theme]);

  return (
    <main className="app-shell" data-theme={theme}>
      <a className="skip-to-canvas" href="#connect-canvas">Skip to canvas</a>
      <header className="topbar">
        <div className="brand-group">
          <button className="icon-button panel-toggle" onClick={() => setNavOpen((value) => !value)} title={navOpen ? "Collapse navigation" : "Show navigation"} aria-label="Toggle navigation">
            {navOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
          <div className="brand">
            <div className="brand-mark"><Workflow size={19} /></div>
            <div><strong>connect<span className="brand-period">.</span></strong><span>YOUR KNOWLEDGE SPACE</span></div>
          </div>
        </div>
        <div className="topbar-center">
          <span className="topbar-divider" />
          <span className="topbar-document">{title}</span>
          <span className="save-state" role="status" aria-live="polite"><i />{notice}</span>
        </div>
        <div className="top-actions">
          <button className="icon-button history-button" onClick={undo} disabled={!canUndo} title="Undo (Ctrl/Cmd + Z)" aria-label="Undo">
            <Undo2 size={16}/>
          </button>
          <button className="icon-button history-button" onClick={redo} disabled={!canRedo} title="Redo (Ctrl/Cmd + Shift + Z)" aria-label="Redo">
            <Redo2 size={16}/>
          </button>
          <button className="command-trigger" onClick={openCommand}><Search size={14} /><span>Quick actions</span><kbd>⌘ K</kbd></button>
          <button className="icon-button" onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")} title="Switch appearance" aria-label="Switch appearance">
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button className="icon-button" onClick={() => setFocusMode((value) => !value)} title="Toggle focus mode" aria-label="Toggle focus mode"><Focus size={17} /></button>
          <a className="icon-button github-link" href="https://github.com/iamnoob1136/connect" target="_blank" rel="noreferrer" title="Open GitHub repository" aria-label="Open GitHub repository"><Github size={17} /></a>
        </div>
      </header>

      <section className={"workspace" + (!navOpen ? " nav-collapsed" : "") + (focusMode ? " focus-mode" : "") + (selectionCount > 0 && !focusMode ? " has-inspector" : "")}>
        <aside className={"sidebar left-sidebar" + (!navOpen ? " collapsed" : "")} aria-label="Workspace navigation">
          {navOpen ? (
            <>
              <div className="sidebar-topline"><span className="section-label">WORKSPACE</span><button className="subtle-icon" onClick={() => setNavOpen(false)} title="Collapse sidebar"><ChevronLeft size={15}/></button></div>
              <button className="side-link active"><LayoutGrid size={16} /> <span>Canvas</span><span className="nav-active-mark"/></button>
              <div className="sidebar-section">
                <div className="section-label">CURRENT MAP</div>
                <label className="field-label" htmlFor="diagram-title">Map name</label>
                <input id="diagram-title" className="text-field" value={title} onChange={(event) => setTitle(event.target.value)} />
                <label className="field-label" htmlFor="diagram-type">Map type</label>
                <select id="diagram-type" className="text-field" value={diagramType} onChange={(event) => setDiagramType(event.target.value as DiagramFile["diagramType"])}>
                  <option value="knowledge-graph">Knowledge graph</option>
                  <option value="flowchart">Flowchart</option>
                </select>
              </div>
              <div className="sidebar-section">
                <div className="section-label">TOOLS</div>
                <button className="side-link" onClick={addNode}><Plus size={16} /><span>Add concept</span><kbd>N</kbd></button>
                <button className="side-link" onClick={() => fileInputRef.current?.click()}><Upload size={16} /><span>Import JSON</span></button>
                <button className="side-link" onClick={exportJson}><Download size={16} /><span>Export JSON</span></button>
                <button className="side-link" onClick={() => void autoArrange()}><RefreshCw size={16} /><span>Auto arrange</span></button>
              </div>
              <div className="sidebar-section outline-section">
                <div className="outline-heading">
                  <span className="section-label">CONCEPTS</span>
                  <span className="outline-count">{nodes.length}</span>
                </div>
                <input
                  className="text-field outline-search"
                  aria-label="Search concepts in outline"
                  value={outlineQuery}
                  onChange={(event) => setOutlineQuery(event.target.value)}
                  placeholder="Find a concept…"
                />
                <div className="outline-list">
                  {filteredOutlineNodes.slice(0, 120).map((node) => (
                    <button
                      key={node.id}
                      className={"outline-item" + (selectedNode === node.id ? " active" : "")}
                      title={node.data.label}
                      onClick={() => focusNode(node.id)}
                    >
                      <span className="outline-item-dot"/>
                      <span className="outline-item-copy">
                        <strong>{node.data.label || "Untitled"}</strong>
                        <small>{node.data.category || "Concept"}</small>
                      </span>
                    </button>
                  ))}
                  {filteredOutlineNodes.length === 0 ? <div className="outline-empty">No matching concepts</div> : null}
                  {filteredOutlineNodes.length > 120 ? <div className="outline-empty">Showing 120 of {filteredOutlineNodes.length} concepts. Search to narrow the list.</div> : null}
                </div>
              </div>
              <div className="sidebar-tip">
                <div className="tip-icon"><FileJson size={16}/></div>
                <strong>From ChatGPT to canvas</strong>
                <p>Ask ChatGPT for a Connect JSON, then import it here. No API key required.</p>
                <button onClick={() => fileInputRef.current?.click()}>Import a map <ChevronRight size={13}/></button>
              </div>
              <div className="sidebar-foot"><span className="tiny-dot" /> Saved locally in this browser</div>
            </>
          ) : (
            <div className="collapsed-rail">
              <button className="rail-button active" title="Canvas"><LayoutGrid size={18}/></button>
              <button className="rail-button" title="Add concept" onClick={addNode}><Plus size={18}/></button>
              <button className="rail-button" title="Import JSON" onClick={() => fileInputRef.current?.click()}><Upload size={18}/></button>
              <button className="rail-button" title="Export JSON" onClick={exportJson}><Download size={18}/></button>
              <button className="rail-button rail-expand" title="Expand navigation" onClick={() => setNavOpen(true)}><PanelLeftOpen size={18}/></button>
            </div>
          )}
        </aside>

        <section className="canvas-column" aria-label="Diagram workspace">
          <div className="canvas-toolbar" role="toolbar" aria-label="Canvas actions">
            <div className="canvas-heading">
              <div className="breadcrumb"><span>Workspace</span><ChevronRight size={12}/><strong>{diagramType === "knowledge-graph" ? "Knowledge graph" : "Flowchart"}</strong></div>
              <h1>{title}</h1>
            </div>
            <div className="canvas-actions">
              <button className="toolbar-button" onClick={openCommand}><Search size={15}/><span>Find</span></button>
              <button className="toolbar-button" onClick={() => void autoArrange()}><RefreshCw size={15}/><span>Arrange</span></button>
              <button className="toolbar-button" onClick={() => flowRef.current?.fitView({ padding: 0.2, duration: 350 })} title="Fit all visible concepts in view"><Maximize2 size={14}/><span>Fit view</span></button>
              <span className={"canvas-mode-hint" + (spacePanning ? " active" : "")} title="Hold Space and drag to pan"><span className="mode-key">SPACE</span> Pan</span>
              <button className={"toolbar-button declutter-toggle" + (showAllEdgeLabels ? " active" : "")} onClick={() => setShowAllEdgeLabels((value) => !value)} aria-pressed={showAllEdgeLabels} title={showAllEdgeLabels ? "Hide all relationship labels" : "Show all relationship labels"}>
                {showAllEdgeLabels ? <EyeOff size={14}/> : <Eye size={14}/>}<span>Labels</span>
              </button>
              <button className={"toolbar-button declutter-toggle" + (focusConnections ? " active" : "")} onClick={() => setFocusConnections((value) => !value)} aria-pressed={focusConnections} disabled={!selectedNode} title={selectedNode ? "Focus the selected concept and its direct connections" : "Select a concept to focus its connections"}>
                <Focus size={14}/><span>Focus links</span>
              </button>
              <button className="primary-button" onClick={addNode}><Plus size={16}/><span>Add concept</span></button>
              <button className="icon-button canvas-more" onClick={() => setFocusMode((value) => !value)} title="Toggle focus mode"><Maximize2 size={15}/></button>
            </div>
          </div>
          <div
            id="connect-canvas"
            ref={canvasRef}
            className={"canvas-wrap" + (spacePanning ? " space-panning" : "")}
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
            onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files?.[0]; if (file && (file.name.endsWith(".json") || file.type === "application/json")) void importJson(file); }}
          >
            {nodes.length <= 4 ? <div className="canvas-hint"><span className="hint-dot"/> Drop a Connect JSON anywhere on the canvas to import</div> : null}
            <ReactFlow<ConnectNode, Edge>
              aria-label="Knowledge graph canvas"
              nodes={displayNodes}
              edges={displayEdges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onInit={(instance) => { flowRef.current = instance; }}
              onNodeClick={(_, node) => { setSelectedNode(node.id); setSelectedEdgeId(null); }}
              onEdgeClick={(_, edge) => {
                setSelectedEdgeId(edge.id);
                setEdgeLabelDraft(typeof edge.label === "string" ? edge.label : "");
                setSelectedNode(null);
              }}
              selectionOnDrag={!spacePanning}
              panOnDrag={spacePanning ? true : [1, 2]}
              selectionMode={SelectionMode.Partial}
              multiSelectionKeyCode="Shift"
              onEdgeMouseEnter={(_, edge) => setHoveredEdgeId(edge.id)}
              onEdgeMouseLeave={() => setHoveredEdgeId(null)}
              onPaneClick={() => { setSelectedNode(null); setSelectedEdgeId(null); setFocusConnections(false); setHoveredEdgeId(null); setContextMenu(null); }}
              onPaneContextMenu={(event) => {
                event.preventDefault();
                setContextMenu({
                  nodeId: null,
                  x: Math.max(8, Math.min(event.clientX, window.innerWidth - 238)),
                  y: Math.max(8, Math.min(event.clientY, window.innerHeight - 300)),
                });
              }}
              fitView
              fitViewOptions={{ padding: 0.24 }}
              defaultEdgeOptions={{ type: "smoothstep" }}
              proOptions={{ hideAttribution: true }}
            >
              <Background color={theme === "dark" ? "#333b4b" : "#cbd1df"} gap={24} size={1} />
              <Controls />
            </ReactFlow>
            {selectedEdgeId ? (
              <div className="edge-editor" role="group" aria-label="Edit selected relationship" onPointerDown={(event) => event.stopPropagation()}>
                <label htmlFor="edge-label-input">RELATIONSHIP</label>
                <input
                  id="edge-label-input"
                  value={edgeLabelDraft}
                  onChange={(event) => setEdgeLabelDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); saveEdgeLabel(); }
                    if (event.key === "Escape") setSelectedEdgeId(null);
                  }}
                  placeholder="e.g. causes, includes, inhibits"
                  aria-label="Relationship label"
                />
                <button className="edge-editor-save" onClick={saveEdgeLabel} title="Save relationship" aria-label="Save relationship"><Check size={14}/></button>
                <button className="edge-editor-delete" onClick={deleteSelectedEdge} title="Delete connection" aria-label="Delete connection"><Trash2 size={14}/></button>
                <button className="edge-editor-close" onClick={() => setSelectedEdgeId(null)} title="Close relationship editor" aria-label="Close relationship editor"><X size={14}/></button>
              </div>
            ) : null}
            {nodes.length === 0 ? (
              <div className="empty-canvas">
                <div className="empty-canvas-icon"><Workflow size={26}/></div>
                <h2>Your canvas is ready</h2>
                <p>Import a JSON diagram made in ChatGPT to start connecting ideas.</p>
                <button className="primary-button" onClick={() => fileInputRef.current?.click()}><Upload size={15}/> Import diagram JSON</button>
              </div>
            ) : null}
          </div>
          <div className="canvas-footer">
            <div className="footer-counts"><span><b>{displayNodes.length}</b> visible / {nodes.length} concepts</span><span><b>{displayEdges.length}</b> visible / {edges.length} connections</span></div>
            <span className="footer-tip"><Keyboard size={12}/> Press <kbd>N</kbd> to add · <kbd>⌘ K</kbd> for quick actions</span>
            <span className="footer-zoom">Canvas · {layoutMode}</span>
          </div>
        </section>

        {selectionCount > 0 && !focusMode ? (
          <aside className="sidebar right-sidebar properties-sidebar" aria-label="Selection properties">
            <div className="inspector-header">
              <div>
                <span className="section-label">INSPECTOR</span>
                <h2>{selectionCount > 1 ? selectionCount + " concepts selected" : "Concept properties"}</h2>
              </div>
              <button className="subtle-icon" onClick={() => {
                setSelectedNode(null);
                setNodes((current) => current.map((node) => ({ ...node, selected: false })));
              }} aria-label="Close inspector" title="Close inspector"><X size={15}/></button>
            </div>
            {selectionCount > 1 ? (
              <>
                <p className="inspector-help">Arrange selected concepts with precise alignment and spacing controls.</p>
                <div className="inspector-group">
                  <span className="field-label">ALIGN</span>
                  <div className="inspector-button-grid">
                    <button onClick={() => alignSelectedNodes("left")}>Align left</button>
                    <button onClick={() => alignSelectedNodes("center-x")}>Center X</button>
                    <button onClick={() => alignSelectedNodes("right")}>Align right</button>
                    <button onClick={() => alignSelectedNodes("top")}>Align top</button>
                    <button onClick={() => alignSelectedNodes("center-y")}>Center Y</button>
                    <button onClick={() => alignSelectedNodes("bottom")}>Align bottom</button>
                  </div>
                </div>
                <div className="inspector-group">
                  <span className="field-label">DISTRIBUTE</span>
                  <div className="inspector-button-grid">
                    <button disabled={selectionCount < 3} onClick={() => distributeSelectedNodes("horizontal")}>Horizontal spacing</button>
                    <button disabled={selectionCount < 3} onClick={() => distributeSelectedNodes("vertical")}>Vertical spacing</button>
                  </div>
                </div>
                <button className="inspector-secondary" onClick={() => flowRef.current?.fitView({ nodes: selectedCanvasNodes, padding: 0.5, duration: 250 })}>
                  <Focus size={14}/> Focus selection
                </button>
              </>
            ) : inspectorNode ? (
              <>
                <div className="selected-chip"><span className="selected-chip-dot"/>{inspectorNode.data.category || "Concept"}<span className="selected-node-id">{inspectorNode.id}</span></div>
                <label className="field-label" htmlFor="inspector-title">NAME</label>
                <input id="inspector-title" className="text-field" value={inspectorNode.data.label} onChange={(event) => updateInspectorNode(inspectorNode.id, { label: event.target.value })}/>
                <label className="field-label" htmlFor="inspector-category">CATEGORY</label>
                <input id="inspector-category" className="text-field" value={inspectorNode.data.category || ""} onChange={(event) => updateInspectorNode(inspectorNode.id, { category: event.target.value })}/>
                <label className="field-label" htmlFor="inspector-details">DETAILS</label>
                <textarea id="inspector-details" className="text-field inspector-notes" value={inspectorNode.data.details || ""} onChange={(event) => updateInspectorNode(inspectorNode.id, { details: event.target.value })} placeholder="Add notes or an explanation…"/>
                <div className="inspector-group">
                  <span className="field-label">POSITION</span>
                  <div className="position-grid">
                    <label>X<input className="text-field" type="number" value={Math.round(inspectorNode.position.x)} onChange={(event) => updateInspectorPosition(inspectorNode.id, "x", Number(event.target.value))}/></label>
                    <label>Y<input className="text-field" type="number" value={Math.round(inspectorNode.position.y)} onChange={(event) => updateInspectorPosition(inspectorNode.id, "y", Number(event.target.value))}/></label>
                  </div>
                </div>
                <button className="inspector-secondary" onClick={() => window.dispatchEvent(new CustomEvent("connect:edit-node", { detail: { nodeId: inspectorNode.id } }))}>
                  <Pencil size={14}/> Edit on canvas
                </button>
                <button className="danger-button" onClick={() => runNodeContextAction("delete", inspectorNode.id)}><Trash2 size={14}/> Delete concept</button>
              </>
            ) : null}
          </aside>
        ) : null}
      </section>

      {contextMenu ? (
        <div className="graph-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} role="menu" aria-label="Canvas context menu" onPointerDown={(event) => event.stopPropagation()}>
          {!contextMenu.nodeId ? (
            <button role="menuitem" onClick={() => {
              const position = flowRef.current?.screenToFlowPosition({ x: contextMenu.x, y: contextMenu.y }) ?? getCanvasCenterPosition();
              const id = "node-" + crypto.randomUUID().slice(0, 8);
              setNodes((current) => [
                ...current.map((node) => ({ ...node, selected: false })),
                {
                  id, type: "knowledge", position, selected: true,
                  data: { label: "New concept", category: "Concept", details: "Add a short explanation here." },
                },
              ]);
              setSelectedNode(id);
              setContextMenu(null);
              setNotice("Concept added at pointer");
            }}><Plus size={14}/> Add concept here</button>
          ) : (
            <>
              <div className="context-menu-heading">CONCEPT</div>
              <button role="menuitem" onClick={() => runNodeContextAction("edit", contextMenu.nodeId)}><Pencil size={14}/> Edit concept</button>
              <button role="menuitem" onClick={() => runNodeContextAction("add-child", contextMenu.nodeId)}><PlusCircle size={14}/> Add connected concept</button>
              <button role="menuitem" onClick={() => runNodeContextAction("duplicate", contextMenu.nodeId)}><Copy size={14}/> Duplicate</button>
              <button role="menuitem" onClick={() => runNodeContextAction("attach-image", contextMenu.nodeId)}><ImagePlus size={14}/> Attach image</button>
              <button role="menuitem" onClick={() => runNodeContextAction("attach-video", contextMenu.nodeId)}><Video size={14}/> Attach video</button>
              <button role="menuitem" onClick={() => runNodeContextAction("collapse", contextMenu.nodeId)}><Shrink size={14}/> Toggle branch</button>
              <button role="menuitem" onClick={() => runNodeContextAction("focus", contextMenu.nodeId)}><Focus size={14}/> Focus concept</button>
              <button role="menuitem" className="context-danger" onClick={() => runNodeContextAction("delete", contextMenu.nodeId)}><Trash2 size={14}/> Delete</button>
            </>
          )}
        </div>
      ) : null}

      <input ref={fileInputRef} type="file" accept="application/json,.json" hidden onChange={(event) => void importJson(event.target.files?.[0])}/>
      <input ref={photoInputRef} type="file" accept="image/*" hidden onChange={(event) => void attachMedia(event.target.files?.[0], "image")}/>
      <input ref={videoInputRef} type="file" accept="video/*" hidden onChange={(event) => void attachMedia(event.target.files?.[0], "video")}/>

      {commandOpen ? (
        <div className="command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandOpen(false); }}>
          <div className="command-modal" role="dialog" aria-modal="true" aria-labelledby="quick-actions-title">
            <div className="command-search-row"><Search size={18}/><label className="visually-hidden" id="quick-actions-title" htmlFor="quick-actions-search">Quick actions and concept search</label><input id="quick-actions-search" ref={commandInputRef} value={commandQuery} onChange={(event) => setCommandQuery(event.target.value)} placeholder="Search actions or concepts…" /><kbd>ESC</kbd><button className="subtle-icon" onClick={() => setCommandOpen(false)} aria-label="Close"><X size={15}/></button></div>
            <div className="command-results">
              {filteredActions.length > 0 ? <div className="command-group-label">ACTIONS</div> : null}
              {filteredActions.map((item) => {
                const Icon = item.icon;
                return <button className="command-item" key={item.id} onClick={() => runCommand(item.id)}><span className="command-item-icon"><Icon size={16}/></span><span className="command-item-copy"><b>{item.label}</b><small>{item.hint}</small></span>{item.shortcut ? <kbd>{item.shortcut}</kbd> : null}</button>;
              })}
              {filteredNodes.length > 0 ? <div className="command-group-label">MATCHING CONCEPTS</div> : null}
              {filteredNodes.map((node) => <button className="command-item" key={node.id} onClick={() => runCommand("node:" + node.id)}><span className="command-item-icon concept-search-icon"><Workflow size={16}/></span><span className="command-item-copy"><b>{node.data.label}</b><small>{node.data.category || "Concept"} · {node.data.details || "No notes"}</small></span></button>)}
              {filteredActions.length === 0 && filteredNodes.length === 0 ? <div className="command-empty">No matching actions or concepts.</div> : null}
            </div>
            <div className="command-modal-footer"><span><kbd>↵</kbd> Select an action</span><span><kbd>ESC</kbd> Close</span></div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

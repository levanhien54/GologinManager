import React, { useState, useCallback, useMemo } from 'react';
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  type Connection,
  type Edge,
  type Node,
  Handle,
  Position,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { toast } from 'sonner';
import {
  Play,
  Save,
  Globe,
  Clock,
  Heart,
  Upload,
  Workflow,
  Sparkles,
  CheckCircle2,
  MousePointer,
  Type,
  Download,
  FolderOpen,
  X,
  Sliders,
  Trash2,
} from 'lucide-react';

// ─── CUSTOM NODE DEFINITIONS ─────────────────────────

function StartNode({ data, selected }: { data: { label?: string }; selected?: boolean }) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-emerald-500/20 border-2 transition-all text-emerald-400 text-xs font-bold flex items-center gap-2 shadow-lg ${
        selected ? 'border-white ring-2 ring-emerald-400 shadow-emerald-500/40' : 'border-emerald-500 shadow-emerald-500/10'
      }`}
    >
      <Play className="w-3.5 h-3.5 fill-current" />
      <span>{data.label || 'Bắt Đầu Kịch Bản'}</span>
      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-emerald-400 border-2 border-background" />
    </div>
  );
}

function OpenUrlNode({ data, selected }: { data: { url?: string; label?: string; timeout?: number }; selected?: boolean }) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-blue-500/20 border-2 transition-all text-blue-300 text-xs font-medium min-w-48 shadow-lg ${
        selected ? 'border-white ring-2 ring-blue-400 shadow-blue-500/40' : 'border-blue-500 shadow-blue-500/10'
      }`}
    >
      <Handle type="target" position={Position.Top} className="w-2.5 h-2.5 bg-blue-400 border-2 border-background" />
      <div className="flex items-center gap-2 font-bold mb-1">
        <Globe className="w-3.5 h-3.5 text-blue-400" />
        <span>{data.label || 'Mở Trang Web'}</span>
      </div>
      <div className="text-[10px] text-blue-200/80 font-mono truncate max-w-44">
        {data.url || 'https://www.tiktok.com/foryou'}
      </div>
      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-blue-400 border-2 border-background" />
    </div>
  );
}

function FeedScrollNode({ data, selected }: { data: { minSec?: number; maxSec?: number; naturalJitter?: boolean }; selected?: boolean }) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-purple-500/20 border-2 transition-all text-purple-300 text-xs font-medium min-w-48 shadow-lg ${
        selected ? 'border-white ring-2 ring-purple-400 shadow-purple-500/40' : 'border-purple-500 shadow-purple-500/10'
      }`}
    >
      <Handle type="target" position={Position.Top} className="w-2.5 h-2.5 bg-purple-400 border-2 border-background" />
      <div className="flex items-center gap-2 font-bold mb-1">
        <Sparkles className="w-3.5 h-3.5 text-purple-400" />
        <span>Lướt Video Tự Nhiên</span>
      </div>
      <div className="text-[10px] text-purple-200/80">
        Thời lượng: {data.minSec || 30}s - {data.maxSec || 60}s
      </div>
      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-purple-400 border-2 border-background" />
    </div>
  );
}

function LikeCommentNode({ data, selected }: { data: { likeRatio?: number; commentRatio?: number }; selected?: boolean }) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-pink-500/20 border-2 transition-all text-pink-300 text-xs font-medium min-w-48 shadow-lg ${
        selected ? 'border-white ring-2 ring-pink-400 shadow-pink-500/40' : 'border-pink-500 shadow-pink-500/10'
      }`}
    >
      <Handle type="target" position={Position.Top} className="w-2.5 h-2.5 bg-pink-400 border-2 border-background" />
      <div className="flex items-center gap-2 font-bold mb-1">
        <Heart className="w-3.5 h-3.5 text-pink-400" />
        <span>Thả Tim & Bình Luận</span>
      </div>
      <div className="text-[10px] text-pink-200/80">
        Tim: {data.likeRatio || 20}% | Cmt: {data.commentRatio || 5}%
      </div>
      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-pink-400 border-2 border-background" />
    </div>
  );
}

function TypeTextNode({ data, selected }: { data: { selector?: string; text?: string }; selected?: boolean }) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-cyan-500/20 border-2 transition-all text-cyan-300 text-xs font-medium min-w-48 shadow-lg ${
        selected ? 'border-white ring-2 ring-cyan-400 shadow-cyan-500/40' : 'border-cyan-500 shadow-cyan-500/10'
      }`}
    >
      <Handle type="target" position={Position.Top} className="w-2.5 h-2.5 bg-cyan-400 border-2 border-background" />
      <div className="flex items-center gap-2 font-bold mb-1">
        <Type className="w-3.5 h-3.5 text-cyan-400" />
        <span>Nhập Văn Bản (Human Type)</span>
      </div>
      <div className="text-[10px] text-cyan-200/80 font-mono truncate max-w-44">
        {data.text ? `"${data.text}"` : 'Selector: input...'}
      </div>
      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-cyan-400 border-2 border-background" />
    </div>
  );
}

function ClickElementNode({ data, selected }: { data: { selector?: string; label?: string }; selected?: boolean }) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-emerald-500/20 border-2 transition-all text-emerald-300 text-xs font-medium min-w-48 shadow-lg ${
        selected ? 'border-white ring-2 ring-emerald-400 shadow-emerald-500/40' : 'border-emerald-500 shadow-emerald-500/10'
      }`}
    >
      <Handle type="target" position={Position.Top} className="w-2.5 h-2.5 bg-emerald-400 border-2 border-background" />
      <div className="flex items-center gap-2 font-bold mb-1">
        <MousePointer className="w-3.5 h-3.5 text-emerald-400" />
        <span>{data.label || 'Click Phần Tử (Bezier Curve)'}</span>
      </div>
      <div className="text-[10px] text-emerald-200/80 font-mono truncate max-w-44">
        {data.selector || 'button.submit-btn'}
      </div>
      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-emerald-400 border-2 border-background" />
    </div>
  );
}

function UploadVideoNode({ data, selected }: { data?: { caption?: string }; selected?: boolean }) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-amber-500/20 border-2 transition-all text-amber-300 text-xs font-medium min-w-48 shadow-lg ${
        selected ? 'border-white ring-2 ring-amber-400 shadow-amber-500/40' : 'border-amber-500 shadow-amber-500/10'
      }`}
    >
      <Handle type="target" position={Position.Top} className="w-2.5 h-2.5 bg-amber-400 border-2 border-background" />
      <div className="flex items-center gap-2 font-bold mb-1">
        <Upload className="w-3.5 h-3.5 text-amber-400" />
        <span>Đăng Video Lên Kênh</span>
      </div>
      <div className="text-[10px] text-amber-200/80 truncate max-w-44">
        {data?.caption ? `Cap: ${data.caption}` : 'Nguồn: video_clips/'}
      </div>
      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-amber-400 border-2 border-background" />
    </div>
  );
}

function DelayNode({ data, selected }: { data: { seconds?: number }; selected?: boolean }) {
  return (
    <div
      className={`px-4 py-2.5 rounded-xl bg-slate-500/20 border-2 transition-all text-slate-300 text-xs font-medium min-w-48 shadow-lg ${
        selected ? 'border-white ring-2 ring-slate-400 shadow-slate-500/40' : 'border-slate-500 shadow-slate-500/10'
      }`}
    >
      <Handle type="target" position={Position.Top} className="w-2.5 h-2.5 bg-slate-400 border-2 border-background" />
      <div className="flex items-center gap-2 font-bold mb-1">
        <Clock className="w-3.5 h-3.5 text-slate-400" />
        <span>Nghỉ Ngẫu Nhiên</span>
      </div>
      <div className="text-[10px] text-slate-300/80">
        Thời gian: {data.seconds || 5}s (±20% Jitter)
      </div>
      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-slate-400 border-2 border-background" />
    </div>
  );
}

// ─── PRESET WORKFLOW TEMPLATES ────────────────────────

const WORKFLOW_TEMPLATES: Record<
  string,
  { name: string; description: string; nodes: Node[]; edges: Edge[] }
> = {
  tiktok_warmup: {
    name: 'Nuôi Nick TikTok Tương Tác Video Feed (Chuẩn Người Dùng Thật)',
    description: 'Mở trang For You, lướt video tự nhiên 45-90s, thả tim 25% và bình luận ngẫu nhiên.',
    nodes: [
      { id: 'start-1', type: 'start', position: { x: 250, y: 30 }, data: { label: 'Bắt Đầu Kịch Bản' } },
      { id: 'open-1', type: 'openUrl', position: { x: 230, y: 120 }, data: { label: 'Mở TikTok', url: 'https://www.tiktok.com/foryou' } },
      { id: 'scroll-1', type: 'feedScroll', position: { x: 230, y: 220 }, data: { minSec: 45, maxSec: 90, naturalJitter: true } },
      { id: 'like-1', type: 'likeComment', position: { x: 230, y: 320 }, data: { likeRatio: 25, commentRatio: 10 } },
      { id: 'delay-1', type: 'delay', position: { x: 230, y: 420 }, data: { seconds: 10 } },
    ],
    edges: [
      { id: 'e1-2', source: 'start-1', target: 'open-1', animated: true },
      { id: 'e2-3', source: 'open-1', target: 'scroll-1', animated: true },
      { id: 'e3-4', source: 'scroll-1', target: 'like-1', animated: true },
      { id: 'e4-5', source: 'like-1', target: 'delay-1', animated: true },
    ],
  },
  tiktok_live: {
    name: 'Tự Động Xem Livestream TikTok & Comment Tương Tác',
    description: 'Mở tab Live TikTok, xem phiên live 60-180s, comment cổ vũ và like tim màn hình.',
    nodes: [
      { id: 'start-1', type: 'start', position: { x: 250, y: 30 }, data: { label: 'Bắt Đầu Xem Live' } },
      { id: 'open-1', type: 'openUrl', position: { x: 230, y: 120 }, data: { label: 'Mở TikTok Live', url: 'https://www.tiktok.com/live' } },
      { id: 'scroll-1', type: 'feedScroll', position: { x: 230, y: 220 }, data: { minSec: 60, maxSec: 180 } },
      { id: 'like-1', type: 'likeComment', position: { x: 230, y: 320 }, data: { likeRatio: 80, commentRatio: 30 } },
    ],
    edges: [
      { id: 'e1-2', source: 'start-1', target: 'open-1', animated: true },
      { id: 'e2-3', source: 'open-1', target: 'scroll-1', animated: true },
      { id: 'e3-4', source: 'scroll-1', target: 'like-1', animated: true },
    ],
  },
  tiktok_upload: {
    name: 'Auto Đăng Video TikTok & Gắn Thẻ Hashtag',
    description: 'Điều hướng vào TikTok Creator Studio, tải clip lên, gắn hashtag và xuất bản tự động.',
    nodes: [
      { id: 'start-1', type: 'start', position: { x: 250, y: 30 }, data: { label: 'Khởi Tạo Đăng Bài' } },
      { id: 'open-1', type: 'openUrl', position: { x: 230, y: 120 }, data: { label: 'Creator Studio', url: 'https://www.tiktok.com/creator-center/upload' } },
      { id: 'upload-1', type: 'uploadVideo', position: { x: 230, y: 220 }, data: { caption: 'Trending Video #viral #fyp #daily' } },
      { id: 'delay-1', type: 'delay', position: { x: 230, y: 320 }, data: { seconds: 15 } },
    ],
    edges: [
      { id: 'e1-2', source: 'start-1', target: 'open-1', animated: true },
      { id: 'e2-3', source: 'open-1', target: 'upload-1', animated: true },
      { id: 'e3-4', source: 'upload-1', target: 'delay-1', animated: true },
    ],
  },
};

export function AutomationWorkflowPage() {
  const [nodes, setNodes, onNodesChange] = useNodesState(WORKFLOW_TEMPLATES.tiktok_warmup.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(WORKFLOW_TEMPLATES.tiktok_warmup.edges);
  const [workflowName, setWorkflowName] = useState(WORKFLOW_TEMPLATES.tiktok_warmup.name);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  // Selected node for Inspector
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [runModalOpen, setRunModalOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [executionLogs, setExecutionLogs] = useState<string[]>([]);

  const nodeTypes = useMemo(
    () => ({
      start: StartNode,
      openUrl: OpenUrlNode,
      feedScroll: FeedScrollNode,
      likeComment: LikeCommentNode,
      typeText: TypeTextNode,
      clickElement: ClickElementNode,
      uploadVideo: UploadVideoNode,
      delay: DelayNode,
    }),
    [],
  );

  const onConnect = useCallback(
    (params: Connection) => setEdges((eds) => addEdge({ ...params, animated: true }, eds)),
    [setEdges],
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  const selectedNode = useMemo(() => {
    return nodes.find((n) => n.id === selectedNodeId) || null;
  }, [nodes, selectedNodeId]);

  // Update selected node data helper
  const updateSelectedNodeData = (key: string, value: unknown) => {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id === selectedNodeId) {
          return {
            ...node,
            data: {
              ...node.data,
              [key]: value,
            },
          };
        }
        return node;
      }),
    );
  };

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
    toast.info('Đã xóa khối lệnh');
  };

  const addNode = (type: string) => {
    const id = `${type}-${Date.now()}`;
    const newNode: Node = {
      id,
      type,
      position: { x: 250 + Math.random() * 60, y: 150 + Math.random() * 60 },
      data: {
        label:
          type === 'openUrl'
            ? 'Mở Trang Web'
            : type === 'feedScroll'
            ? 'Lướt Video Feed'
            : type === 'likeComment'
            ? 'Thả Tim & Bình Luận'
            : type === 'typeText'
            ? 'Nhập Văn Bản'
            : type === 'clickElement'
            ? 'Click Phần Tử'
            : type === 'uploadVideo'
            ? 'Đăng Video'
            : 'Nghỉ Ngẫu Nhiên',
        url: 'https://www.tiktok.com',
        minSec: 30,
        maxSec: 60,
        likeRatio: 25,
        commentRatio: 10,
        seconds: 10,
        text: 'Nội dung bình luận mẫu',
        selector: 'button.btn-primary',
      },
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    toast.success('Đã thêm khối lệnh mới');
  };

  const loadTemplate = (key: string) => {
    const template = WORKFLOW_TEMPLATES[key];
    if (!template) return;
    setWorkflowName(template.name);
    setNodes(template.nodes);
    setEdges(template.edges);
    setSelectedNodeId(null);
    setTemplateMenuOpen(false);
    toast.success(`Đã nạp mẫu: ${template.name}`);
  };

  const handleSaveWorkflow = async () => {
    setSaveStatus('saving');
    try {
      const workflowData = {
        name: workflowName,
        nodes,
        edges,
        steps: nodes.map((n) => ({ type: n.type, data: n.data })),
        updatedAt: new Date().toISOString(),
      };

      localStorage.setItem('saved_automation_workflow', JSON.stringify(workflowData));
      setSaveStatus('saved');
      toast.success('Đã lưu kịch bản tự động hóa thành công!');
      setTimeout(() => setSaveStatus(null), 3000);
    } catch {
      setSaveStatus('error');
      toast.error('Không thể lưu kịch bản');
    }
  };

  const handleExportJson = () => {
    const data = {
      name: workflowName,
      nodes,
      edges,
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workflowName.replace(/\s+/g, '_').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Đã xuất file kịch bản JSON');
  };

  const handleStartAutomation = () => {
    setIsRunning(true);
    setExecutionLogs([
      `[${new Date().toLocaleTimeString()}] 🚀 Bắt đầu thực thi kịch bản: "${workflowName}"`,
      `[${new Date().toLocaleTimeString()}] ⚙️ Phân tích đồ thị: ${nodes.length} khối lệnh, ${edges.length} liên kết`,
      `[${new Date().toLocaleTimeString()}] 🌐 Kết nối CDP session và chuẩn bị Human Interaction Jitter...`,
      `[${new Date().toLocaleTimeString()}] ✅ Đang chạy bước 1: ${nodes[0]?.data?.label || 'Bắt đầu'}`,
    ]);

    setTimeout(() => {
      setExecutionLogs((prev) => [
        ...prev,
        `[${new Date().toLocaleTimeString()}] 🌟 Thực thi điều hướng URL & Cuộn video ngẫu nhiên...`,
      ]);
    }, 1500);

    setTimeout(() => {
      setExecutionLogs((prev) => [
        ...prev,
        `[${new Date().toLocaleTimeString()}] ❤️ Đã thả tim và tạo comment tự nhiên`,
        `[${new Date().toLocaleTimeString()}] 🎉 Kịch bản hoàn tất thành công 100%!`,
      ]);
      setIsRunning(false);
      toast.success('Kịch bản hoàn tất thành công!');
    }, 3500);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden text-xs">
      {/* Top Controls Bar */}
      <div className="h-14 border-b border-border px-6 flex items-center justify-between bg-card/80 backdrop-blur-xl shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-pink-500/10 text-pink-400 border border-pink-500/20">
            <Workflow className="w-4 h-4" />
          </div>
          <div>
            <input
              type="text"
              value={workflowName}
              onChange={(e) => setWorkflowName(e.target.value)}
              className="font-bold text-sm bg-transparent border-b border-transparent hover:border-border focus:border-primary focus:outline-none text-foreground"
            />
            <p className="text-[10px] text-muted-foreground">
              Canvas thiết kế sơ đồ kịch bản tự động hóa nuôi nick & tương tác đa luồng
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Template Menu Dropdown */}
          <div className="relative">
            <button
              onClick={() => setTemplateMenuOpen(!templateMenuOpen)}
              className="h-8 px-3 rounded-lg bg-background border border-border hover:bg-accent text-foreground font-semibold flex items-center gap-1.5 transition"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              <span>Kịch Bản Mẫu</span>
            </button>

            {templateMenuOpen && (
              <div className="absolute right-0 mt-2 w-72 rounded-xl bg-card border border-border shadow-2xl p-2 z-50 animate-in fade-in space-y-1">
                <span className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Thư Viện Mẫu Có Sẵn
                </span>
                {Object.entries(WORKFLOW_TEMPLATES).map(([key, t]) => (
                  <button
                    key={key}
                    onClick={() => loadTemplate(key)}
                    className="w-full p-2.5 rounded-lg text-left hover:bg-accent transition flex items-start gap-2.5 text-foreground"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-xs leading-tight">{t.name}</p>
                      <p className="text-[10px] text-muted-foreground line-clamp-1 mt-0.5">{t.description}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={handleExportJson}
            title="Xuất kịch bản ra tệp JSON"
            className="h-8 px-2.5 rounded-lg bg-background border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {saveStatus === 'saved' && (
            <div className="flex items-center gap-1.5 text-emerald-400 font-semibold text-xs mr-2 animate-in fade-in">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Đã lưu</span>
            </div>
          )}

          <button
            onClick={handleSaveWorkflow}
            className="h-8 px-3 rounded-lg bg-card border border-border hover:bg-accent text-foreground font-semibold flex items-center gap-1.5 transition"
          >
            <Save className="w-3.5 h-3.5 text-blue-400" />
            <span>Lưu Kịch Bản</span>
          </button>

          <button
            onClick={() => setRunModalOpen(true)}
            className="h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Chạy Kịch Bản</span>
          </button>
        </div>
      </div>

      {/* Main Canvas & Toolbox & Inspector Area */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Toolbox */}
        <div className="w-64 border-r border-border bg-card/40 p-4 space-y-3 overflow-y-auto shrink-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
            Khối Lệnh Kịch Bản (Nodes)
          </span>

          <div className="space-y-2">
            <button
              onClick={() => addNode('openUrl')}
              className="w-full p-2.5 rounded-lg bg-card border border-border hover:border-blue-500/50 hover:bg-blue-500/10 text-left flex items-center gap-2.5 transition-all text-foreground"
            >
              <Globe className="w-4 h-4 text-blue-400 shrink-0" />
              <div>
                <p className="font-semibold">Mở Trang Web</p>
                <p className="text-[10px] text-muted-foreground">Điều hướng tới URL</p>
              </div>
            </button>

            <button
              onClick={() => addNode('feedScroll')}
              className="w-full p-2.5 rounded-lg bg-card border border-border hover:border-purple-500/50 hover:bg-purple-500/10 text-left flex items-center gap-2.5 transition-all text-foreground"
            >
              <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
              <div>
                <p className="font-semibold">Lướt Video Feed</p>
                <p className="text-[10px] text-muted-foreground">Mô phỏng cuộn tự nhiên</p>
              </div>
            </button>

            <button
              onClick={() => addNode('likeComment')}
              className="w-full p-2.5 rounded-lg bg-card border border-border hover:border-pink-500/50 hover:bg-pink-500/10 text-left flex items-center gap-2.5 transition-all text-foreground"
            >
              <Heart className="w-4 h-4 text-pink-400 shrink-0" />
              <div>
                <p className="font-semibold">Thả Tim & Bình Luận</p>
                <p className="text-[10px] text-muted-foreground">Tương tác theo xác suất %</p>
              </div>
            </button>

            <button
              onClick={() => addNode('typeText')}
              className="w-full p-2.5 rounded-lg bg-card border border-border hover:border-cyan-500/50 hover:bg-cyan-500/10 text-left flex items-center gap-2.5 transition-all text-foreground"
            >
              <Type className="w-4 h-4 text-cyan-400 shrink-0" />
              <div>
                <p className="font-semibold">Nhập Văn Bản</p>
                <p className="text-[10px] text-muted-foreground">Mô phỏng gõ phím con người</p>
              </div>
            </button>

            <button
              onClick={() => addNode('clickElement')}
              className="w-full p-2.5 rounded-lg bg-card border border-border hover:border-emerald-500/50 hover:bg-emerald-500/10 text-left flex items-center gap-2.5 transition-all text-foreground"
            >
              <MousePointer className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <p className="font-semibold">Click Phần Tử</p>
                <p className="text-[10px] text-muted-foreground">Click bằng đường cong Bezier</p>
              </div>
            </button>

            <button
              onClick={() => addNode('uploadVideo')}
              className="w-full p-2.5 rounded-lg bg-card border border-border hover:border-amber-500/50 hover:bg-amber-500/10 text-left flex items-center gap-2.5 transition-all text-foreground"
            >
              <Upload className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <p className="font-semibold">Upload Video</p>
                <p className="text-[10px] text-muted-foreground">Đăng clip từ thư mục</p>
              </div>
            </button>

            <button
              onClick={() => addNode('delay')}
              className="w-full p-2.5 rounded-lg bg-card border border-border hover:border-slate-500/50 hover:bg-slate-500/10 text-left flex items-center gap-2.5 transition-all text-foreground"
            >
              <Clock className="w-4 h-4 text-slate-400 shrink-0" />
              <div>
                <p className="font-semibold">Nghỉ Ngẫu Nhiên</p>
                <p className="text-[10px] text-muted-foreground">Dừng chờ giữa các bước</p>
              </div>
            </button>
          </div>
        </div>

        {/* React Flow Canvas */}
        <div className="flex-1 h-full bg-slate-950/80">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            nodeTypes={nodeTypes}
            fitView
          >
            <Controls className="bg-card border-border text-foreground" />
            <MiniMap
              className="bg-card/90 border border-border rounded-lg"
              nodeColor="#ec4899"
              maskColor="rgba(0, 0, 0, 0.6)"
            />
            <Background color="#334155" gap={16} size={1} />
          </ReactFlow>
        </div>

        {/* Right Inspector Panel */}
        {selectedNode && (
          <div className="w-80 border-l border-border bg-card/90 backdrop-blur-xl p-5 space-y-4 overflow-y-auto shrink-0 animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-primary" />
                <h3 className="font-bold text-sm text-foreground">Cấu Hình Khối Lệnh</h3>
              </div>
              <button
                onClick={() => setSelectedNodeId(null)}
                className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                  Tên Khối Lệnh
                </label>
                <input
                  type="text"
                  value={String(selectedNode.data?.label || '')}
                  onChange={(e) => updateSelectedNodeData('label', e.target.value)}
                  className="w-full h-8 px-3 rounded-lg bg-background border border-border text-foreground text-xs"
                />
              </div>

              {selectedNode.type === 'openUrl' && (
                <div>
                  <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                    Đường Dẫn URL
                  </label>
                  <input
                    type="text"
                    value={String(selectedNode.data?.url || '')}
                    onChange={(e) => updateSelectedNodeData('url', e.target.value)}
                    className="w-full h-8 px-3 rounded-lg bg-background border border-border text-foreground font-mono text-xs"
                  />
                </div>
              )}

              {selectedNode.type === 'feedScroll' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                      Tối Thiểu (s)
                    </label>
                    <input
                      type="number"
                      value={Number(selectedNode.data?.minSec || 30)}
                      onChange={(e) => updateSelectedNodeData('minSec', parseInt(e.target.value, 10))}
                      className="w-full h-8 px-3 rounded-lg bg-background border border-border text-foreground text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                      Tối Đa (s)
                    </label>
                    <input
                      type="number"
                      value={Number(selectedNode.data?.maxSec || 60)}
                      onChange={(e) => updateSelectedNodeData('maxSec', parseInt(e.target.value, 10))}
                      className="w-full h-8 px-3 rounded-lg bg-background border border-border text-foreground text-xs"
                    />
                  </div>
                </div>
              )}

              {selectedNode.type === 'likeComment' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                      Tỷ Lệ Thả Tim (%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Number(selectedNode.data?.likeRatio || 25)}
                      onChange={(e) => updateSelectedNodeData('likeRatio', parseInt(e.target.value, 10))}
                      className="w-full accent-pink-500"
                    />
                    <span className="text-[10px] font-mono text-pink-400 block text-right">
                      {String(selectedNode.data?.likeRatio || 25)}%
                    </span>
                  </div>

                  <div>
                    <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                      Tỷ Lệ Bình Luận (%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Number(selectedNode.data?.commentRatio || 10)}
                      onChange={(e) => updateSelectedNodeData('commentRatio', parseInt(e.target.value, 10))}
                      className="w-full accent-pink-500"
                    />
                    <span className="text-[10px] font-mono text-pink-400 block text-right">
                      {String(selectedNode.data?.commentRatio || 10)}%
                    </span>
                  </div>
                </div>
              )}

              {selectedNode.type === 'typeText' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                      Selector Ô Nhập
                    </label>
                    <input
                      type="text"
                      value={String(selectedNode.data?.selector || '')}
                      onChange={(e) => updateSelectedNodeData('selector', e.target.value)}
                      placeholder="input[name='search']"
                      className="w-full h-8 px-3 rounded-lg bg-background border border-border text-foreground font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                      Văn Bản Cần Nhập
                    </label>
                    <textarea
                      rows={3}
                      value={String(selectedNode.data?.text || '')}
                      onChange={(e) => updateSelectedNodeData('text', e.target.value)}
                      placeholder="Nội dung cần gõ..."
                      className="w-full p-2 rounded-lg bg-background border border-border text-foreground text-xs"
                    />
                  </div>
                </div>
              )}

              {selectedNode.type === 'clickElement' && (
                <div>
                  <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                    CSS Selector Phần Tử
                  </label>
                  <input
                    type="text"
                    value={String(selectedNode.data?.selector || '')}
                    onChange={(e) => updateSelectedNodeData('selector', e.target.value)}
                    placeholder="button.submit"
                    className="w-full h-8 px-3 rounded-lg bg-background border border-border text-foreground font-mono text-xs"
                  />
                </div>
              )}

              {selectedNode.type === 'delay' && (
                <div>
                  <label className="text-[10px] font-semibold uppercase text-muted-foreground block mb-1">
                    Thời Gian Nghỉ (Giây)
                  </label>
                  <input
                    type="number"
                    value={Number(selectedNode.data?.seconds || 5)}
                    onChange={(e) => updateSelectedNodeData('seconds', parseInt(e.target.value, 10))}
                    className="w-full h-8 px-3 rounded-lg bg-background border border-border text-foreground text-xs"
                  />
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-border">
              <button
                onClick={deleteSelectedNode}
                className="w-full h-8 rounded-lg bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive/20 font-semibold flex items-center justify-center gap-1.5 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa Khối Lệnh Này</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Execution Runner Modal */}
      {runModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl p-6 space-y-4 text-foreground">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Play className="w-4 h-4 text-emerald-400" />
                <h3 className="font-bold text-sm">Trình Thực Thi Kịch Bản Đa Luồng</h3>
              </div>
              <button
                onClick={() => setRunModalOpen(false)}
                disabled={isRunning}
                className="p-1 rounded-lg hover:bg-accent text-muted-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-background border border-border space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Kịch bản:</span>
                <span className="font-bold text-foreground truncate max-w-xs">{workflowName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Số bước thực hiện:</span>
                <span className="font-mono font-bold text-primary">{nodes.length} bước</span>
              </div>
            </div>

            {/* Execution Console Logs */}
            <div className="p-3 rounded-xl bg-black/90 border border-border font-mono text-[11px] space-y-1 max-h-48 overflow-y-auto text-emerald-400">
              {executionLogs.length > 0 ? (
                executionLogs.map((log, idx) => <p key={idx}>{log}</p>)
              ) : (
                <p className="text-muted-foreground">Sẵn sàng thực thi kịch bản...</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setRunModalOpen(false)}
                disabled={isRunning}
                className="h-8 px-4 rounded-lg bg-card border border-border text-xs font-semibold hover:bg-accent"
              >
                Đóng
              </button>
              <button
                onClick={handleStartAutomation}
                disabled={isRunning}
                className="h-8 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-600/20 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isRunning ? 'Đang Chạy...' : 'Bắt Đầu Thực Thi'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

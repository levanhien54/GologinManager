import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Play,
  Square,
  LayoutGrid,
  Trash2,
  Download,
  Shield,
  Settings,
  Activity,
  Layers,
  MousePointerClick,
  Users,
  Sparkles,
  ArrowRight,
  Database,
} from 'lucide-react';
import type { ProfileItem } from '../App';

interface CommandItem {
  id: string;
  title: string;
  subtitle?: string;
  category: 'NAVIGATION' | 'ACTIONS' | 'LAYOUT' | 'PROFILES';
  icon: React.ReactNode;
  shortcut?: string;
  action: () => void;
}

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  profiles: ProfileItem[];
  onNavigateTab: (tab: string) => void;
  onToggleProfile: (profile: ProfileItem) => void;
  onArrangeGrid: (cols: number, rows: number) => void;
  onPurgeCache: () => void;
  onExportExcel: () => void;
  onOpenSynchronizer: () => void;
  onOpenSessionMonitor: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  profiles,
  onNavigateTab,
  onToggleProfile,
  onArrangeGrid,
  onPurgeCache,
  onExportExcel,
  onOpenSynchronizer,
  onOpenSessionMonitor,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const commands = useMemo<CommandItem[]>(() => {
    const staticCommands: CommandItem[] = [
      // Actions
      {
        id: 'action-sync',
        title: 'Bật Đồng Bộ Chuột & Phím (Synchronizer)',
        subtitle: 'Đồng bộ thao tác chuột sinh học ±2px sang các profile khác',
        category: 'ACTIONS',
        icon: <MousePointerClick className="w-4 h-4 text-pink-400" />,
        shortcut: 'Ctrl+Shift+S',
        action: () => {
          onOpenSynchronizer();
          onClose();
        },
      },
      {
        id: 'action-monitor',
        title: 'Mở Lưới Giám Sát Trực Tiếp (Live Monitor Grid)',
        subtitle: 'Xem ảnh chụp màn hình thu nhỏ toàn bộ profile đang chạy',
        category: 'ACTIONS',
        icon: <Activity className="w-4 h-4 text-emerald-400" />,
        shortcut: 'Ctrl+Shift+M',
        action: () => {
          onOpenSessionMonitor();
          onClose();
        },
      },
      {
        id: 'action-purge',
        title: 'Dọn Rác Cache Ổ Cứng (Purge Disk Cache)',
        subtitle: 'Giải phóng dung lượng ổ cứng an toàn không mất cookies',
        category: 'ACTIONS',
        icon: <Trash2 className="w-4 h-4 text-amber-400" />,
        shortcut: 'Ctrl+Shift+P',
        action: () => {
          onPurgeCache();
          onClose();
        },
      },
      {
        id: 'action-export',
        title: 'Xuất Danh Sách Ra File Excel',
        subtitle: 'Xuất toàn bộ thông tin profile & TikTok stats ra file .xlsx',
        category: 'ACTIONS',
        icon: <Download className="w-4 h-4 text-blue-400" />,
        shortcut: 'Ctrl+Shift+E',
        action: () => {
          onExportExcel();
          onClose();
        },
      },

      // Window Layouts
      {
        id: 'layout-2x2',
        title: 'Sắp Xếp Cửa Sổ Lưới 2x2 (4 Profile)',
        subtitle: 'Tự động dàn đều 4 cửa sổ Orbita trên màn hình',
        category: 'LAYOUT',
        icon: <LayoutGrid className="w-4 h-4 text-indigo-400" />,
        shortcut: 'Ctrl+Shift+2',
        action: () => {
          onArrangeGrid(2, 2);
          onClose();
        },
      },
      {
        id: 'layout-3x3',
        title: 'Sắp Xếp Cửa Sổ Lưới 3x3 (9 Profile)',
        subtitle: 'Tự động dàn đều 9 cửa sổ Orbita trên màn hình',
        category: 'LAYOUT',
        icon: <LayoutGrid className="w-4 h-4 text-indigo-400" />,
        shortcut: 'Ctrl+Shift+3',
        action: () => {
          onArrangeGrid(3, 3);
          onClose();
        },
      },
      {
        id: 'layout-4x4',
        title: 'Sắp Xếp Cửa Sổ Lưới 4x4 (16 Profile)',
        subtitle: 'Tự động dàn đều 16 cửa sổ Orbita trên màn hình',
        category: 'LAYOUT',
        icon: <LayoutGrid className="w-4 h-4 text-indigo-400" />,
        shortcut: 'Ctrl+Shift+4',
        action: () => {
          onArrangeGrid(4, 4);
          onClose();
        },
      },

      // Navigation
      {
        id: 'nav-workspace',
        title: 'Chuyển Đến: Không Gian Làm Việc (Workspace)',
        category: 'NAVIGATION',
        icon: <Layers className="w-4 h-4 text-cyan-400" />,
        action: () => {
          onNavigateTab('workspace');
          onClose();
        },
      },
      {
        id: 'nav-proxies',
        title: 'Chuyển Đến: Quản Lý Proxy Pool',
        category: 'NAVIGATION',
        icon: <Shield className="w-4 h-4 text-purple-400" />,
        action: () => {
          onNavigateTab('proxies');
          onClose();
        },
      },
      {
        id: 'nav-users',
        title: 'Chuyển Đến: Phân Quyền Người Dùng (RBAC)',
        category: 'NAVIGATION',
        icon: <Users className="w-4 h-4 text-orange-400" />,
        action: () => {
          onNavigateTab('users');
          onClose();
        },
      },
      {
        id: 'nav-gologin',
        title: 'Chuyển Đến: GoLogin Master Pool',
        category: 'NAVIGATION',
        icon: <Database className="w-4 h-4 text-rose-400" />,
        action: () => {
          onNavigateTab('gologin-accounts');
          onClose();
        },
      },
      {
        id: 'nav-settings',
        title: 'Chuyển Đến: Cài Đặt Hệ Thống',
        category: 'NAVIGATION',
        icon: <Settings className="w-4 h-4 text-slate-400" />,
        action: () => {
          onNavigateTab('settings');
          onClose();
        },
      },
    ];

    // Profiles search items
    const profileCommands: CommandItem[] = profiles.map((p) => {
      const isRunning = Boolean(p.sessionLock);
      return {
        id: `profile-${p.id}`,
        title: `${p.name} ${isRunning ? '(🟢 Đang Chạy)' : '(⚪ Đã Dừng)'}`,
        subtitle: `Proxy: ${p.proxy ? `${p.proxy.host}:${p.proxy.port}` : 'Trực tiếp (Direct)'} · OS: ${p.os?.toUpperCase() || 'WIN'} · ${p.tags?.join(', ') || ''}`,
        category: 'PROFILES',
        icon: isRunning ? (
          <Square className="w-4 h-4 text-rose-400 fill-rose-400/20" />
        ) : (
          <Play className="w-4 h-4 text-emerald-400 fill-emerald-400/20" />
        ),
        shortcut: isRunning ? 'Dừng' : 'Mở',
        action: () => {
          onToggleProfile(p);
          onClose();
        },
      };
    });

    return [...staticCommands, ...profileCommands];
  }, [profiles, onNavigateTab, onToggleProfile, onArrangeGrid, onPurgeCache, onExportExcel, onOpenSynchronizer, onOpenSessionMonitor, onClose]);

  const filteredCommands = useMemo(() => {
    if (!query.trim()) return commands.slice(0, 12);
    const q = query.toLowerCase();
    return commands.filter((c) =>
      c.title.toLowerCase().includes(q) || (c.subtitle && c.subtitle.toLowerCase().includes(q))
    ).slice(0, 20);
  }, [commands, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [filteredCommands]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < filteredCommands.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : filteredCommands.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredCommands[selectedIndex];
      if (target) target.action();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/70 backdrop-blur-md animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-800 bg-slate-950/60">
          <Search className="w-5 h-5 text-indigo-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder="Tìm kiếm profile, tác vụ, sắp xếp cửa sổ hoặc chuyển trang... (Nhấn Esc để đóng)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            className="flex-1 bg-transparent border-0 text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-mono font-semibold text-slate-400 bg-slate-800 border border-slate-700 rounded-md">
            ESC
          </kbd>
        </div>

        {/* Command List */}
        <div className="max-h-[380px] overflow-y-auto p-2 space-y-1">
          {filteredCommands.length === 0 ? (
            <div className="py-12 text-center text-slate-500">
              <Sparkles className="w-8 h-8 mx-auto mb-2 opacity-30 text-indigo-400" />
              <p className="text-xs">Không tìm thấy lệnh hoặc profile nào khớp với "{query}"</p>
            </div>
          ) : (
            filteredCommands.map((cmd, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={cmd.id}
                  onClick={cmd.action}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-indigo-600/20 border border-indigo-500/40 text-white'
                      : 'hover:bg-slate-800/60 text-slate-300 border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`p-2 rounded-lg ${isSelected ? 'bg-indigo-500/30' : 'bg-slate-800'}`}>
                      {cmd.icon}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate leading-tight">{cmd.title}</p>
                      {cmd.subtitle && (
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">{cmd.subtitle}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    {cmd.shortcut && (
                      <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-slate-800/80 text-slate-400 border border-slate-700/60">
                        {cmd.shortcut}
                      </span>
                    )}
                    {isSelected && <ArrowRight className="w-3.5 h-3.5 text-indigo-400" />}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Cheatsheet */}
        <div className="px-4 py-2 bg-slate-950/80 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 font-mono">
          <div className="flex items-center gap-3">
            <span>↑↓ Di chuyển</span>
            <span>↵ Chọn</span>
            <span>ESC Đóng</span>
          </div>
          <span>GologinManager Enterprise Quick Command</span>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { Keyboard, X, Sparkles } from 'lucide-react';

interface HotkeysHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HotkeysHelpModal: React.FC<HotkeysHelpModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const hotkeys = [
    {
      combo: ['Ctrl', 'Shift', 'G'],
      title: 'Tự Động Chia Lưới Cửa Sổ (Auto Grid Layout)',
      desc: 'Tự động tính toán kích thước màn hình và sắp xếp đều tất cả các cửa sổ Orbita đang mở.',
      category: 'Bố cục',
    },
    {
      combo: ['Ctrl', 'Shift', 'S'],
      title: 'Bật / Tắt Đồng Bộ Thao Tác (Toggle Synchronizer)',
      desc: 'Đồng bộ tức thì mọi thao tác chuột & phím từ cửa sổ Master sang tất cả cửa sổ Slaves kèm Human Jitter.',
      category: 'Đồng bộ',
    },
    {
      combo: ['Ctrl', 'Shift', 'M'],
      title: 'Lá Chắn Tiết Kiệm RAM (Memory Shield)',
      desc: 'Đưa các tab nền về trạng thái ngủ đông (frozen), giải phóng tức thì 30% - 50% RAM/CPU.',
      category: 'Hiệu năng',
    },
    {
      combo: ['Ctrl', 'Shift', 'H'],
      title: 'Thu Nhỏ Tất Cả Cửa Sổ (Boss Key / Minimize All)',
      desc: 'Ẩn nhanh toàn bộ các cửa sổ trình duyệt Orbita xuống thanh taskbar.',
      category: 'Tiện ích',
    },
    {
      combo: ['?'],
      title: 'Mở Bảng Tra Cứu Phím Tắt',
      desc: 'Hiển thị cửa sổ hướng dẫn này bất kỳ lúc nào.',
      category: 'Trợ giúp',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div className="flex flex-col w-full max-w-xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-gradient-to-br from-amber-500 to-orange-600 rounded-xl text-white shadow-lg shadow-orange-500/20">
              <Keyboard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                Bảng Tra Cứu Phím Tắt Nhanh (Hotkeys Guide)
              </h2>
              <p className="text-xs text-slate-400">Các tổ hợp phím tắt thao tác nhanh dành cho Pro Worker</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Shortcuts List */}
        <div className="p-6 space-y-3 max-h-[65vh] overflow-y-auto">
          {hotkeys.map((h, i) => (
            <div
              key={i}
              className="flex items-center justify-between p-3.5 bg-slate-950/60 border border-slate-800/80 hover:border-slate-700 rounded-xl transition"
            >
              <div className="flex flex-col gap-0.5 max-w-[340px]">
                <span className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  {h.title}
                </span>
                <span className="text-xs text-slate-400 leading-relaxed">{h.desc}</span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {h.combo.map((key, idx) => (
                  <kbd
                    key={idx}
                    className="px-2.5 py-1 text-xs font-bold font-mono text-slate-200 bg-slate-800 border border-slate-600 rounded-md shadow-inner"
                  >
                    {key}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-slate-800 bg-slate-950/60 text-xs text-slate-400">
          <span>Gõ <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-800 border border-slate-700 rounded">ESC</kbd> để đóng</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-medium rounded-lg transition"
          >
            Đã hiểu
          </button>
        </div>

      </div>
    </div>
  );
};

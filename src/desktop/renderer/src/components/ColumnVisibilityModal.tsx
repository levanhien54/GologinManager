import React from 'react';
import { X, CheckSquare, Square, RotateCcw, Columns3, Check } from 'lucide-react';
import { ALL_TIKTOK_COLUMNS, type ColumnDefinition } from '../../../../shared/types/tiktok.types';

interface ColumnVisibilityModalProps {
  isOpen: boolean;
  onClose: () => void;
  visibleColumnIds: string[];
  onChangeColumns: (newColumnIds: string[]) => void;
}

export function ColumnVisibilityModal({
  isOpen,
  onClose,
  visibleColumnIds,
  onChangeColumns,
}: ColumnVisibilityModalProps) {
  if (!isOpen) return null;

  const isChecked = (id: string) => visibleColumnIds.includes(id);

  const toggleColumn = (id: string) => {
    if (isChecked(id)) {
      onChangeColumns(visibleColumnIds.filter((colId) => colId !== id));
    } else {
      onChangeColumns([...visibleColumnIds, id]);
    }
  };

  const handleSelectAll = () => {
    onChangeColumns(ALL_TIKTOK_COLUMNS.map((c) => c.id));
  };

  const handleDeselectAll = () => {
    // Keep at least 'name' visible
    onChangeColumns(['name']);
  };

  const handleResetDefaults = () => {
    onChangeColumns(ALL_TIKTOK_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id));
  };

  // Group into 4 columns for grid view similar to screenshot
  const totalCols = ALL_TIKTOK_COLUMNS.length;
  const itemsPerCol = Math.ceil(totalCols / 4);
  const gridColumns: ColumnDefinition[][] = [
    ALL_TIKTOK_COLUMNS.slice(0, itemsPerCol),
    ALL_TIKTOK_COLUMNS.slice(itemsPerCol, itemsPerCol * 2),
    ALL_TIKTOK_COLUMNS.slice(itemsPerCol * 2, itemsPerCol * 3),
    ALL_TIKTOK_COLUMNS.slice(itemsPerCol * 3),
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-2xl space-y-4 rounded-2xl border border-border bg-card p-6 text-xs shadow-2xl animate-in zoom-in-95 duration-200 select-none">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <Columns3 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">Cài đặt ẩn hiện cột bảng Profile</h3>
              <p className="text-[11px] text-muted-foreground">
                Các cột được tích có nghĩa là sẽ được hiển thị, ngược lại là ẩn
              </p>
            </div>
          </div>
          <button type="button" title="Đóng" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4-Column Checkbox Grid Matching Image Layout */}
        <div className="p-4 rounded-xl bg-secondary/30 border border-border/80 grid grid-cols-2 sm:grid-cols-4 gap-4">
          {gridColumns.map((colGroup, groupIdx) => (
            <div key={groupIdx} className="space-y-3">
              {colGroup.map((col) => {
                const checked = isChecked(col.id);
                return (
                  <div
                    key={col.id}
                    onClick={() => toggleColumn(col.id)}
                    className="flex items-center justify-between gap-2 p-1.5 rounded-lg hover:bg-secondary/60 cursor-pointer transition-colors"
                  >
                    <span className="font-medium text-foreground text-xs">{col.label}</span>
                    <div
                      className={`w-4 h-4 rounded flex items-center justify-center transition-all ${
                        checked
                          ? 'bg-emerald-500 text-white shadow-sm'
                          : 'border border-border bg-background'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAll}
              className="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-secondary text-[11px] font-medium text-foreground flex items-center gap-1"
            >
              <CheckSquare className="w-3 h-3 text-emerald-400" />
              <span>Chọn tất cả</span>
            </button>
            <button
              type="button"
              onClick={handleDeselectAll}
              className="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-secondary text-[11px] font-medium text-foreground flex items-center gap-1"
            >
              <Square className="w-3 h-3 text-muted-foreground" />
              <span>Bỏ chọn hết</span>
            </button>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-secondary text-[11px] font-medium text-foreground flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3 text-amber-400" />
              <span>Mặc định</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-8 px-5 rounded-xl bg-primary font-semibold text-primary-foreground hover:bg-primary/90 shadow-md transition-all text-xs"
          >
            Đóng & Lưu cấu hình
          </button>
        </div>
      </div>
    </div>
  );
}

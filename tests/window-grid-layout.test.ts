import { describe, it, expect } from 'vitest';
import { WindowGridLayoutService } from '../src/desktop/main/services/window-grid-layout.service';

describe('🪟 Window Grid Layout Service (Tính toán tọa độ & chia lưới màn hình)', () => {
  const display = { x: 0, y: 0, width: 1920, height: 1080 };

  it('xử lý an toàn khi danh sách profile rỗng', () => {
    const slots = WindowGridLayoutService.calculateGridSlots([], display, 'auto');
    expect(slots).toEqual([]);
  });

  it('tính toán chính xác cho 1 profile (toàn màn hình)', () => {
    const slots = WindowGridLayoutService.calculateGridSlots(['p1'], display, 'auto');
    expect(slots).toHaveLength(1);
    expect(slots[0].left).toBe(5);
    expect(slots[0].top).toBe(5);
    expect(slots[0].width).toBeGreaterThan(1800);
    expect(slots[0].height).toBeGreaterThan(1000);
  });

  it('tính toán chia lưới 2x2 cho 4 profile', () => {
    const slots = WindowGridLayoutService.calculateGridSlots(['p1', 'p2', 'p3', 'p4'], display, '2x2');
    expect(slots).toHaveLength(4);

    // Slot 1 (Top Left)
    expect(slots[0].left).toBe(5);
    expect(slots[0].top).toBe(5);

    // Slot 2 (Top Right)
    expect(slots[1].left).toBeGreaterThan(slots[0].width);
    expect(slots[1].top).toBe(5);

    // Slot 3 (Bottom Left)
    expect(slots[2].left).toBe(5);
    expect(slots[2].top).toBeGreaterThan(slots[0].height);

    // Slot 4 (Bottom Right)
    expect(slots[3].left).toBeGreaterThan(slots[0].width);
    expect(slots[3].top).toBeGreaterThan(slots[0].height);
  });

  it('tính toán chia lưới 2x3 (6 profile) và 3x3 (9 profile)', () => {
    const slots6 = WindowGridLayoutService.calculateGridSlots(['1', '2', '3', '4', '5', '6'], display, '2x3');
    expect(slots6).toHaveLength(6);

    const slots9 = WindowGridLayoutService.calculateGridSlots(
      ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
      display,
      '3x3',
    );
    expect(slots9).toHaveLength(9);
  });

  it('tính toán bố cục Cascade (Xếp tầng so le)', () => {
    const slots = WindowGridLayoutService.calculateGridSlots(['p1', 'p2', 'p3'], display, 'cascade');
    expect(slots).toHaveLength(3);
    expect(slots[1].left).toBeGreaterThan(slots[0].left);
    expect(slots[1].top).toBeGreaterThan(slots[0].top);
    expect(slots[2].left).toBeGreaterThan(slots[1].left);
    expect(slots[2].top).toBeGreaterThan(slots[1].top);
  });
});

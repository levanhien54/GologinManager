import { describe, it, expect } from 'vitest';
import { ZombieProcessCleanerService } from '../src/desktop/main/services/zombie-process-cleaner';

describe('🧹 Zombie Process Cleaner Service (Dọn dẹp tiến trình Orbita & Temp mồ côi)', () => {
  it('thực thi an toàn và trả về kết quả dọn dẹp', async () => {
    const result = await ZombieProcessCleanerService.cleanupStartupZombies();
    expect(result).toBeDefined();
    expect(typeof result.killedProcessCount).toBe('number');
    expect(typeof result.cleanedTempDirsCount).toBe('number');
    expect(typeof result.bytesFreed).toBe('number');
  });
});

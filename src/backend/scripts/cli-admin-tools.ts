import fs from 'fs';
import path from 'path';
import { DatabaseSnapshotService } from '../services/db-snapshot.service';
import { ProxyBenchmarkerService } from '../services/proxy-benchmarker.service';
import { SessionReaperService } from '../services/session-reaper.service';
import { disconnectPrisma } from '../database/prisma';

async function runCli(): Promise<void> {
  const command = process.argv[2] || 'help';

  console.log(`\n=====================================================================`);
  console.log(`   🛠️  GOLOGINMANAGER ENTERPRISE - CÔNG CỤ QUẢN TRỊ SERVER CLI`);
  console.log(`=====================================================================\n`);

  switch (command) {
    case 'backup': {
      console.log('💾 Đang khởi tạo bản sao lưu toàn diện (Database Snapshot)...');
      const snapshot = await DatabaseSnapshotService.exportSnapshot();
      const backupDir = path.resolve(process.cwd(), 'backups');
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `snapshot-${timestamp}.json`;
      const filePath = path.join(backupDir, filename);
      fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), 'utf-8');

      console.log(`✅ [Hoàn tất] Đã tạo bản sao lưu thành công tại:`);
      console.log(`   -> ${filePath}`);
      console.log(`📊 Thống kê:`);
      console.log(`   - Profiles: ${snapshot.summary.profilesCount}`);
      console.log(`   - Proxies: ${snapshot.summary.proxiesCount}`);
      console.log(`   - Profile Groups: ${snapshot.summary.groupsCount}`);
      console.log(`   - Users: ${snapshot.summary.usersCount}`);
      console.log(`   - Master Accounts: ${snapshot.summary.gologinAccountsCount}\n`);
      break;
    }

    case 'benchmark-proxies': {
      console.log('⚡ Đang kiểm thử kết nối TCP & đo độ trễ toàn bộ Proxy trong Database...');
      const result = await ProxyBenchmarkerService.benchmarkAllProxies();
      console.log(`\n✅ [Hoàn tất] Kết quả kiểm thử Proxy:`);
      console.log(`   - Tổng số Proxy: ${result.totalChecked}`);
      console.log(`   - 🟢 Proxy sống (Active): ${result.healthyCount}`);
      console.log(`   - 🔴 Proxy chết (Dead): ${result.deadCount}\n`);
      break;
    }

    case 'reap-sessions': {
      console.log('🧹 Đang quét và thu hồi các khóa phiên chết (Heartbeat > 90s)...');
      const result = await SessionReaperService.reapExpiredSessions();
      console.log(`\n✅ [Hoàn tất] Kết quả thu hồi phiên:`);
      console.log(`   - Số phiên đã thu hồi: ${result.reapedCount}`);
      if (result.reapedSessionIds.length > 0) {
        console.log(`   - Danh sách Session IDs:`, result.reapedSessionIds);
      }
      console.log();
      break;
    }

    default:
      console.log('📖 Các lệnh hỗ trợ:');
      console.log('   - node cli-admin-tools.js backup             : Tạo bản sao lưu Database Snapshot');
      console.log('   - node cli-admin-tools.js benchmark-proxies  : Kiểm tra & cập nhật độ trễ Proxy');
      console.log('   - node cli-admin-tools.js reap-sessions      : Thu hồi các khóa phiên chết\n');
      break;
  }

  await disconnectPrisma();
  process.exit(0);
}

runCli().catch(async (err) => {
  console.error('❌ Lỗi thực thi CLI tool:', err);
  await disconnectPrisma().catch(() => {});
  process.exit(1);
});

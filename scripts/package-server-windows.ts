import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_SERVER_DIR = path.join(ROOT_DIR, 'dist', 'server-windows');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

console.log('🚀 [Package Windows Server] Bắt đầu đóng gói Server cho Windows...');

// 1. Build backend gateway
console.log('📦 1. Đang build backend gateway với tsup...');
execSync('npm run build:server', { cwd: ROOT_DIR, stdio: 'inherit' });

// 2. Tạo thư mục output
if (fs.existsSync(DIST_SERVER_DIR)) {
  fs.rmSync(DIST_SERVER_DIR, { recursive: true, force: true });
}
fs.mkdirSync(DIST_SERVER_DIR, { recursive: true });
fs.mkdirSync(path.join(DIST_SERVER_DIR, 'prisma'), { recursive: true });

// 3. Copy file server đã build
console.log('📋 2. Sao chép các tệp thực thi Backend...');
fs.copyFileSync(
  path.join(ROOT_DIR, 'dist', 'backend', 'server.js'),
  path.join(DIST_SERVER_DIR, 'server.js')
);
if (fs.existsSync(path.join(ROOT_DIR, 'dist', 'backend', 'bootstrap-admin.js'))) {
  fs.copyFileSync(
    path.join(ROOT_DIR, 'dist', 'backend', 'bootstrap-admin.js'),
    path.join(DIST_SERVER_DIR, 'bootstrap-admin.js')
  );
}
if (fs.existsSync(path.join(ROOT_DIR, 'dist', 'backend', 'cli-admin-tools.js'))) {
  fs.copyFileSync(
    path.join(ROOT_DIR, 'dist', 'backend', 'cli-admin-tools.js'),
    path.join(DIST_SERVER_DIR, 'cli-admin-tools.js')
  );
}

// 4. Copy thư mục prisma (schema và migrations)
console.log('🗄️ 3. Sao chép Schema & Migrations cơ sở dữ liệu...');
const prismaSrc = path.join(ROOT_DIR, 'prisma');
const copyRecursiveSync = (src: string, dest: string) => {
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats && stats.isDirectory();
  if (isDirectory) {
    fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach((childItemName) => {
      copyRecursiveSync(path.join(src, childItemName), path.join(dest, childItemName));
    });
  } else {
    fs.copyFileSync(src, dest);
  }
};
copyRecursiveSync(prismaSrc, path.join(DIST_SERVER_DIR, 'prisma'));

// 5. Tạo file package.json tối giản cho server
console.log('📄 4. Tạo package.json sản phẩm...');
const serverPkg = {
  name: 'gologin-manager-server',
  version: '1.0.0',
  description: 'GologinManager Central Gateway Server for Windows',
  main: 'server.js',
  scripts: {
    start: 'node server.js',
    'db:deploy': 'prisma migrate deploy',
    'db:generate': 'prisma generate',
    'bootstrap:admin': 'node bootstrap-admin.js',
  },
  dependencies: {
    '@prisma/client': '6.19.3',
    bcryptjs: '^3.0.2',
    cors: '^2.8.5',
    dotenv: '^16.4.7',
    exceljs: '^4.4.0',
    express: '^4.21.2',
    'express-rate-limit': '^8.6.2',
    'graphile-worker': '^0.16.6',
    helmet: '^8.3.0',
    jsonwebtoken: '^9.0.2',
    papaparse: '^5.5.2',
    prisma: '6.19.3',
  },
};
fs.writeFileSync(
  path.join(DIST_SERVER_DIR, 'package.json'),
  JSON.stringify(serverPkg, null, 2),
  'utf-8'
);

// 6. Tạo file .env.example mẫu cho Windows
console.log('⚙️ 5. Tạo cấu hình môi trường mẫu .env.example...');
const envExample = `# Cấu hình GologinManager Server trên Windows
NODE_ENV=production
PORT=4000
HOST=0.0.0.0

# Kết nối cơ sở dữ liệu PostgreSQL (Điền thông tin PostgreSQL cài trên máy hoặc server)
DATABASE_URL="postgresql://postgres:MatKhauPostgres123@localhost:5432/gologin_db?schema=public"

# Khóa bí mật máy chủ (Tự tạo chuỗi bảo mật ngẫu nhiên)
JWT_ACCESS_SECRET="gologin_access_secret_key_windows_prod_1234567890abcdef"
JWT_REFRESH_SECRET="gologin_refresh_secret_key_windows_prod_1234567890abcdef"
DATA_ENCRYPTION_KEY="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

# Master API Key GoLogin (Server là nơi duy nhất giữ key này)
GOLOGIN_MASTER_API_KEY="your_gologin_master_api_key_here"
GOLOGIN_API_BASE_URL="https://api.gologin.com"

# Cấu hình phiên & CORS
SESSION_LOCK_TTL_SECONDS=120
CLIENT_ORIGINS="*"
`;
fs.writeFileSync(path.join(DIST_SERVER_DIR, '.env.example'), envExample, 'utf-8');

// 7. Tạo các file Batch 1-Click cho Windows
console.log('📜 6. Tạo các công cụ Batch 1-Click cho Windows...');

// File 1: Cài đặt dependencies và database
const installBat = `@echo off
chcp 65001 > nul
title [GologinManager Server] - Cài Đặt & Cấu Hình Cơ Sở Dữ Liệu
echo =====================================================================
echo       GOLOGINMANAGER ENTERPRISE SERVER - CÀI ĐẶT 1-CLICK (WINDOWS)
echo =====================================================================
echo.

if not exist ".env" (
    echo [THÔNG BÁO] Chưa tìm thấy file .env! Đang tạo từ .env.example...
    copy .env.example .env
    echo.
    echo ⚠️  VUI LÒNG MỞ FILE .env ĐỂ ĐIỀN THÔNG TIN DATABASE VÀ GOLOGIN KEY TRƯỚC KHI TIẾP TỤC!
    notepad .env
    pause
)

echo [1/3] Đang cài đặt thư viện cần thiết...
call npm install --omit=dev
if %errorlevel% neq 0 (
    echo ❌ Lỗi cài đặt npm dependencies. Hãy đảm bảo máy tính đã cài đặt Node.js!
    pause
    exit /b %errorlevel%
)

echo.
echo [2/3] Đang đồng bộ cấu trúc cơ sở dữ liệu (Prisma Migrate)...
call npx prisma generate
call npx prisma migrate deploy
if %errorlevel% neq 0 (
    echo ❌ Lỗi kết nối hoặc migrate PostgreSQL. Vui lòng kiểm tra lại DATABASE_URL trong file .env!
    pause
    exit /b %errorlevel%
)

echo.
echo [3/3] Đang khởi tạo tài khoản Quản trị viên (Admin)...
call node bootstrap-admin.js

echo.
echo =====================================================================
echo  ✅ CÀI ĐẶT HOÀN TẤT! BÂY GIỜ BẠN CÓ THỂ CHẠY FILE "2-KHOI-CHAY-SERVER.bat"
echo =====================================================================
pause
`;
fs.writeFileSync(path.join(DIST_SERVER_DIR, '1-CAI-DAT-DATABASE.bat'), installBat, 'utf-8');

// File 2: Khởi chạy Server
const startBat = `@echo off
chcp 65001 > nul
title [GologinManager Server] - Đang Chạy
echo =====================================================================
echo       GOLOGINMANAGER ENTERPRISE CENTRAL GATEWAY SERVER (WINDOWS)
echo =====================================================================
echo.

if not exist ".env" (
    echo ❌ Chưa tìm thấy file .env! Vui lòng chạy file "1-CAI-DAT-DATABASE.bat" trước.
    pause
    exit /b 1
)

echo 🚀 Đang khởi chạy Central Gateway Server tại cổng 4000...
echo 📡 Máy Worker nhân viên có thể kết nối qua: http://[IP_MAY_TINH_NAY]:4000
echo 💡 Nhấn Ctrl + C để dừng Server khi cần.
echo.

node server.js
pause
`;
fs.writeFileSync(path.join(DIST_SERVER_DIR, '2-KHOI-CHAY-SERVER.bat'), startBat, 'utf-8');

// File 3: Sao lưu cơ sở dữ liệu toàn diện (Disaster Recovery Backup)
const backupBat = `@echo off
chcp 65001 > nul
title [GologinManager Server] - Sao Lưu Cơ Sở Dữ Liệu
node cli-admin-tools.js backup
pause
`;
fs.writeFileSync(path.join(DIST_SERVER_DIR, '3-SAO-LUU-DATABASE.bat'), backupBat, 'utf-8');

// File 4: Kiểm thử kết nối & độ trễ Proxy
const proxyBat = `@echo off
chcp 65001 > nul
title [GologinManager Server] - Kiểm Tra Độ Trễ Proxy
node cli-admin-tools.js benchmark-proxies
pause
`;
fs.writeFileSync(path.join(DIST_SERVER_DIR, '4-KIEM-TRA-PROXY.bat'), proxyBat, 'utf-8');

// File 5: Thu hồi khóa phiên chết
const reapBat = `@echo off
chcp 65001 > nul
title [GologinManager Server] - Thu Hồi Khóa Phiên Chết
node cli-admin-tools.js reap-sessions
pause
`;
fs.writeFileSync(path.join(DIST_SERVER_DIR, '5-THU-HOI-PHIEU-CHET.bat'), reapBat, 'utf-8');

// File 6: Tắt server
const stopBat = `@echo off
chcp 65001 > nul
title [GologinManager Server] - Tắt Server
echo Đang tắt tiến trình GologinManager Server...
taskkill /F /FI "WINDOWTITLE eq [GologinManager Server]*" /T > nul 2>&1
echo ✅ Đã dừng Server thành công!
pause
`;
fs.writeFileSync(path.join(DIST_SERVER_DIR, '6-TAT-SERVER.bat'), stopBat, 'utf-8');

// File 7: Hướng dẫn sử dụng
const readmeTxt = `=====================================================================
   HƯỚNG DẪN CÀI ĐẶT & VẬN HÀNH GOLOGINMANAGER SERVER TRÊN WINDOWS
=====================================================================

1. YÊU CẦU TRÊN MÁY TÍNH CÀI SERVER:
   - Đã cài đặt Node.js (phiên bản 18, 20 hoặc 22 LTS). Tải tại: https://nodejs.org
   - Đã cài đặt PostgreSQL (hoặc dùng Docker Desktop / Cloud PostgreSQL). Tải tại: https://www.postgresql.org/download/windows/

2. CÁC BƯỚC CÀI ĐẶT:
   Bước 1: Nhấp đúp chạy file "1-CAI-DAT-DATABASE.bat"
           - Hệ thống sẽ mở file .env để bạn điền thông tin kết nối Database và GoLogin Master Key.
           - Tự động tạo bảng dữ liệu và tài khoản Admin.

   Bước 2: Nhấp đúp chạy file "2-KHOI-CHAY-SERVER.bat"
           - Server sẽ khởi động tại cổng 4000.
           - Máy Worker nhân viên chỉ cần nhập Gateway URL là: http://[IP_CUA_MAY_NAY]:4000 (Ví dụ: http://192.168.1.50:4000).

3. CÁC CÔNG CỤ QUẢN TRỊ 1-CLICK:
   - "3-SAO-LUU-DATABASE.bat" : Tạo bản snapshot lưu trong thư mục backups/
   - "4-KIEM-TRA-PROXY.bat"   : Kiểm tra độ trễ mạng và cập nhật trạng thái sống/chết của toàn bộ Proxy.
   - "5-THU-HOI-PHIEU-CHET.bat" : Giải phóng các profile bị kẹt phiên khi máy worker bị sập nguồn.
   - "6-TAT-SERVER.bat"       : Tắt nhanh toàn bộ tiến trình Gateway Server.
`;
fs.writeFileSync(path.join(DIST_SERVER_DIR, 'HUONG-DAN-SU-DUNG.txt'), readmeTxt, 'utf-8');

// 8. Đóng gói thành file ZIP
console.log('📦 7. Đang nén thành file cài đặt ZIP cho Windows...');
const zipOutput = path.join(DIST_DIR, 'GologinManager-Server-Windows-v1.0.0.zip');
if (fs.existsSync(zipOutput)) {
  fs.unlinkSync(zipOutput);
}

// Nén bằng PowerShell Compress-Archive
try {
  execSync(
    `powershell -Command "Compress-Archive -Path '${DIST_SERVER_DIR}\\*' -DestinationPath '${zipOutput}' -Force"`,
    { stdio: 'inherit' }
  );
  console.log(`✅ [Hoàn tất] Đã tạo gói cài đặt Windows Server tại:\n   -> ${zipOutput}`);
} catch (err) {
  console.error('Lỗi khi nén ZIP:', err);
}

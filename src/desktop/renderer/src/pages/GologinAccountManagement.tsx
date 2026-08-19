import React, { useState, useEffect } from 'react';
import {
  Key,
  Plus,
  RefreshCw,
  Trash2,
  Edit2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  Zap,
  Server,
  Layers
} from 'lucide-react';
import axios from 'axios';
import { toast } from 'sonner';

interface GologinAccount {
  id: string;
  name: string;
  email: string;
  status: 'HEALTHY' | 'RATE_LIMITED' | 'EXPIRED' | 'DISABLED';
  isActive: boolean;
  maxProfilesQuota: number;
  currentProfileCount: number;
  dailyLaunchCount: number;
  lastUsedAt: string | null;
  rateLimitResetAt: string | null;
  createdAt: string;
  maskedApiKey: string;
}

export function GologinAccountManagement() {
  const [accounts, setAccounts] = useState<GologinAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<GologinAccount | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    apiKey: '',
    maxProfilesQuota: 1000,
    isActive: true,
  });

  const gatewayUrl = (import.meta.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');

  const fetchAccounts = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('gologin_access_token');
      const response = await axios.get(`${gatewayUrl}/gologin-accounts`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setAccounts(response.data?.data || []);
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || error.message
        : error instanceof Error
          ? error.message
          : 'Unknown error';
      toast.error('Không thể tải danh sách tài khoản GoLogin', { description: message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  const handleOpenCreateModal = () => {
    setEditingAccount(null);
    setFormData({
      name: '',
      email: '',
      apiKey: '',
      maxProfilesQuota: 1000,
      isActive: true,
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (acc: GologinAccount) => {
    setEditingAccount(acc);
    setFormData({
      name: acc.name,
      email: acc.email,
      apiKey: '',
      maxProfilesQuota: acc.maxProfilesQuota,
      isActive: acc.isActive,
    });
    setIsModalOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = localStorage.getItem('gologin_access_token');

    try {
      if (editingAccount) {
        // Update
        const payload: {
          name: string;
          email: string;
          maxProfilesQuota: number;
          isActive: boolean;
          apiKey?: string;
        } = {
          name: formData.name,
          email: formData.email,
          maxProfilesQuota: Number(formData.maxProfilesQuota),
          isActive: formData.isActive,
        };
        if (formData.apiKey) {
          payload.apiKey = formData.apiKey;
        }

        await axios.put(`${gatewayUrl}/gologin-accounts/${editingAccount.id}`, payload, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Cập nhật tài khoản GoLogin thành công');
      } else {
        // Create
        await axios.post(`${gatewayUrl}/gologin-accounts`, {
          name: formData.name,
          email: formData.email,
          apiKey: formData.apiKey,
          maxProfilesQuota: Number(formData.maxProfilesQuota),
        }, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Thêm tài khoản GoLogin Master thành công');
      }

      setIsModalOpen(false);
      fetchAccounts();
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || error.message
        : error instanceof Error
          ? error.message
          : 'Unknown error';
      toast.error('Lưu tài khoản thất bại', { description: message });
    }
  };

  const handleDeleteAccount = async (id: string, name: string) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa tài khoản "${name}"?`)) return;

    try {
      const token = localStorage.getItem('gologin_access_token');
      await axios.delete(`${gatewayUrl}/gologin-accounts/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success('Đã xóa tài khoản thành công');
      fetchAccounts();
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || error.message
        : error instanceof Error
          ? error.message
          : 'Unknown error';
      toast.error('Xóa tài khoản thất bại', { description: message });
    }
  };

  const handleTestConnection = async (id: string) => {
    try {
      setTestingId(id);
      const token = localStorage.getItem('gologin_access_token');
      const response = await axios.post(`${gatewayUrl}/gologin-accounts/${id}/test`, {}, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (response.data?.valid) {
        toast.success('Kết nối GoLogin Cloud thành công!', {
          description: `Tìm thấy ${response.data.profileCount} profile trên Cloud GoLogin.`,
        });
      } else {
        toast.error('Kiểm tra kết nối thất bại', {
          description: response.data?.message,
        });
      }
      fetchAccounts();
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || error.message
        : error instanceof Error
          ? error.message
          : 'Unknown error';
      toast.error('Lỗi khi kiểm tra kết nối', { description: message });
    } finally {
      setTestingId(null);
    }
  };

  const totalProfiles = accounts.reduce((sum, a) => sum + (a.currentProfileCount || 0), 0);
  const totalCapacity = accounts.reduce((sum, a) => sum + (a.maxProfilesQuota || 0), 0);
  const activeKeys = accounts.filter((a) => a.isActive && a.status === 'HEALTHY').length;

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
            <Key className="w-7 h-7 text-indigo-400" />
            Quản Lý GoLogin Master Accounts (Multi-Key Pool)
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Cân bằng tải và xoay vòng nhiều tài khoản GoLogin Master để tránh chạm hạn mức (Rate Limit) và chống khóa tài khoản
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchAccounts}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-sm transition-colors border border-slate-700"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
          <button
            onClick={handleOpenCreateModal}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors shadow-lg shadow-indigo-500/20"
          >
            <Plus className="w-4 h-4" />
            Thêm Tài Khoản GoLogin
          </button>
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-slate-900/60 backdrop-blur-sm border border-slate-800 p-4 rounded-xl flex items-center gap-4">
          <div className="p-3 bg-indigo-500/10 rounded-lg text-indigo-400">
            <Server className="w-6 h-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-white">{accounts.length}</div>
            <div className="text-xs text-slate-400">Tổng Master Accounts</div>
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-sm border border-slate-800 p-4 rounded-xl flex items-center gap-4">
          <div className="p-3 bg-emerald-500/10 rounded-lg text-emerald-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-emerald-400">{activeKeys}</div>
            <div className="text-xs text-slate-400">Keys Hoạt Động (Healthy)</div>
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-sm border border-slate-800 p-4 rounded-xl flex items-center gap-4">
          <div className="p-3 bg-amber-500/10 rounded-lg text-amber-400">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-white">{totalProfiles.toLocaleString()}</div>
            <div className="text-xs text-slate-400">Profile Đang Quản Lý</div>
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-sm border border-slate-800 p-4 rounded-xl flex items-center gap-4">
          <div className="p-3 bg-cyan-500/10 rounded-lg text-cyan-400">
            <Zap className="w-6 h-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-cyan-400">{totalCapacity.toLocaleString()}</div>
            <div className="text-xs text-slate-400">Hạn Mức Chịu Tải Tối Đa</div>
          </div>
        </div>
      </div>

      {/* Accounts Table */}
      <div className="bg-slate-900/60 backdrop-blur-sm border border-slate-800 rounded-xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-800/80 text-xs text-slate-400 uppercase tracking-wider border-b border-slate-700">
              <tr>
                <th className="px-6 py-4">Tên Tài Khoản</th>
                <th className="px-6 py-4">Email GoLogin</th>
                <th className="px-6 py-4">API Key</th>
                <th className="px-6 py-4">Trạng Thái</th>
                <th className="px-6 py-4">Sử Dụng Quota</th>
                <th className="px-6 py-4">Lượt Mở Hôm Nay</th>
                <th className="px-6 py-4 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-500">
                    <Key className="w-10 h-10 mx-auto mb-2 opacity-30" />
                    Chưa có tài khoản GoLogin Master nào trong Pool. Hệ thống đang sử dụng Key mặc định trong file .env.
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const usagePercent = Math.min(
                    Math.round(((acc.currentProfileCount || 0) / Math.max(acc.maxProfilesQuota, 1)) * 100),
                    100
                  );

                  return (
                    <tr key={acc.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="px-6 py-4 font-medium text-slate-100 flex items-center gap-2">
                        <Key className="w-4 h-4 text-indigo-400" />
                        {acc.name}
                      </td>
                      <td className="px-6 py-4 text-slate-300">{acc.email}</td>
                      <td className="px-6 py-4">
                        <code className="px-2 py-1 bg-slate-800 rounded text-xs text-slate-300 font-mono">
                          {acc.maskedApiKey}
                        </code>
                      </td>
                      <td className="px-6 py-4">
                        {acc.status === 'HEALTHY' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Healthy
                          </span>
                        )}
                        {acc.status === 'RATE_LIMITED' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Rate Limited
                          </span>
                        )}
                        {acc.status === 'EXPIRED' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            <XCircle className="w-3.5 h-3.5" />
                            Expired Key
                          </span>
                        )}
                        {acc.status === 'DISABLED' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-700/50 text-slate-400 border border-slate-600">
                            Disabled
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 min-w-[180px]">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span>{acc.currentProfileCount} / {acc.maxProfilesQuota}</span>
                          <span className="text-slate-400">{usagePercent}%</span>
                        </div>
                        <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              usagePercent > 85 ? 'bg-rose-500' : usagePercent > 60 ? 'bg-amber-500' : 'bg-indigo-500'
                            }`}
                            style={{ width: `${usagePercent}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-6 py-4 text-slate-300 font-mono">
                        {acc.dailyLaunchCount} lần
                      </td>
                      <td className="px-6 py-4 text-right space-x-2">
                        <button
                          onClick={() => handleTestConnection(acc.id)}
                          disabled={testingId === acc.id}
                          title="Kiểm tra kết nối với GoLogin Cloud"
                          className="p-1.5 text-slate-400 hover:text-indigo-300 hover:bg-slate-800 rounded transition-colors"
                        >
                          <RefreshCw className={`w-4 h-4 ${testingId === acc.id ? 'animate-spin text-indigo-400' : ''}`} />
                        </button>
                        <button
                          onClick={() => handleOpenEditModal(acc)}
                          title="Chỉnh sửa cấu hình"
                          className="p-1.5 text-slate-400 hover:text-amber-300 hover:bg-slate-800 rounded transition-colors"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteAccount(acc.id, acc.name)}
                          title="Xóa tài khoản"
                          className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
              <Key className="w-5 h-5 text-indigo-400" />
              {editingAccount ? 'Chỉnh Sửa GoLogin Master Account' : 'Thêm GoLogin Master Account Mới'}
            </h2>

            <form onSubmit={handleSaveAccount} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Tên Nhận Diện</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: GoLogin Master Account #1"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Email Tài Khoản GoLogin</label>
                <input
                  type="email"
                  required
                  placeholder="account@gologin.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  GoLogin API Key {editingAccount && '(Để trống nếu không đổi)'}
                </label>
                <input
                  type="password"
                  required={!editingAccount}
                  placeholder="Nhập API Key từ GoLogin Cloud..."
                  value={formData.apiKey}
                  onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  🔒 Key sẽ được mã hóa an toàn bằng chuẩn AES-256-GCM tại Server.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Hạn Mức Profile</label>
                  <input
                    type="number"
                    min="1"
                    max="50000"
                    value={formData.maxProfilesQuota}
                    onChange={(e) => setFormData({ ...formData, maxProfilesQuota: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Trạng Thái</label>
                  <select
                    value={formData.isActive ? 'true' : 'false'}
                    onChange={(e) => setFormData({ ...formData, isActive: e.target.value === 'true' })}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="true">Đang Kích Hoạt</option>
                    <option value="false">Tạm Vô Hiệu</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-sm transition-colors"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors shadow-lg shadow-indigo-500/20"
                >
                  {editingAccount ? 'Lưu Thay Đổi' : 'Thêm Tài Khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

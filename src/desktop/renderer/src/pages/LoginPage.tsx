import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, ArrowRight, AlertCircle } from 'lucide-react';
import axios from 'axios';
import { electronApi } from '../providers/http-auth';
import { gatewayClient } from '../providers/gateway-client';

interface AuthenticatedUser {
  id: string;
  username: string;
  email: string;
  role: 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'VIEWER';
}

interface LoginPageProps {
  onLoginSuccess: (user: AuthenticatedUser, token: string) => void;
}

function parseLoginData(data: unknown): { user: AuthenticatedUser; accessToken: string } | null {
  if (typeof data !== 'object' || data === null) return null;
  const payload = data as { user?: unknown; accessToken?: unknown };
  if (typeof payload.accessToken !== 'string' || typeof payload.user !== 'object' || payload.user === null) {
    return null;
  }
  const u = payload.user as Record<string, unknown>;
  const roles = ['ADMIN', 'MANAGER', 'OPERATOR', 'VIEWER'];
  if (
    typeof u.id !== 'string' ||
    typeof u.username !== 'string' ||
    typeof u.email !== 'string' ||
    typeof u.role !== 'string' ||
    !roles.includes(u.role)
  ) {
    return null;
  }

  return {
    accessToken: payload.accessToken,
    user: {
      id: u.id,
      username: u.username,
      email: u.email,
      role: u.role as 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'VIEWER',
    },
  };
}

export function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    try {
      let parsed: { user: AuthenticatedUser; accessToken: string } | null = null;
      const api = electronApi();

      if (api) {
        try {
          const ipcResult = await api.invoke('auth:login', { email: email.trim(), password });
          parsed = parseLoginData(ipcResult);
        } catch (ipcError: unknown) {
          console.warn('[Login] IPC login failed, falling back to direct HTTP gateway', ipcError);
        }
      }

      if (!parsed) {
        const httpResponse = await gatewayClient.post('/auth/login', {
          email: email.trim(),
          password,
        });
        parsed = parseLoginData(httpResponse.data);
      }

      if (!parsed) {
        throw new Error('Không nhận được dữ liệu xác thực hợp lệ từ Gateway');
      }

      localStorage.setItem('access_token', parsed.accessToken);
      localStorage.setItem('user', JSON.stringify(parsed.user));

      onLoginSuccess(parsed.user, parsed.accessToken);
    } catch (err: unknown) {
      console.error('[Login] Error:', err);
      let message = 'Không thể kết nối Gateway';
      if (axios.isAxiosError(err)) {
        const status = err.response?.status;
        const data = err.response?.data as Record<string, unknown> | undefined;
        if (status === 401) {
          message = 'Email hoặc mật khẩu không chính xác';
        } else if (data && typeof data.message === 'string') {
          message = data.message;
        } else if (data && typeof data.error === 'string') {
          message = data.error;
        } else if (err.message) {
          message = err.message;
        }
      } else if (err instanceof Error) {
        message = err.message;
      }
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen w-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-foreground flex items-center justify-center p-6 relative overflow-hidden select-none font-sans">
      {/* Background glow decorations */}
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-primary/20 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none"></div>

      <div className="w-full max-w-md bg-card/80 backdrop-blur-2xl border border-border/80 rounded-2xl shadow-2xl p-8 space-y-6 relative z-10 animate-in fade-in zoom-in-95 duration-300">
        {/* App Logo & Header */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-primary to-blue-400 mx-auto flex items-center justify-center shadow-lg shadow-primary/30">
            <ShieldCheck className="w-6 h-6 text-primary-foreground" />
          </div>
          <h1 className="text-xl font-bold text-foreground tracking-tight">GologinManager Enterprise</h1>
          <p className="text-xs text-muted-foreground">Đăng nhập tài khoản để truy cập hệ thống Master Gateway</p>
        </div>

        {errorMessage && (
          <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="block font-medium text-foreground">Email Doanh Nghiệp</label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@company.com"
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-background/80 border border-border focus:outline-none focus:border-primary text-foreground placeholder:text-muted-foreground transition-all"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block font-medium text-foreground">Mật Khẩu</label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-background/80 border border-border focus:outline-none focus:border-primary text-foreground placeholder:text-muted-foreground transition-all"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-xl bg-primary text-primary-foreground font-semibold shadow-lg shadow-primary/25 hover:bg-primary/90 flex items-center justify-center gap-2 transition-all mt-2 cursor-pointer disabled:opacity-50"
          >
            <span>{loading ? 'Đang xác thực...' : 'Đăng Nhập Ngay'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="pt-4 border-t border-border/60 text-center">
          <p className="text-[11px] text-muted-foreground">
            Bảo mật cấp cao • AES-256-GCM Encrypted • RBAC Protected
          </p>
        </div>
      </div>
    </div>
  );
}

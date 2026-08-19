import { useMemo, useState } from 'react';
import { useCan, useCreate, useDelete, useList } from '@refinedev/core';
import type { HttpError } from '@refinedev/core';
import { AlertCircle, CheckCircle2, RefreshCw, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

type UserRole = 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'VIEWER';

interface UserItem {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  maxConcurrentProfiles?: number;
  allowedHoursStart?: string | null;
  allowedHoursEnd?: string | null;
  hardwareId?: string | null;
  ipWhitelist?: string[];
  createdAt: string;
  _count?: { permissions: number; sessionLocks: number; tasks: number };
}

interface UserManagementProps {
  sessionScope: string;
}

const createUserSchema = z.object({
  username: z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  email: z.string().trim().email().max(254),
  password: z
    .string()
    .min(12, 'Password must contain at least 12 characters')
    .max(128, 'Password must contain at most 128 characters'),
  role: z.enum(['ADMIN', 'MANAGER', 'OPERATOR', 'VIEWER']),
  maxConcurrentProfiles: z.coerce.number().min(1).max(200).default(10).optional(),
  allowedHoursStart: z.string().optional(),
  allowedHoursEnd: z.string().optional(),
  hardwareId: z.string().optional(),
  ipWhitelist: z.string().optional(),
});

type CreateUserInput = z.infer<typeof createUserSchema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isUserRole(value: unknown): value is UserRole {
  return value === 'ADMIN' || value === 'MANAGER' || value === 'OPERATOR' || value === 'VIEWER';
}

function errorMessage(error: unknown, fallback = 'Request failed'): string {
  if (isRecord(error)) {
    if (typeof error.message === 'string') return error.message;
    if (typeof error.error === 'string') return error.error;
  }
  return error instanceof Error ? error.message : fallback;
}

function parseUser(value: unknown): UserItem | null {
  if (
    !isRecord(value)
    || typeof value.id !== 'string'
    || typeof value.username !== 'string'
    || typeof value.email !== 'string'
    || !isUserRole(value.role)
    || typeof value.createdAt !== 'string'
  ) {
    return null;
  }

  const counts = isRecord(value._count) ? value._count : null;
  return {
    id: value.id,
    username: value.username,
    email: value.email,
    role: value.role,
    maxConcurrentProfiles: typeof value.maxConcurrentProfiles === 'number' ? value.maxConcurrentProfiles : 10,
    allowedHoursStart: typeof value.allowedHoursStart === 'string' ? value.allowedHoursStart : null,
    allowedHoursEnd: typeof value.allowedHoursEnd === 'string' ? value.allowedHoursEnd : null,
    hardwareId: typeof value.hardwareId === 'string' ? value.hardwareId : null,
    ipWhitelist: Array.isArray(value.ipWhitelist) ? value.ipWhitelist as string[] : [],
    createdAt: value.createdAt,
    _count: counts ? {
      permissions: typeof counts.permissions === 'number' ? counts.permissions : 0,
      sessionLocks: typeof counts.sessionLocks === 'number' ? counts.sessionLocks : 0,
      tasks: typeof counts.tasks === 'number' ? counts.tasks : 0,
    } : undefined,
  };
}

function roleStyle(role: UserRole): string {
  if (role === 'ADMIN') return 'bg-purple-500/10 text-purple-400 border-purple-500/20';
  if (role === 'MANAGER') return 'bg-blue-500/10 text-blue-400 border-blue-500/20';
  if (role === 'OPERATOR') return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
  return 'bg-secondary text-muted-foreground border-border';
}

export function UserManagement({ sessionScope }: UserManagementProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const listAccess = useCan({
    resource: 'users',
    action: 'list',
    queryOptions: { queryKey: ['access', 'users', 'list', sessionScope], gcTime: 0 },
  });
  const createAccess = useCan({
    resource: 'users',
    action: 'create',
    queryOptions: { queryKey: ['access', 'users', 'create', sessionScope], gcTime: 0 },
  });
  const deleteAccess = useCan({
    resource: 'users',
    action: 'delete',
    queryOptions: { queryKey: ['access', 'users', 'delete', sessionScope], gcTime: 0 },
  });
  const userList = useList<UserItem, HttpError>({
    resource: 'users',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: {
      enabled: listAccess.data?.can === true,
      staleTime: 0,
      gcTime: 0,
    },
  });
  const createUserMutation = useCreate<UserItem, HttpError, CreateUserInput>();
  const deleteUserMutation = useDelete<UserItem, HttpError>();

  const parsedUsers = useMemo(() => {
    const users = userList.result.data.flatMap((item) => {
      const parsed = parseUser(item);
      return parsed ? [parsed] : [];
    });
    return {
      users,
      invalid: users.length !== userList.result.data.length,
    };
  }, [userList.result.data]);

  const {
    register,
    handleSubmit,
    reset,
    setError: setFormError,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserInput>({
    defaultValues: { username: '', email: '', password: '', role: 'OPERATOR' },
  });

  const loading = listAccess.isLoading || userList.query.isLoading || userList.query.isFetching;
  const listError = listAccess.data?.can === false
    ? listAccess.data.reason || 'User management access is denied'
    : userList.query.error
      ? errorMessage(userList.query.error, 'Unable to load users')
      : parsedUsers.invalid
        ? 'Gateway returned an invalid user entry'
        : null;
  const visibleError = actionError || listError;

  const createUser = async (input: CreateUserInput): Promise<void> => {
    if (createAccess.data?.can !== true) {
      setActionError(createAccess.data?.reason || 'Creating users is not allowed');
      return;
    }
    const validation = createUserSchema.safeParse(input);
    if (!validation.success) {
      const issue = validation.error.issues[0];
      const field = issue?.path[0];
      if (typeof field === 'string' && field in input) {
        setFormError(field as keyof CreateUserInput, { message: issue.message });
      }
      return;
    }

    setActionError(null);
    try {
      await createUserMutation.mutateAsync({
        resource: 'users',
        values: validation.data,
        meta: { sessionScope },
      });
      reset({ username: '', email: '', password: '', role: 'OPERATOR' });
      setIsModalOpen(false);
      setStatusMessage('User created.');
    } catch (error: unknown) {
      setActionError(errorMessage(error, 'Unable to create user'));
    }
  };

  const deleteUser = async (id: string): Promise<void> => {
    if (deleteAccess.data?.can !== true) {
      setActionError(deleteAccess.data?.reason || 'Deleting users is not allowed');
      return;
    }
    if (!window.confirm('Delete this user account?')) return;

    setDeletingId(id);
    setActionError(null);
    try {
      await deleteUserMutation.mutateAsync({
        resource: 'users',
        id,
        mutationMode: 'pessimistic',
        meta: { sessionScope },
      });
      setStatusMessage('User deleted.');
    } catch (error: unknown) {
      setActionError(errorMessage(error, 'Unable to delete user'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="max-w-6xl space-y-6 overflow-y-auto p-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="rounded-lg border border-purple-500/20 bg-purple-500/10 p-2 text-purple-400"><Users className="h-5 w-5" /></div>
          <div><h2 className="text-base font-bold">Users and roles</h2><p className="text-xs text-muted-foreground">Accounts returned by the gateway</p></div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void userList.query.refetch()} disabled={loading || listAccess.data?.can !== true} className="flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs disabled:opacity-60">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {createAccess.data?.can === true && (
            <button type="button" onClick={() => setIsModalOpen(true)} className="flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground">
              <UserPlus className="h-4 w-4" /> Add user
            </button>
          )}
        </div>
      </div>

      {visibleError && <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive"><AlertCircle className="h-4 w-4" />{visibleError}</div>}
      {statusMessage && <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs text-emerald-400"><CheckCircle2 className="h-4 w-4" />{statusMessage}</div>}

      <div className="overflow-x-auto rounded-lg border border-border bg-card/40">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
            <tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Permissions</th><th className="px-4 py-3">Created</th><th className="px-4 py-3 text-right">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {parsedUsers.users.map((user) => (
              <tr key={user.id} className="hover:bg-accent/30">
                <td className="px-4 py-3 font-semibold">{user.username}</td>
                <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">{user.email}</td>
                <td className="px-4 py-3"><span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${roleStyle(user.role)}`}>{user.role}</span></td>
                <td className="px-4 py-3">{user._count?.permissions ?? 0}</td>
                <td className="px-4 py-3 text-muted-foreground">{new Date(user.createdAt).toLocaleDateString()}</td>
                <td className="px-4 py-3 text-right">
                  {deleteAccess.data?.can === true && (
                    <button type="button" disabled={deletingId === user.id} onClick={() => void deleteUser(user.id)} title="Delete user" className="rounded-lg p-1.5 text-muted-foreground hover:text-destructive disabled:opacity-50"><Trash2 className="h-4 w-4" /></button>
                  )}
                </td>
              </tr>
            ))}
            {!loading && !visibleError && parsedUsers.users.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-muted-foreground">No users found.</td></tr>}
          </tbody>
        </table>
      </div>

      {isModalOpen && createAccess.data?.can === true && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md overflow-hidden rounded-lg border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border p-5">
              <h3 className="text-sm font-bold">Add user</h3>
              <button type="button" onClick={() => setIsModalOpen(false)} title="Close"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleSubmit(createUser)} className="space-y-4 p-5 text-xs">
              <label className="block">Username<input {...register('username')} className="mt-1.5 h-9 w-full rounded-lg border border-border bg-background px-3" />{errors.username && <span className="text-[10px] text-destructive">{errors.username.message}</span>}</label>
              <label className="block">Email<input type="email" {...register('email')} className="mt-1.5 h-9 w-full rounded-lg border border-border bg-background px-3" />{errors.email && <span className="text-[10px] text-destructive">{errors.email.message}</span>}</label>
              <label className="block">Password<input type="password" minLength={12} maxLength={128} {...register('password')} className="mt-1.5 h-9 w-full rounded-lg border border-border bg-background px-3" />{errors.password && <span className="text-[10px] text-destructive">{errors.password.message}</span>}</label>
              <label className="block">Role<select {...register('role')} className="mt-1.5 h-9 w-full rounded-lg border border-border bg-background px-3"><option value="OPERATOR">OPERATOR</option><option value="MANAGER">MANAGER</option><option value="ADMIN">ADMIN</option><option value="VIEWER">VIEWER</option></select></label>

              <div className="grid grid-cols-2 gap-3 pt-1 border-t border-border/50">
                <label className="block">
                  <span className="text-[11px] font-medium text-muted-foreground">Hạn Mức Mở Đồng Thời</span>
                  <input type="number" min={1} max={200} defaultValue={10} {...register('maxConcurrentProfiles')} className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs" />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-muted-foreground">Mã Máy Tính (Machine ID)</span>
                  <input placeholder="Khóa theo mã máy" {...register('hardwareId')} className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs" />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] font-medium text-muted-foreground">Giờ Bắt Đầu Ca</span>
                  <input type="time" {...register('allowedHoursStart')} className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs" />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-muted-foreground">Giờ Kết Thúc Ca</span>
                  <input type="time" {...register('allowedHoursEnd')} className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs" />
                </label>
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="h-9 rounded-lg bg-secondary px-4">Cancel</button>
                <button type="submit" disabled={isSubmitting || createUserMutation.mutation.isPending} className="h-9 rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60">{isSubmitting || createUserMutation.mutation.isPending ? 'Saving' : 'Create'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

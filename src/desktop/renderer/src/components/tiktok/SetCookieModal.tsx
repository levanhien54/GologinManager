import { zodResolver } from '@hookform/resolvers/zod';
import { useCustomMutation, type HttpError } from '@refinedev/core';
import { AlertCircle, Cookie, X } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

interface CookieProfile {
  id: string;
  name: string;
  gologinId: string;
}

interface SetCookieModalProps {
  profile: CookieProfile;
  onClose: () => void;
  onSuccess: () => void;
}

const cookieFormSchema = z.object({
  cookies: z.string().trim().min(1, 'Cookie là bắt buộc').max(5 * 1024 * 1024),
});

type CookieFormValues = z.infer<typeof cookieFormSchema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requestMessage(error: unknown): string {
  if (isRecord(error)) {
    if (typeof error.message === 'string') return error.message;
    if (typeof error.error === 'string') return error.error;
  }
  return error instanceof Error ? error.message : 'Không thể nạp cookie';
}

export function SetCookieModal({ profile, onClose, onSuccess }: SetCookieModalProps) {
  const [requestError, setRequestError] = useState<string | null>(null);
  const setCookieMutation = useCustomMutation<Record<string, unknown>, HttpError, CookieFormValues>();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CookieFormValues>({
    resolver: zodResolver(cookieFormSchema),
    defaultValues: { cookies: '' },
  });

  const saveCookies = handleSubmit(async (values) => {
    setRequestError(null);
    try {
      await setCookieMutation.mutateAsync({
        url: `/profiles/${profile.id}/set-cookies`,
        method: 'post',
        values,
      });
      onSuccess();
      onClose();
    } catch (error: unknown) {
      setRequestError(requestMessage(error));
    }
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-lg border border-border bg-card shadow-2xl">
        <header className="flex items-center justify-between border-b border-border p-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-amber-500/20 bg-amber-500/10 text-amber-500">
              <Cookie className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Nạp cookie TikTok</h2>
              <p className="truncate font-mono text-[11px] text-muted-foreground">{profile.name} · {profile.gologinId}</p>
            </div>
          </div>
          <button type="button" title="Đóng" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={saveCookies} className="space-y-4 p-5 text-xs">
          {requestError && (
            <div className="flex items-center gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{requestError}</span>
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="font-medium text-foreground">Cookie TikTok</span>
            <textarea
              {...register('cookies')}
              rows={9}
              spellCheck={false}
              className="w-full resize-y rounded-md border border-border bg-background p-3 font-mono text-[11px] text-foreground"
            />
            {errors.cookies && <span className="text-destructive">{errors.cookies.message}</span>}
          </label>

          <footer className="flex justify-end gap-2 border-t border-border pt-4">
            <button type="button" onClick={onClose} className="h-9 rounded-md bg-secondary px-4 font-medium text-secondary-foreground">
              Hủy
            </button>
            <button disabled={isSubmitting} type="submit" className="flex h-9 items-center gap-1.5 rounded-md bg-amber-500 px-4 font-semibold text-white disabled:opacity-50">
              <Cookie className="h-3.5 w-3.5" />
              <span>{isSubmitting ? 'Đang nạp...' : 'Nạp cookie'}</span>
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useCan, useList, useUpdate } from '@refinedev/core';
import type { HttpError } from '@refinedev/core';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Folder, Save, Tag, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

interface EditableProfile {
  id: string;
  gologinId: string;
  name: string;
  notes?: string | null;
  uploadFolderPath?: string | null;
  tags: string[];
  groupId?: string | null;
}

interface ProfileEditModalProps {
  profile: EditableProfile;
  sessionScope: string;
  onClose: () => void;
  onSuccess: () => void;
}

interface GroupOption {
  id: string;
  name: string;
}

interface ProfileUpdateInput {
  name: string;
  notes: string;
  uploadFolderPath: string | null;
  tags: string[];
  groupId: string | null;
}

const profileEditSchema = z.object({
  name: z.string().trim().min(1, 'Profile name is required').max(100),
  notes: z.string().max(10_000),
  uploadFolderPath: z.string().trim().max(1_000),
  tags: z.string().max(10_000),
  groupId: z.string().max(200),
});
const groupOptionSchema = z.object({ id: z.string(), name: z.string() });

type ProfileEditValues = z.infer<typeof profileEditSchema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requestMessage(error: unknown): string {
  if (isRecord(error)) {
    if (typeof error.message === 'string') return error.message;
    if (typeof error.error === 'string') return error.error;
  }
  return error instanceof Error ? error.message : 'Unable to update profile';
}

export function ProfileEditModal({
  profile,
  sessionScope,
  onClose,
  onSuccess,
}: ProfileEditModalProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const editAccess = useCan({
    resource: 'profiles',
    action: 'edit',
    params: { id: profile.id },
    queryOptions: { queryKey: ['access', 'profiles', 'edit', profile.id, sessionScope], gcTime: 0 },
  });
  const groupList = useList<GroupOption, HttpError>({
    resource: 'groups',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: { staleTime: 0, gcTime: 0 },
  });
  const updateProfileMutation = useUpdate<EditableProfile, HttpError, ProfileUpdateInput>();

  const parsedGroups = useMemo(() => {
    const result = groupOptionSchema.array().safeParse(groupList.result.data);
    return result.success
      ? { groups: result.data, error: null }
      : { groups: [], error: 'Gateway returned an invalid group list' };
  }, [groupList.result.data]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileEditValues>({
    resolver: zodResolver(profileEditSchema),
    defaultValues: {
      name: profile.name,
      notes: profile.notes ?? '',
      uploadFolderPath: profile.uploadFolderPath ?? '',
      tags: profile.tags.join(', '),
      groupId: profile.groupId ?? '',
    },
  });

  const requestError = actionError
    || (editAccess.data?.can === false ? editAccess.data.reason || 'Editing this profile is not allowed' : null)
    || (groupList.query.error ? requestMessage(groupList.query.error) : null)
    || parsedGroups.error;

  const saveProfile = handleSubmit(async (values) => {
    if (editAccess.data?.can !== true) {
      setActionError(editAccess.data?.reason || 'Editing this profile is not allowed');
      return;
    }

    setActionError(null);
    try {
      await updateProfileMutation.mutateAsync({
        resource: 'profiles',
        id: profile.id,
        values: {
          name: values.name,
          notes: values.notes,
          uploadFolderPath: values.uploadFolderPath || null,
          tags: values.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
          groupId: values.groupId || null,
        },
        mutationMode: 'pessimistic',
        meta: { sessionScope },
      });
      onSuccess();
      onClose();
    } catch (error: unknown) {
      setActionError(requestMessage(error));
    }
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-lg border border-border bg-card shadow-2xl">
        <header className="flex items-center justify-between border-b border-border p-5">
          <div className="min-w-0"><h2 className="text-sm font-semibold text-foreground">Edit profile</h2><p className="truncate font-mono text-[11px] text-muted-foreground">{profile.gologinId}</p></div>
          <button type="button" title="Close" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </header>

        <form onSubmit={saveProfile} className="space-y-4 p-5 text-xs">
          {requestError && <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /><span>{requestError}</span></div>}

          <label className="block space-y-1.5"><span className="font-medium text-foreground">Profile name</span><input {...register('name')} className="h-9 w-full rounded-md border border-border bg-background px-3 text-foreground" />{errors.name && <span className="text-destructive">{errors.name.message}</span>}</label>

          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 font-medium text-foreground"><Folder className="h-3.5 w-3.5 text-muted-foreground" /> Group</span>
            <select disabled={groupList.query.isLoading} {...register('groupId')} className="h-9 w-full rounded-md border border-border bg-background px-3 text-foreground disabled:opacity-50">
              <option value="">No group</option>
              {parsedGroups.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium text-foreground">Ghi chú</span>
            <textarea {...register('notes')} rows={3} className="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground" />
            {errors.notes && <span className="text-destructive">{errors.notes.message}</span>}
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium text-foreground">Thư mục upload</span>
            <input {...register('uploadFolderPath')} placeholder="D:\\TikTok\\Uploads\\Account-01" className="h-9 w-full rounded-md border border-border bg-background px-3 text-foreground font-mono" />
            {errors.uploadFolderPath && <span className="text-destructive">{errors.uploadFolderPath.message}</span>}
          </label>

          <label className="block space-y-1.5"><span className="flex items-center gap-1.5 font-medium text-foreground"><Tag className="h-3.5 w-3.5 text-muted-foreground" /> Tags</span><input {...register('tags')} className="h-9 w-full rounded-md border border-border bg-background px-3 text-foreground" />{errors.tags && <span className="text-destructive">{errors.tags.message}</span>}</label>

          <footer className="flex justify-end gap-2 border-t border-border pt-4">
            <button type="button" onClick={onClose} className="h-9 rounded-md bg-secondary px-4 font-medium text-secondary-foreground">Cancel</button>
            <button disabled={isSubmitting || updateProfileMutation.mutation.isPending || editAccess.data?.can !== true} type="submit" className="flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50"><Save className="h-3.5 w-3.5" /><span>{isSubmitting || updateProfileMutation.mutation.isPending ? 'Saving...' : 'Save'}</span></button>
          </footer>
        </form>
      </div>
    </div>
  );
}

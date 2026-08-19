import type { IpcMainInvokeEvent } from 'electron';

export function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('Untrusted IPC frame');
  const source = new URL(frame.url);
  if (source.protocol === 'file:') return;

  const developmentUrl = process.env.ELECTRON_RENDERER_URL;
  if (developmentUrl && source.origin === new URL(developmentUrl).origin) return;
  throw new Error('Untrusted IPC origin');
}

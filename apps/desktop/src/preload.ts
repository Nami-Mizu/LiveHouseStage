// Preload for the trusted local server-chooser window. The remote Web client
// gets a separate, narrower bridge in desktop-preload.ts.
import { contextBridge, ipcRenderer } from 'electron'
import type { ChooserInit, ChooserSubmitResult } from './config'

const api = {
  getInitialState: (): Promise<ChooserInit> => ipcRenderer.invoke('lhs:chooser:init'),
  submit: (url: string | null): Promise<ChooserSubmitResult> =>
    ipcRenderer.invoke('lhs:chooser:submit', url),
  cancel: (): Promise<void> => ipcRenderer.invoke('lhs:chooser:cancel'),
}

contextBridge.exposeInMainWorld('lhsChooser', api)

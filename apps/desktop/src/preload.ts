// Preload for the local server-chooser window only. The remote Web client is
// loaded in a separate BrowserWindow without any preload script, so it has no
// Node.js or desktop API access.
import { contextBridge, ipcRenderer } from 'electron'
import type { ChooserInit, ChooserSubmitResult } from './config'

const api = {
  getInitialState: (): Promise<ChooserInit> => ipcRenderer.invoke('lhs:chooser:init'),
  submit: (url: string | null): Promise<ChooserSubmitResult> =>
    ipcRenderer.invoke('lhs:chooser:submit', url),
  cancel: (): Promise<void> => ipcRenderer.invoke('lhs:chooser:cancel'),
}

contextBridge.exposeInMainWorld('lhsChooser', api)

// Minimal bridge for the remote Web client. The page cannot choose or navigate
// to a URL itself: it can only ask the main process to open the trusted server
// chooser, which validates the address in a local window.
import { contextBridge, ipcRenderer } from 'electron'

const api = {
  openServerChooser: (): Promise<void> => ipcRenderer.invoke('lhs:desktop:open-server-chooser'),
}

contextBridge.exposeInMainWorld('lhsDesktop', api)

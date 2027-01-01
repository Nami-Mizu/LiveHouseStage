export {}

declare global {
  interface DesktopServerBridge {
    openServerChooser: () => Promise<void>
  }

  interface Window {
    /** Narrow Electron bridge; absent in a normal browser. */
    lhsDesktop?: DesktopServerBridge
  }
}

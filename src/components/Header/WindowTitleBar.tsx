import { CodeXml, Copy, Minus, Square, X } from "lucide-react"
import { useEffect, useState } from "react"
import { isWindows } from "../../utils/platform"

export function WindowTitleBar() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    const unsubscribe = window.electronAPI.onWindowMaximizedChanged(setMaximized)
    void window.electronAPI.isWindowMaximized().then(setMaximized)
    return unsubscribe
  }, [])

  const resizeLabel = maximized ? "Restore window" : "Maximize window"
  const dragRegion = isWindows && maximized ? "" : "window-title-bar"

  return (
    <header className={`${dragRegion} flex h-11 shrink-0 select-none items-center justify-between gap-4 border-b border-white/10 bg-white/[0.04] pl-4 pr-2 text-white`}>
      <div className="flex items-center gap-2.5">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-indigo-400/20 text-indigo-200">
          <CodeXml size={15} aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold tracking-wide">Interview Coder</span>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="window-control"
          aria-label="Minimize window"
          title="Minimize window"
          onClick={() => window.electronAPI.controlWindow("minimize")}
        >
          <Minus size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="window-control"
          aria-label={resizeLabel}
          title={resizeLabel}
          onClick={() => window.electronAPI.controlWindow("toggle-maximize")}
        >
          {maximized ? <Copy size={13} aria-hidden="true" /> : <Square size={13} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="window-control window-control-close"
          aria-label="Close window"
          title="Close window"
          onClick={() => window.electronAPI.controlWindow("close")}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}

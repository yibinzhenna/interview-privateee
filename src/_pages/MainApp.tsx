// file: src/_pages/MainApp.tsx
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import Queue from "../_pages/Queue"
import Solutions from "../_pages/Solutions"
import { useToast } from "../contexts/toast"
import { getWindowContentDimensions } from "../lib/windowDimensions"

interface MainAppProps {
  currentLanguage: string
  setLanguage: (language: string) => void
}

const MainApp: React.FC<MainAppProps> = ({
  currentLanguage,
  setLanguage
}) => {
  const queryClient = useQueryClient()
  const [view, setView] = useState<"queue" | "solving-question" | "solutions" | "debug">("queue")
  const containerRef = useRef<HTMLDivElement>(null)
  const { showToast } = useToast()

  // Let's ensure we reset queries etc. if some electron signals happen
  useEffect(() => {
    const cleanup = window.electronAPI.onResetView(() => {
      queryClient.invalidateQueries({
        queryKey: ["screenshots"]
      })
      queryClient.invalidateQueries({
        queryKey: ["problem_statement"]
      })
      queryClient.invalidateQueries({
        queryKey: ["solution"]
      })
      queryClient.invalidateQueries({
        queryKey: ["new_solution"]
      })
      setView("queue")
    })

    return () => {
      cleanup()
    }
  }, [])

  // Dynamically update the window size (rAF-throttled and deduplicated)
  useEffect(() => {
    if (!containerRef.current) return

    let rafId: number | null = null
    let lastWidth = 0
    let lastHeight = 0

    const flushDimensions = () => {
      rafId = null
      if (!containerRef.current) return
      const { width, height } = getWindowContentDimensions(containerRef.current)
      if (width !== lastWidth || height !== lastHeight) {
        lastWidth = width
        lastHeight = height
        window.electronAPI?.updateContentDimensions({ width, height })
      }
    }

    const scheduleUpdate = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(flushDimensions)
      }
    }

    // Force initial dimension update immediately
    flushDimensions()

    // Fallback timer in case content finishes mounting after initial paint
    const fallbackTimer = setTimeout(scheduleUpdate, 500)

    const resizeObserver = new ResizeObserver(scheduleUpdate)
    resizeObserver.observe(containerRef.current)

    // Watch structural DOM changes without noisy attribute/characterData churn
    const mutationObserver = new MutationObserver(scheduleUpdate)
    mutationObserver.observe(containerRef.current, {
      childList: true,
      subtree: true
    })

    return () => {
      resizeObserver.disconnect()
      mutationObserver.disconnect()
      clearTimeout(fallbackTimer)
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
      }
    }
  }, [view])

  // Listen for events that might switch views or show errors
  useEffect(() => {
    const cleanupFunctions = [
      window.electronAPI.onSolutionStart((source) => {
        setView(source === "question" ? "solving-question" : "solutions")
      }),
      window.electronAPI.onSolutionSuccess(() => {
        setView((current) => current === "solving-question" ? "solutions" : current)
      }),
      window.electronAPI.onUnauthorized(() => {
        queryClient.removeQueries({
          queryKey: ["screenshots"]
        })
        queryClient.removeQueries({
          queryKey: ["solution"]
        })
        queryClient.removeQueries({
          queryKey: ["problem_statement"]
        })
        setView("queue")
      }),
      window.electronAPI.onResetView(() => {
        queryClient.removeQueries({
          queryKey: ["screenshots"]
        })
        queryClient.removeQueries({
          queryKey: ["solution"]
        })
        queryClient.removeQueries({
          queryKey: ["problem_statement"]
        })
        setView("queue")
      }),
      window.electronAPI.onResetView(() => {
        queryClient.setQueryData(["problem_statement"], null)
      }),
      window.electronAPI.onProblemExtracted((data) => {
        if (view === "queue") {
          queryClient.invalidateQueries({
            queryKey: ["problem_statement"]
          })
          queryClient.setQueryData(["problem_statement"], data)
        }
      }),
      window.electronAPI.onSolutionError((error: string) => {
        setView((current) => current === "solving-question" ? "queue" : current)
        showToast("Error", error, "error")
      })
    ]
    return () => cleanupFunctions.forEach((fn) => fn())
  }, [view])

  return (
    <div ref={containerRef} className="min-h-0">
      {(view === "queue" || view === "solving-question") && (
        <Queue
          hidden={view !== "queue"}
          setView={setView}
          currentLanguage={currentLanguage}
          setLanguage={setLanguage}
        />
      )}
      {(view === "solving-question" || view === "solutions") && (
        <Solutions
          setView={setView}
          currentLanguage={currentLanguage}
          setLanguage={setLanguage}
        />
      )}
    </div>
  )
}

export default MainApp

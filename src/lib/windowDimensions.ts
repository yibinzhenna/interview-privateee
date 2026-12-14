export function getWindowContentDimensions(content: HTMLElement, extraHeight = 0) {
  const viewport = content.closest("main")
  const chromeHeight = viewport ? window.innerHeight - viewport.clientHeight : 0

  return {
    width: content.scrollWidth,
    height: content.scrollHeight + chromeHeight + extraHeight
  }
}

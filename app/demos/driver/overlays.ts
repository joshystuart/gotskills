/** The overlay controls `installOverlays` puts on `window.__demoOverlay`. */
export interface DemoOverlay {
  setCaption(text: string): void
  setVisible(visible: boolean): void
}

declare global {
  interface Window {
    __demoOverlay?: DemoOverlay
  }
}

/**
 * Runs in the page before the app loads: draws a macOS-style cursor that follows the mouse,
 * with a ripple on each press, and a caption bar along the bottom. Playwright serialises this
 * function, so it must not use anything from outside it.
 */
export function installOverlays(): void {
  const style = `
    #demo-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none;
      width: 24px; height: 28px; transform: translate(-100px, -100px); }
    .demo-ripple { position: fixed; z-index: 2147483646; pointer-events: none; width: 34px;
      height: 34px; margin: -17px 0 0 -17px; border-radius: 50%; background: rgba(169, 139, 245, .45);
      animation: demo-ripple .45s ease-out forwards; }
    @keyframes demo-ripple { from { transform: scale(.2); opacity: 1 } to { transform: scale(1.4); opacity: 0 } }
    #demo-caption { position: fixed; left: 50%; bottom: 28px; z-index: 2147483645; pointer-events: none;
      max-width: 80%; padding: 12px 22px; border-radius: 14px; transform: translateX(-50%);
      background: rgba(9, 9, 11, .86); box-shadow: 0 0 0 1px rgba(255, 255, 255, .12), 0 16px 40px rgba(0, 0, 0, .5);
      color: #ededf0; font: 600 20px/1.3 -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;
      letter-spacing: -.01em; opacity: 0; transition: opacity .3s ease; }
    #demo-caption.shown { opacity: 1 }
    .demo-overlays-hidden #demo-cursor, .demo-overlays-hidden #demo-caption, .demo-overlays-hidden .demo-ripple
      { display: none !important }
  `
  const arrow =
    '<svg viewBox="0 0 24 28" width="24" height="28" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M3 2 L3 21 L8 16.5 L11.5 24.5 L14.8 23.1 L11.4 15.4 L18 15.4 Z" fill="#111" ' +
    'stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'

  function mount(): void {
    const root = document.documentElement
    const sheet = document.createElement('style')
    sheet.dataset.demoOverlay = ''
    sheet.textContent = style
    const cursor = document.createElement('div')
    cursor.id = 'demo-cursor'
    cursor.dataset.demoOverlay = ''
    cursor.innerHTML = arrow
    const caption = document.createElement('div')
    caption.id = 'demo-caption'
    caption.dataset.demoOverlay = ''
    root.append(sheet, cursor, caption)

    document.addEventListener(
      'mousemove',
      (event) => {
        cursor.style.transform = `translate(${event.clientX - 3}px, ${event.clientY - 2}px)`
      },
      true
    )
    document.addEventListener(
      'mousedown',
      (event) => {
        const ripple = document.createElement('div')
        ripple.className = 'demo-ripple'
        ripple.dataset.demoOverlay = ''
        ripple.style.left = `${event.clientX}px`
        ripple.style.top = `${event.clientY}px`
        root.append(ripple)
        setTimeout(() => ripple.remove(), 600)
      },
      true
    )

    window.__demoOverlay = {
      setCaption(text) {
        caption.textContent = text
        caption.classList.toggle('shown', text !== '')
      },
      setVisible(visible) {
        root.classList.toggle('demo-overlays-hidden', !visible)
      },
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true })
  } else {
    mount()
  }
}

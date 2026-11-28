/**
 * Runtime helpers for launch-video stories. capture.mjs seeks every animation on the page and
 * in its beat iframes, including the Web Animations made here, so nothing may depend on real
 * time. A target is a CSS selector in the story ("#cur"), or "<beat> >> <selector>" for an
 * element inside the frozen page loaded as <iframe data-beat="<beat>">, with an optional
 * trailing ":text(words)". Ported from T3 Code's launch-video kit (MIT, Copyright (c) 2026
 * T3 Tools Inc.).
 */
window.Kit = (() => {
  const frames = () => [...document.querySelectorAll('iframe[data-beat]')]
  const ready = Promise.all(
    frames().map(
      (f) =>
        new Promise((resolve) => {
          const done = async () => {
            await f.contentDocument.fonts.ready
            resolve()
          }
          if (
            f.contentDocument?.readyState === 'complete' &&
            f.contentDocument.body?.childElementCount
          )
            done()
          else f.addEventListener('load', done, { once: true })
        })
    )
  )

  const beat = (name) => {
    const f = document.querySelector(`iframe[data-beat="${name}"]`)
    if (!f) throw new Error(`Kit: no beat named ${name}`)
    return f
  }
  const query = (doc, selector) => {
    const match = /^(.*?):text\((.+)\)$/.exec(selector.trim())
    if (!match) return [...doc.querySelectorAll(selector)]
    return [...doc.querySelectorAll(match[1] || '*')].filter(
      (node) =>
        node.textContent.includes(match[2]) &&
        ![...node.children].some(
          (c) => c.textContent.includes(match[2]) && c.matches(match[1] || '*')
        )
    )
  }
  const resolve = (target) => {
    if (typeof target !== 'string') {
      const view = target.ownerDocument.defaultView
      return { el: target, frame: view === window ? null : view.frameElement }
    }
    const split = target.indexOf(' >> ')
    if (split === -1) {
      const [el] = query(document, target)
      if (!el) throw new Error(`Kit: no element matches ${target}`)
      return { el, frame: null }
    }
    const frame = beat(target.slice(0, split))
    const sel = target.slice(split + 4)
    const [el] = query(frame.contentDocument, sel)
    if (!el) throw new Error(`Kit: no element matches ${sel} in beat ${frame.dataset.beat}`)
    return { el, frame }
  }
  const all = (target) => {
    const split = target.indexOf(' >> ')
    if (split === -1) return query(document, target)
    const name = target.slice(0, split)
    const docs =
      name === '*' ? frames().map((f) => f.contentDocument) : [beat(name).contentDocument]
    return docs.flatMap((doc) => query(doc, target.slice(split + 4)))
  }
  const css = (name, text) => {
    for (const f of name === '*' ? frames() : [beat(name)]) {
      const style = f.contentDocument.createElement('style')
      style.textContent = text
      f.contentDocument.head.append(style)
    }
  }
  const text = (targets, value) => {
    for (const node of all(targets)) node.textContent = value
  }
  const el = (target) => resolve(target).el

  const rect = (target) => {
    const { el: node, frame } = resolve(target)
    const r = node.getBoundingClientRect()
    if (!frame) return r
    const f = frame.getBoundingClientRect()
    const s = f.width / frame.offsetWidth
    return new DOMRect(f.left + r.left * s, f.top + r.top * s, r.width * s, r.height * s)
  }
  const centerOf = (target, dx = 0, dy = 0) => {
    if (Array.isArray(target)) return target
    const r = rect(target)
    return [r.left + r.width / 2 + dx, r.top + r.height / 2 + dy]
  }

  const measure = (fn) => {
    const cams = [...document.querySelectorAll('.cam')]
    const scripted = cams.flatMap((cam) =>
      cam.getAnimations().filter((a) => !(a instanceof CSSAnimation))
    )
    for (const cam of cams) cam.style.animation = 'none'
    for (const a of scripted) a.cancel()
    measuring = true
    try {
      for (const place of overlays.splice(0)) place()
      return fn()
    } finally {
      measuring = false
      for (const start of afterMeasure.splice(0)) start()
      for (const cam of cams) cam.style.animation = ''
    }
  }
  let measuring = false
  const afterMeasure = []
  const overlays = []
  const overlay = (target, style, keyframes, timing) =>
    overlays.push(() => {
      const r = rect(target)
      const node = resolve(target).el
      const radius = parseFloat(getComputedStyle(node).borderRadius) || 10
      const scale = r.width / node.getBoundingClientRect().width
      const box = document.createElement('div')
      box.className = 'kit-overlay'
      Object.assign(box.style, {
        position: 'absolute',
        left: `${r.left - 6}px`,
        top: `${r.top - 6}px`,
        width: `${r.width + 12}px`,
        height: `${r.height + 12}px`,
        borderRadius: `${radius * scale + 6}px`,
        pointerEvents: 'none',
        zIndex: 15,
        opacity: 0,
        ...style,
      })
      ;(document.querySelector('.cam') ?? document.body).append(box)
      anim(box, keyframes, timing)
    })

  const anim = (
    target,
    keyframes,
    { at = 0, dur = 0.4, ease = 'cubic-bezier(.2,.8,.2,1)', fill = 'both' } = {}
  ) => {
    const node = typeof target === 'string' ? el(target) : target
    return node.animate(keyframes, { delay: at * 1000, duration: dur * 1000, easing: ease, fill })
  }
  const SPRING = 'linear(0, .25 7%, .7 16%, 1.03 28%, 1.08 34%, 1.04 44%, .99 58%, 1)'
  const visible = (target, from, to = Infinity, fade = 0) => {
    const shown = from + fade
    const open = !Number.isFinite(to)
    const end = open ? shown + 1 : to + 0.002
    const keys = [
      { offset: 0, opacity: 0 },
      { offset: from / end, opacity: 0 },
      { offset: shown / end, opacity: 1 },
      ...(open
        ? [{ offset: 1, opacity: 1 }]
        : [
            { offset: Math.max(shown, to) / end, opacity: 1 },
            { offset: 1, opacity: 0 },
          ]),
    ]
    return anim(target, keys, { at: 0, dur: end, ease: 'linear' })
  }
  const captions = (list) =>
    list.forEach(([target, from, to], i) => {
      const next = list[i + 1]
      if (next && next[1] < to) throw new Error(`Kit: caption ${target} overlaps ${next[0]}`)
      anim(
        target,
        [
          { opacity: 0, transform: 'translateY(14px)' },
          { opacity: 1, transform: 'none', offset: 0.06 },
          { opacity: 1, transform: 'none', offset: 0.94 },
          { opacity: 0, transform: 'translateY(-8px)' },
        ],
        { at: from, dur: to - from, ease: 'linear' }
      )
    })
  const beats = (sequence) =>
    sequence.forEach(([name, at, fade = 0], i) => {
      const next = sequence[i + 1]
      visible(beat(name), at, next ? next[1] + (next[2] ?? 0) : Infinity, fade)
    })

  const motion = {
    show: (t, at) => anim(t, [{ opacity: 0 }, { opacity: 1 }], { at, dur: 0.01 }),
    hide: (t, at) => anim(t, [{ opacity: 1 }, { opacity: 0 }], { at, dur: 0.01 }),
    fadeIn: (t, at, dur = 0.3) =>
      anim(t, [{ opacity: 0 }, { opacity: 1 }], { at, dur, ease: 'ease-out' }),
    fadeOut: (t, at, dur = 0.3) =>
      anim(t, [{ opacity: 1 }, { opacity: 0 }], { at, dur, ease: 'ease-in' }),
    pop: (t, at, { from = 0.6, dur = 0.55, origin = 'center' } = {}) => {
      el(t).style.transformOrigin = origin
      return anim(
        t,
        [
          { opacity: 0, transform: `scale(${from})` },
          { opacity: 1, offset: 0.25 },
          { opacity: 1, transform: 'none' },
        ],
        { at, dur, ease: SPRING }
      )
    },
    rise: (t, at, { y = 24, x = 0, dur = 0.6 } = {}) =>
      anim(
        t,
        [
          { opacity: 0, transform: `translate(${x}px, ${y}px)` },
          { opacity: 1, offset: 0.3 },
          { opacity: 1, transform: 'none' },
        ],
        { at, dur, ease: SPRING }
      ),
    slide: (t, at, { x = 0, y = 0, dur = 0.5 } = {}) =>
      anim(t, [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
        at,
        dur,
        ease: 'cubic-bezier(.16,1,.3,1)',
      }),
    stagger: (targets, at, step = 0.07, fn = 'rise', opts) =>
      all(targets).map((node, i) => motion[fn](node, at + i * step, opts)),
    type: (t, at, dur, chars = 30) =>
      anim(t, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
        at,
        dur,
        ease: `steps(${chars}, end)`,
      }),
    press: (t, at) =>
      anim(
        t,
        [{ transform: 'none' }, { transform: 'scale(.9)', offset: 0.35 }, { transform: 'none' }],
        { at, dur: 0.3, ease: 'ease-out', fill: 'none' }
      ),
    glow: (t, at, dur = 1.4) =>
      overlay(
        t,
        {
          border: '2px solid rgba(190,170,250,.95)',
          boxShadow: '0 0 32px 6px rgba(169,139,245,.55), inset 0 0 18px rgba(169,139,245,.25)',
        },
        [
          { opacity: 0, transform: 'scale(1.06)' },
          { opacity: 1, transform: 'none', offset: 0.18 },
          { opacity: 1, transform: 'none', offset: 0.75 },
          { opacity: 0, transform: 'none' },
        ],
        { at, dur, ease: 'ease-out' }
      ),
    draw: (targets, at, dur = 0.6, step = 0.08) =>
      all(targets).map((path, i) => {
        const start = at + i * step
        const view = path.ownerDocument.defaultView
        if (view.getComputedStyle(path).strokeDasharray !== 'none' || !path.getTotalLength) {
          return anim(path, [{ opacity: 0 }, { opacity: 1 }], { at: start, dur })
        }
        const length = path.getTotalLength()
        path.style.strokeDasharray = `${length}`
        return anim(path, [{ strokeDashoffset: length }, { strokeDashoffset: 0 }], {
          at: start,
          dur,
          ease: 'cubic-bezier(.4,0,.2,1)',
        })
      }),
    reveal: (t, at, dur = 0.5, from = 'left') => {
      const start = {
        left: 'inset(0 100% 0 0)',
        right: 'inset(0 0 0 100%)',
        top: 'inset(0 0 100% 0)',
        bottom: 'inset(100% 0 0 0)',
      }[from]
      return anim(t, [{ clipPath: start }, { clipPath: 'inset(0 0 0 0)' }], {
        at,
        dur,
        ease: 'linear',
      })
    },
    punch: (t, at, scale = 1.06) =>
      anim(
        t,
        [
          { transform: 'none' },
          { transform: `scale(${scale})`, offset: 0.3 },
          { transform: 'none' },
        ],
        { at, dur: 0.45, ease: 'ease-out', fill: 'none' }
      ),
  }

  const ripple = (target, at, { dx = 0, dy = 0 } = {}) => {
    const [x, y] = centerOf(target, dx, dy)
    const ring = document.createElement('div')
    ring.className = 'kit-ripple'
    Object.assign(ring.style, {
      position: 'absolute',
      left: `${x - 30}px`,
      top: `${y - 30}px`,
      width: '60px',
      height: '60px',
      borderRadius: '50%',
      border: '3px solid rgba(190,170,250,.9)',
      pointerEvents: 'none',
      zIndex: 25,
    })
    ;(document.querySelector('.cam') ?? document.body).append(ring)
    return anim(
      ring,
      [
        { opacity: 0, transform: 'scale(.2)' },
        { opacity: 1, offset: 0.15 },
        { opacity: 0, transform: 'scale(1.6)' },
      ],
      { at, dur: 0.55, ease: 'ease-out' }
    )
  }

  const cursor = (selector, steps, { ease = 'cubic-bezier(.45,0,.2,1)', ripples = true } = {}) => {
    const node = document.querySelector(selector)
    for (const a of node.getAnimations()) a.cancel()
    const end = steps.at(-1).t
    const keys = []
    let pos = [0, 0]
    let opacity = 0
    const push = (t, scale = 1) =>
      keys.push({
        offset: t / end,
        transform: `translate(${pos[0] - 4}px, ${pos[1] - 3}px) scale(${scale})`,
        opacity,
        easing: ease,
      })
    steps.forEach((s, i) => {
      if (s.at !== undefined) pos = centerOf(s.at, s.dx, s.dy)
      if (i === 0) {
        push(0)
        opacity = s.hidden ? 0 : 1
        push(s.t)
        return
      }
      opacity = s.hidden ? 0 : 1
      push(s.t)
      if (s.click) {
        push(s.t + 0.07, 0.8)
        push(s.t + 0.22, 1)
        if (ripples) ripple(pos, s.t + 0.05)
      }
    })
    keys.sort((a, b) => a.offset - b.offset)
    for (const k of keys) k.offset = Math.min(1, Math.max(0, k.offset))
    node.animate(keys, { duration: end * 1000, fill: 'both' })
  }

  const camera = (steps, { selector = '.cam' } = {}) => {
    const cam = document.querySelector(selector)
    for (const a of cam.getAnimations()) a.cancel()
    const end = steps.at(-1).t
    const keys = steps.map((step) => {
      let transform = 'none'
      if (step.on !== 'full') {
        const s = step.s ?? 1.5
        const [x, y] = centerOf(step.on, step.dx, step.dy)
        transform = `translate(${800 - s * x}px, ${(step.y ?? 420) - s * y}px) scale(${s})`
      }
      return { offset: step.t / end, transform, easing: step.ease ?? 'cubic-bezier(.65,0,.35,1)' }
    })
    const start = () => cam.animate(keys, { duration: end * 1000, fill: 'both' })
    if (measuring) afterMeasure.push(start)
    else start()
  }

  const timeline = (segments) => {
    window.totalDuration = segments.reduce((n, [d]) => n + d, 0)
    const last = segments.at(-1)[2]
    window.warp = (t) => {
      for (const [d, a, b] of segments) {
        if (t <= d) return a + (b - a) * (t / d)
        t -= d
      }
      return last
    }
  }

  const fitWindow = ({ left = 40, top = 26, width = 1520, height = 760 } = {}) => {
    const first = frames()[0]
    const meta = first?.contentDocument.querySelector('meta[name="kit-viewport"]')
    const [w, h] = (meta?.content ?? '1180x760').split('x').map(Number)
    const s = Math.min(width / w, height / h)
    const y = top + (height - h * s) / 2
    const win = document.querySelector('.win')
    const app = document.querySelector('.app')
    Object.assign(win.style, {
      left: `${left + (width - w * s) / 2}px`,
      top: `${y}px`,
      width: `${w * s}px`,
      height: `${h * s}px`,
    })
    Object.assign(app.style, { width: `${w}px`, height: `${h}px`, transform: `scale(${s})` })
    for (const f of frames()) Object.assign(f.style, { width: `${w}px`, height: `${h}px` })
    return { left: left + (width - w * s) / 2, top: y, scale: s }
  }

  return {
    ready,
    fitWindow,
    beat,
    beats,
    visible,
    el,
    all,
    css,
    captions,
    text,
    rect,
    centerOf,
    measure,
    anim,
    ripple,
    cursor,
    camera,
    timeline,
    ...motion,
  }
})()

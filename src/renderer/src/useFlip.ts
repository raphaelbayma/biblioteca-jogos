/**
 * Reordenação fluida (FLIP): quando `key` muda, cada elemento que casa com `selector` dentro de
 * `containerRef` desliza da posição antiga até a nova, em vez de pular.
 * Elementos que acabaram de aparecer entram com um leve fade.
 *
 * As posições são guardadas em coordenadas do contêiner (offsetLeft/offsetTop), então rolar a
 * página não conta como movimento. Um ResizeObserver mantém essas posições em dia quando a janela
 * muda de tamanho sem mudar a ordem (aí não há animação, só a nova medida).
 * Se uma mudança chega no meio de outra, o elemento parte de onde está na tela, sem pulo.
 * Anima a propriedade `translate` (e não `transform`), que se soma a transforms próprios do elemento,
 * como o cartão em foco ampliado no modo tela cheia.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { reducedMotion } from './motion'

export const FLIP_MS = 380
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

interface Box {
  x: number
  y: number
}

export function useFlip(
  containerRef: React.RefObject<HTMLElement | null>,
  selector: string,
  idOf: (el: HTMLElement) => string,
  key: string
): void {
  const boxes = useRef(new Map<string, Box>())
  const lastKey = useRef(key)
  const running = useRef(new WeakMap<HTMLElement, Animation>())

  const measure = (): Map<string, Box> => {
    const map = new Map<string, Box>()
    const root = containerRef.current
    if (!root) return map
    for (const el of root.querySelectorAll<HTMLElement>(selector)) map.set(idOf(el), { x: el.offsetLeft, y: el.offsetTop })
    return map
  }

  useLayoutEffect(() => {
    const root = containerRef.current
    const before = boxes.current
    const changed = key !== lastKey.current
    lastKey.current = key
    const after = measure()
    boxes.current = after
    if (!root || !changed || before.size === 0 || reducedMotion()) return

    for (const el of root.querySelectorAll<HTMLElement>(selector)) {
      const id = idOf(el)
      const to = after.get(id)!
      const from = before.get(id)
      const prev = running.current.get(el)
      if (!from) {
        if (prev) continue
        const a = el.animate([{ opacity: 0, scale: '0.96' }, { opacity: 1, scale: '1' }], {
          duration: FLIP_MS * 0.8,
          delay: 60,
          easing: EASE,
          fill: 'backwards'
        })
        running.current.set(el, a)
        a.onfinish = () => running.current.delete(el)
        continue
      }
      // Ainda deslizando de uma mudança anterior: soma o deslocamento que está na tela agora.
      let ox = 0
      let oy = 0
      if (prev && prev.playState === 'running') {
        const [tx = '0', ty = '0'] = getComputedStyle(el).translate.split(' ')
        ox = parseFloat(tx) || 0
        oy = parseFloat(ty) || 0
        prev.cancel()
      }
      const dx = from.x - to.x + ox
      const dy = from.y - to.y + oy
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
      const a = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: FLIP_MS, easing: EASE })
      running.current.set(el, a)
      a.onfinish = () => running.current.delete(el)
    }
  })

  // O contêiner pode trocar (ex.: grade vazia e de volta); o observador acompanha o elemento atual.
  const observed = useRef<{ el: HTMLElement; ro: ResizeObserver } | null>(null)
  useEffect(() => {
    const root = containerRef.current
    if (observed.current?.el === root) return
    observed.current?.ro.disconnect()
    observed.current = null
    if (!root) return
    const ro = new ResizeObserver(() => (boxes.current = measure()))
    ro.observe(root)
    observed.current = { el: root, ro }
  })
  useEffect(() => () => observed.current?.ro.disconnect(), [])
}

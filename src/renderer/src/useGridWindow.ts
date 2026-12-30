import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const OVERSCAN_ROWS = 2

interface Metrics {
  cols: number
  /** Altura de uma fileira, já com o espaço entre fileiras. 0 = ainda não medida. */
  rowH: number
  rowGap: number
}

/**
 * Desenha só as fileiras da grade que estão na tela (mais uma folga em cima e embaixo).
 * Com bibliotecas grandes, isso mantém poucas dezenas de cartões no DOM em vez de milhares:
 * menos memória, menos trabalho a cada tecla e nenhuma capa fora da tela sendo decodificada.
 */
export function useGridWindow(
  scrollRef: React.RefObject<HTMLElement | null>,
  gridRef: React.RefObject<HTMLElement | null>,
  count: number
): {
  first: number
  last: number
  padTop: number
  padBottom: number
  scrollToIndex: (i: number) => void
} {
  const [m, setM] = useState<Metrics>({ cols: 1, rowH: 0, rowGap: 0 })
  const [rows, setRows] = useState({ first: 0, last: 8 })
  const mRef = useRef(m)
  mRef.current = m

  const gridTop = (): number => {
    const s = scrollRef.current
    const g = gridRef.current
    if (!s || !g) return 0
    return g.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop
  }

  const measure = useCallback(() => {
    const g = gridRef.current
    if (!g) return
    const cs = getComputedStyle(g)
    const cols = cs.gridTemplateColumns.split(' ').filter(Boolean).length || 1
    const rowGap = parseFloat(cs.rowGap) || 0
    const card = g.querySelector<HTMLElement>('.card')
    const rowH = card ? card.offsetHeight + rowGap : 0
    const cur = mRef.current
    if (cols !== cur.cols || Math.abs(rowH - cur.rowH) > 0.5) setM({ cols, rowH, rowGap })
  }, [gridRef])

  const update = useCallback(() => {
    const s = scrollRef.current
    const { rowH } = mRef.current
    if (!s || !rowH) return
    const y = s.scrollTop - gridTop()
    const first = Math.max(0, Math.floor(y / rowH) - OVERSCAN_ROWS)
    const last = Math.ceil((y + s.clientHeight) / rowH) + OVERSCAN_ROWS
    setRows((r) => (r.first === first && r.last === last ? r : { first, last }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRef])

  // Mede depois de cada render (barato: só lê o primeiro cartão) e acompanha o tamanho da janela.
  useLayoutEffect(() => {
    measure()
  })
  useLayoutEffect(update, [update, m, count])
  useEffect(() => {
    const s = scrollRef.current
    const g = gridRef.current
    if (!s || !g) return
    const ro = new ResizeObserver(() => {
      measure()
      update()
    })
    ro.observe(s)
    ro.observe(g)
    s.addEventListener('scroll', update, { passive: true })
    return () => {
      ro.disconnect()
      s.removeEventListener('scroll', update)
    }
  }, [scrollRef, gridRef, measure, update, count > 0])

  /** Rola só o necessário para a fileira do cartão i aparecer inteira. */
  const scrollToIndex = useCallback(
    (i: number) => {
      const s = scrollRef.current
      const { cols, rowH, rowGap } = mRef.current
      if (!s || !rowH) return
      const top = gridTop() + Math.floor(i / cols) * rowH
      const bottom = top + rowH - rowGap
      const margin = 12
      if (top < s.scrollTop + margin) s.scrollTo({ top: Math.max(0, top - margin), behavior: 'smooth' })
      else if (bottom > s.scrollTop + s.clientHeight - margin)
        s.scrollTo({ top: bottom - s.clientHeight + margin, behavior: 'smooth' })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scrollRef]
  )

  const totalRows = Math.ceil(count / m.cols)
  // Antes da primeira medida, desenha o bastante para encher a tela e poder medir.
  const last = m.rowH ? Math.min(totalRows - 1, rows.last) : Math.min(totalRows - 1, 8)
  const first = m.rowH ? Math.min(rows.first, Math.max(0, last)) : 0
  return {
    first: first * m.cols,
    last: Math.min(count, (last + 1) * m.cols),
    padTop: first * m.rowH,
    padBottom: m.rowH ? Math.max(0, totalRows - last - 1) * m.rowH : 0,
    scrollToIndex
  }
}

import { useEffect, useState } from 'react'
import type { ThemePref, ThemePreset } from '../../shared/types'
import { DEFAULT_THEME, PRESETS, applyTheme, parseTheme } from './theme'

/** Escolha de tema com prévia imediata; grava a cada mudança. */
export function ThemePicker(): React.JSX.Element {
  const [pref, setPref] = useState<ThemePref>(DEFAULT_THEME)

  useEffect(() => {
    void window.api.getPref('theme').then((raw) => setPref(parseTheme(raw)))
  }, [])

  function change(next: ThemePref): void {
    setPref(next)
    applyTheme(next)
    void window.api.setPref('theme', JSON.stringify(next))
  }

  const accent = pref.accent ?? PRESETS[pref.preset].accent

  return (
    <fieldset>
      <legend>Aparência</legend>
      <div className="swatches" role="radiogroup" aria-label="Tema">
        {(Object.keys(PRESETS) as ThemePreset[]).map((id) => {
          const p = PRESETS[id]
          return (
            <button
              key={id}
              role="radio"
              aria-checked={pref.preset === id}
              className={`swatch${pref.preset === id ? ' active' : ''}`}
              onClick={() => change({ preset: id, accent: pref.accent })}
              style={{ background: p.bg, color: p.text, borderColor: pref.preset === id ? accent : p.surface2 }}
            >
              <span className="swatch-ui">
                <span style={{ background: p.bg2 }} />
                <span style={{ background: p.surface }}>
                  <i style={{ background: pref.accent ?? p.accent }} />
                </span>
              </span>
              <span className="swatch-name">{p.label}</span>
            </button>
          )
        })}
      </div>
      <div className="accent-row">
        <label>
          <span className="small muted">Cor de destaque</span>
          <input
            type="color"
            value={accent}
            onChange={(e) => change({ preset: pref.preset, accent: e.target.value })}
            aria-label="Cor de destaque"
          />
          <code className="small">{accent}</code>
        </label>
        {pref.accent && (
          <button className="link" onClick={() => change({ preset: pref.preset, accent: null })}>
            Usar a cor do tema
          </button>
        )}
      </div>
    </fieldset>
  )
}

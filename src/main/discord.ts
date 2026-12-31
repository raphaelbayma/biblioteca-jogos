/**
 * Discord Rich Presence: mostra "Jogando <jogo>" no perfil enquanto um jogo está aberto.
 *
 * Fala direto com o Discord aberto no PC pelo pipe local \\?\pipe\discord-ipc-N.
 * Cada mensagem: opcode (int32 LE) + tamanho (int32 LE) + JSON.
 * Se o Discord não estiver aberto, nada acontece: tenta de novo no próximo jogo.
 */
import { connect, type Socket } from 'node:net'
import { randomUUID } from 'node:crypto'

const OP_HANDSHAKE = 0
const OP_FRAME = 1
const OP_CLOSE = 2

export interface PresenceActivity {
  details: string
  state?: string
  startedAt: number
  largeImage?: string | null
  largeText?: string
  /** Ícone pequeno no canto da capa (aqui: a medalha da última conquista do RetroAchievements). */
  smallImage?: string | null
  smallText?: string
  /** Até 2 botões com link, visíveis para quem abre o seu perfil (não para você mesmo). */
  buttons?: { label: string; url: string }[]
}

function encode(op: number, payload: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(payload), 'utf8')
  const head = Buffer.alloc(8)
  head.writeInt32LE(op, 0)
  head.writeInt32LE(json.length, 4)
  return Buffer.concat([head, json])
}

export function pipePath(n: number): string {
  return process.env.BIBLIOTECA_DISCORD_PIPE ? `${process.env.BIBLIOTECA_DISCORD_PIPE}-${n}` : `\\\\?\\pipe\\discord-ipc-${n}`
}

export class DiscordPresence {
  private socket: Socket | null = null
  private ready = false
  private connecting: Promise<boolean> | null = null
  private buffer = Buffer.alloc(0)
  private clientId: string | null = null

  /** Último erro, para exibir em "Testar". */
  lastError: string | null = null

  private tryPipe(n: number, clientId: string): Promise<Socket | null> {
    return new Promise((resolve) => {
      const s = connect(pipePath(n))
      const fail = (): void => {
        s.destroy()
        resolve(null)
      }
      s.once('error', fail)
      s.once('connect', () => {
        s.off('error', fail)
        resolve(s)
      })
    })
  }

  private connect(clientId: string): Promise<boolean> {
    if (this.socket && this.ready && this.clientId === clientId) return Promise.resolve(true)
    if (this.connecting) return this.connecting
    this.disconnect()
    this.connecting = (async () => {
      this.lastError = null
      for (let n = 0; n < 10; n++) {
        const s = await this.tryPipe(n, clientId)
        if (!s) continue
        const ok = await this.handshake(s, clientId)
        if (ok) return true
        s.destroy()
      }
      this.lastError ??= 'Discord não está aberto neste PC.'
      return false
    })().finally(() => (this.connecting = null))
    return this.connecting
  }

  private handshake(s: Socket, clientId: string): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(false, 'O Discord não respondeu.'), 5000)
      const done = (ok: boolean, err?: string): void => {
        clearTimeout(timer)
        if (!ok) this.lastError = err ?? 'Falha ao conectar ao Discord.'
        resolve(ok)
      }
      this.buffer = Buffer.alloc(0)
      s.on('data', (chunk: Buffer) => {
        this.buffer = Buffer.concat([this.buffer, chunk])
        while (this.buffer.length >= 8) {
          const op = this.buffer.readInt32LE(0)
          const len = this.buffer.readInt32LE(4)
          if (this.buffer.length < 8 + len) break
          let msg: { cmd?: string; evt?: string; data?: { message?: string; code?: number }; message?: string } = {}
          try {
            msg = JSON.parse(this.buffer.subarray(8, 8 + len).toString('utf8'))
          } catch {
            /* ignora quadro inválido */
          }
          this.buffer = this.buffer.subarray(8 + len)
          if (op === OP_CLOSE) {
            done(false, msg.message ? `Discord recusou: ${msg.message}` : 'Discord fechou a conexão.')
            this.disconnect()
            return
          }
          if (msg.evt === 'READY' && !this.ready) {
            this.ready = true
            this.socket = s
            this.clientId = clientId
            this.lastError = null
            done(true)
          } else if (msg.evt === 'ERROR') {
            this.lastError = msg.data?.message ?? 'Erro do Discord.'
          }
        }
      })
      s.on('close', () => {
        if (this.socket === s) {
          this.socket = null
          this.ready = false
        }
        done(false, 'Discord fechou a conexão.')
      })
      s.on('error', () => undefined)
      s.write(encode(OP_HANDSHAKE, { v: 1, client_id: clientId }))
    })
  }

  async set(clientId: string, a: PresenceActivity): Promise<boolean> {
    if (!(await this.connect(clientId)) || !this.socket) return false
    const activity: Record<string, unknown> = {
      type: 0,
      details: a.details.slice(0, 128),
      timestamps: { start: a.startedAt },
      instance: false
    }
    if (a.state) activity.state = a.state.slice(0, 128)
    const assets: Record<string, string> = {}
    if (a.largeImage && /^https:\/\//.test(a.largeImage)) {
      assets.large_image = a.largeImage
      assets.large_text = (a.largeText ?? a.details).slice(0, 128)
    }
    if (a.smallImage && /^https:\/\//.test(a.smallImage)) {
      assets.small_image = a.smallImage
      if (a.smallText) assets.small_text = a.smallText.slice(0, 128)
    }
    if (Object.keys(assets).length) activity.assets = assets
    const buttons = (a.buttons ?? []).filter((b) => /^https:\/\//.test(b.url)).slice(0, 2)
    if (buttons.length) activity.buttons = buttons.map((b) => ({ label: b.label.slice(0, 32), url: b.url.slice(0, 512) }))
    this.socket.write(encode(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: randomUUID() }))
    return true
  }

  clear(): void {
    if (this.socket && this.ready) {
      this.socket.write(encode(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid }, nonce: randomUUID() }))
    }
  }

  disconnect(): void {
    this.socket?.destroy()
    this.socket = null
    this.ready = false
  }
}

/**
 * Pasta de jogos ocultos protegida por senha.
 *
 * Com senha definida e a pasta trancada, o processo principal nem envia os jogos ocultos
 * para a interface (lista, busca, estatísticas, Discord). A senha fica guardada só como
 * hash scrypt com sal; destrancar vale até fechar o app, clicar em "Trancar" ou
 * deixar a janela em segundo plano por 10 minutos.
 *
 * Isso protege a interface do app. Os arquivos em C:\Games continuam visíveis no Explorer.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { PrivacyStatus } from '../shared/types'

const KEY = 'privacy.hash'
const MIN_LEN = 4

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFC'), salt, 32, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key)))
  )
}

export class Privacy {
  private unlocked = false
  private failures = 0
  private blockedUntil = 0

  constructor(private db: DatabaseSync) {}

  private stored(): { salt: Buffer; hash: Buffer } | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined
    if (!row) return null
    const [salt, hash] = row.value.split(':')
    if (!salt || !hash) return null
    return { salt: Buffer.from(salt, 'hex'), hash: Buffer.from(hash, 'hex') }
  }

  hasPassword(): boolean {
    return this.stored() !== null
  }

  /** Trancada = existe senha e ela não foi digitada nesta sessão. */
  isLocked(): boolean {
    return this.hasPassword() && !this.unlocked
  }

  status(): PrivacyStatus {
    return { hasPassword: this.hasPassword(), locked: this.isLocked() }
  }

  private async check(password: string): Promise<boolean> {
    const s = this.stored()
    if (!s) return true
    if (Date.now() < this.blockedUntil) {
      throw new Error(`Muitas tentativas. Aguarde ${Math.ceil((this.blockedUntil - Date.now()) / 1000)} s.`)
    }
    const ok = timingSafeEqual(await derive(password, s.salt), s.hash)
    if (ok) {
      this.failures = 0
    } else if (++this.failures >= 5) {
      // Depois de 5 erros, espera crescente: 30 s, 60 s, 120 s…
      this.blockedUntil = Date.now() + 30_000 * 2 ** (this.failures - 5)
    }
    return ok
  }

  async unlock(password: string): Promise<boolean> {
    if (await this.check(password)) {
      this.unlocked = true
      return true
    }
    return false
  }

  lock(): void {
    this.unlocked = false
  }

  /** Define ou troca a senha. Para trocar, a senha atual precisa estar certa. */
  async setPassword(current: string | null, next: string): Promise<void> {
    if (next.length < MIN_LEN) throw new Error(`A senha precisa ter pelo menos ${MIN_LEN} caracteres.`)
    if (this.hasPassword() && !(await this.check(current ?? ''))) throw new Error('Senha atual incorreta.')
    const salt = randomBytes(16)
    const hash = await derive(next, salt)
    this.db
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run(KEY, `${salt.toString('hex')}:${hash.toString('hex')}`)
    this.unlocked = true
  }

  async removePassword(current: string): Promise<void> {
    if (!(await this.check(current))) throw new Error('Senha incorreta.')
    this.db.prepare('DELETE FROM settings WHERE key = ?').run(KEY)
    this.unlocked = false
  }
}

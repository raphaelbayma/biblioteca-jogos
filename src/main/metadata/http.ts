const UA = 'biblioteca-jogos/0.1 (+local)'

export class HttpError extends Error {
  constructor(
    public status: number,
    url: string
  ) {
    super(`HTTP ${status} em ${new URL(url).host}`)
  }
}

export async function getJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(url, {
    ...init,
    headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000)
  })
  if (!r.ok) throw new HttpError(r.status, url)
  return (await r.json()) as T
}

export async function getText(url: string): Promise<string> {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
  if (!r.ok) throw new HttpError(r.status, url)
  return r.text()
}

export async function getBinary(url: string): Promise<{ data: Buffer; contentType: string }> {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
  if (!r.ok) throw new HttpError(r.status, url)
  return { data: Buffer.from(await r.arrayBuffer()), contentType: r.headers.get('content-type') ?? '' }
}

export async function urlExists(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) })
    return r.ok
  } catch {
    return false
  }
}

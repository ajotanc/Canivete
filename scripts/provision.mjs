// Provisiona o banco e o bucket do Canivete no Appwrite (TablesDB + Storage), seguindo o modelo do Prismio.
// Idempotente: o que já existe é pulado ou atualizado. Uso: pnpm provision [--reset]
//   --reset apaga e recria as tabelas, mas só se nenhuma tiver linhas (nunca apaga dado real).
// Lê .env (e .env.local, se existir); precisa de APPWRITE_API_KEY, que nunca vai ao front.
import { existsSync, readFileSync } from 'node:fs'

function loadEnv() {
  const merged = {}
  for (const file of ['../.env', '../.env.local']) {
    const url = new URL(file, import.meta.url)
    if (!existsSync(url)) continue
    for (const rawLine of readFileSync(url, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#') || !line.includes('=')) continue
      const eq = line.indexOf('=')
      const key = line.slice(0, eq).trim()
      const value = line.slice(eq + 1).replace(/\s+#.*$/, '').trim()
      if (value !== '') merged[key] = value
    }
  }
  return merged
}

const env = loadEnv()
const endpoint = env.APPWRITE_ENDPOINT ?? env.VITE_APPWRITE_ENDPOINT
const project = env.APPWRITE_PROJECT_ID ?? env.VITE_APPWRITE_PROJECT_ID
const DB = env.APPWRITE_DATABASE_ID ?? env.SANTA_DATABASE_ID ?? '6ac4600700188c531e4f'
const key = env.APPWRITE_API_KEY
if (!endpoint || !project || !key) {
  throw new Error('Faltam variáveis no .env (VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID e APPWRITE_API_KEY).')
}

const call = async (method, path, body) => {
  const res = await fetch(`${endpoint}${path}`, {
    method,
    headers: { 'X-Appwrite-Project': project, 'X-Appwrite-Key': key, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(`${method} ${path}: ${json.message ?? res.statusText}`), { code: res.status })
  return json
}
const exists = (err) => err?.code === 409
const log = (...a) => console.log(...a)
const T = `/tablesdb/${DB}/tables`

// Colunas: s = string, d = datetime, f = float, n = integer, b = boolean.
const s = (k, size = 64, req = false, array = false) => ({ t: 's', k, size, req, array })
const d = (k, req = false) => ({ t: 'd', k, req })
const f = (k, req = false) => ({ t: 'f', k, req })
const n = (k, req = false) => ({ t: 'n', k, req })
const b = (k, req = false, def) => ({ t: 'b', k, req, def })

// `raffles` libera leitura e criação públicas (sem update/delete); as tabelas `santa_*` não dão permissão a ninguém (só a Function acessa).
const tables = [
  {
    id: 'raffles',
    name: 'Sorteios',
    permissions: ['read("any")', 'create("any")'],
    cols: [
      s('participants', 100, true, true),
      s('winners', 100, true, true),
      d('drawnAt', true),
      s('hash', 64, true),
    ],
    idx: [],
  },
  {
    id: 'santa_groups',
    name: 'Grupos do Amigo Secreto',
    permissions: [],
    cols: [
      s('name', 80, true),
      f('budget', false),
      s('eventDate', 10, false),
      s('status', 10, true),
      s('ownerId', 36, true),
      s('slug', 40, false),
      s('exclusions', 80, false, true),
      s('color', 20, false),
      s('cover', 36, false),
    ],
    idx: [['idx_owner', 'key', ['ownerId']]],
  },
  {
    id: 'santa_participants',
    name: 'Participantes do Amigo Secreto',
    permissions: [],
    cols: [
      s('groupId', 36, true),
      s('name', 60, true),
      s('nameKey', 60, true),
      s('wishlist', 620, false, true),
      s('pinHash', 200, false),
      n('failedAttempts', true),
      d('lockedUntil', false),
      s('assignedToId', 36, false),
      b('isOrganizer', true),
      b('revealed', false, false),
    ],
    idx: [
      ['idx_group', 'key', ['groupId']],
      ['uniq_group_name', 'unique', ['groupId', 'nameKey']],
    ],
  },
  {
    id: 'santa_questions',
    name: 'Perguntas do Amigo Secreto',
    permissions: [],
    cols: [
      s('groupId', 36, true),
      s('fromId', 36, true),
      s('toId', 36, true),
      s('question', 200, true),
      s('answer', 300, false),
    ],
    idx: [
      ['idx_q_from', 'key', ['groupId', 'fromId']],
      ['idx_q_to', 'key', ['groupId', 'toId']],
    ],
  },
  {
    id: 'santa_posts',
    name: 'Mural do Amigo Secreto',
    permissions: [],
    cols: [
      s('groupId', 36, true),
      s('authorId', 36, true),
      s('text', 300, true),
    ],
    idx: [['idx_post_group', 'key', ['groupId']]],
  },
]

// Bucket das imagens de capa do amigo secreto: leitura pública, escrita só pela Function.
const buckets = [
  {
    bucketId: 'santa_covers',
    name: 'Capas do Amigo Secreto',
    permissions: ['read("any")'],
    fileSecurity: false,
    enabled: true,
    maximumFileSize: 2_000_000,
    allowedFileExtensions: ['webp'],
    compression: 'none',
    encryption: false,
    antivirus: false,
  },
]

if (process.argv.includes('--reset')) {
  const all = tables.map((t) => t.id)
  for (const id of all) {
    try {
      const { total } = await call('GET', `${T}/${id}/rows?queries[]=${encodeURIComponent(JSON.stringify({ method: 'limit', values: [1] }))}`)
      if (total > 0) throw new Error(`A tabela ${id} tem linhas; --reset recusado.`)
    } catch (err) {
      if (err.code !== 404) throw err
    }
  }
  for (const id of all) {
    try {
      await call('DELETE', `${T}/${id}`)
      log('tabela apagada:', id)
    } catch (err) {
      if (err.code !== 404) throw err
    }
  }
}

try {
  await call('POST', '/tablesdb', { databaseId: DB, name: 'Canivete' })
  log('banco criado:', DB)
} catch (err) {
  if (!exists(err)) throw err
}

async function waitColumns(t) {
  for (let i = 0; i < 90; i++) {
    const { columns } = await call('GET', `${T}/${t.id}/columns`)
    if (columns.every((c) => c.status === 'available')) return
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`Colunas de ${t.id} não ficaram disponíveis.`)
}

for (const t of tables) {
  const body = { tableId: t.id, name: t.name, permissions: t.permissions, rowSecurity: false }
  try {
    await call('POST', T, body)
    log('tabela criada:', t.id)
  } catch (err) {
    if (!exists(err)) throw err
    await call('PUT', `${T}/${t.id}`, body)
    log('tabela atualizada:', t.id)
  }
  for (const c of t.cols) {
    const kind = { s: 'string', d: 'datetime', f: 'float', n: 'integer', b: 'boolean' }[c.t]
    const payload = { key: c.k, required: c.req }
    if (c.t === 's') payload.size = c.size
    if (c.array) payload.array = true
    if (c.t === 'b' && !c.req && c.def !== undefined) payload.default = c.def
    try {
      await call('POST', `${T}/${t.id}/columns/${kind}`, payload)
      log('  coluna criada:', t.id, c.k)
    } catch (err) {
      if (!exists(err)) throw err
    }
  }
}

for (const t of tables) {
  await waitColumns(t)
  for (const [name, type, columns] of t.idx) {
    try {
      await call('POST', `${T}/${t.id}/indexes`, { key: name, type, columns })
      log('  índice criado:', t.id, name)
    } catch (err) {
      if (!exists(err)) throw err
    }
  }
}

for (const bucket of buckets) {
  try {
    await call('POST', '/storage/buckets', bucket)
    log('bucket criado:', bucket.bucketId)
  } catch (err) {
    if (!exists(err)) throw err
    const { bucketId, ...updateBody } = bucket
    await call('PUT', `/storage/buckets/${bucketId}`, updateBody)
    log('bucket atualizado:', bucketId)
  }
}

for (const t of tables) await waitColumns(t)
log('pronto.')

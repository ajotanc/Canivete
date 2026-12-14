// Sessão de teste SEM login manual para o Canivete (baseado em D:/Apps/dev-session.mjs).
// Cria um usuário de teste (e-mail @example.invalid) pela chave de API do .env, abre a sessão dele,
// chama a Function do Amigo Secreto como ele e apaga tudo (grupos, participantes, perguntas, recados, capas e usuário) no fim.
//
//   node scripts/dev-session.mjs create                              cria usuário e imprime { userId, email, cookies }
//   node scripts/dev-session.mjs call <função> '<json>' '<cookies>'  executa a Function como esse usuário (ex.: secret-santa)
//   node scripts/dev-session.mjs cleanup <userId>                    apaga grupos do usuário, dados vinculados e o próprio usuário
//   node scripts/dev-session.mjs ... --env caminho/.env              usa outro arquivo .env
//
// No navegador (aba aberta no site): localStorage.setItem('cookieFallback', '<cookies>'); location.reload()
// Variáveis lidas: VITE_APPWRITE_ENDPOINT (ou APPWRITE_ENDPOINT), VITE_APPWRITE_PROJECT_ID (ou APPWRITE_PROJECT_ID) e APPWRITE_API_KEY.
// Segurança: a chave de API fica só no .env/.env.local (nunca no Git, no bundle nem na Netlify); apague sempre o que criou.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const argv = process.argv.slice(2)
const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined)

function loadEnv() {
  const custom = flag('--env')
  const files = custom ? [resolve(custom)] : [new URL('../.env', import.meta.url), new URL('../.env.local', import.meta.url)]
  const merged = {}
  for (const file of files) {
    if (!existsSync(file)) continue
    for (const rawLine of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#') || !line.includes('=')) continue
      const eq = line.indexOf('=')
      const k = line.slice(0, eq).trim()
      const v = line.slice(eq + 1).replace(/\s+#.*$/, '').trim()
      if (v !== '') merged[k] = v
    }
  }
  return merged
}

const env = loadEnv()
const endpoint = env.APPWRITE_ENDPOINT ?? env.VITE_APPWRITE_ENDPOINT
const project = env.APPWRITE_PROJECT_ID ?? env.VITE_APPWRITE_PROJECT_ID
const DB = env.APPWRITE_DATABASE_ID ?? env.SANTA_DATABASE_ID ?? '6ac4600700188c531e4f'
const BUCKET = env.SANTA_COVERS_BUCKET_ID ?? 'santa_covers'
const key = env.APPWRITE_API_KEY
if (!endpoint || !project || !key) {
  throw new Error('Faltam VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID ou APPWRITE_API_KEY no .env/.env.local.')
}

const call = async (method, path, body, headers = {}) => {
  const res = await fetch(`${endpoint}${path}`, {
    method,
    headers: { 'X-Appwrite-Project': project, 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, json: await res.json().catch(() => ({})), cookies: res.headers.get('x-fallback-cookies') }
}
const admin = (method, path, body) => call(method, path, body, { 'X-Appwrite-Key': key })
const must = (r) => {
  if (r.status >= 400) throw new Error(`${r.status} ${r.json.message ?? ''}`)
  return r
}
const q = (o) => encodeURIComponent(JSON.stringify(o))

const [cmd, ...args] = argv.filter((a, i) => !(a === '--env' || argv[i - 1] === '--env'))

if (cmd === 'create') {
  const email = `dev-${randomBytes(4).toString('hex')}@example.invalid`
  const user = must(
    await admin('POST', '/users', {
      userId: 'unique()',
      email,
      password: `${randomBytes(12).toString('base64')}aA1!`,
      name: 'Teste',
    }),
  ).json
  const token = must(await admin('POST', `/users/${user.$id}/tokens`, {})).json
  const session = must(await call('POST', '/account/sessions/token', { userId: user.$id, secret: token.secret }))
  console.log(JSON.stringify({ userId: user.$id, email, cookies: session.cookies }))
} else if (cmd === 'call') {
  const [fn, json, cookies] = args
  if (!fn || !json || !cookies) throw new Error('uso: call <função> <json> <cookies>')
  const r = must(
    await call(
      'POST',
      `/functions/${fn}/executions`,
      { body: json, async: false, method: 'POST', headers: { 'content-type': 'application/json' } },
      { 'X-Fallback-Cookies': cookies },
    ),
  )
  console.log(r.json.responseStatusCode, r.json.responseBody)
  if (r.json.status === 'failed' && r.json.errors) console.error(r.json.errors)
} else if (cmd === 'cleanup') {
  const [userId] = args
  if (!userId) throw new Error('uso: cleanup <userId>')
  const { json: groups } = await admin(
    'GET',
    `/tablesdb/${DB}/tables/santa_groups/rows?queries[0]=${q({ method: 'equal', attribute: 'ownerId', values: [userId] })}&queries[1]=${q({ method: 'limit', values: [100] })}`,
  )
  for (const group of groups.rows ?? []) {
    for (const table of ['santa_questions', 'santa_posts', 'santa_participants']) {
      const { json: rows } = await admin(
        'GET',
        `/tablesdb/${DB}/tables/${table}/rows?queries[0]=${q({ method: 'equal', attribute: 'groupId', values: [group.$id] })}&queries[1]=${q({ method: 'limit', values: [100] })}`,
      )
      for (const row of rows.rows ?? []) await admin('DELETE', `/tablesdb/${DB}/tables/${table}/rows/${row.$id}`)
    }
    if (group.cover) await admin('DELETE', `/storage/buckets/${BUCKET}/files/${group.cover}`)
    await admin('DELETE', `/tablesdb/${DB}/tables/santa_groups/rows/${group.$id}`)
  }
  await admin('DELETE', `/users/${userId}`)
  console.log('apagado', userId)
} else {
  console.error('uso: create | call <função> <json> <cookies> | cleanup <userId>')
  process.exit(1)
}

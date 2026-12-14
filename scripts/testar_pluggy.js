// Teste da API da Pluggy com contas reais. So le e imprime: nao abre o
// financas.db e nao grava nada.
//
//   node scripts/testar_pluggy.js
//
// No .env.local: PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEM_IDS
// (um por banco, separados por virgula).

const fs = require('fs')
const path = require('path')

const API = 'https://api.pluggy.ai'

function lerEnv() {
  const arquivo = path.join(__dirname, '..', '.env.local')
  if (!fs.existsSync(arquivo)) return {}
  const env = {}
  for (const linha of fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2')
  }
  return env
}

async function chamar(url, opcoes) {
  const resposta = await fetch(url, opcoes)
  const texto = await resposta.text()
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}: ${texto}`)
  return JSON.parse(texto)
}

async function principal() {
  const env = lerEnv()
  const faltando = ['PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'PLUGGY_ITEM_IDS'].filter(
    (nome) => !env[nome],
  )
  if (faltando.length) throw new Error(`Falta no .env.local: ${faltando.join(', ')}`)

  const { apiKey } = await chamar(`${API}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: env.PLUGGY_CLIENT_ID,
      clientSecret: env.PLUGGY_CLIENT_SECRET,
    }),
  })

  const itens = env.PLUGGY_ITEM_IDS.split(',').map((id) => id.trim()).filter(Boolean)
  for (const itemId of itens) {
    console.log(`\nItem ${itemId}`)
    try {
      const { results } = await chamar(`${API}/accounts?itemId=${encodeURIComponent(itemId)}`, {
        headers: { 'X-API-KEY': apiKey },
      })
      if (!results.length) console.log('  Nenhuma conta.')
      // O saldo sai cru, como a API mandou, para conferir a unidade no banco.
      for (const conta of results) {
        console.log(`  ${conta.type} / ${conta.subtype} / ${conta.name}`)
        console.log(`    balance: ${conta.balance} ${conta.currencyCode}`)
        console.log(`    updatedAt: ${conta.updatedAt}`)
        if (conta.creditData?.balanceDueDate) {
          console.log(`    vencimento: ${conta.creditData.balanceDueDate}`)
        }
      }
    } catch (erro) {
      console.log(`  Erro: ${erro.message}`)
      process.exitCode = 1
    }
  }
}

principal().catch((erro) => {
  console.error(erro.message)
  process.exitCode = 1
})

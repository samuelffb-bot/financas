/* eslint-disable no-console */
/**
 * Carrega dados/planilha-2026.json no SQLite.
 *
 *   node scripts/importar.js                         # dry-run: nao escreve
 *   node scripts/importar.js --confirmar             # escreve
 *   node scripts/importar.js --confirmar --recriar   # apaga e recarrega
 *
 * O script termina numa CONFERENCIA contra os totais da aba Controle. Uma
 * migracao que nao reproduz os numeros da origem nao esta pronta, esta
 * silenciosamente errada, e nada aqui daria erro por conta propria.
 */
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const catalogo = require('../src/lib/catalogo.json');

const raiz = path.join(__dirname, '..');
const CONFIRMAR = process.argv.includes('--confirmar');
const RECRIAR = process.argv.includes('--recriar');

const MESES = ['Janeiro', 'Fevereiro', 'Marco', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const avisos = [];
const aviso = (m) => { if (!avisos.includes(m)) avisos.push(m); };

/** Sem acento, minusculo: para comparar texto digitado a mao. */
const chave = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Reais -> centavos. Arredonda UMA vez, aqui, e nunca mais se toca em float. */
const centavos = (v) => Math.round(Number(v || 0) * 100);

const CODIGOS_FORMA = new Set(catalogo.formas.map((f) => f.codigo));
const CODIGOS_CATEGORIA = new Set(catalogo.categorias.map((c) => c.codigo));

/**
 * Qual cartao este lancamento quita.
 *
 * Na planilha isso e a descricao ser literalmente "Pagamento Fatura", e um
 * typo fazia o valor sumir da conta sem erro. A heuristica roda UMA vez, aqui
 * na migracao, e o resultado vira coluna: daqui pra frente e um campo.
 */
function cartaoQuitado(lanc) {
  if (lanc.tipo !== 'pagamento') return null;
  const texto = chave(lanc.pessoa) + ' ' + chave(lanc.descricao);
  // A palavra "pagamento" nao e enfeite: sem ela, a COMPRA no cartao conjunto
  // (pessoa "Cartao conjunto", descricao "Cartao conjunto") seria lida como
  // quitacao dele - o gasto viraria abatimento, e a fatura sairia menor.
  if (!texto.includes('pagamento')) return null;
  const cartao = texto.includes('cartao conjunto') ? 'Conj'
    : texto.includes('fatura') ? 'Cre' : null;
  // E quitar um cartao POR ele mesmo nao existe.
  return cartao && cartao !== lanc.forma ? cartao : null;
}

// ---------------------------------------------------------------- leitura
const origem = path.join(raiz, 'dados', 'planilha-2026.json');
if (!fs.existsSync(origem)) {
  console.error('Nao achei ' + origem + '.');
  console.error('Rode antes: python scripts/exportar_planilha.py "<caminho do .xlsm>"');
  process.exit(1);
}
const dados = JSON.parse(fs.readFileSync(origem, 'utf8'));

// ---------------------------------------------------------------- pessoas
// Um id por nome. Na planilha isso e texto solto, e por isso aluno e devedor
// se casam por NOME: dois homonimos viram um so, sem erro nenhum.
const pessoas = new Map();
function pessoa(nome) {
  const limpo = String(nome || '').trim();
  if (!limpo) return null;
  const k = chave(limpo);
  if (!pessoas.has(k)) {
    pessoas.set(k, { nome: limpo, ehAluno: 0, ehDevedor: 0, ano: null, escola: null });
  }
  return pessoas.get(k);
}

for (const l of dados.lancamentos) pessoa(l.pessoa);
for (const a of dados.aulas) {
  const p = pessoa(a.aluno);
  if (!p) continue;
  p.ehAluno = 1;
  // ano e escola sao atributos do ALUNO, nao da aula: na planilha a coluna da
  // aula ja era um INDEX/MATCH que copiava do primeiro registro dele.
  if (a.ano && !p.ano) p.ano = Math.round(a.ano);
  if (a.escola && !p.escola) p.escola = a.escola;
}
// As listas de apoio da aba Dados sao colunas com formula: celula "vazia" vem
// como 0, e virava um aluno chamado "0". Nome so de digitos nao e gente.
const soNumero = (nome) => /^\s*\d+\s*$/.test(String(nome ?? ''));
for (const nome of dados.alunos || []) {
  if (soNumero(nome)) { aviso('nome so de digitos na lista de alunos, ignorado: "' + nome + '"'); continue; }
  const p = pessoa(nome); if (p) p.ehAluno = 1;
}
for (const nome of dados.devedores || []) {
  if (soNumero(nome)) { aviso('nome so de digitos na lista de devedores, ignorado: "' + nome + '"'); continue; }
  const p = pessoa(nome); if (p) p.ehDevedor = 1;
}

// ------------------------------------------------------------ lancamentos
const lancamentos = [];
for (const l of dados.lancamentos) {
  const t = chave(l.tipo);
  const tipo = t === 'pagamento' ? 'pagamento' : t === 'recebimento' ? 'recebimento' : null;
  if (!tipo) { aviso('tipo desconhecido: "' + l.tipo + '"'); continue; }
  if (!l.data) { aviso('lancamento sem data: "' + l.descricao + '"'); continue; }
  // Data fora de faixa nao e recusada: o dinheiro e real e recusar torceria o
  // saldo. Mas ela tem que APARECER - a planilha tem lancamentos em 1900 (o
  // serial de data do Excel quebrado), e eles somam no saldo caladinhos.
  if (l.data < '2000-01-01' || l.data > '2100-01-01') {
    aviso('data suspeita, importada assim mesmo: ' + l.data + ' "'
      + l.pessoa + ' / ' + l.descricao + '" R$ ' + l.valor);
  }
  if (!CODIGOS_FORMA.has(l.forma)) { aviso('forma fora do catalogo: "' + l.forma + '"'); continue; }
  if (!CODIGOS_CATEGORIA.has(l.categoria)) { aviso('categoria fora do catalogo: "' + l.categoria + '"'); continue; }

  // Valor negativo: a planilha aceita porque saldo la e subtracao com sinal,
  // entao um "Acerto" de -100,00 num Pagamento e um estorno. Aqui o valor e
  // sempre positivo e quem da o sinal e o tipo, entao o lancamento vira o seu
  // oposto. O efeito no saldo e identico, e o registro para de mentir.
  let tipoFinal = tipo;
  let valor = centavos(l.valor);
  if (valor < 0) {
    tipoFinal = tipo === 'pagamento' ? 'recebimento' : 'pagamento';
    valor = -valor;
    aviso('valor negativo invertido: ' + l.data + ' "' + l.descricao + '" '
      + l.valor + ' vira ' + tipoFinal);
  }

  lancamentos.push({
    tipo: tipoFinal,
    data: l.data,
    pessoa: pessoa(l.pessoa),
    descricao: l.descricao,
    valor,
    forma: l.forma,
    categoria: l.categoria,
    quita: cartaoQuitado({ tipo: tipoFinal, pessoa: l.pessoa, descricao: l.descricao, forma: l.forma }),
    transferencia: null,
  });
}

// Amarra o par de cada transferencia (sai de uma conta, entra na outra), para
// que apagar uma ponta apague a outra. A macro gravava as duas linhas soltas,
// e nada as ligava: apagar so uma torcia o saldo das duas contas de uma vez.
{
  const pendentes = new Map();
  lancamentos.forEach((l, i) => {
    if (l.categoria !== 'Trans') return;
    const k = l.data + '|' + l.valor;
    const par = pendentes.get(k);
    if (par !== undefined && lancamentos[par].tipo !== l.tipo) {
      const id = 't' + par;
      lancamentos[par].transferencia = id;
      l.transferencia = id;
      pendentes.delete(k);
    } else {
      pendentes.set(k, i);
    }
  });
  const soltas = lancamentos.filter((l) => l.categoria === 'Trans' && !l.transferencia).length;
  if (soltas) aviso(soltas + ' transferencias sem par (ficam como lancamento avulso)');
}

// ------------------------------------------------------------------ aulas
const aulas = [];
for (const a of dados.aulas) {
  const p = pessoa(a.aluno);
  const minutos = Math.round(Number(a.tempo_horas || 0) * 60);
  if (!p || !a.data || minutos <= 0) {
    aviso('aula ignorada: ' + a.data + ' ' + a.aluno + ' ' + a.tempo_horas + 'h');
    continue;
  }
  aulas.push({ data: a.data, aluno: p, minutos, valor: centavos(a.valor) });
}

// ------------------------------------------------------------------ metas
const metas = [];
for (const m of dados.metas) {
  const i = MESES.findIndex((x) => chave(x) === chave(m.mes));
  if (i < 0) { aviso('mes desconhecido em Metas: "' + m.mes + '"'); continue; }
  metas.push({
    mes: '2026-' + String(i + 1).padStart(2, '0'),
    previsao: centavos(m.previsao_receita),
    gastos: centavos(m.orcamento_gastos),
    contas: centavos(m.contas_fixas),
    aluguel: centavos(m.aluguel),
  });
}

// ----------------------------------------------------------------- escrita
const caminho = process.env.FINANCAS_DB || path.join(raiz, 'dados', 'financas.db');
fs.mkdirSync(path.dirname(caminho), { recursive: true });
const banco = new Database(caminho);
banco.pragma('foreign_keys = ON');
banco.exec(fs.readFileSync(path.join(raiz, 'src', 'lib', 'schema.sql'), 'utf8'));

const semearForma = banco.prepare(
  'INSERT INTO formas (codigo, nome, tipo, ordem) VALUES (?, ?, ?, ?)'
  + ' ON CONFLICT(codigo) DO UPDATE SET nome=excluded.nome, tipo=excluded.tipo, ordem=excluded.ordem');
const semearCategoria = banco.prepare(
  'INSERT INTO categorias (codigo, nome, ordem) VALUES (?, ?, ?)'
  + ' ON CONFLICT(codigo) DO UPDATE SET nome=excluded.nome, ordem=excluded.ordem');
banco.transaction(() => {
  for (const f of catalogo.formas) semearForma.run(f.codigo, f.nome, f.tipo, f.ordem);
  for (const c of catalogo.categorias) semearCategoria.run(c.codigo, c.nome, c.ordem);
})();

const jaTem = banco.prepare('SELECT COUNT(*) n FROM lancamentos').get().n;
const alunos = [...pessoas.values()].filter((p) => p.ehAluno).length;
const pares = lancamentos.filter((l) => l.transferencia).length / 2;

console.log('');
console.log('Origem ....... ' + dados.origem);
console.log('Banco ........ ' + caminho);
console.log('');
console.log('  pessoas      ' + pessoas.size + '  (' + alunos + ' alunos)');
console.log('  lancamentos  ' + lancamentos.length + ' de ' + dados.lancamentos.length);
console.log('  aulas        ' + aulas.length + ' de ' + dados.aulas.length);
console.log('  metas        ' + metas.length);
console.log('  quitacoes    ' + lancamentos.filter((l) => l.quita).length);
console.log('  transferenc. ' + pares + ' pares');

if (avisos.length) {
  console.log('');
  console.log('AVISOS:');
  for (const a of avisos) console.log('  - ' + a);
}

if (!CONFIRMAR) {
  console.log('');
  console.log('Dry-run: nada foi escrito. Rode com --confirmar.'
    + (jaTem ? ' (o banco ja tem ' + jaTem + ' lancamentos)' : ''));
  process.exit(0);
}

if (jaTem && !RECRIAR) {
  console.error('');
  console.error('O banco ja tem ' + jaTem + ' lancamentos. Use --recriar para apagar e recarregar.');
  process.exit(1);
}

banco.transaction(() => {
  if (RECRIAR) {
    // A recarga da ids novos as pessoas: um apelido da agenda que
    // sobrevivesse apontaria para outra pessoa. E refeito na proxima revisao.
    // O cadastro de contas fixas vai junto pelo mesmo motivo (pessoa_id), e
    // depois dos lancamentos, que apontam para ele.
    banco.exec('DELETE FROM aulas; DELETE FROM lancamentos; DELETE FROM contas_fixas;'
      + ' DELETE FROM metas; DELETE FROM apelidos_agenda; DELETE FROM pessoas;');
  }
  const insPessoa = banco.prepare(
    'INSERT INTO pessoas (nome, eh_aluno, eh_devedor, ano_escolar, escola)'
    + ' VALUES (?, ?, ?, ?, ?) ON CONFLICT(nome) DO UPDATE SET'
    + '   eh_aluno = MAX(eh_aluno, excluded.eh_aluno),'
    + '   eh_devedor = MAX(eh_devedor, excluded.eh_devedor)');
  const buscaId = banco.prepare('SELECT id FROM pessoas WHERE nome = ?');
  for (const p of pessoas.values()) {
    insPessoa.run(p.nome, p.ehAluno, p.ehDevedor, p.ano, p.escola);
    p.id = buscaId.get(p.nome).id;
  }

  const insLanc = banco.prepare(
    'INSERT INTO lancamentos (tipo, data, pessoa_id, descricao, valor_centavos,'
    + ' forma, categoria, quita_cartao, transferencia_id)'
    + ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const l of lancamentos) {
    insLanc.run(l.tipo, l.data, l.pessoa ? l.pessoa.id : null, l.descricao,
      l.valor, l.forma, l.categoria, l.quita, l.transferencia);
  }

  const insAula = banco.prepare(
    'INSERT INTO aulas (data, aluno_id, tempo_min, valor_centavos) VALUES (?, ?, ?, ?)');
  for (const a of aulas) insAula.run(a.data, a.aluno.id, a.minutos, a.valor);

  const insMeta = banco.prepare(
    'INSERT INTO metas (mes, previsao_receita_centavos, orcamento_gastos_centavos,'
    + ' contas_fixas_centavos, aluguel_centavos) VALUES (?, ?, ?, ?, ?)'
    + ' ON CONFLICT(mes) DO UPDATE SET'
    + '   previsao_receita_centavos = excluded.previsao_receita_centavos,'
    + '   orcamento_gastos_centavos = excluded.orcamento_gastos_centavos,'
    + '   contas_fixas_centavos = excluded.contas_fixas_centavos,'
    + '   aluguel_centavos = excluded.aluguel_centavos');
  for (const m of metas) insMeta.run(m.mes, m.previsao, m.gastos, m.contas, m.aluguel);
})();

console.log('');
console.log('Escrito.');
conferir(banco, dados.conferencia);

// ------------------------------------------------------------ conferencia
/**
 * Recalcula do ZERO, pelas mesmas regras que o app usa, e compara com o que a
 * aba Controle mostrava. Tolerancia de 1 centavo: a planilha carrega floats
 * como 3718.4200000000164, e e ela que erra, nao o banco.
 */
function conferir(banco, esperado) {
  if (!esperado) return;
  const reais = (c) => (c / 100).toFixed(2);
  const linhas = [];
  let falhou = 0;

  const bate = (rotulo, calculadoCent, esperadoReais) => {
    if (esperadoReais === null || esperadoReais === undefined) return;
    const esp = Math.round(Number(esperadoReais) * 100);
    const ok = Math.abs(calculadoCent - esp) <= 1;
    if (!ok) falhou++;
    linhas.push('  ' + (ok ? 'ok  ' : 'ERRO') + '  ' + rotulo.padEnd(22)
      + reais(calculadoCent).padStart(12) + '   planilha: ' + reais(esp).padStart(12));
  };

  // Saldo de conta: recebimentos menos pagamentos daquela forma. Derivado,
  // nunca guardado - contador incremental nas pontas nao se autocorrige.
  const saldo = banco.prepare(
    "SELECT COALESCE(SUM(CASE WHEN tipo='recebimento' THEN valor_centavos"
    + " ELSE -valor_centavos END), 0) s FROM lancamentos WHERE forma = ?");

  // Casa pelo nome normalizado: a planilha escreve "Picpay" e "Bh Bus", o
  // catalogo escreve "PicPay" e "BH Bus". Comparando cru, tres contas sairiam
  // da conferencia SEM APARECER - e um teste que pula caso e pior que teste
  // nenhum, porque passa.
  const naPlanilha = new Map(
    Object.entries(esperado.saldos || {}).map(([nome, v]) => [chave(nome), { nome, v }]));

  let caixa = 0;
  for (const f of catalogo.formas.filter((x) => x.tipo === 'conta')) {
    const s = saldo.get(f.codigo).s;
    caixa += s;
    const achado = naPlanilha.get(chave(f.nome));
    if (achado) {
      bate(f.nome, s, achado.v);
      naPlanilha.delete(chave(f.nome));
    } else {
      linhas.push('  ????  ' + f.nome.padEnd(22) + reais(s).padStart(12)
        + '   planilha: sem conta com esse nome');
      falhou++;
    }
  }
  for (const sobra of naPlanilha.values()) {
    linhas.push('  ????  ' + sobra.nome.padEnd(22) + '           .'
      + '   planilha: ' + Number(sobra.v).toFixed(2) + ' (sem forma no catalogo)');
    falhou++;
  }
  bate('Caixa total', caixa, esperado.caixa_total);

  // Fatura: gasto no cartao menos o que ja foi quitado.
  const gastoCartao = banco.prepare(
    "SELECT COALESCE(SUM(CASE WHEN tipo='pagamento' THEN valor_centavos"
    + " ELSE -valor_centavos END), 0) s FROM lancamentos WHERE forma = ?");
  const quitado = banco.prepare(
    'SELECT COALESCE(SUM(valor_centavos), 0) s FROM lancamentos WHERE quita_cartao = ?');
  bate('Fatura crédito', gastoCartao.get('Cre').s - quitado.get('Cre').s, esperado.fatura_cartao);
  bate('Cartão conjunto', gastoCartao.get('Conj').s - quitado.get('Conj').s, esperado.cartao_conjunto);

  // Devedores: credito dado menos o que pagaram.
  const porCategoria = banco.prepare(
    'SELECT COALESCE(SUM(valor_centavos), 0) s FROM lancamentos WHERE categoria = ?');
  bate('Devedores', porCategoria.get('Dev').s - porCategoria.get('PagDev').s, esperado.devedores);

  // Aulas a receber: aula dada menos recebimento de aula.
  const dadas = banco.prepare('SELECT COALESCE(SUM(valor_centavos), 0) s FROM aulas').get().s;
  const pagas = banco.prepare(
    "SELECT COALESCE(SUM(valor_centavos), 0) s FROM lancamentos"
    + " WHERE categoria = 'Aulas' AND tipo = 'recebimento'").get().s;
  bate('Aulas a receber', dadas - pagas, esperado.aulas_a_receber);

  console.log('');
  console.log('CONFERENCIA contra a aba Controle (mês: ' + esperado.mes_da_planilha + ')');
  for (const l of linhas) console.log(l);
  console.log('');
  console.log(falhou === 0
    ? '  Todos os ' + linhas.length + ' totais batem.'
    : '  ' + falhou + ' de ' + linhas.length + ' NAO batem. A migracao esta errada.');
}

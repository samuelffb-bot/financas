import 'server-only';
import { db } from './db';
import { CONTAS, CARTOES, CATEGORIAS_INTERNAS } from './dominio';
import { ultimoDia, deslocarMes, hoje, semanaDe, deslocarDia } from './datas';

/** `'Trans', 'Inicio', 'Fat'` para o `NOT IN` do gasto do mes. Os codigos vem
 *  do catalogo, nao de quem digita, entao interpolar e seguro. */
const FORA_DO_GASTO = [...CATEGORIAS_INTERNAS].map((c) => `'${c}'`).join(', ');

/**
 * Tudo aqui e DERIVADO dos lancamentos. Nao existe uma tabela de saldo, nem
 * de fatura, nem de quanto um aluno deve: sao contas refeitas na leitura.
 *
 * O motivo e o de sempre: contador incremental nas pontas nao se autocorrige.
 * Um unico caminho que some errado deixa residuo permanente, e ninguem
 * descobre - o numero so fica errado, sem data e sem culpado.
 */

export interface SaldoConta {
  codigo: string;
  nome: string;
  centavos: number;
}

/**
 * Saldo de cada conta ate `ate` (inclusive), ou de todo o historico.
 *
 * Cartao NAO entra: comprar no credito nao tira dinheiro de lugar nenhum. O
 * dinheiro sai quando a fatura e quitada, e a quitacao e um pagamento normal
 * na conta de onde ele saiu.
 */
export function saldosPorConta(ate?: string): SaldoConta[] {
  const linha = db().prepare(`
    SELECT COALESCE(SUM(CASE WHEN tipo = 'recebimento' THEN valor_centavos
                             ELSE -valor_centavos END), 0) AS s
      FROM lancamentos
     WHERE forma = ? AND (? IS NULL OR data <= ?)
  `);
  return CONTAS.map((c) => ({
    codigo: c.codigo,
    nome: c.nome,
    centavos: (linha.get(c.codigo, ate ?? null, ate ?? null) as { s: number }).s,
  }));
}

export function caixaTotal(ate?: string): number {
  return saldosPorConta(ate).reduce((soma, c) => soma + c.centavos, 0);
}

export interface Fatura {
  codigo: string;
  nome: string;
  abertoCentavos: number;
  ultimaQuitacao: string | null;
  desdeAUltimaCentavos: number;
}

/**
 * Fatura de cada cartao: gasto menos quitado.
 *
 * `abertoCentavos` e cumulativo (tudo o que passou no cartao menos tudo o que
 * ja foi pago dele), que e a conta que a planilha fazia. `desdeAUltima` soma
 * so o que entrou depois do ultimo pagamento. Os dois costumam ser iguais; um
 * ser maior que o outro e informacao de verdade, nao erro.
 */
export function faturas(ate?: string): Fatura[] {
  const gasto = db().prepare(`
    SELECT COALESCE(SUM(CASE WHEN tipo = 'pagamento' THEN valor_centavos
                             ELSE -valor_centavos END), 0) AS s
      FROM lancamentos
     WHERE forma = ? AND (? IS NULL OR data <= ?)
  `);
  const quitado = db().prepare(`
    SELECT COALESCE(SUM(valor_centavos), 0) AS s
      FROM lancamentos
     WHERE quita_cartao = ? AND (? IS NULL OR data <= ?)
  `);
  const ultima = db().prepare(`
    SELECT MAX(data) AS d FROM lancamentos
     WHERE quita_cartao = ? AND (? IS NULL OR data <= ?)
  `);
  const desde = db().prepare(`
    SELECT COALESCE(SUM(CASE WHEN tipo = 'pagamento' THEN valor_centavos
                             ELSE -valor_centavos END), 0) AS s
      FROM lancamentos
     WHERE forma = ? AND data > ? AND (? IS NULL OR data <= ?)
  `);

  return CARTOES.map((c) => {
    const g = (gasto.get(c.codigo, ate ?? null, ate ?? null) as { s: number }).s;
    const q = (quitado.get(c.codigo, ate ?? null, ate ?? null) as { s: number }).s;
    const d = (ultima.get(c.codigo, ate ?? null, ate ?? null) as { d: string | null }).d;
    return {
      codigo: c.codigo,
      nome: c.nome,
      abertoCentavos: g - q,
      ultimaQuitacao: d,
      desdeAUltimaCentavos: d
        ? (desde.get(c.codigo, d, ate ?? null, ate ?? null) as { s: number }).s
        : g,
    };
  });
}

/**
 * O que o app diz de uma forma numa data: saldo, se e conta; o em aberto, se
 * e cartao. E o numero que se confere contra o banco no acerto. Usa as mesmas
 * `saldosPorConta` e `faturas` do Resumo, para o acerto nunca discordar dele.
 */
export function valorNoAppNaData(forma: string, data: string): number | null {
  const conta = saldosPorConta(data).find((c) => c.codigo === forma);
  if (conta) return conta.centavos;
  const cartao = faturas(data).find((c) => c.codigo === forma);
  return cartao ? cartao.abertoCentavos : null;
}

/**
 * O mesmo numero, dia a dia: `[data, valor ate aquela data]` de cada conta e
 * cartao ativos, so nos dias em que ele mudou. Vai para o formulario de acerto
 * mostrar a diferenca enquanto se digita, em qualquer data, sem ir ao servidor.
 * Quem grava recalcula por `valorNoAppNaData`.
 */
export function seriesDeSaldo(): Record<string, [string, number][]> {
  const porDia = db().prepare(`
    SELECT data, SUM(d) AS d FROM (
      SELECT data, CASE WHEN tipo = 'recebimento' THEN valor_centavos
                        ELSE -valor_centavos END AS d
        FROM lancamentos WHERE forma = ?
      UNION ALL
      SELECT data, valor_centavos FROM lancamentos WHERE quita_cartao = ?
    ) GROUP BY data ORDER BY data
  `);
  const serie = (codigo: string, sinal: 1 | -1) => {
    let acumulado = 0;
    return (porDia.all(codigo, codigo) as { data: string; d: number }[])
      .map(({ data, d }): [string, number] => [data, (acumulado += sinal * d)]);
  };
  return Object.fromEntries([
    ...CONTAS.map((c) => [c.codigo, serie(c.codigo, 1)]),
    // No cartao a compra (pagamento) AUMENTA o em aberto: sinal trocado. A
    // quitacao entra positiva na uniao e, trocada, abate.
    ...CARTOES.map((c) => [c.codigo, serie(c.codigo, -1)]),
  ]);
}

export interface Lancamento {
  id: number;
  tipo: 'pagamento' | 'recebimento';
  data: string;
  pessoaId: number | null;
  pessoa: string | null;
  descricao: string;
  centavos: number;
  forma: string;
  categoria: string;
  quitaCartao: string | null;
  transferenciaId: string | null;
  contaFixaId: number | null;
  parcial: number;
  /** Na transferencia, a forma da OUTRA ponta. Nulo fora dela. */
  formaDoPar: string | null;
}

const SELECT_LANCAMENTO = `
  SELECT l.id, l.tipo, l.data, l.pessoa_id AS pessoaId, p.nome AS pessoa,
         l.descricao, l.valor_centavos AS centavos, l.forma, l.categoria,
         l.quita_cartao AS quitaCartao, l.transferencia_id AS transferenciaId,
         l.conta_fixa_id AS contaFixaId, l.parcial,
         (SELECT t.forma FROM lancamentos t
           WHERE t.transferencia_id = l.transferencia_id AND t.id <> l.id) AS formaDoPar
    FROM lancamentos l
    LEFT JOIN pessoas p ON p.id = l.pessoa_id
`;

/** Lancamentos de um mes 'YYYY-MM'. Data e string, entao o LIKE basta e a
 *  comparacao nao passa por Date nenhum - nada de fuso virando o dia. */
export function lancamentosDoMes(mes: string): Lancamento[] {
  return db().prepare(
    `${SELECT_LANCAMENTO} WHERE l.data LIKE ? ORDER BY l.data DESC, l.id DESC`,
  ).all(`${mes}-%`) as Lancamento[];
}

export function lancamentosDoCartao(codigo: string, depoisDe: string | null): Lancamento[] {
  return db().prepare(
    `${SELECT_LANCAMENTO} WHERE l.forma = ? AND (? IS NULL OR l.data > ?)
     ORDER BY l.data DESC, l.id DESC`,
  ).all(codigo, depoisDe, depoisDe) as Lancamento[];
}

/** Pagamentos de aula recebidos no mes: o outro lado do "a receber". */
export function pagamentosDeAulaDoMes(mes: string): Lancamento[] {
  return db().prepare(
    `${SELECT_LANCAMENTO} WHERE l.categoria = 'Aulas' AND l.tipo = 'recebimento'
       AND l.data LIKE ? ORDER BY l.data DESC, l.id DESC`,
  ).all(`${mes}-%`) as Lancamento[];
}

export function ultimosLancamentos(quantos: number): Lancamento[] {
  return db().prepare(
    `${SELECT_LANCAMENTO} ORDER BY l.data DESC, l.id DESC LIMIT ?`,
  ).all(quantos) as Lancamento[];
}

export interface TotalCategoria {
  categoria: string;
  centavos: number;
}

/**
 * Gasto do mes por categoria.
 *
 * E pagamento MENOS recebimento, e nao so a soma dos pagamentos: um estorno
 * ("Acerto") na mesma categoria tem que abater o gasto, senao o orcamento
 * acusa dinheiro que voltou.
 */
export function gastosDoMesPorCategoria(mes: string): TotalCategoria[] {
  return db().prepare(`
    SELECT categoria,
           SUM(CASE WHEN tipo = 'pagamento' THEN valor_centavos
                    ELSE -valor_centavos END) AS centavos
      FROM lancamentos
     WHERE data LIKE ? AND categoria NOT IN (${FORA_DO_GASTO})
     GROUP BY categoria
     HAVING centavos <> 0
     ORDER BY centavos DESC
  `).all(`${mes}-%`) as TotalCategoria[];
}

export interface ResumoMes {
  receitaCentavos: number;
  gastoCentavos: number;
}

/** Transferencia nao e receita nem gasto: e o mesmo dinheiro mudando de lugar. */
export function resumoDoMes(mes: string): ResumoMes {
  const r = db().prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN tipo = 'recebimento' THEN valor_centavos ELSE 0 END), 0) AS receita,
      COALESCE(SUM(CASE WHEN tipo = 'pagamento'   THEN valor_centavos ELSE 0 END), 0) AS gasto
      FROM lancamentos
     WHERE data LIKE ? AND categoria NOT IN (${FORA_DO_GASTO})
  `).get(`${mes}-%`) as { receita: number; gasto: number };
  return { receitaCentavos: r.receita, gastoCentavos: r.gasto };
}

export interface ResumoPeriodo extends ResumoMes {
  /** Pagamento menos recebimento, como na lista por categoria do Resumo. */
  supermercadoCentavos: number;
}

/**
 * Entrou, saiu e supermercado entre duas datas, as duas inclusive. Receita e
 * gasto seguem a mesma regra de `resumoDoMes`, para o mes daqui nunca
 * discordar do mes do Resumo.
 */
export function resumoDoPeriodo(de: string, ate: string): ResumoPeriodo {
  return db().prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN tipo = 'recebimento' THEN valor_centavos ELSE 0 END), 0) AS receitaCentavos,
      COALESCE(SUM(CASE WHEN tipo = 'pagamento'   THEN valor_centavos ELSE 0 END), 0) AS gastoCentavos,
      COALESCE(SUM(CASE WHEN categoria <> 'Sup' THEN 0
                        WHEN tipo = 'pagamento' THEN valor_centavos
                        ELSE -valor_centavos END), 0) AS supermercadoCentavos
      FROM lancamentos
     WHERE data BETWEEN ? AND ? AND categoria NOT IN (${FORA_DO_GASTO})
  `).get(de, ate) as ResumoPeriodo;
}

export interface TetoDaSemana {
  centavos: number;
  /** A segunda-feira da semana em que esse valor foi definido. */
  definidoEm: string;
  /** Falso quando o valor e herdado de uma semana anterior. */
  proprio: boolean;
}

/**
 * Teto de gasto no SUPERMERCADO (categoria Sup) da semana que comeca em
 * `segunda`. Semana sem teto proprio herda o da anterior mais proxima. Nulo
 * se nenhuma semana ate ela tem teto.
 */
export function tetoDaSemana(segunda: string): TetoDaSemana | null {
  const r = db().prepare(`
    SELECT semana, valor_centavos FROM tetos_semanais
     WHERE semana <= ? ORDER BY semana DESC LIMIT 1
  `).get(segunda) as { semana: string; valor_centavos: number } | undefined;
  if (!r) return null;
  return { centavos: r.valor_centavos, definidoEm: r.semana, proprio: r.semana === segunda };
}

export interface ProjecaoDaSemana {
  caixaCentavos: number;
  /** O que esta em aberto nos cartoes hoje. */
  faturasCentavos: number;
  /** Contas fixas nao quitadas ate o mes da semana, atrasadas inclusive. */
  contasFixasCentavos: number;
  contasFixas: number;
  /** O que ainda cabe no teto do supermercado, desta semana ate a pedida. */
  tetoCentavos: number;
  /** Caixa menos faturas, contas fixas e teto. */
  disponivelCentavos: number;
  /** O que fica de fora do disponivel e entra so no saldo com o que tenho a
   *  receber: quanto me devem, aulas a receber e quanto eu devo. */
  meDevemCentavos: number;
  aulasCentavos: number;
  dividasCentavos: number;
  /** disponivel + me devem + aulas - o que eu devo. */
  comAReceberCentavos: number;
}

/**
 * Quanto do caixa de hoje sobra livre no fim da semana `segunda`, que e esta
 * ou uma futura. Tudo DERIVADO, do mesmo jeito que o Resumo:
 *
 *   disponivel   = caixa - faturas em aberto - contas fixas em aberto ate `mes`
 *                - teto restante do supermercado ate a semana
 *   com a receber = disponivel + me devem + aulas a receber - o que eu devo
 *
 * Nao conta receita futura. As dividas, dos dois lados, ficam so no segundo
 * numero (pedido do Samuel em 10/12/2026).
 * O teto desta semana entra pelo que ainda falta gastar (o ja gasto ja saiu
 * do caixa ou ja esta na fatura); o das semanas seguintes, inteiro.
 */
export function projecaoDaSemana(segunda: string, mes: string): ProjecaoDaSemana {
  const hojeIso = hoje();
  const desta = semanaDe(hojeIso).inicio;
  const caixaCentavos = caixaTotal();
  const faturasCentavos = faturas().reduce((s, f) => s + Math.max(0, f.abertoCentavos), 0);

  const mesHoje = hojeIso.slice(0, 7);
  const [ah, mh] = mesHoje.split('-').map(Number);
  const [aa, ma] = mes.split('-').map(Number);
  const meses = Math.max(0, (aa - ah) * 12 + (ma - mh));
  const abertas = contasEmAberto(mes < mesHoje ? mesHoje : mes, meses + 2);
  const contasFixasCentavos = abertas.reduce((s, c) => s + c.restanteCentavos, 0);

  let tetoCentavos = 0;
  for (let s = desta; s <= segunda; s = deslocarDia(s, 7)) {
    const teto = tetoDaSemana(s);
    if (!teto) continue;
    if (s === desta) {
      const gasto = resumoDoPeriodo(s, deslocarDia(s, 6)).supermercadoCentavos;
      tetoCentavos += Math.max(0, teto.centavos - gasto);
    } else {
      tetoCentavos += teto.centavos;
    }
  }

  const pessoas = saldosComPessoas();
  const dividasCentavos = pessoas.reduce((s, p) => s + p.euDevoCentavos, 0);
  const meDevemCentavos = pessoas.reduce((s, p) => s + p.meDeveCentavos, 0);

  const aulasCentavos = Math.max(0, totalAReceberDeAulas());
  const disponivelCentavos = caixaCentavos - faturasCentavos - contasFixasCentavos - tetoCentavos;

  return {
    caixaCentavos,
    faturasCentavos,
    contasFixasCentavos,
    contasFixas: abertas.length,
    tetoCentavos,
    disponivelCentavos,
    meDevemCentavos,
    aulasCentavos,
    dividasCentavos,
    comAReceberCentavos: disponivelCentavos + meDevemCentavos + aulasCentavos - dividasCentavos,
  };
}

// ------------------------------------------------------------ dividas
/**
 * As duas abas da planilha, "Devedores" e "Dividas", viram quatro regras sobre
 * os lancamentos, todas pela pessoa do lancamento:
 *
 *   categoria Dev     ela passa a te dever  (credito a alguem)
 *   categoria PagDev  ela te pagou
 *   forma Div         voce passa a dever a ela (ela pagou por voce)
 *   categoria Div     voce pagou o que devia
 *
 * Quem da o lado e a categoria (ou a forma), e nao o `tipo`: a abertura de
 * 2026 grava divida antiga como recebimento na categoria Dev, e a planilha a
 * somava do mesmo jeito. E essa conta que bateu com a aba Controle.
 */
const EH_DIVIDA = `(l.categoria IN ('Dev', 'PagDev', 'Div') OR l.forma = 'Div')`;

/** Quanto a linha mexe no saldo com a pessoa. Positivo: ela te deve mais. */
export function efeitoNaDivida(l: { categoria: string; forma: string; centavos: number }): number {
  let e = 0;
  if (l.categoria === 'Dev') e += l.centavos;
  if (l.categoria === 'PagDev') e -= l.centavos;
  if (l.categoria === 'Div') e += l.centavos;
  if (l.forma === 'Div') e -= l.centavos;
  return e;
}

export interface SaldoPessoa {
  id: number;
  nome: string;
  /** Quanto ela te deve, ja abatido do que voce deve a ela. Nunca negativo. */
  meDeveCentavos: number;
  /** Quanto voce deve a ela, ja abatido do que ela te deve. Nunca negativo. */
  euDevoCentavos: number;
  /** meDeve - euDevo. Positivo: ela te deve; negativo: voce deve a ela. */
  saldoCentavos: number;
  ultimo: string;
}

/**
 * Toda pessoa que ja teve divida com voce, para um lado ou para o outro,
 * inclusive quem esta em dia. As dos dois lados ficam separadas e o saldo e o
 * liquido, porque a planilha controlava os dois lados em abas diferentes e o
 * acerto de contas as vezes e por abatimento (as duas partes acertam no mesmo dia, uma divida abatendo a outra).
 */
export function saldosComPessoas(): SaldoPessoa[] {
  const linhas = db().prepare(`
    SELECT p.id, p.nome,
           SUM(CASE WHEN l.categoria = 'Dev'    THEN l.valor_centavos
                    WHEN l.categoria = 'PagDev' THEN -l.valor_centavos ELSE 0 END) AS meDeveCentavos,
           SUM(CASE WHEN l.forma = 'Div'        THEN l.valor_centavos ELSE 0 END)
         - SUM(CASE WHEN l.categoria = 'Div'    THEN l.valor_centavos ELSE 0 END) AS euDevoCentavos,
           MAX(l.data) AS ultimo
      FROM lancamentos l JOIN pessoas p ON p.id = l.pessoa_id
     WHERE ${EH_DIVIDA}
     GROUP BY p.id, p.nome
  `).all() as Omit<SaldoPessoa, 'saldoCentavos'>[];

  // Os dois lados se abatem por pessoa: so sobra o lado de quem deve. Sem isso,
  // um acerto por abatimento deixa os dois lados negativos e o resumo mente.
  return linhas
    .map((l) => {
      const saldoCentavos = l.meDeveCentavos - l.euDevoCentavos;
      return {
        ...l,
        meDeveCentavos: Math.max(0, saldoCentavos),
        euDevoCentavos: Math.max(0, -saldoCentavos),
        saldoCentavos,
      };
    })
    .sort((a, b) =>
      Number(a.saldoCentavos === 0) - Number(b.saldoCentavos === 0)
      || Math.abs(b.saldoCentavos) - Math.abs(a.saldoCentavos)
      || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Os lancamentos de divida com uma pessoa, do mais novo para o mais velho. */
export function historicoDeDivida(pessoaId: number): Lancamento[] {
  return db().prepare(
    `${SELECT_LANCAMENTO} WHERE l.pessoa_id = ? AND ${EH_DIVIDA}
     ORDER BY l.data DESC, l.id DESC`,
  ).all(pessoaId) as Lancamento[];
}

export function pessoaPorId(id: number): { id: number; nome: string } | null {
  return (db().prepare('SELECT id, nome FROM pessoas WHERE id = ?').get(id) as
    { id: number; nome: string } | undefined) ?? null;
}

export interface Aluno {
  id: number;
  nome: string;
  anoEscolar: number | null;
  escola: string | null;
  minutosTotais: number;
  minutosDoMes: number;
  dadoCentavos: number;
  dadoDoMesCentavos: number;
  pagoCentavos: number;
  aReceberCentavos: number;
  /** Quanto das aulas DO MES ainda esta em aberto hoje. Ver `alunos()`. */
  aReceberDoMesCentavos: number;
  ultimaAula: string | null;
}

/**
 * Quanto cada aluno deve: AULA DADA menos recebimento de aula.
 *
 * A fonte da receita e a aula, nao o pagamento - e por isso que o "realizado"
 * do mes conta aula dada, e nao dinheiro entrado. O que casa os dois lados e
 * o `aluno_id`, nunca o nome: dois homonimos viram um so, e essa armadilha ja
 * mordeu antes.
 *
 * "A receber do mes" NAO e aula do mes menos pagamento do mes: pagamento nao
 * diz a que mes se refere, e agosto pago em 03/09 daria agosto devendo e
 * setembro com credito. A regra e a de sempre em cobranca: o pagamento quita
 * a aula MAIS ANTIGA primeiro. Entao o que o aluno deve hoje sao as aulas mais
 * recentes, e a parte deste mes e o que sobra da divida depois de descontar
 * as aulas posteriores a ele, limitado ao que foi dado no mes:
 *
 *   doMes = min(dadoNoMes, max(0, aReceber - dadoDepoisDoMes))
 *
 * Somado mes a mes, isso da exatamente o a receber total.
 */
export function alunos(mes: string): Aluno[] {
  const linhas = db().prepare(`
    SELECT p.id, p.nome, p.ano_escolar AS anoEscolar, p.escola,
           COALESCE(a.minutos, 0)     AS minutosTotais,
           COALESCE(am.minutos, 0)    AS minutosDoMes,
           COALESCE(a.valor, 0)       AS dadoCentavos,
           COALESCE(am.valor, 0)      AS dadoDoMesCentavos,
           COALESCE(ad.valor, 0)      AS dadoDepois,
           COALESCE(pg.valor, 0)      AS pagoCentavos,
           COALESCE(a.valor, 0) - COALESCE(pg.valor, 0) AS aReceberCentavos,
           a.ultima                   AS ultimaAula
      FROM pessoas p
      LEFT JOIN (SELECT aluno_id, SUM(tempo_min) minutos, SUM(valor_centavos) valor,
                        MAX(data) ultima
                   FROM aulas GROUP BY aluno_id) a ON a.aluno_id = p.id
      LEFT JOIN (SELECT aluno_id, SUM(tempo_min) minutos, SUM(valor_centavos) valor FROM aulas
                  WHERE data LIKE ? GROUP BY aluno_id) am ON am.aluno_id = p.id
      LEFT JOIN (SELECT aluno_id, SUM(valor_centavos) valor FROM aulas
                  WHERE data > ? GROUP BY aluno_id) ad ON ad.aluno_id = p.id
      LEFT JOIN (SELECT pessoa_id, SUM(valor_centavos) valor FROM lancamentos
                  WHERE categoria = 'Aulas' AND tipo = 'recebimento'
                  GROUP BY pessoa_id) pg ON pg.pessoa_id = p.id
     WHERE p.eh_aluno = 1
     ORDER BY aReceberCentavos DESC, p.nome
  `).all(`${mes}-%`, ultimoDia(mes)) as (Aluno & { dadoDepois: number })[];

  return linhas.map(({ dadoDepois, ...a }) => ({
    ...a,
    aReceberDoMesCentavos: Math.min(
      a.dadoDoMesCentavos,
      Math.max(0, a.aReceberCentavos - dadoDepois),
    ),
  }));
}

export function totalAReceberDeAulas(): number {
  const r = db().prepare(`
    SELECT (SELECT COALESCE(SUM(valor_centavos), 0) FROM aulas)
         - (SELECT COALESCE(SUM(valor_centavos), 0) FROM lancamentos
             WHERE categoria = 'Aulas' AND tipo = 'recebimento') AS s
  `).get() as { s: number };
  return r.s;
}

export interface AulaLinha {
  id: number;
  data: string;
  hora: string | null;
  alunoId: number;
  aluno: string;
  tempoMin: number;
  centavos: number;
  observacao: string;
}

const SELECT_AULA = `
  SELECT a.id, a.data, a.hora, a.aluno_id AS alunoId, p.nome AS aluno,
         a.tempo_min AS tempoMin, a.valor_centavos AS centavos, a.observacao
    FROM aulas a JOIN pessoas p ON p.id = a.aluno_id
`;

/**
 * Aulas do mes, dia mais recente primeiro e, DENTRO do dia, na ordem em que
 * foram dadas. Aula sem hora (migrada ou digitada) vai para o fim do dia, na
 * ordem em que foi lancada.
 */
export function aulasDoMes(mes: string): AulaLinha[] {
  return db().prepare(
    `${SELECT_AULA} WHERE a.data LIKE ?
     ORDER BY a.data DESC, a.hora IS NULL, a.hora, a.id`,
  ).all(`${mes}-%`) as AulaLinha[];
}

/** Aulas de um aluno num mes, em ordem cronologica: e a ordem do extrato. */
export function aulasDoAlunoNoMes(alunoId: number, mes: string): AulaLinha[] {
  return db().prepare(
    `${SELECT_AULA} WHERE a.aluno_id = ? AND a.data LIKE ?
     ORDER BY a.data, a.hora IS NULL, a.hora, a.id`,
  ).all(alunoId, `${mes}-%`) as AulaLinha[];
}

export interface Extrato {
  aluno: { id: number; nome: string; telefone: string | null; responsavel: string | null };
  aulas: AulaLinha[];
  dadoCentavos: number;
  minutos: number;
  /** Dado menos pago ANTES do mes. Negativo e credito. */
  anteriorCentavos: number;
  pagoNoMesCentavos: number;
  /** Saldo no fim do mes: anterior + dado - pago. Negativo e credito. */
  saldoCentavos: number;
}

/**
 * Extrato de um aluno num mes. O saldo e o do FIM do mes, e nao o de hoje:
 * o extrato de agosto tem que continuar dizendo a mesma coisa depois que
 * setembro comecou.
 */
export function extratoDoAluno(alunoId: number, mes: string): Extrato | null {
  const aluno = db().prepare(
    'SELECT id, nome, telefone, responsavel FROM pessoas WHERE id = ? AND eh_aluno = 1',
  ).get(alunoId) as Extrato['aluno'] | undefined;
  if (!aluno) return null;

  const inicio = `${mes}-01`;
  const dadoAntes = db().prepare(
    'SELECT COALESCE(SUM(valor_centavos), 0) s FROM aulas WHERE aluno_id = ? AND data < ?',
  ).get(alunoId, inicio) as { s: number };
  const pago = db().prepare(`
    SELECT COALESCE(SUM(CASE WHEN data < ? THEN valor_centavos END), 0) AS antes,
           COALESCE(SUM(CASE WHEN data LIKE ? THEN valor_centavos END), 0) AS noMes
      FROM lancamentos
     WHERE pessoa_id = ? AND categoria = 'Aulas' AND tipo = 'recebimento'
  `).get(inicio, `${mes}-%`, alunoId) as { antes: number; noMes: number };

  const aulas = aulasDoAlunoNoMes(alunoId, mes);
  const dado = aulas.reduce((s, a) => s + a.centavos, 0);
  const anterior = dadoAntes.s - pago.antes;
  return {
    aluno,
    aulas,
    dadoCentavos: dado,
    minutos: aulas.reduce((s, a) => s + a.tempoMin, 0),
    anteriorCentavos: anterior,
    pagoNoMesCentavos: pago.noMes,
    saldoCentavos: anterior + dado - pago.noMes,
  };
}

export interface LinhaRelatorio {
  id: number;
  nome: string;
  /** Indice 0..11 = janeiro..dezembro. */
  meses: { minutos: number; centavos: number; aulas: number }[];
}

/** Aulas dadas no ano, aluno x mes. So entra quem teve aula no ano. */
export function relatorioDoAno(ano: string): LinhaRelatorio[] {
  const linhas = db().prepare(`
    SELECT p.id, p.nome, CAST(substr(a.data, 6, 2) AS INTEGER) AS mes,
           SUM(a.tempo_min) AS minutos, SUM(a.valor_centavos) AS centavos, COUNT(*) AS aulas
      FROM aulas a JOIN pessoas p ON p.id = a.aluno_id
     WHERE a.data LIKE ?
     GROUP BY p.id, p.nome, mes
  `).all(`${ano}-%`) as { id: number; nome: string; mes: number; minutos: number; centavos: number; aulas: number }[];

  const porAluno = new Map<number, LinhaRelatorio>();
  for (const l of linhas) {
    let r = porAluno.get(l.id);
    if (!r) {
      r = { id: l.id, nome: l.nome, meses: Array.from({ length: 12 }, () => ({ minutos: 0, centavos: 0, aulas: 0 })) };
      porAluno.set(l.id, r);
    }
    r.meses[l.mes - 1] = { minutos: l.minutos, centavos: l.centavos, aulas: l.aulas };
  }
  return [...porAluno.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/**
 * Valor por hora da ULTIMA aula de cada aluno, em centavos. E so a sugestao
 * de valor na importacao da agenda: o preco de um aluno quase nao muda, e
 * quando muda, a ultima aula e o melhor palpite.
 */
export function valorHoraPorAluno(): Record<number, number> {
  const linhas = db().prepare(`
    SELECT a.aluno_id AS id, a.valor_centavos AS valor, a.tempo_min AS tempo
      FROM aulas a
     WHERE a.id = (SELECT b.id FROM aulas b WHERE b.aluno_id = a.aluno_id
                    ORDER BY b.data DESC, b.id DESC LIMIT 1)
  `).all() as { id: number; valor: number; tempo: number }[];
  return Object.fromEntries(linhas.map((l) => [l.id, Math.round((l.valor * 60) / l.tempo)]));
}

export interface PessoaLinha {
  id: number;
  nome: string;
  ehAluno: number;
}

export function pessoas(): PessoaLinha[] {
  return db().prepare(
    'SELECT id, nome, eh_aluno AS ehAluno FROM pessoas WHERE arquivada = 0 ORDER BY nome',
  ).all() as PessoaLinha[];
}

/** Meses que tem algum registro, do mais novo para o mais velho. */
export function mesesComRegistro(): string[] {
  const linhas = db().prepare(`
    SELECT DISTINCT substr(data, 1, 7) AS mes FROM lancamentos
    UNION SELECT DISTINCT substr(data, 1, 7) FROM aulas
    ORDER BY mes DESC
  `).all() as { mes: string }[];
  return linhas.map((l) => l.mes);
}

// ------------------------------------------------------------ contas fixas
export interface ContaFixa {
  id: number;
  nome: string;
  pessoaId: number;
  valorCentavos: number;
  diaVencimento: number;
  forma: string;
  categoria: string;
  desde: string;
  ativa: number;
  /** Quantos lancamentos ja apontam para ela, em qualquer mes. */
  pagamentos: number;
  ultimoPagamento: string | null;
}

/** O cadastro inteiro: ativas primeiro, na ordem do vencimento. */
export function contasFixas(): ContaFixa[] {
  return db().prepare(`
    SELECT c.id, c.nome, c.pessoa_id AS pessoaId, c.valor_centavos AS valorCentavos,
           c.dia_vencimento AS diaVencimento, c.forma, c.categoria, c.desde, c.ativa,
           COUNT(l.id) AS pagamentos, MAX(l.data) AS ultimoPagamento
      FROM contas_fixas c
      LEFT JOIN lancamentos l ON l.conta_fixa_id = c.id
     GROUP BY c.id
     ORDER BY c.ativa DESC, c.dia_vencimento, c.nome
  `).all() as ContaFixa[];
}

export interface ContaFixaDoMes extends ContaFixa {
  /** 'YYYY-MM-DD'. Dia 31 em setembro vence no dia 30. */
  vencimento: string;
  pagos: Lancamento[];
  /** Tem ao menos um pagamento que NAO e parcial, ou os parciais ja somam o
   *  previsto. */
  quitada: boolean;
  pagoCentavos: number;
  /** Previsto menos o que ja foi pago, nunca negativo. Zero se quitada. */
  restanteCentavos: number;
  /** Lancamentos do mes que parecem ser esta conta mas nao estao amarrados a
   *  ela: os migrados da planilha, ou um lancado pelo formulario comum. */
  sugestoes: Lancamento[];
}

/**
 * As contas de um mes e o que foi pago de cada uma.
 *
 * "Quitada" e DERIVADO: ha lancamento com `conta_fixa_id` dela, `competencia`
 * igual ao mes e `parcial = 0`. So com parciais, ela segue em aberto pelo
 * que falta do previsto. Entra no mes a conta ativa que ja existia nele, e tambem a
 * arquivada que foi paga nele: arquivar a Netflix hoje nao pode apagar da
 * tela o que ela custou em marco.
 *
 * A sugestao casa por `pessoa_id`, nunca por nome, e e so sugestao: quem
 * amarra e voce, com um clique.
 */
export function contasFixasDoMes(mes: string): ContaFixaDoMes[] {
  const pagos = db().prepare(
    `${SELECT_LANCAMENTO} WHERE l.conta_fixa_id IS NOT NULL AND l.competencia = ?
     ORDER BY l.data, l.id`,
  ).all(mes) as Lancamento[];

  const sugestoes = db().prepare(
    `${SELECT_LANCAMENTO} WHERE l.pessoa_id = ? AND l.data LIKE ?
       AND l.conta_fixa_id IS NULL AND l.tipo = 'pagamento'
       AND l.transferencia_id IS NULL AND l.quita_cartao IS NULL
     ORDER BY l.data, l.id`,
  );

  const fim = Number(ultimoDia(mes).slice(8));
  return contasFixas()
    .map((c) => ({ c, meus: pagos.filter((p) => p.contaFixaId === c.id) }))
    .filter(({ c, meus }) => meus.length > 0 || (c.ativa === 1 && c.desde <= mes))
    .map(({ c, meus }) => {
      const pago = meus.reduce((s, p) => s + p.centavos, 0);
      // Parciais que somados chegam ao previsto tambem quitam: senao a conta
      // ficaria "falta R$ 0,00" para sempre.
      const quitada = meus.some((p) => !p.parcial) || (meus.length > 0 && pago >= c.valorCentavos);
      return {
        ...c,
        vencimento: `${mes}-${String(Math.min(c.diaVencimento, fim)).padStart(2, '0')}`,
        pagos: meus,
        quitada,
        pagoCentavos: pago,
        restanteCentavos: quitada ? 0 : Math.max(0, c.valorCentavos - pago),
        sugestoes: quitada ? [] : sugestoes.all(c.pessoaId, `${mes}-%`) as Lancamento[],
      };
    });
}

export interface ContaEmAberto {
  id: number;
  nome: string;
  categoria: string;
  forma: string;
  competencia: string;
  vencimento: string;
  valorCentavos: number;
  pagoCentavos: number;
  restanteCentavos: number;
}

/**
 * O que falta pagar: as contas nao quitadas do mes e dos `atras` meses
 * anteriores, a mais antiga primeiro. A de agosto esquecida tem que aparecer
 * em setembro, senao some da vista justamente quando esta atrasada.
 */
export function contasEmAberto(mes: string, atras = 2): ContaEmAberto[] {
  const saida: ContaEmAberto[] = [];
  for (let i = atras; i >= 0; i--) {
    const m = deslocarMes(mes, -i);
    for (const c of contasFixasDoMes(m)) {
      if (c.quitada) continue;
      saida.push({
        id: c.id, nome: c.nome, categoria: c.categoria, forma: c.forma,
        competencia: m, vencimento: c.vencimento, valorCentavos: c.valorCentavos,
        pagoCentavos: c.pagoCentavos, restanteCentavos: c.restanteCentavos,
      });
    }
  }
  return saida.sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/**
 * O lembrete da pagina da semana: as contas fixas em aberto que ja venceram
 * (antes de hoje) e as que vencem de hoje ate o fim da semana `inicio`..`fim`.
 * Uma conta vencida ontem fica so nas vencidas. Usa `contasEmAberto`, entao
 * olha ate dois meses antes do mes de hoje, como o resto do app.
 */
export function contasFixasDaSemana(inicio: string, fim: string): {
  vencidas: ContaEmAberto[];
  daSemana: ContaEmAberto[];
} {
  const dia = hoje();
  const mesHoje = dia.slice(0, 7);
  const ate = fim.slice(0, 7) > mesHoje ? fim.slice(0, 7) : mesHoje;
  const [ah, mh] = mesHoje.split('-').map(Number);
  const [aa, ma] = ate.split('-').map(Number);
  const abertas = contasEmAberto(ate, (aa - ah) * 12 + (ma - mh) + 2);
  const desde = inicio > dia ? inicio : dia;
  return {
    vencidas: abertas.filter((c) => c.vencimento < dia),
    daSemana: abertas.filter((c) => c.vencimento >= desde && c.vencimento <= fim),
  };
}

export interface SugestaoContaFixa {
  nome: string;
  meses: number;
  valorCentavos: number;
  ultima: string;
  forma: string;
}

/**
 * O que parece conta fixa no historico e ainda nao esta cadastrado: a mesma
 * pessoa pagando na categoria Contas fixas em dois meses ou mais. Serve so
 * para pre-preencher o cadastro com o ultimo valor, dia e forma.
 *
 * Pagamento de fatura fica de fora: na planilha ele caia em "Contas fixas"
 * por gambiarra, e fatura nao e conta fixa.
 */
export function sugestoesDeContaFixa(): SugestaoContaFixa[] {
  const filtro = `categoria = 'Cont' AND tipo = 'pagamento' AND pessoa_id IS NOT NULL
                  AND quita_cartao IS NULL AND transferencia_id IS NULL`;
  return db().prepare(`
    SELECT p.nome, m.meses, l.valor_centavos AS valorCentavos, l.data AS ultima, l.forma
      FROM (SELECT pessoa_id, COUNT(DISTINCT substr(data, 1, 7)) AS meses
              FROM lancamentos WHERE ${filtro} GROUP BY pessoa_id) m
      JOIN pessoas p ON p.id = m.pessoa_id
      JOIN lancamentos l ON l.id = (SELECT id FROM lancamentos
                                     WHERE pessoa_id = m.pessoa_id AND ${filtro}
                                     ORDER BY data DESC, id DESC LIMIT 1)
     WHERE m.meses >= 2
       AND m.pessoa_id NOT IN (SELECT pessoa_id FROM contas_fixas)
     ORDER BY m.meses DESC, p.nome
  `).all() as SugestaoContaFixa[];
}

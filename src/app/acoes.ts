'use server';

import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import { db } from '@/lib/db';
import { pessoaPorNome } from '@/lib/pessoas';
import { inserirPagamentoContaFixa } from '@/lib/conta-fixa';
import { lerDinheiro, lerHoras, formatarDinheiro } from '@/lib/dinheiro';
import { valorNoAppNaData } from '@/lib/consultas';
import {
  FORMAS, CATEGORIAS, CATEGORIAS_INTERNAS, CATEGORIA_FATURA, CARTOES, tipoDaForma, nomeDaForma,
} from '@/lib/dominio';
import { normalizarTitulo } from '@/lib/agenda';
import { formatarDataCurta, semanaDe } from '@/lib/datas';
import { telefoneWhatsApp } from '@/lib/extrato';

export interface Resultado {
  erro?: string;
  ok?: string;
}

const CODIGOS_FORMA = new Set(FORMAS.map((f) => f.codigo));
const CODIGOS_CATEGORIA = new Set(CATEGORIAS.map((c) => c.codigo));

const texto = (fd: FormData, campo: string) => String(fd.get(campo) ?? '').trim();

/** Data e obrigatoria e tem que ser 'YYYY-MM-DD'. String o caminho inteiro:
 *  passar por Date so criaria chance de o dia virar por fuso. */
function lerData(fd: FormData, campo = 'data'): string | null {
  const v = texto(fd, campo);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

function atualizar() {
  revalidatePath('/');
  revalidatePath('/lancamentos');
  revalidatePath('/aulas');
  revalidatePath('/aulas/agenda');
  revalidatePath('/contas-fixas');
  revalidatePath('/contas-fixas/cadastro');
  revalidatePath('/dividas');
  revalidatePath('/semana');
  revalidatePath('/confirmar');
}

// --------------------------------------------------------------- teto
/**
 * Define ou tira o teto do supermercado de UMA semana (a segunda vem no
 * formulario). As semanas seguintes sem teto proprio herdam este. Tirar apaga
 * so o desta semana, e ela volta a herdar o da anterior, se houver.
 */
export async function salvarTeto(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const dia = lerData(fd, 'semana');
  if (!dia) return { erro: 'Semana inválida.' };
  const segunda = semanaDe(dia).inicio;

  if (fd.get('remover')) {
    db().prepare('DELETE FROM tetos_semanais WHERE semana = ?').run(segunda);
    atualizar();
    return { ok: 'Teto removido.' };
  }

  const centavos = lerDinheiro(texto(fd, 'teto').replace(/R\$|\s/g, ''));
  if (centavos === null) return { erro: 'Informe o valor do teto.' };
  if (centavos <= 0) return { erro: 'O teto precisa ser maior que zero.' };

  db().prepare(`
    INSERT INTO tetos_semanais (semana, valor_centavos) VALUES (?, ?)
    ON CONFLICT(semana) DO UPDATE SET valor_centavos = excluded.valor_centavos
  `).run(segunda, centavos);

  atualizar();
  return { ok: 'Teto salvo.' };
}

// --------------------------------------------------------------- lancamento
export async function criarLancamento(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const tipo = texto(fd, 'tipo');
  if (tipo !== 'pagamento' && tipo !== 'recebimento') return { erro: 'Escolha se é pagamento ou recebimento.' };

  // Conta fixa escolhida na lista: quem decide pessoa, categoria e o vinculo
  // e o cadastro, pelo ID. O resto do formulario so da data, valor e forma.
  if (texto(fd, 'contaFixaId')) {
    if (tipo !== 'pagamento') return { erro: 'Conta fixa é um pagamento.' };
    return gravarPagamentoContaFixa(fd);
  }

  const c = lerLancamentoComum(fd);
  if ('erro' in c) return c;

  db().prepare(`
    INSERT INTO lancamentos (tipo, data, pessoa_id, descricao, valor_centavos,
                             forma, categoria)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(tipo, c.data, pessoaPorNome(texto(fd, 'pessoa')), texto(fd, 'descricao'),
    c.centavos, c.forma, c.categoria);

  atualizar();
  return { ok: 'Lançamento registrado.' };
}

interface CamposComuns {
  data: string;
  centavos: number;
  forma: string;
  categoria: string;
}

/**
 * As regras do lancamento comum, num lugar so: criar e editar passam por aqui.
 * Duas copias das mesmas validacoes e o jeito de uma delas ficar para tras.
 *
 * Nao quita cartao: isso e o `pagarFatura`, com categoria propria. Na edicao,
 * `atual` deixa ficar a forma inativa (compra antiga no Cartao conjunto) e a
 * categoria interna (saldo de abertura) que a linha ja tinha.
 */
function lerLancamentoComum(
  fd: FormData,
  atual?: { forma: string; categoria: string },
): CamposComuns | { erro: string } {
  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data.' };

  // `Number('')` e 0: sem esta guarda, apagar o campo gravaria um lancamento
  // de zero real em silencio.
  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor.' };
  if (centavos <= 0) return { erro: 'O valor precisa ser maior que zero. Para um estorno, lance o tipo oposto.' };

  const forma = texto(fd, 'forma');
  if (!CODIGOS_FORMA.has(forma) && forma !== atual?.forma) return { erro: 'Escolha a forma.' };

  // Transferencia, abertura e fatura nascem de fluxo proprio: uma linha comum
  // nao vira uma delas.
  const categoria = texto(fd, 'categoria');
  if (!CODIGOS_CATEGORIA.has(categoria)
      || (CATEGORIAS_INTERNAS.has(categoria) && categoria !== atual?.categoria)) {
    return { erro: 'Escolha a categoria.' };
  }

  return { data, centavos, forma, categoria };
}

// ------------------------------------------------------------ fatura
/**
 * Pagar a fatura do cartao. Nao tem categoria para escolher: e sempre
 * "Pagamento de fatura", que fica fora do gasto do mes. O gasto ja foi contado
 * em cada compra; conta-lo de novo aqui e a contagem dupla que a planilha fazia.
 *
 * O dinheiro sai da forma escolhida (uma conta, normalmente). Um cartao nunca
 * quita a propria fatura.
 */
export async function pagarFatura(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const f = lerFatura(fd);
  if ('erro' in f) return f;

  db().prepare(`
    INSERT INTO lancamentos (tipo, data, descricao, valor_centavos, forma, categoria, quita_cartao)
    VALUES ('pagamento', ?, ?, ?, ?, ?, ?)
  `).run(f.data, `Fatura ${nomeDaForma(f.cartao)}`, f.centavos, f.forma, CATEGORIA_FATURA, f.cartao);

  atualizar();
  return { ok: `Pagamento da fatura do ${nomeDaForma(f.cartao)} registrado.` };
}

function lerFatura(
  fd: FormData,
  atual?: { forma: string; quita: string },
): { data: string; centavos: number; forma: string; cartao: string } | { erro: string } {
  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data.' };

  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor.' };
  if (centavos <= 0) return { erro: 'O valor precisa ser maior que zero.' };

  // Cartao inativo (o conjunto) so vale se ja era o desta linha.
  const cartao = texto(fd, 'cartao');
  if (!CARTOES.some((c) => c.codigo === cartao) && cartao !== atual?.quita) {
    return { erro: 'Escolha o cartão.' };
  }

  const forma = texto(fd, 'forma');
  const pagavel = tipoDaForma(forma) === 'conta' || tipoDaForma(forma) === 'cartao';
  if (!pagavel || (!CODIGOS_FORMA.has(forma) && forma !== atual?.forma)) {
    return { erro: 'Escolha de onde saiu o dinheiro.' };
  }
  if (forma === cartao) return { erro: 'Um cartão não quita a própria fatura.' };

  return { data, centavos, forma, cartao };
}

/**
 * Transferencia: duas linhas amarradas pelo mesmo `transferencia_id`.
 *
 * A planilha gravava as duas soltas, e nada as ligava: apagar so uma torcia o
 * saldo das DUAS contas de uma vez, sem erro nenhum.
 */
export async function criarTransferencia(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const t = lerTransferencia(fd);
  if ('erro' in t) return t;
  const { data, centavos, de, para } = t;

  const par = randomUUID();
  const eu = pessoaPorNome('Eu');
  const inserir = db().prepare(`
    INSERT INTO lancamentos (tipo, data, pessoa_id, descricao, valor_centavos,
                             forma, categoria, transferencia_id)
    VALUES (?, ?, ?, ?, ?, ?, 'Trans', ?)
  `);
  db().transaction(() => {
    inserir.run('pagamento', data, eu, `Transferência para ${para}`, centavos, de, par);
    inserir.run('recebimento', data, eu, `Transferência de ${de}`, centavos, para, par);
  })();

  atualizar();
  return { ok: 'Transferência registrada.' };
}

function lerTransferencia(fd: FormData):
  { data: string; centavos: number; de: string; para: string } | { erro: string } {
  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data.' };

  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor.' };
  if (centavos <= 0) return { erro: 'O valor precisa ser maior que zero.' };

  const de = texto(fd, 'de');
  const para = texto(fd, 'para');
  if (tipoDaForma(de) !== 'conta' || tipoDaForma(para) !== 'conta') {
    return { erro: 'Transferência é entre contas.' };
  }
  if (de === para) return { erro: 'Escolha duas contas diferentes.' };
  return { data, centavos, de, para };
}

// ------------------------------------------------------------ acerto
/**
 * O acerto de saldo: os gastos miudos do periodo, lancados de uma vez como a
 * diferenca entre o que o app diz e o que o banco diz. Na planilha era uma
 * linha em Supermercado com a conta como pessoa ("Inter", "Cartão"), feita a
 * mao; aqui a diferenca e calculada, na DATA do acerto, para o fim de agosto
 * poder ser conferido em setembro contra o extrato de 31/08.
 *
 *   conta:  app maior que o banco -> saiu mais do que foi lancado: pagamento.
 *           app menor             -> entrou sem lancar: recebimento.
 *   cartao: banco maior que o app -> compra nao lancada: pagamento no cartao.
 *           banco menor           -> estorno ou credito: recebimento no cartao.
 *
 * A diferenca e refeita aqui, e nao lida do formulario: o que a tela mostrou
 * pode ter ficado velho se algo foi lancado no meio tempo.
 */
export async function lancarAcerto(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data.' };

  const forma = texto(fd, 'forma');
  const ehCartao = CARTOES.some((c) => c.codigo === forma);
  if (!ehCartao && !(tipoDaForma(forma) === 'conta' && CODIGOS_FORMA.has(forma))) {
    return { erro: 'Escolha a conta ou o cartão.' };
  }

  // Aqui zero e negativo valem: conta zerada e cheque especial existem.
  // Campo vazio continua sendo erro, e nao zero. "R$ 1.234,56" colado do
  // banco tambem vale.
  const noBanco = lerDinheiro(texto(fd, 'banco').replace(/R\$|\s/g, ''));
  if (noBanco === null) return { erro: 'Informe o valor que o banco mostra.' };

  const categoria = texto(fd, 'categoria');
  if (!CODIGOS_CATEGORIA.has(categoria) || CATEGORIAS_INTERNAS.has(categoria)) {
    return { erro: 'Escolha a categoria.' };
  }

  const noApp = valorNoAppNaData(forma, data);
  if (noApp === null) return { erro: 'Escolha a conta ou o cartão.' };
  // Positivo: gastou mais do que foi lancado.
  const gasto = ehCartao ? noBanco - noApp : noApp - noBanco;
  if (gasto === 0) return { ok: `${nomeDaForma(forma)} já bate com o banco. Nada lançado.` };

  db().prepare(`
    INSERT INTO lancamentos (tipo, data, pessoa_id, descricao, valor_centavos, forma, categoria)
    VALUES (?, ?, ?, 'Acerto de saldo', ?, ?, ?)
  `).run(gasto > 0 ? 'pagamento' : 'recebimento', data,
    pessoaPorNome(nomeDaForma(forma)), Math.abs(gasto), forma, categoria);

  atualizar();
  return {
    ok: gasto > 0
      ? `Gasto de ${formatarDinheiro(gasto)} lançado. ${nomeDaForma(forma)} bate com o banco.`
      : `Recebimento de ${formatarDinheiro(-gasto)} lançado. ${nomeDaForma(forma)} bate com o banco.`,
  };
}

// ------------------------------------------------------------ dividas
/**
 * Os quatro movimentos de divida da tela de dividas. Cada um e um
 * lancamento comum; o que o formulario decide por voce e o par tipo e
 * categoria (ou forma), que e onde a planilha deixava errar:
 *
 *   emprestei    pagamento, categoria Dev, de uma conta ou cartao
 *   recebi       recebimento, categoria PagDev, numa conta
 *   pagouPorMim  pagamento, forma Div (nao move saldo), categoria do gasto
 *   devolvi      pagamento, categoria Div, de uma conta ou cartao
 */
const MOVIMENTOS_DE_DIVIDA = ['emprestei', 'recebi', 'pagouPorMim', 'devolvi'] as const;
type MovimentoDeDivida = typeof MOVIMENTOS_DE_DIVIDA[number];

/** Categoria de divida nao e categoria de gasto: "ela pagou meu mercado" e Sup. */
const CATEGORIAS_DE_DIVIDA = new Set(['Dev', 'PagDev', 'Div']);

export async function lancarDivida(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const mov = texto(fd, 'movimento') as MovimentoDeDivida;
  if (!MOVIMENTOS_DE_DIVIDA.includes(mov)) return { erro: 'Escolha o que aconteceu.' };

  // Pessoa da lista vai pelo ID. So a pessoa nova vem por nome, e ai o
  // casamento sem maiuscula do `pessoaPorNome` evita a duplicata mais comum.
  const id = Number(texto(fd, 'pessoaId'));
  const pessoa = Number.isInteger(id) && id > 0
    ? (db().prepare('SELECT id FROM pessoas WHERE id = ?').get(id) as { id: number } | undefined)?.id ?? null
    : pessoaPorNome(texto(fd, 'pessoa'));
  if (!pessoa) return { erro: 'Escolha a pessoa.' };

  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data.' };
  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor.' };
  if (centavos <= 0) return { erro: 'O valor precisa ser maior que zero.' };

  let tipo = 'pagamento';
  let forma = texto(fd, 'forma');
  let categoria: string;
  if (mov === 'pagouPorMim') {
    forma = 'Div';
    categoria = texto(fd, 'categoria');
    if (!CODIGOS_CATEGORIA.has(categoria) || CATEGORIAS_INTERNAS.has(categoria)
        || CATEGORIAS_DE_DIVIDA.has(categoria)) {
      return { erro: 'Escolha a categoria do gasto.' };
    }
  } else if (mov === 'recebi') {
    tipo = 'recebimento';
    categoria = 'PagDev';
    if (tipoDaForma(forma) !== 'conta' || !CODIGOS_FORMA.has(forma)) {
      return { erro: 'Escolha a conta onde o dinheiro entrou.' };
    }
  } else {
    categoria = mov === 'emprestei' ? 'Dev' : 'Div';
    if (!formaDePagar(forma)) return { erro: 'Escolha de onde saiu o dinheiro.' };
  }

  db().transaction(() => {
    db().prepare(`
      INSERT INTO lancamentos (tipo, data, pessoa_id, descricao, valor_centavos, forma, categoria)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(tipo, data, pessoa, texto(fd, 'descricao'), centavos, forma, categoria);
    db().prepare('UPDATE pessoas SET eh_devedor = 1 WHERE id = ?').run(pessoa);
  })();

  atualizar();
  return { ok: 'Lançado.' };
}

/**
 * Edita qualquer lancamento da lista. O TIPO de edicao sai do que esta
 * gravado, nunca do formulario:
 *
 *   transferencia    -> as duas pontas juntas (data, valor, de, para). Editar
 *                       uma so deixaria dinheiro saindo sem entrar.
 *   conta fixa       -> `editarPagamentoContaFixa` (valor, data, forma, parcial).
 *   fatura           -> `lerFatura` (data, valor, de onde saiu, qual cartao).
 *                       Continua "Pagamento de fatura": nao vira gasto.
 *   pagamento de aula-> aluno pelo ID, como em `receberAula`: nome digitado e
 *                       o que mandou pagamento para a "Ana Luiza" errada.
 *   o resto          -> as regras de `criarLancamento`, pelo mesmo
 *                       `lerLancamentoComum`. O tipo (pagamento ou
 *                       recebimento) nao muda: trocar o sinal e apagar e lancar.
 */
export async function editarLancamento(
  anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const id = Number(texto(fd, 'id'));
  const atual = Number.isInteger(id) && id > 0
    ? db().prepare(`
        SELECT tipo, forma, categoria, transferencia_id AS par, conta_fixa_id AS contaFixa,
               quita_cartao AS quita
          FROM lancamentos WHERE id = ?
      `).get(id) as {
        tipo: string; forma: string; categoria: string; par: string | null;
        contaFixa: number | null; quita: string | null;
      } | undefined
    : undefined;
  if (!atual) return { erro: 'Esse lançamento não existe mais. Recarregue a página.' };

  if (atual.contaFixa !== null) return editarPagamentoContaFixa(anterior, fd);

  if (atual.quita) {
    const f = lerFatura(fd, { forma: atual.forma, quita: atual.quita });
    if ('erro' in f) return f;
    db().prepare(`
      UPDATE lancamentos SET data = ?, valor_centavos = ?, forma = ?, quita_cartao = ?,
             categoria = ?
       WHERE id = ?
    `).run(f.data, f.centavos, f.forma, f.cartao, CATEGORIA_FATURA, id);
    atualizar();
    return { ok: 'Pagamento da fatura corrigido.' };
  }

  if (atual.par) {
    const t = lerTransferencia(fd);
    if ('erro' in t) return t;
    const ponta = db().prepare(`
      UPDATE lancamentos SET data = ?, valor_centavos = ?, forma = ?, descricao = ?
       WHERE transferencia_id = ? AND tipo = ?
    `);
    db().transaction(() => {
      ponta.run(t.data, t.centavos, t.de, `Transferência para ${t.para}`, atual.par, 'pagamento');
      ponta.run(t.data, t.centavos, t.para, `Transferência de ${t.de}`, atual.par, 'recebimento');
    })();
    atualizar();
    return { ok: 'Transferência corrigida.' };
  }

  if (atual.categoria === 'Aulas' && atual.tipo === 'recebimento') {
    const data = lerData(fd);
    if (!data) return { erro: 'Informe a data.' };
    const alunoId = Number(texto(fd, 'alunoId'));
    const ehAluno = Number.isInteger(alunoId) && alunoId > 0
      && db().prepare('SELECT 1 FROM pessoas WHERE id = ? AND eh_aluno = 1').get(alunoId);
    if (!ehAluno) return { erro: 'Escolha o aluno.' };
    const centavos = lerDinheiro(texto(fd, 'valor'));
    if (centavos === null) return { erro: 'Informe o valor.' };
    if (centavos <= 0) return { erro: 'O valor precisa ser maior que zero.' };
    // Como em `receberAula`: dinheiro de aula entra numa conta. A forma que
    // ele ja tinha continua valendo, para um migrado nao ser obrigado a trocar.
    const forma = texto(fd, 'forma');
    if (tipoDaForma(forma) !== 'conta' && forma !== atual.forma) {
      return { erro: 'Escolha a conta onde o dinheiro entrou.' };
    }
    db().prepare(`
      UPDATE lancamentos SET data = ?, pessoa_id = ?, valor_centavos = ?, forma = ? WHERE id = ?
    `).run(data, alunoId, centavos, forma, id);
    atualizar();
    return { ok: 'Pagamento corrigido.' };
  }

  const c = lerLancamentoComum(fd, atual);
  if ('erro' in c) return c;
  db().prepare(`
    UPDATE lancamentos SET data = ?, pessoa_id = ?, descricao = ?, valor_centavos = ?,
           forma = ?, categoria = ?
     WHERE id = ?
  `).run(c.data, pessoaPorNome(texto(fd, 'pessoa')), texto(fd, 'descricao'), c.centavos,
    c.forma, c.categoria, id);

  atualizar();
  return { ok: 'Lançamento corrigido.' };
}

export async function apagarLancamento(id: number): Promise<void> {
  const linha = db().prepare(
    'SELECT transferencia_id AS par FROM lancamentos WHERE id = ?',
  ).get(id) as { par: string | null } | undefined;
  if (!linha) return;

  // Apagar uma ponta da transferencia sozinha deixaria dinheiro saindo de uma
  // conta sem entrar na outra.
  if (linha.par) {
    db().prepare('DELETE FROM lancamentos WHERE transferencia_id = ?').run(linha.par);
  } else {
    db().prepare('DELETE FROM lancamentos WHERE id = ?').run(id);
  }
  atualizar();
}

// ------------------------------------------------------------ contas fixas
const ehMes = (v: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** Conta fixa sai de uma conta ou vai para a fatura de um cartao ATIVO. Forma
 *  virtual (Rachado, Pago por outra pessoa) nao e jeito de pagar conta, e o
 *  Cartao conjunto, aposentado, tambem nao. */
const formaDePagar = (f: string) =>
  CODIGOS_FORMA.has(f) && (tipoDaForma(f) === 'conta' || tipoDaForma(f) === 'cartao');

/**
 * Cria ou edita uma conta fixa (com `id`, edita).
 *
 * Mudar o valor ou a forma vale daqui pra frente: o que ja foi pago e
 * lancamento, e lancamento nao muda porque o cadastro mudou.
 */
export async function salvarContaFixa(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const id = texto(fd, 'id') ? Number(texto(fd, 'id')) : null;
  if (id !== null && !(Number.isInteger(id) && id > 0)) return { erro: 'Conta inválida. Recarregue a página.' };

  const nome = texto(fd, 'nome');
  if (!nome) return { erro: 'Informe o nome da conta.' };

  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor previsto.' };
  if (centavos <= 0) return { erro: 'O valor precisa ser maior que zero.' };

  const dia = Number(texto(fd, 'dia'));
  if (!Number.isInteger(dia) || dia < 1 || dia > 31) return { erro: 'O dia do vencimento vai de 1 a 31.' };

  const forma = texto(fd, 'forma');
  if (!formaDePagar(forma)) return { erro: 'Escolha uma conta ou um cartão para pagar.' };

  const categoria = texto(fd, 'categoria');
  if (!CODIGOS_CATEGORIA.has(categoria) || CATEGORIAS_INTERNAS.has(categoria)) {
    return { erro: 'Escolha a categoria.' };
  }

  const desde = texto(fd, 'desde');
  if (!ehMes(desde)) return { erro: 'Informe o mês em que a conta começa.' };

  // Mesmo nome, outra caixa: o UNIQUE e NOCASE, mas a mensagem do SQLite nao
  // e coisa que se mostre na tela.
  const repetida = db().prepare(
    'SELECT id FROM contas_fixas WHERE nome = ? COLLATE NOCASE AND id IS NOT ?',
  ).get(nome, id) as { id: number } | undefined;
  if (repetida) return { erro: `Já existe uma conta fixa chamada ${nome}.` };

  const pessoa = pessoaPorNome(nome)!;
  if (id === null) {
    db().prepare(`
      INSERT INTO contas_fixas (nome, pessoa_id, valor_centavos, dia_vencimento,
                                forma, categoria, desde)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(nome, pessoa, centavos, dia, forma, categoria, desde);
  } else {
    const r = db().prepare(`
      UPDATE contas_fixas SET nome = ?, pessoa_id = ?, valor_centavos = ?,
             dia_vencimento = ?, forma = ?, categoria = ?, desde = ?
       WHERE id = ?
    `).run(nome, pessoa, centavos, dia, forma, categoria, desde, id);
    if (r.changes === 0) return { erro: 'Essa conta não existe mais. Recarregue a página.' };
  }

  atualizar();
  return { ok: id === null ? `${nome} cadastrada.` : `${nome} atualizada.` };
}

/** Arquivar tira a conta dos meses seguintes sem perder o que ela ja custou. */
export async function arquivarContaFixa(id: number, arquivar: boolean): Promise<void> {
  db().prepare('UPDATE contas_fixas SET ativa = ? WHERE id = ?').run(arquivar ? 0 : 1, id);
  atualizar();
}

/** Apagar so a que nunca foi paga. A que ja foi, arquiva: apagar deixaria os
 *  pagamentos dela apontando para o nada. */
export async function apagarContaFixa(id: number): Promise<void> {
  const usada = db().prepare('SELECT 1 FROM lancamentos WHERE conta_fixa_id = ?').get(id);
  if (usada) return;
  db().prepare('DELETE FROM contas_fixas WHERE id = ?').run(id);
  atualizar();
}

/**
 * Paga uma conta fixa: um lancamento comum de pagamento, amarrado a conta e ao
 * mes (`competencia`) a que ele se refere.
 *
 * A conta vem por ID, e pessoa, descricao e categoria vem do cadastro. Nada
 * digitado decide de quem e o pagamento.
 */
export async function pagarContaFixa(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  return gravarPagamentoContaFixa(fd);
}

/**
 * Zero vale em conta fixa, e so nela: e o mes quitado sem dinheiro seu (o Clube
 * de outubro, pago pelo Cartao conjunto). Zero parcial nao quitaria nada. Campo
 * vazio ja foi barrado antes: `lerDinheiro` devolve null, nao zero.
 */
function recusaDeValorDeContaFixa(centavos: number, parcial: boolean): string | null {
  if (centavos < 0) return 'O valor não pode ser negativo.';
  if (centavos === 0 && parcial) return 'Pagamento de zero quita o mês. Desmarque o parcial.';
  return null;
}

/**
 * Corrige um pagamento de conta fixa: valor, data, forma e se foi parcial.
 *
 * Conta e competencia nao mudam aqui. Pagamento da conta errada e desvincular
 * e pagar de novo; mexer no vinculo por edicao e o jeito de uma conta ficar
 * quitada sem ninguem ver.
 */
export async function editarPagamentoContaFixa(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const id = Number(texto(fd, 'id'));
  const atual = Number.isInteger(id) && id > 0
    ? db().prepare('SELECT forma FROM lancamentos WHERE id = ? AND conta_fixa_id IS NOT NULL')
        .get(id) as { forma: string } | undefined
    : undefined;
  if (!atual) return { erro: 'Esse pagamento não existe mais. Recarregue a página.' };

  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data do pagamento.' };

  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor.' };
  const recusa = recusaDeValorDeContaFixa(centavos, !!fd.get('parcial'));
  if (recusa) return { erro: recusa };

  // A forma que ele ja tinha continua valendo, mesmo virtual: um lancamento
  // migrado e vinculado pode ter saido como "Pago por outra pessoa", e editar
  // so o valor nao pode obrigar a inventar outra forma.
  const forma = texto(fd, 'forma');
  if (!formaDePagar(forma) && forma !== atual.forma) return { erro: 'Escolha de onde saiu o dinheiro.' };

  db().prepare(`
    UPDATE lancamentos SET data = ?, valor_centavos = ?, forma = ?, parcial = ?
     WHERE id = ? AND conta_fixa_id IS NOT NULL
  `).run(data, centavos, forma, fd.get('parcial') ? 1 : 0, id);

  atualizar();
  return { ok: 'Pagamento corrigido.' };
}

/**
 * O caminho unico de pagar conta fixa, do painel e da aba de lancamentos.
 *
 * `parcial` diz que o pagamento NAO quita a conta: ela segue em aberto pelo
 * que falta do previsto. Nao e deduzido do valor, porque pagar menos que o
 * previsto e o normal quando a conta veio mais barata.
 */
function gravarPagamentoContaFixa(fd: FormData): Resultado {
  const id = Number(texto(fd, 'contaFixaId'));
  const competencia = texto(fd, 'competencia');
  if (!ehMes(competencia)) return { erro: 'Mês inválido. Recarregue a página.' };

  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data do pagamento.' };

  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor.' };
  const recusa = recusaDeValorDeContaFixa(centavos, !!fd.get('parcial'));
  if (recusa) return { erro: recusa };

  const forma = texto(fd, 'forma');
  if (!formaDePagar(forma)) return { erro: 'Escolha de onde saiu o dinheiro.' };

  const parcial = fd.get('parcial') ? 1 : 0;

  const nome = Number.isInteger(id) && id > 0
    ? inserirPagamentoContaFixa({
      contaFixaId: id, competencia, data, centavos, forma, parcial: parcial === 1,
      descricao: texto(fd, 'descricao'),
    })
    : null;
  if (!nome) return { erro: 'Essa conta não existe mais. Recarregue a página.' };

  atualizar();
  return {
    ok: parcial
      ? `Pagamento parcial de ${nome} registrado. Ela continua em aberto.`
      : `Pagamento de ${nome} registrado.`,
  };
}

/**
 * Amarra a uma conta fixa um lancamento que ja existia (migrado da planilha,
 * ou lancado pelo formulario comum). Nao cria dinheiro nenhum: so diz que
 * aquele pagamento era aquela conta, naquele mes.
 */
export async function vincularLancamento(
  lancamentoId: number,
  contaFixaId: number,
  competencia: string,
): Promise<void> {
  if (!ehMes(competencia)) return;
  db().prepare(`
    UPDATE lancamentos SET conta_fixa_id = ?, competencia = ?
     WHERE id = ? AND conta_fixa_id IS NULL AND tipo = 'pagamento'
       AND transferencia_id IS NULL AND quita_cartao IS NULL
       AND EXISTS (SELECT 1 FROM contas_fixas WHERE id = ?)
  `).run(contaFixaId, competencia, lancamentoId, contaFixaId);
  atualizar();
}

/** O contrario: o lancamento continua, so deixa de contar como a conta paga. */
export async function desvincularLancamento(lancamentoId: number): Promise<void> {
  db().prepare(
    'UPDATE lancamentos SET conta_fixa_id = NULL, competencia = NULL, parcial = 0 WHERE id = ?',
  ).run(lancamentoId);
  atualizar();
}

// --------------------------------------------------------------------- aula
export async function criarAula(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data.' };

  const nome = texto(fd, 'aluno');
  if (!nome) return { erro: 'Informe o aluno.' };

  const minutos = lerHoras(texto(fd, 'horas'));
  if (minutos === null) return { erro: 'Informe o tempo em horas (1, 1,5, 0,5).' };

  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor da aula.' };
  if (centavos < 0) return { erro: 'O valor não pode ser negativo.' };

  const alunoId = pessoaPorNome(nome)!;
  db().transaction(() => {
    // Quem deu aula e aluno. Marcar aqui evita o aluno novo sumir da lista
    // por ter sido criado pelo formulario de lancamento antes.
    db().prepare('UPDATE pessoas SET eh_aluno = 1 WHERE id = ?').run(alunoId);

    const ano = texto(fd, 'ano');
    const escola = texto(fd, 'escola');
    if (ano) db().prepare('UPDATE pessoas SET ano_escolar = ? WHERE id = ?').run(Number(ano), alunoId);
    if (escola) db().prepare('UPDATE pessoas SET escola = ? WHERE id = ?').run(escola, alunoId);

    db().prepare(`
      INSERT INTO aulas (data, aluno_id, tempo_min, valor_centavos, observacao)
      VALUES (?, ?, ?, ?, ?)
    `).run(data, alunoId, minutos, centavos, texto(fd, 'observacao'));
  })();

  atualizar();
  return { ok: 'Aula registrada.' };
}

/**
 * Pagamento de aula: um recebimento na categoria Aulas, amarrado ao aluno
 * pelo ID que veio do select.
 *
 * Nao passa por `pessoaPorNome` de proposito. Nome digitado e o que fez um
 * pagamento da "Ana Luisa" cair numa "Ana Luiza" nova na planilha, e o
 * valor pago nunca abateu o que ela devia. Aqui o aluno tem que existir e ser
 * aluno; qualquer outra coisa e recusada, nao criada.
 */
export async function receberAula(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data.' };

  const alunoId = Number(texto(fd, 'alunoId'));
  const aluno = Number.isInteger(alunoId) && alunoId > 0
    ? db().prepare('SELECT nome FROM pessoas WHERE id = ? AND eh_aluno = 1')
        .get(alunoId) as { nome: string } | undefined
    : undefined;
  if (!aluno) return { erro: 'Escolha o aluno.' };

  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor.' };
  if (centavos <= 0) return { erro: 'O valor precisa ser maior que zero.' };

  // Dinheiro de aula entra numa conta. Cartao e forma virtual nao recebem, e
  // aceitar uma delas faria o pagamento abater o aluno sem aparecer no caixa.
  const forma = texto(fd, 'forma');
  if (tipoDaForma(forma) !== 'conta') return { erro: 'Escolha a conta onde o dinheiro entrou.' };

  db().prepare(`
    INSERT INTO lancamentos (tipo, data, pessoa_id, descricao, valor_centavos,
                             forma, categoria)
    VALUES ('recebimento', ?, ?, 'Aulas', ?, ?, 'Aulas')
  `).run(data, alunoId, centavos, forma);

  atualizar();
  return { ok: `Pagamento de ${aluno.nome} registrado.` };
}

export async function apagarAula(id: number): Promise<void> {
  db().prepare('DELETE FROM aulas WHERE id = ?').run(id);
  atualizar();
}

/**
 * Corrige uma aula. O aluno vem por ID, de uma lista: trocar de aluno digitando
 * o nome e o que criaria um homonimo novo em vez de mover a aula.
 *
 * O `evento_agenda` fica como esta. A aula continua sendo daquele evento, e e
 * isso que impede a revisao da agenda de oferece-la de novo.
 */
export async function editarAula(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const id = Number(texto(fd, 'id'));
  const existe = Number.isInteger(id) && id > 0
    && db().prepare('SELECT 1 FROM aulas WHERE id = ?').get(id);
  if (!existe) return { erro: 'Essa aula não existe mais. Recarregue a página.' };

  const data = lerData(fd);
  if (!data) return { erro: 'Informe a data.' };

  // Hora e opcional: vazio grava nulo, e a aula vai para o fim do dia.
  const hora = texto(fd, 'hora');
  if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return { erro: 'Hora inválida.' };

  const alunoId = Number(texto(fd, 'alunoId'));
  const ehAluno = Number.isInteger(alunoId) && alunoId > 0
    && db().prepare('SELECT 1 FROM pessoas WHERE id = ? AND eh_aluno = 1').get(alunoId);
  if (!ehAluno) return { erro: 'Escolha o aluno.' };

  const minutos = lerHoras(texto(fd, 'horas'));
  if (minutos === null) return { erro: 'Informe o tempo em horas (1, 1,5, 0,5).' };

  const centavos = lerDinheiro(texto(fd, 'valor'));
  if (centavos === null) return { erro: 'Informe o valor da aula.' };
  if (centavos < 0) return { erro: 'O valor não pode ser negativo.' };

  db().prepare(`
    UPDATE aulas SET data = ?, hora = ?, aluno_id = ?, tempo_min = ?, valor_centavos = ?,
           observacao = ?
     WHERE id = ?
  `).run(data, hora || null, alunoId, minutos, centavos, texto(fd, 'observacao'), id);

  atualizar();
  return { ok: 'Aula corrigida.' };
}

/**
 * Telefone e responsavel do aluno, para o extrato no WhatsApp. Campo vazio
 * APAGA o dado: e o jeito de corrigir um numero errado.
 */
export async function salvarContato(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  const alunoId = Number(texto(fd, 'alunoId'));
  if (!Number.isInteger(alunoId) || !db().prepare(
    'SELECT 1 FROM pessoas WHERE id = ? AND eh_aluno = 1',
  ).get(alunoId)) {
    return { erro: 'Aluno não encontrado.' };
  }

  const bruto = texto(fd, 'telefone');
  const telefone = bruto ? telefoneWhatsApp(bruto) : null;
  if (bruto && !telefone) return { erro: 'Telefone inválido. Use DDD e número, como (31) 99999-8888.' };

  db().prepare('UPDATE pessoas SET telefone = ?, responsavel = ? WHERE id = ?')
    .run(telefone, texto(fd, 'responsavel') || null, alunoId);
  atualizar();
  return { ok: 'Contato salvo.' };
}

// ------------------------------------------------------ importacao da agenda
interface LinhaImportada {
  evento: string;
  titulo: string;
  data: string;
  hora: string | null;
  /** id do aluno, ou 'novo' com `nomeNovo`. */
  aluno: string;
  nomeNovo: string;
  horas: string;
  valor: string;
}

/**
 * Grava as aulas marcadas na revisao da agenda. Tudo ou nada: com uma linha
 * errada, nenhuma entra, e o recado diz qual foi.
 *
 * O aluno vem por ID. Aluno novo so nasce aqui, com o nome que voce conferiu
 * na tela, e nunca por o titulo do evento parecer um nome.
 */
export async function importarAulas(
  _anterior: Resultado,
  fd: FormData,
): Promise<Resultado> {
  let linhas: LinhaImportada[];
  try {
    linhas = JSON.parse(texto(fd, 'linhas'));
    if (!Array.isArray(linhas)) throw new Error();
  } catch {
    return { erro: 'Não entendi as linhas enviadas. Recarregue a página.' };
  }
  if (linhas.length === 0) return { erro: 'Marque ao menos uma aula.' };

  const ehAluno = db().prepare('SELECT 1 FROM pessoas WHERE id = ? AND eh_aluno = 1');
  const prontas: { l: LinhaImportada; alunoId: number | null; minutos: number; centavos: number }[] = [];
  for (const l of linhas) {
    const onde = `${formatarDataCurta(String(l.data))}, ${String(l.titulo)}`;
    if (!l.evento || !/^\d{4}-\d{2}-\d{2}$/.test(String(l.data))) {
      return { erro: `${onde}: evento inválido. Recarregue a página.` };
    }
    let alunoId: number | null = null;
    if (l.aluno === 'novo') {
      if (!String(l.nomeNovo ?? '').trim()) return { erro: `${onde}: informe o nome do aluno novo.` };
    } else {
      alunoId = Number(l.aluno);
      if (!Number.isInteger(alunoId) || !ehAluno.get(alunoId)) return { erro: `${onde}: escolha o aluno.` };
    }
    const minutos = lerHoras(String(l.horas ?? ''));
    if (minutos === null) return { erro: `${onde}: informe o tempo em horas.` };
    const centavos = lerDinheiro(String(l.valor ?? ''));
    if (centavos === null) return { erro: `${onde}: informe o valor.` };
    if (centavos < 0) return { erro: `${onde}: o valor não pode ser negativo.` };
    prontas.push({ l, alunoId, minutos, centavos });
  }

  const jaExiste = db().prepare('SELECT 1 FROM aulas WHERE evento_agenda = ?');
  const inserir = db().prepare(`
    INSERT INTO aulas (data, hora, aluno_id, tempo_min, valor_centavos, evento_agenda)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const lembrar = db().prepare(`
    INSERT INTO apelidos_agenda (titulo, aluno_id) VALUES (?, ?)
    ON CONFLICT(titulo) DO UPDATE SET aluno_id = excluded.aluno_id
  `);
  const marcarAluno = db().prepare('UPDATE pessoas SET eh_aluno = 1 WHERE id = ?');
  const designorar = db().prepare('DELETE FROM eventos_ignorados WHERE evento = ?');

  let gravadas = 0;
  let repetidas = 0;
  db().transaction(() => {
    for (const { l, alunoId, minutos, centavos } of prontas) {
      // Duas abas abertas, ou um clique duplo: o evento ja virou aula.
      if (jaExiste.get(l.evento)) { repetidas++; continue; }
      let id = alunoId;
      if (id === null) {
        id = pessoaPorNome(String(l.nomeNovo))!;
        marcarAluno.run(id);
      }
      // Hora e so ordem do dia: fora do formato, fica sem, e a aula entra.
      const hora = /^\d{2}:\d{2}$/.test(String(l.hora ?? '')) ? l.hora : null;
      inserir.run(l.data, hora, id, minutos, centavos, l.evento);
      lembrar.run(normalizarTitulo(String(l.titulo)), id);
      designorar.run(l.evento);
      gravadas++;
    }
  })();

  atualizar();
  const msg = `${gravadas} ${gravadas === 1 ? 'aula importada' : 'aulas importadas'}.`;
  return {
    ok: repetidas > 0
      ? `${msg} ${repetidas} já ${repetidas === 1 ? 'estava' : 'estavam'} no banco e ${repetidas === 1 ? 'ficou' : 'ficaram'} de fora.`
      : msg,
  };
}

/** Evento "Aula ..." que nao foi aula: sai da lista de pendentes. */
export async function ignorarEvento(evento: string): Promise<void> {
  db().prepare('INSERT OR IGNORE INTO eventos_ignorados (evento) VALUES (?)').run(evento);
  atualizar();
}

export async function restaurarEvento(evento: string): Promise<void> {
  db().prepare('DELETE FROM eventos_ignorados WHERE evento = ?').run(evento);
  atualizar();
}

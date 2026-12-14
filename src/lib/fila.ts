import { db } from '@/lib/db';
import { saldosPorConta, faturas, contasEmAberto } from '@/lib/consultas';
import { inserirPagamentoContaFixa } from '@/lib/conta-fixa';
import { mesDeHoje } from '@/lib/datas';
import { pessoaPorNome } from '@/lib/pessoas';
import { lerDinheiro, formatarDinheiro } from '@/lib/dinheiro';
import { CATEGORIAS, CATEGORIAS_INTERNAS, tipoDaForma } from '@/lib/dominio';
import { categoriaValeNaFila, deslocarDias, CATEGORIAS_DE_DIVIDA } from '@/lib/fila-regras';
import type { ContaDoBanco, PendenteDoBanco } from '@/lib/pluggy';

/**
 * A fila "A confirmar". Nada do banco entra em saldo sozinho: cada parte
 * confirmada vira um lancamento com `banco_id`, e o que falta confirmar de um
 * movimento e DERIVADO da soma desses lancamentos.
 */

/**
 * Quem tem fila: a conta Inter e o cartao de credito. Cada uma tem a sua busca,
 * o seu ponto de partida e a sua conferencia com o banco.
 */
export const FORMAS_DA_FILA = { conta: 'Int', cartao: 'Cre' } as const;
export type FormaDaFila = (typeof FORMAS_DA_FILA)[keyof typeof FORMAS_DA_FILA];
export const LISTA_DA_FILA: FormaDaFila[] = [FORMAS_DA_FILA.conta, FORMAS_DA_FILA.cartao];

const ehCartao = (forma: string) => tipoDaForma(forma) === 'cartao';

/** Quantos dias antes do inicio a busca cobre. */
const DIAS_ANTES_DO_INICIO = 30;

export interface Busca {
  desde: string;
  saldoCentavos: number;
  atualizadoEm: string;
  buscadoEm: string;
}

export function ultimaBusca(forma: FormaDaFila): Busca | null {
  return (db().prepare(`
    SELECT desde, saldo_centavos AS saldoCentavos, atualizado_em AS atualizadoEm,
           buscado_em AS buscadoEm
      FROM banco_buscas WHERE forma = ?
  `).get(forma) as Busca | undefined) ?? null;
}

export function inicioDaBusca(forma: FormaDaFila, hoje: string): string {
  return ultimaBusca(forma)?.desde ?? deslocarDias(hoje, -DIAS_ANTES_DO_INICIO);
}

/** O numero do app que o banco confere: o saldo da conta, ou o em aberto do
 *  cartao (o banco chama de limite usado). */
const saldoNoApp = (forma: FormaDaFila) => (ehCartao(forma)
  ? faturas().find((c) => c.codigo === forma)!.abertoCentavos
  : saldosPorConta().find((c) => c.codigo === forma)!.centavos);

/**
 * Como um movimento confirmado mexe no numero do app: na conta, recebimento
 * soma; no cartao, compra (pagamento) e que soma ao em aberto.
 */
const sentido = (forma: FormaDaFila) => (ehCartao(forma) ? -1 : 1);

const somaDe = (pendentes: PendenteDoBanco[]) => pendentes.reduce((s, p) => s + p.centavos, 0);

function pendentesNoBanco(forma: FormaDaFila): PendenteDoBanco[] {
  const r = db().prepare('SELECT pendentes FROM banco_buscas WHERE forma = ?').get(forma) as
    { pendentes: string } | undefined;
  return r ? JSON.parse(r.pendentes) as PendenteDoBanco[] : [];
}

/**
 * Grava o que a busca trouxe. A PRIMEIRA e o ponto de partida: so vale com o
 * app batendo com o banco, e tudo o que veio nela e dado como ja lancado.
 * Comecar com diferenca esconderia o movimento que falta.
 */
export function registrarBusca(forma: FormaDaFila, conta: ContaDoBanco, desde: string, agora: string):
  { erro: string } | { inicio: boolean; novos: number } {
  return db().transaction(() => {
    const inicio = ultimaBusca(forma) === null;
    if (inicio) {
      const noApp = saldoNoApp(forma);
      const efetivado = conta.saldoCentavos - somaDe(conta.pendentes);
      if (noApp !== efetivado) {
        const oQue = ehCartao(forma) ? 'o em aberto' : 'o saldo';
        return {
          erro: `Para começar a fila, ${oQue} do app precisa bater com o banco. O app mostra `
            + `${formatarDinheiro(noApp)} e o banco ${formatarDinheiro(efetivado)}, sem contar as pendentes. `
            + 'Lance o que falta (a aba Acerto resolve) ou sincronize no Meu Pluggy.',
        };
      }
    }

    const existe = db().prepare('SELECT 1 FROM banco_movimentos WHERE id = ?');
    // Atualiza o que veio do banco, nunca a `situacao`, que e sua.
    const gravar = db().prepare(`
      INSERT INTO banco_movimentos (id, forma, tipo, data, momento, descricao,
                                    contraparte, valor_centavos, parcela, parcelas, situacao)
      VALUES (@id, @forma, @tipo, @data, @momento, @descricao, @contraparte, @centavos,
              @parcela, @parcelas, @situacao)
      ON CONFLICT(id) DO UPDATE SET tipo = excluded.tipo, data = excluded.data,
        momento = excluded.momento, descricao = excluded.descricao,
        contraparte = excluded.contraparte, valor_centavos = excluded.valor_centavos,
        parcela = excluded.parcela, parcelas = excluded.parcelas, sumiu = 0
    `);

    // Marca tudo como sumido e desmarca o que voltou.
    db().prepare('UPDATE banco_movimentos SET sumiu = 1 WHERE forma = ?').run(forma);
    let novos = 0;
    for (const m of conta.movimentos) {
      if (!existe.get(m.id)) novos += 1;
      gravar.run({ ...m, forma, situacao: inicio ? 'anterior' : null });
    }

    db().prepare(`
      INSERT INTO banco_buscas (forma, desde, saldo_centavos, atualizado_em, buscado_em, pendentes)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(forma) DO UPDATE SET saldo_centavos = excluded.saldo_centavos,
        atualizado_em = excluded.atualizado_em, buscado_em = excluded.buscado_em,
        pendentes = excluded.pendentes
    `).run(forma, desde, conta.saldoCentavos, conta.atualizadoEm, agora, JSON.stringify(conta.pendentes));

    return { inicio, novos: inicio ? 0 : novos };
  })();
}

export interface Movimento {
  id: string;
  forma: FormaDaFila;
  tipo: 'pagamento' | 'recebimento';
  data: string;
  descricao: string;
  contraparte: string;
  centavos: number;
  situacao: 'anterior' | 'ignorado' | null;
  sumiu: number;
  parcela: number | null;
  parcelas: number | null;
  /** Quantos lancamentos estao ligados a ele, e quanto somam, com sinal. */
  ligados: number;
  ligadoCentavos: number;
}

// So soma o lancamento que mexe NESTA forma: se a edicao trocou a forma dele,
// o movimento volta a ficar incompleto. A quitacao de fatura entra no
// movimento do cartao pelo `banco_quita_id`, e para o cartao ela e um
// recebimento (diminui o em aberto), saia de que conta sair.
const SELECT_MOVIMENTO = `
  SELECT m.id, m.forma, m.tipo, m.data, m.descricao, m.contraparte,
         m.valor_centavos AS centavos, m.situacao, m.sumiu, m.parcela, m.parcelas,
         COUNT(l.id) AS ligados,
         COALESCE(SUM(CASE WHEN l.banco_id = m.id AND l.forma = m.forma THEN
                             CASE WHEN l.tipo = 'recebimento' THEN l.valor_centavos
                                  ELSE -l.valor_centavos END
                           WHEN l.banco_quita_id = m.id AND l.quita_cartao = m.forma
                             THEN l.valor_centavos
                           ELSE 0 END), 0) AS ligadoCentavos
    FROM banco_movimentos m
    LEFT JOIN lancamentos l ON l.banco_id = m.id OR l.banco_quita_id = m.id
`;

const comSinal = (tipo: string, centavos: number) => (tipo === 'recebimento' ? centavos : -centavos);

/**
 * Quanto o movimento pede, sem sinal. O limite usado do banco ja conta a
 * compra parcelada INTEIRA desde o dia da compra (escolha do Samuel em
 * 10/12/2026: a compra entra inteira, como nos Acertos). Entao a parcela 1
 * pede o total, e as outras nao pedem nada: ja foram contadas.
 *
 * O total e parcela x parcelas. Se o banco arredondou uma parcela diferente,
 * sobram centavos na conferencia, e o Acerto os resolve.
 */
const pedido = (m: Movimento) => {
  if (m.parcela === null || m.parcelas === null) return m.centavos;
  return m.parcela === 1 ? m.centavos * m.parcelas : 0;
};

const jaContada = (m: Movimento) => m.parcela !== null && m.parcela > 1;

/** O que ainda falta explicar do movimento, com sinal. Zero = resolvido. */
const restante = (m: Movimento) => comSinal(m.tipo, pedido(m)) - m.ligadoCentavos;

function movimentos(forma: FormaDaFila): Movimento[] {
  return db().prepare(`
    ${SELECT_MOVIMENTO} WHERE m.forma = ? GROUP BY m.id ORDER BY m.momento DESC, m.id
  `).all(forma) as Movimento[];
}

function movimentoPorId(id: string): Movimento | null {
  return (db().prepare(`${SELECT_MOVIMENTO} WHERE m.id = ? GROUP BY m.id`).get(id) as
    Movimento | undefined) ?? null;
}

const estaPendente = (m: Movimento) =>
  m.situacao === null && !jaContada(m) && (m.ligados === 0 || restante(m) !== 0);

export interface Candidato {
  id: number;
  data: string;
  pessoa: string | null;
  descricao: string;
  categoria: string;
  /** Com sinal, como mexe NESTA forma. */
  centavos: number;
  /** 1: e a quitacao da fatura deste cartao, e liga pelo `banco_quita_id`. */
  quita: number;
}

/**
 * Lancamentos digitados a mao que podem ser este movimento, ate 5 dias de
 * distancia e sem ligacao: os da mesma forma e mesmo sentido e, no credito do
 * cartao, a quitacao da fatura dele (que ja pode estar ligada ao lado da conta).
 */
function candidatos(m: Movimento): Candidato[] {
  const quitacao = ehCartao(m.forma) && m.tipo === 'recebimento';
  return db().prepare(`
    SELECT l.id, l.data, p.nome AS pessoa, l.descricao, l.categoria,
           CASE WHEN l.quita_cartao = @forma THEN l.valor_centavos
                WHEN l.tipo = 'recebimento' THEN l.valor_centavos
                ELSE -l.valor_centavos END AS centavos,
           CASE WHEN l.quita_cartao = @forma THEN 1 ELSE 0 END AS quita
      FROM lancamentos l LEFT JOIN pessoas p ON p.id = l.pessoa_id
     WHERE l.data BETWEEN @de AND @ate
       AND ((l.forma = @forma AND l.banco_id IS NULL AND l.tipo = @tipo)
            OR (@quitacao = 1 AND l.quita_cartao = @forma AND l.banco_quita_id IS NULL))
     ORDER BY ABS(l.valor_centavos - @valor), l.data DESC, l.id DESC
  `).all({
    forma: m.forma, tipo: m.tipo, quitacao: quitacao ? 1 : 0,
    de: deslocarDias(m.data, -5), ate: deslocarDias(m.data, 5), valor: Math.abs(restante(m)),
  }) as Candidato[];
}

export interface ItemDaFila extends Movimento {
  restanteCentavos: number;
  /** O que o movimento pede, sem sinal: na parcela 1, a compra inteira. */
  pedidoCentavos: number;
  candidatos: Candidato[];
  /** Existe outro movimento de mesmo dia e valor que o banco deixou de mostrar:
   *  pode ser este, recriado com outro id. */
  parecidoComSumido: boolean;
}

export function fila(forma: FormaDaFila) {
  const todos = movimentos(forma);
  const pendentes: ItemDaFila[] = todos.filter(estaPendente).map((m) => ({
    ...m,
    restanteCentavos: restante(m),
    pedidoCentavos: pedido(m),
    candidatos: candidatos(m),
    parecidoComSumido: todos.some((o) => o.id !== m.id && o.sumiu === 1
      && o.data === m.data && o.tipo === m.tipo && o.centavos === m.centavos),
  }));
  const busca = ultimaBusca(forma);
  const noApp = saldoNoApp(forma);
  // Ja no sentido do numero do app: no cartao, compra na fila e positiva.
  const aConfirmar = sentido(forma) * pendentes.reduce((s, m) => s + m.restanteCentavos, 0) || 0;
  const noBanco = pendentesNoBanco(forma);
  return {
    forma,
    busca,
    pendentes,
    pendentesNoBanco: noBanco,
    pendentesNoBancoCentavos: somaDe(noBanco),
    ignorados: todos.filter((m) => m.situacao === 'ignorado'),
    resolvidos: todos.filter((m) => m.situacao === null && !jaContada(m)
      && m.ligados > 0 && restante(m) === 0),
    /** Parcela 2 em diante: ja contada na compra, nao pede nada. */
    parcelasContadas: todos.filter((m) => m.situacao === null && jaContada(m)),
    noAppCentavos: noApp,
    aConfirmarCentavos: aConfirmar,
    /** O que nem a fila nem as pendentes explicam. Zero = a conta fecha. */
    sobraCentavos: busca ? busca.saldoCentavos - noApp - aConfirmar - somaDe(noBanco) : 0,
  };
}

export type Fila = ReturnType<typeof fila>;

/** Para o resumo da semana: quantos esperam, somando as formas. */
export function totalPendentes(): number {
  return LISTA_DA_FILA.reduce((s, forma) => s + fila(forma).pendentes.length, 0);
}

export interface Parte {
  valor: string;
  categoria: string;
  /** Nome livre, no lancamento comum. Na divida, so para pessoa nova. */
  pessoa: string;
  /** Na divida, a pessoa da lista, pelo ID. */
  pessoaId: number | null;
  descricao: string;
  /** Parte que paga uma conta fixa: pessoa e categoria vem do cadastro. */
  contaFixa: { id: number; competencia: string; parcial: boolean } | null;
}

const CODIGOS = new Set(CATEGORIAS.map((c) => c.codigo));

/**
 * Transforma o movimento (ou o que falta dele) em um lancamento por parte. A
 * soma tem que fechar no centavo; data, conta e sentido vem do banco, nunca do
 * formulario.
 */
export function confirmarPartes(id: string, partes: Parte[]): { erro?: string; ok?: string } {
  return db().transaction(() => {
    const m = movimentoPorId(id);
    if (!m || !estaPendente(m)) return { erro: 'Esse movimento não está mais na fila. Recarregue a página.' };

    const falta = restante(m);
    if (comSinal(m.tipo, 1) * falta <= 0) {
      return { erro: 'O que está ligado a este movimento passa do valor dele. Corrija em Lançamentos.' };
    }
    if (!partes.length) return { erro: 'Informe ao menos uma parte.' };

    // Valida TODAS antes de gravar a primeira: um `return` no meio da
    // transacao nao desfaz o que ja foi inserido.
    const prontas: (Parte & { centavos: number })[] = [];
    // A mesma lista da aba Lancamentos: o que ja foi quitado nao esta nela.
    const abertas = new Set(contasEmAberto(mesDeHoje()).map((c) => `${c.id} ${c.competencia}`));
    for (const [i, p] of partes.entries()) {
      const onde = partes.length > 1 ? `Parte ${i + 1}: ` : '';
      const centavos = lerDinheiro(p.valor);
      if (centavos === null || centavos <= 0) return { erro: `${onde}informe um valor maior que zero.` };
      if (p.contaFixa) {
        if (m.tipo !== 'pagamento') return { erro: `${onde}conta fixa é um pagamento.` };
        // `delete` tambem barra a mesma conta e mes em duas partes.
        if (!abertas.delete(`${p.contaFixa.id} ${p.contaFixa.competencia}`)) {
          return { erro: `${onde}essa conta não está em aberto nesse mês.` };
        }
        prontas.push({ ...p, centavos });
        continue;
      }
      if (!CODIGOS.has(p.categoria) || CATEGORIAS_INTERNAS.has(p.categoria)
          || !categoriaValeNaFila(p.categoria, m.tipo)) {
        return { erro: `${onde}escolha a categoria.` };
      }
      if (CATEGORIAS_DE_DIVIDA.has(p.categoria)) {
        const valida = p.pessoaId !== null
          ? db().prepare('SELECT 1 FROM pessoas WHERE id = ?').get(p.pessoaId) !== undefined
          : p.pessoa.trim() !== '';
        if (!valida) return { erro: `${onde}escolha a pessoa.` };
      }
      prontas.push({ ...p, centavos });
    }

    const soma = prontas.reduce((s, p) => s + p.centavos, 0);
    if (soma !== Math.abs(falta)) {
      return {
        erro: `As partes somam ${formatarDinheiro(soma)} e precisam somar ${formatarDinheiro(Math.abs(falta))}.`,
      };
    }

    const inserir = db().prepare(`
      INSERT INTO lancamentos (tipo, data, pessoa_id, descricao, valor_centavos,
                               forma, categoria, banco_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of prontas) {
      if (p.contaFixa) {
        inserirPagamentoContaFixa({
          contaFixaId: p.contaFixa.id, competencia: p.contaFixa.competencia,
          parcial: p.contaFixa.parcial, data: m.data, centavos: p.centavos,
          forma: m.forma, descricao: p.descricao.trim(), bancoId: m.id,
        });
        continue;
      }
      const divida = CATEGORIAS_DE_DIVIDA.has(p.categoria);
      const pessoa = divida && p.pessoaId !== null ? p.pessoaId : pessoaPorNome(p.pessoa);
      inserir.run(m.tipo, m.data, pessoa, p.descricao.trim(), p.centavos,
        m.forma, p.categoria, m.id);
      if (divida) db().prepare('UPDATE pessoas SET eh_devedor = 1 WHERE id = ?').run(pessoa);
    }
    return { ok: 'Confirmado.' };
  })();
}

/** "Ja lancei": liga lancamentos existentes, sem criar dinheiro nenhum. */
export function ligarExistentes(id: string, escolhidos: number[]): { erro?: string; ok?: string } {
  return db().transaction(() => {
    const m = movimentoPorId(id);
    if (!m || !estaPendente(m)) return { erro: 'Esse movimento não está mais na fila. Recarregue a página.' };

    const validos = candidatos(m).filter((c) => escolhidos.includes(c.id));
    if (!validos.length || validos.length !== new Set(escolhidos).size) {
      return { erro: 'Marque os lançamentos que são este movimento.' };
    }
    const soma = validos.reduce((s, c) => s + c.centavos, 0);
    if (soma !== restante(m)) {
      return {
        erro: `Os marcados somam ${formatarDinheiro(Math.abs(soma))} e precisam somar `
          + `${formatarDinheiro(Math.abs(restante(m)))}.`,
      };
    }
    const ligar = db().prepare('UPDATE lancamentos SET banco_id = ? WHERE id = ?');
    const ligarQuitacao = db().prepare('UPDATE lancamentos SET banco_quita_id = ? WHERE id = ?');
    for (const c of validos) (c.quita ? ligarQuitacao : ligar).run(m.id, c.id);
    return { ok: 'Ligado.' };
  })();
}

/** Tira da fila sem lancar. So o que nao tem nada ligado. */
export function ignorar(id: string): void {
  db().prepare(`
    UPDATE banco_movimentos SET situacao = 'ignorado'
     WHERE id = ? AND situacao IS NULL
       AND NOT EXISTS (SELECT 1 FROM lancamentos WHERE banco_id = banco_movimentos.id
                                                    OR banco_quita_id = banco_movimentos.id)
  `).run(id);
}

export function restaurar(id: string): void {
  db().prepare(
    "UPDATE banco_movimentos SET situacao = NULL WHERE id = ? AND situacao = 'ignorado'",
  ).run(id);
}

/** O movimento volta para a fila. Os lancamentos continuam existindo, e a
 *  quitacao continua ligada ao movimento da conta. */
export function desligar(id: string): void {
  db().transaction(() => {
    db().prepare('UPDATE lancamentos SET banco_id = NULL WHERE banco_id = ?').run(id);
    db().prepare('UPDATE lancamentos SET banco_quita_id = NULL WHERE banco_quita_id = ?').run(id);
  })();
}

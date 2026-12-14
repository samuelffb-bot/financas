import catalogo from './catalogo.json';

/**
 * O vocabulario do app, lido do catalogo.json - o MESMO arquivo que o
 * importador (JS) le e que o db.ts semeia no banco. Uma lista so, um dono so.
 *
 * Os codigos sao os mesmos da planilha "Controle 2026" de proposito: e o que
 * permite conferir um numero do app contra um numero dela sem tabela de
 * traducao no meio.
 */

export type TipoLancamento = 'pagamento' | 'recebimento';
export type TipoForma = 'conta' | 'cartao' | 'virtual';

export interface Forma {
  codigo: string;
  nome: string;
  tipo: TipoForma;
  ordem: number;
  /** false: so existe para o historico (o Cartao conjunto, desde 18/09/2026).
   *  Nao aparece em formulario nenhum e nao tem fatura. */
  ativa?: boolean;
}

export interface Categoria {
  codigo: string;
  nome: string;
  ordem: number;
}

/**
 * `tipo` e o que decide se um lancamento mexe no saldo:
 *
 *   conta   - move saldo.
 *   cartao  - nao move saldo: acumula fatura, e so sai da conta quando um
 *             lancamento com `quita_cartao` aponta para ele.
 *   virtual - nunca move saldo. `Rac` e o gasto rachado (entra no orcamento
 *             e no que a pessoa te deve, mas o dinheiro saiu por outro
 *             lugar) e `Div` e quando alguem pagou por voce.
 */
export const TODAS_AS_FORMAS = catalogo.formas as Forma[];
/** As que se oferecem num formulario. Lancamento antigo com forma inativa
 *  continua valido e com nome; so nao nasce lancamento novo nela. */
export const FORMAS = TODAS_AS_FORMAS.filter((f) => f.ativa !== false);
export const CATEGORIAS = catalogo.categorias as Categoria[];

const POR_FORMA = new Map(TODAS_AS_FORMAS.map((f) => [f.codigo, f]));
const POR_CATEGORIA = new Map(CATEGORIAS.map((c) => [c.codigo, c]));

export function nomeDaForma(codigo: string): string {
  return POR_FORMA.get(codigo)?.nome ?? codigo;
}

export function nomeDaCategoria(codigo: string): string {
  return POR_CATEGORIA.get(codigo)?.nome ?? codigo;
}

export function tipoDaForma(codigo: string): TipoForma | null {
  return POR_FORMA.get(codigo)?.tipo ?? null;
}

export const CONTAS = FORMAS.filter((f) => f.tipo === 'conta');
export const CARTOES = FORMAS.filter((f) => f.tipo === 'cartao');

/**
 * Categorias que nascem de um fluxo proprio (transferencia, abertura,
 * pagamento de fatura) e que por isso o formulario comum nao oferece.
 *
 * Tambem ficam FORA do gasto do mes: sao o mesmo dinheiro mudando de lugar.
 * Na fatura, o gasto ja foi contado na compra; conta-lo de novo na quitacao
 * e a contagem dupla que a planilha fazia pondo a fatura em "Contas fixas".
 */
export const CATEGORIAS_INTERNAS = new Set(['Trans', 'Inicio', 'Fat']);

/** Toda quitacao de cartao e desta categoria, e so ela quita cartao. */
export const CATEGORIA_FATURA = 'Fat';

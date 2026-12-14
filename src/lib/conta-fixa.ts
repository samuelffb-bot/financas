import { db } from '@/lib/db';

/**
 * A UNICA gravacao de pagamento de conta fixa: o painel, a aba Pagamento e a
 * fila "A confirmar" passam por aqui. Pessoa e categoria vem do cadastro, pelo
 * ID. Quem chama ja validou data, valor, forma e competencia.
 *
 * Devolve o nome da conta, ou null se ela nao existe.
 */
export function inserirPagamentoContaFixa(p: {
  contaFixaId: number;
  competencia: string;
  data: string;
  centavos: number;
  forma: string;
  parcial: boolean;
  /** Vazia: usa o nome da conta. */
  descricao: string;
  bancoId?: string;
}): string | null {
  const conta = db().prepare(
    'SELECT nome, pessoa_id AS pessoa, categoria FROM contas_fixas WHERE id = ?',
  ).get(p.contaFixaId) as { nome: string; pessoa: number; categoria: string } | undefined;
  if (!conta) return null;

  db().prepare(`
    INSERT INTO lancamentos (tipo, data, pessoa_id, descricao, valor_centavos, forma,
                             categoria, conta_fixa_id, competencia, parcial, banco_id)
    VALUES ('pagamento', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(p.data, conta.pessoa, p.descricao || conta.nome, p.centavos, p.forma,
    conta.categoria, p.contaFixaId, p.competencia, p.parcial ? 1 : 0, p.bancoId ?? null);
  return conta.nome;
}

/**
 * Regras da fila que a tela e o servidor precisam concordar. Sem banco aqui:
 * o componente do navegador importa este arquivo.
 */

/** O lado da divida vem da categoria, e a pessoa vai pelo ID. */
export const CATEGORIAS_DE_DIVIDA = new Set(['Dev', 'PagDev', 'Div']);

/**
 * Categoria de divida so vale no sentido certo: um recebimento em "Credito a
 * alguem" AUMENTARIA o que a pessoa deve. Recebimento de aula fica para a etapa
 * 2, que casa o aluno pelo ID: por nome digitado nasceria um homonimo.
 */
export function categoriaValeNaFila(categoria: string, tipo: 'pagamento' | 'recebimento'): boolean {
  if (categoria === 'PagDev') return tipo === 'recebimento';
  if (categoria === 'Dev' || categoria === 'Div') return tipo === 'pagamento';
  if (categoria === 'Aulas') return tipo === 'pagamento';
  return true;
}

export function deslocarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

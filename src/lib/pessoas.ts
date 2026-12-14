import { db } from '@/lib/db';

/**
 * Acha a pessoa pelo nome, ou cria.
 *
 * O casamento e por nome NORMALIZADO so para nao criar "Fulana" e "fulana"
 * como duas pessoas. O que vincula lancamento e aula continua sendo o id.
 */
export function pessoaPorNome(nome: string): number | null {
  const limpo = nome.trim();
  if (!limpo) return null;
  const achada = db().prepare(
    'SELECT id FROM pessoas WHERE lower(nome) = lower(?)',
  ).get(limpo) as { id: number } | undefined;
  if (achada) return achada.id;
  const r = db().prepare('INSERT INTO pessoas (nome) VALUES (?)').run(limpo);
  return Number(r.lastInsertRowid);
}

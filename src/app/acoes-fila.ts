'use server';

import { revalidatePath } from 'next/cache';
import {
  confirmarPartes, ligarExistentes, ignorar, restaurar, desligar, inicioDaBusca,
  registrarBusca, FORMAS_DA_FILA, type Parte,
} from '@/lib/fila';
import { lerDoBanco, type LeituraDoBanco } from '@/lib/pluggy';
import { hoje } from '@/lib/datas';
import { plural } from '@/lib/dinheiro';
import { nomeDaForma } from '@/lib/dominio';
import type { Resultado } from '@/app/acoes';

// Um lancamento confirmado mexe em quase toda tela.
const atualizar = () => revalidatePath('/', 'layout');

/** Busca a conta e o cartao. Um lado que falha nao impede o outro. */
export async function buscarNoBanco(): Promise<Resultado> {
  const desde = {
    conta: inicioDaBusca(FORMAS_DA_FILA.conta, hoje()),
    cartao: inicioDaBusca(FORMAS_DA_FILA.cartao, hoje()),
  };
  let lido: LeituraDoBanco;
  try {
    lido = await lerDoBanco(desde);
  } catch (e) {
    return { erro: e instanceof Error ? e.message : 'Não consegui falar com a Pluggy.' };
  }

  const agora = new Date().toISOString();
  const oks: string[] = [];
  const erros: string[] = [];
  for (const lado of ['conta', 'cartao'] as const) {
    const forma = FORMAS_DA_FILA[lado];
    const nome = nomeDaForma(forma);
    const conta = lido[lado];
    if ('erro' in conta) {
      erros.push(`${nome}: ${conta.erro}`);
      continue;
    }
    const r = registrarBusca(forma, conta, desde[lado], agora);
    if ('erro' in r) erros.push(`${nome}: ${r.erro}`);
    else if (r.inicio) oks.push(`${nome}: fila iniciada, o que o banco já mostrava ficou como lançado.`);
    else oks.push(`${nome}: ${r.novos === 0
      ? 'nenhum movimento novo.'
      : `${r.novos} ${plural(r.novos, 'movimento novo', 'movimentos novos')}.`}`);
  }
  atualizar();
  // O que deu certo vai junto do erro, senao parece que nada foi buscado.
  if (erros.length) return { erro: [...erros, ...oks].join(' ') };
  return { ok: oks.join(' ') };
}

export async function confirmarMovimento(_anterior: Resultado, fd: FormData): Promise<Resultado> {
  let partes: Parte[];
  try {
    const cru: unknown = JSON.parse(String(fd.get('partes') ?? ''));
    if (!Array.isArray(cru)) throw new Error('partes');
    partes = cru.map((p) => ({
      valor: String(p?.valor ?? ''),
      categoria: String(p?.categoria ?? ''),
      pessoa: String(p?.pessoa ?? ''),
      pessoaId: Number.isInteger(p?.pessoaId) && p.pessoaId > 0 ? p.pessoaId : null,
      descricao: String(p?.descricao ?? ''),
      contaFixa: p?.contaFixa ? {
        id: Number(p.contaFixa.id),
        competencia: String(p.contaFixa.competencia),
        parcial: p.contaFixa.parcial === true,
      } : null,
    }));
  } catch {
    return { erro: 'Não entendi as partes. Recarregue a página.' };
  }
  const r = confirmarPartes(String(fd.get('movimento') ?? ''), partes);
  if (r.ok) atualizar();
  return r;
}

export async function ligarMovimento(_anterior: Resultado, fd: FormData): Promise<Resultado> {
  const r = ligarExistentes(
    String(fd.get('movimento') ?? ''), fd.getAll('lancamento').map(Number),
  );
  if (r.ok) atualizar();
  return r;
}

export async function ignorarMovimento(id: string): Promise<void> {
  ignorar(id);
  atualizar();
}

export async function restaurarMovimento(id: string): Promise<void> {
  restaurar(id);
  atualizar();
}

export async function desligarMovimento(id: string): Promise<void> {
  desligar(id);
  atualizar();
}

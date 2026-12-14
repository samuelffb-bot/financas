'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Dinheiro } from '@/components/ui';
import { formatarDinheiro, formatarTempo } from '@/lib/dinheiro';

export interface LinhaAluno {
  id: number;
  nome: string;
  anoEscolar: number | null;
  escola: string | null;
  minutosDoMes: number;
  dadoDoMesCentavos: number;
  aReceberDoMesCentavos: number;
  minutosTotais: number;
  dadoCentavos: number;
  pagoCentavos: number;
  aReceberCentavos: number;
}

type Coluna = Exclude<keyof LinhaAluno, 'id' | 'anoEscolar' | 'escola'>;
type Ordem = { coluna: Coluna; desc: boolean };

/** A ordem de sempre: quem deve mais primeiro. */
const PADRAO: Ordem = { coluna: 'aReceberCentavos', desc: true };
const CHAVE = 'aulas.ordemPorAluno';
const COLUNAS = new Set<string>([
  'nome', 'minutosDoMes', 'dadoDoMesCentavos', 'aReceberDoMesCentavos',
  'minutosTotais', 'dadoCentavos', 'pagoCentavos', 'aReceberCentavos',
]);

/**
 * Tabela "Por aluno", ordenavel clicando no titulo da coluna. Um clique ordena,
 * outro inverte. A escolha fica no navegador (localStorage): e preferencia de
 * tela, nao dado, e nao tem por que ir para o banco.
 */
export function TabelaAlunos({
  linhas,
  mes,
  nomeMes,
}: {
  linhas: LinhaAluno[];
  mes: string;
  nomeMes: string;
}) {
  const [ordem, setOrdem] = useState<Ordem>(PADRAO);

  // Le a ordem guardada so depois de montar: no servidor nao existe
  // localStorage, e ler durante o render faria o HTML do servidor e o do
  // navegador discordarem.
  useEffect(() => {
    try {
      const salva = JSON.parse(localStorage.getItem(CHAVE) ?? 'null');
      if (salva && COLUNAS.has(salva.coluna)) setOrdem({ coluna: salva.coluna, desc: !!salva.desc });
    } catch { /* sem localStorage, fica a ordem padrao */ }
  }, []);

  function ordenar(coluna: Coluna) {
    // Mesma coluna inverte. Coluna nova: nome de A a Z, numero do maior pro menor.
    const nova = ordem.coluna === coluna
      ? { coluna, desc: !ordem.desc }
      : { coluna, desc: coluna !== 'nome' };
    setOrdem(nova);
    try { localStorage.setItem(CHAVE, JSON.stringify(nova)); } catch { /* idem */ }
  }

  const ordenadas = [...linhas].sort((a, b) => {
    const va = a[ordem.coluna];
    const vb = b[ordem.coluna];
    const r = typeof va === 'string'
      ? va.localeCompare(vb as string, 'pt-BR')
      : (va as number) - (vb as number);
    // Empate (muito zero nas colunas do mes): desempata pelo nome, sempre A a Z.
    return (ordem.desc ? -r : r) || a.nome.localeCompare(b.nome, 'pt-BR');
  });

  const soma = (c: Coluna) => linhas.reduce((s, l) => s + (l[c] as number), 0);

  const titulo = (coluna: Coluna, rotulo: string, dica?: string) => {
    const ativa = ordem.coluna === coluna;
    return (
      <th
        className={`pb-2 pt-1 font-medium ${coluna === 'nome' ? 'text-left' : 'text-right'}`}
        aria-sort={ativa ? (ordem.desc ? 'descending' : 'ascending') : 'none'}
        title={dica}
      >
        <button
          type="button" onClick={() => ordenar(coluna)}
          className={`inline-flex items-center gap-1 hover:text-texto ${ativa ? 'text-texto' : ''}`}
        >
          {rotulo}
          <span className={`text-[10px] ${ativa ? '' : 'invisible'}`}>{ordem.desc ? '▼' : '▲'}</span>
        </button>
      </th>
    );
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] text-sm">
        <thead>
          <tr className="text-xs text-suave">
            <th />
            <th colSpan={3} className="border-b border-borda pb-1 text-center font-medium">
              Em {nomeMes}
            </th>
            <th className="w-4" />
            <th colSpan={4} className="border-b border-borda pb-1 text-center font-medium">
              Desde o início
            </th>
          </tr>
          <tr className="border-b border-borda text-xs text-suave">
            {titulo('nome', 'Aluno')}
            {titulo('minutosDoMes', 'Horas')}
            {titulo('dadoDoMesCentavos', 'Dado')}
            {titulo(
              'aReceberDoMesCentavos', 'A receber',
              'Quanto das aulas deste mês ainda não foi pago. O pagamento quita primeiro as aulas mais antigas.',
            )}
            <th />
            {titulo('minutosTotais', 'Horas')}
            {titulo('dadoCentavos', 'Dado')}
            {titulo('pagoCentavos', 'Pago')}
            {titulo('aReceberCentavos', 'A receber')}
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {ordenadas.map((a) => (
            <tr key={a.id} className={a.minutosDoMes === 0 ? 'text-suave' : ''}>
              <td className="py-1.5">
                <Link
                  href={`/aulas/extrato?aluno=${a.id}&mes=${mes}`}
                  className="text-texto hover:text-azul hover:underline"
                >
                  {a.nome}
                </Link>
                {(a.anoEscolar || a.escola) && (
                  <span className="ml-2 text-xs text-suave">
                    {[a.anoEscolar ? `${a.anoEscolar}º` : null, a.escola]
                      .filter(Boolean).join(' · ')}
                  </span>
                )}
              </td>
              <td className="py-1.5 text-right tabular">
                {a.minutosDoMes > 0 ? formatarTempo(a.minutosDoMes) : '.'}
              </td>
              <td className="py-1.5 text-right tabular">
                {a.dadoDoMesCentavos > 0 ? formatarDinheiro(a.dadoDoMesCentavos, false) : '.'}
              </td>
              <td className="py-1.5 text-right">
                {a.aReceberDoMesCentavos === 0 ? (
                  <span className="text-suave">.</span>
                ) : (
                  <Dinheiro centavos={a.aReceberDoMesCentavos} sinal />
                )}
              </td>
              <td />
              <td className="py-1.5 text-right tabular">{formatarTempo(a.minutosTotais)}</td>
              <td className="py-1.5 text-right tabular">{formatarDinheiro(a.dadoCentavos, false)}</td>
              <td className="py-1.5 text-right tabular">{formatarDinheiro(a.pagoCentavos, false)}</td>
              <td className="py-1.5 text-right">
                {a.aReceberCentavos === 0 ? (
                  <span className="text-suave">.</span>
                ) : (
                  <Dinheiro centavos={a.aReceberCentavos} sinal />
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-borda font-medium">
            <td className="py-2">Total</td>
            <td className="py-2 text-right tabular">{formatarTempo(soma('minutosDoMes'))}</td>
            <td className="py-2 text-right tabular">{formatarDinheiro(soma('dadoDoMesCentavos'), false)}</td>
            <td className="py-2 text-right tabular">{formatarDinheiro(soma('aReceberDoMesCentavos'), false)}</td>
            <td />
            <td className="py-2 text-right tabular">{formatarTempo(soma('minutosTotais'))}</td>
            <td className="py-2 text-right tabular">{formatarDinheiro(soma('dadoCentavos'), false)}</td>
            <td className="py-2 text-right tabular">{formatarDinheiro(soma('pagoCentavos'), false)}</td>
            <td className="py-2 text-right tabular">{formatarDinheiro(soma('aReceberCentavos'), false)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

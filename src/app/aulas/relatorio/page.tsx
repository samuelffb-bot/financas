import Link from 'next/link';
import { relatorioDoAno, type LinhaRelatorio } from '@/lib/consultas';
import { mesDeHoje } from '@/lib/datas';
import { formatarTempo, formatarDinheiro, plural } from '@/lib/dinheiro';
import { Cartao, Vazio } from '@/components/ui';

export const dynamic = 'force-dynamic';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

type Ver = 'horas' | 'valor' | 'aulas';
type Celula = LinhaRelatorio['meses'][number];

const VISOES: [Ver, string][] = [['horas', 'Horas'], ['valor', 'Valor'], ['aulas', 'Aulas']];

function mostrar(c: Celula, ver: Ver): string {
  if (c.aulas === 0) return '.';
  if (ver === 'valor') return formatarDinheiro(c.centavos, false);
  if (ver === 'aulas') return String(c.aulas);
  return formatarTempo(c.minutos);
}

const somar = (cs: Celula[]): Celula => cs.reduce(
  (t, c) => ({ minutos: t.minutos + c.minutos, centavos: t.centavos + c.centavos, aulas: t.aulas + c.aulas }),
  { minutos: 0, centavos: 0, aulas: 0 },
);

export default function Relatorio({
  searchParams,
}: {
  searchParams: { ano?: string; ver?: string };
}) {
  const ano = /^\d{4}$/.test(searchParams.ano ?? '') ? searchParams.ano! : mesDeHoje().slice(0, 4);
  const ver: Ver = VISOES.some(([v]) => v === searchParams.ver) ? searchParams.ver as Ver : 'horas';
  const linhas = relatorioDoAno(ano);
  const totalMes = MESES.map((_, i) => somar(linhas.map((l) => l.meses[i])));
  const totalAno = somar(totalMes);

  const url = (a: string, v: Ver) => `/aulas/relatorio?ano=${a}&ver=${v}`;
  const pilula = (ativo: boolean) =>
    `rounded px-2.5 py-1 text-sm ${ativo ? 'bg-azul font-medium text-fundo' : 'text-suave hover:bg-borda hover:text-texto'}`;

  return (
    <div className="space-y-4">
      <Link href="/aulas" className="text-sm text-suave hover:text-texto">‹ Aulas</Link>

      <Cartao
        titulo={`Aulas dadas em ${ano}`}
        acao={
          <div className="flex items-center gap-1">
            <Link href={url(String(Number(ano) - 1), ver)} className={pilula(false)} aria-label="Ano anterior">‹</Link>
            <span className="text-sm font-medium">{ano}</span>
            <Link href={url(String(Number(ano) + 1), ver)} className={pilula(false)} aria-label="Próximo ano">›</Link>
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-1">
          {VISOES.map(([v, rotulo]) => (
            <Link key={v} href={url(ano, v)} className={pilula(v === ver)}>{rotulo}</Link>
          ))}
          <span className="ml-auto text-xs text-suave">
            {totalAno.aulas} {plural(totalAno.aulas, 'aula', 'aulas')} · {formatarTempo(totalAno.minutos)} · {formatarDinheiro(totalAno.centavos)}
          </span>
        </div>

        {linhas.length === 0 ? (
          <Vazio>Nenhuma aula em {ano}.</Vazio>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-sm">
              <thead>
                <tr className="border-b border-borda text-xs text-suave">
                  <th className="sticky left-0 bg-painel pb-2 pr-2 text-left font-medium">Aluno</th>
                  {MESES.map((m) => <th key={m} className="pb-2 text-right font-medium">{m}</th>)}
                  <th className="pb-2 pl-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {linhas.map((l) => (
                  <tr key={l.id}>
                    <td className="sticky left-0 max-w-[10rem] truncate bg-painel py-1.5 pr-2">{l.nome}</td>
                    {l.meses.map((c, i) => {
                      const mes = `${ano}-${String(i + 1).padStart(2, '0')}`;
                      return (
                        <td key={i} className="py-1.5 text-right tabular">
                          {c.aulas === 0 ? (
                            <span className="text-suave">.</span>
                          ) : (
                            <Link
                              href={`/aulas/extrato?aluno=${l.id}&mes=${mes}`}
                              className="hover:text-azul hover:underline"
                              title={`Extrato de ${l.nome}`}
                            >
                              {mostrar(c, ver)}
                            </Link>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-1.5 pl-2 text-right font-medium tabular">{mostrar(somar(l.meses), ver)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-borda font-medium">
                  <td className="sticky left-0 bg-painel py-2 pr-2">Total</td>
                  {totalMes.map((c, i) => <td key={i} className="py-2 text-right tabular">{mostrar(c, ver)}</td>)}
                  <td className="py-2 pl-2 text-right tabular">{mostrar(totalAno, ver)}</td>
                </tr>
                <tr className="text-xs text-suave">
                  <td className="sticky left-0 bg-painel pr-2">Alunos</td>
                  {MESES.map((_, i) => (
                    <td key={i} className="text-right tabular">
                      {linhas.filter((l) => l.meses[i].aulas > 0).length || '.'}
                    </td>
                  ))}
                  <td className="pl-2 text-right tabular">{linhas.length}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-suave">Clique num número para abrir o extrato daquele aluno no mês.</p>
      </Cartao>
    </div>
  );
}

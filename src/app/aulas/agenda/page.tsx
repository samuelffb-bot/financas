import Link from 'next/link';
import { revisaoDoMes, ErroAgenda, type Revisao } from '@/lib/agenda';
import { alunos, valorHoraPorAluno } from '@/lib/consultas';
import { hoje, mesDeHoje } from '@/lib/datas';
import { plural } from '@/lib/dinheiro';
import { Cartao } from '@/components/ui';
import { SeletorMes } from '@/components/SeletorMes';
import { RevisaoAgenda } from '@/components/RevisaoAgenda';

export const dynamic = 'force-dynamic';

export default async function ImportarDaAgenda({
  searchParams,
}: {
  searchParams: { mes?: string };
}) {
  const mes = searchParams.mes ?? mesDeHoje();

  let revisao: Revisao | null = null;
  let erro: string | null = null;
  try {
    revisao = await revisaoDoMes(mes, hoje());
  } catch (e) {
    // So o erro esperado (sem endereco, sem internet, endereco redefinido)
    // vira recado. Qualquer outro e bug, e tem que aparecer como bug.
    if (!(e instanceof ErroAgenda)) throw e;
    erro = e.message;
  }

  const lista = alunos(mes).map((a) => ({ id: a.id, nome: a.nome }));

  return (
    <div className="space-y-4">
      <Link href={`/aulas?mes=${mes}`} className="text-sm text-suave hover:text-texto">
        ‹ Aulas
      </Link>

      <Cartao titulo="Importar da agenda" acao={<SeletorMes mes={mes} />}>
        {erro ? (
          <p className="py-4 text-sm text-vermelho">{erro}</p>
        ) : (
          <>
            <RevisaoAgenda linhas={revisao!.linhas} alunos={lista} valorHora={valorHoraPorAluno()} />
            {revisao!.futuras > 0 && (
              <p className="mt-3 text-xs text-suave">
                {revisao!.futuras} {plural(revisao!.futuras, 'aula marcada', 'aulas marcadas')} para
                depois de hoje. Elas aparecem aqui quando o dia passar.
              </p>
            )}
          </>
        )}
      </Cartao>
    </div>
  );
}

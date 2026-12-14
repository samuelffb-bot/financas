import Link from 'next/link';
import { alunos, extratoDoAluno } from '@/lib/consultas';
import { mesDeHoje, formatarDataCurta, diaDaSemana, formatarMes } from '@/lib/datas';
import { formatarTempo, formatarDinheiro, plural } from '@/lib/dinheiro';
import { mensagemExtrato } from '@/lib/extrato';
import { Cartao, Dinheiro, Vazio } from '@/components/ui';
import { SeletorMes } from '@/components/SeletorMes';
import { SeletorAluno, MensagemWhatsApp, FormularioContato } from '@/components/ExtratoAluno';

export const dynamic = 'force-dynamic';

export default function Extrato({
  searchParams,
}: {
  searchParams: { mes?: string; aluno?: string };
}) {
  const mes = searchParams.mes ?? mesDeHoje();
  const alunoId = Number(searchParams.aluno) || null;
  const lista = alunos(mes).map((a) => ({ id: a.id, nome: a.nome }));
  const ex = alunoId ? extratoDoAluno(alunoId, mes) : null;

  const texto = ex && mensagemExtrato({
    aluno: ex.aluno.nome,
    responsavel: ex.aluno.responsavel,
    mes,
    aulas: ex.aulas,
    dadoCentavos: ex.dadoCentavos,
    minutos: ex.minutos,
    anteriorCentavos: ex.anteriorCentavos,
    pagoNoMesCentavos: ex.pagoNoMesCentavos,
    saldoCentavos: ex.saldoCentavos,
    chavePix: process.env.CHAVE_PIX?.trim() || null,
  });

  return (
    <div className="space-y-4">
      <Link href={`/aulas?mes=${mes}`} className="text-sm text-suave hover:text-texto">
        ‹ Aulas
      </Link>

      <Cartao titulo="Extrato do aluno" acao={<SeletorMes mes={mes} />}>
        <SeletorAluno alunos={lista} alunoId={ex ? ex.aluno.id : null} />

        {!ex ? (
          <Vazio>Escolha o aluno para ver o extrato de {formatarMes(mes).toLowerCase()}.</Vazio>
        ) : (
          <div className="mt-4 space-y-3">
            {ex.aulas.length === 0 ? (
              <p className="text-sm text-suave">Nenhuma aula neste mês.</p>
            ) : (
              <ul className="divide-y divide-borda">
                {ex.aulas.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 py-1.5 text-sm sm:gap-3">
                    <span className="w-20 shrink-0 tabular text-xs text-suave">
                      {formatarDataCurta(a.data)} {diaDaSemana(a.data)}
                    </span>
                    <span className="w-12 shrink-0 tabular text-xs text-suave">{a.hora ?? ''}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {formatarTempo(a.tempoMin)}
                      {a.observacao && <span className="text-suave"> · {a.observacao}</span>}
                    </span>
                    <Dinheiro centavos={a.centavos} className="shrink-0" />
                  </li>
                ))}
              </ul>
            )}

            <dl className="grid gap-x-6 gap-y-1 border-t border-borda pt-3 text-sm sm:grid-cols-2 [&>*]:min-w-0">
              <div className="flex justify-between gap-3">
                <dt className="text-suave">
                  {ex.aulas.length} {plural(ex.aulas.length, 'aula', 'aulas')}, {formatarTempo(ex.minutos)}
                </dt>
                <dd className="tabular">{formatarDinheiro(ex.dadoCentavos)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-suave">
                  {ex.anteriorCentavos < 0 ? 'Crédito anterior' : 'Saldo anterior'}
                </dt>
                <dd className="tabular">{formatarDinheiro(Math.abs(ex.anteriorCentavos))}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-suave">Pago no mês</dt>
                <dd className="tabular">{formatarDinheiro(ex.pagoNoMesCentavos)}</dd>
              </div>
              <div className="flex justify-between gap-3 font-medium">
                <dt>{ex.saldoCentavos < 0 ? 'Crédito no fim do mês' : 'A receber no fim do mês'}</dt>
                <dd>
                  <Dinheiro centavos={Math.abs(ex.saldoCentavos)} className={ex.saldoCentavos > 0 ? 'text-amarelo' : 'text-verde'} />
                </dd>
              </div>
            </dl>
          </div>
        )}
      </Cartao>

      {ex && texto && (
        <>
          <Cartao titulo="Mensagem para o WhatsApp">
            {/* key: trocar de mes ou de aluno recomeca a mensagem do zero. */}
            <MensagemWhatsApp key={texto} texto={texto} telefone={ex.aluno.telefone} />
          </Cartao>
          <Cartao titulo={`Contato de ${ex.aluno.nome}`}>
            <FormularioContato
              key={ex.aluno.id}
              alunoId={ex.aluno.id}
              telefone={ex.aluno.telefone}
              responsavel={ex.aluno.responsavel}
            />
          </Cartao>
        </>
      )}
    </div>
  );
}

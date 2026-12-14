import Link from 'next/link';
import { contasFixasDoMes } from '@/lib/consultas';
import { FORMAS } from '@/lib/dominio';
import { hoje, mesDeHoje } from '@/lib/datas';
import { plural } from '@/lib/dinheiro';
import { Cartao, Dinheiro, Vazio } from '@/components/ui';
import { SeletorMes } from '@/components/SeletorMes';
import { LinhaContaFixa } from '@/components/LinhaContaFixa';

export const dynamic = 'force-dynamic';

/**
 * Painel de pagamento: as contas fixas do mes, o que ja saiu e o que falta.
 * O cadastro mora em /contas-fixas/cadastro, separado de proposito: aqui e a
 * tela do dia a dia, e ela nao precisa de formulario de cadastro no meio.
 */
export default function ContasFixas({
  searchParams,
}: {
  searchParams: { mes?: string };
}) {
  const mes = searchParams.mes ?? mesDeHoje();
  const dia = hoje();
  const lista = contasFixasDoMes(mes);

  const abertas = lista
    .filter((c) => !c.quitada)
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const pagas = lista.filter((c) => c.quitada);
  const atrasadas = abertas.filter((c) => c.vencimento < dia);

  // Pago conta os parciais tambem: e dinheiro que ja saiu.
  const pagoCentavos = lista.reduce((s, c) => s + c.pagoCentavos, 0);
  const faltaCentavos = abertas.reduce((s, c) => s + c.restanteCentavos, 0);
  const formasDePagar = FORMAS.filter((f) => f.tipo === 'conta' || f.tipo === 'cartao');

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
        <Cartao titulo="Pago no mês">
          <Dinheiro centavos={pagoCentavos} grande />
          <p className="mt-1 text-xs text-suave">
            {pagas.length} de {lista.length} {plural(lista.length, 'conta quitada', 'contas quitadas')}
          </p>
        </Cartao>
        <Cartao titulo="Falta pagar">
          <Dinheiro centavos={faltaCentavos} grande />
          <p className="mt-1 text-xs text-suave">
            {abertas.length} {plural(abertas.length, 'conta em aberto', 'contas em aberto')}, pelo que falta do previsto
          </p>
        </Cartao>
        <Cartao titulo="Atrasadas">
          <p className={`tabular text-2xl font-semibold ${atrasadas.length > 0 ? 'text-vermelho' : ''}`}>
            {atrasadas.length}
          </p>
          <p className="mt-1 text-xs text-suave">
            {atrasadas.length === 0
              ? 'Nada vencido sem pagar'
              : `${plural(atrasadas.length, 'Venceu', 'Venceram')} e ainda não ${plural(atrasadas.length, 'foi paga', 'foram pagas')}`}
          </p>
        </Cartao>
      </div>

      <Cartao
        titulo="Contas do mês"
        acao={
          <div className="flex flex-wrap items-center justify-end gap-3">
            <SeletorMes mes={mes} />
            <Link href="/contas-fixas/cadastro" className="text-xs text-azul hover:underline">
              Cadastro
            </Link>
          </div>
        }
      >
        {lista.length === 0 ? (
          <Vazio>
            Nenhuma conta fixa neste mês.{' '}
            <Link href="/contas-fixas/cadastro" className="text-azul hover:underline">
              Cadastrar contas
            </Link>
          </Vazio>
        ) : (
          <ul className="divide-y divide-borda">
            {[...abertas, ...pagas].map((c) => (
              // Cadastro e restante entram na chave: mudar o previsto, a forma
              // ou pagar uma parte tem que chegar aos campos do "Ajustar", que
              // guardam estado.
              <LinhaContaFixa
                key={`${c.id}-${c.valorCentavos}-${c.forma}-${c.restanteCentavos}`}
                conta={c}
                mes={mes}
                hoje={dia}
                formas={formasDePagar}
              />
            ))}
          </ul>
        )}
        {lista.length > 0 && (
          <p className="mt-3 border-t border-borda pt-2 text-xs text-suave">
            Pagar grava na hora, com o valor previsto, a data de hoje e a forma do cadastro.
            Se a conta veio diferente, ou se vai pagar só uma parte, use Ajustar.
            Pago no cartão, o valor entra na fatura.
          </p>
        )}
      </Cartao>
    </div>
  );
}

'use client';

import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { formatarMes, deslocarMes } from '@/lib/datas';

/**
 * Navega por mes pela URL (`?mes=2026-08`), e nao por estado: o link do mes
 * continua valendo se for recarregado ou guardado.
 *
 * As setas nao param na lista de meses COM registro. Um mes vazio e uma
 * resposta legitima, e travar a navegacao nele esconderia justamente o mes em
 * que nada foi lancado.
 */
export function SeletorMes({ mes }: { mes: string }) {
  const router = useRouter();
  const caminho = usePathname();
  const busca = useSearchParams();

  function ir(novo: string) {
    const params = new URLSearchParams(busca.toString());
    params.set('mes', novo);
    router.push(`${caminho}?${params.toString()}`);
  }

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => ir(deslocarMes(mes, -1))}
        className="rounded border border-borda px-2 py-1 text-sm text-suave hover:bg-borda hover:text-texto"
        aria-label="Mês anterior"
      >
        ‹
      </button>
      <span className="min-w-[9.5rem] text-center text-sm font-medium">
        {formatarMes(mes)}
      </span>
      <button
        type="button"
        onClick={() => ir(deslocarMes(mes, 1))}
        className="rounded border border-borda px-2 py-1 text-sm text-suave hover:bg-borda hover:text-texto"
        aria-label="Próximo mês"
      >
        ›
      </button>
    </div>
  );
}

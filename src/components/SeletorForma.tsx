'use client';

import { useRouter, usePathname, useSearchParams } from 'next/navigation';

/** Filtra pela forma na URL (`?forma=Int`), como o SeletorMes troca o mes. */
export function SeletorForma({
  formas,
  forma,
}: {
  formas: { codigo: string; nome: string }[];
  forma: string | null;
}) {
  const router = useRouter();
  const caminho = usePathname();
  const busca = useSearchParams();

  return (
    <select
      aria-label="Forma"
      className="max-w-[11rem] rounded border border-borda bg-fundo px-2 py-1 text-sm text-texto outline-none focus:border-azul"
      value={forma ?? ''}
      onChange={(e) => {
        const params = new URLSearchParams(busca.toString());
        if (e.target.value) params.set('forma', e.target.value);
        else params.delete('forma');
        router.push(`${caminho}?${params.toString()}`);
      }}
    >
      <option value="">Todas as formas</option>
      {formas.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
    </select>
  );
}

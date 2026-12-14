import { formatarDinheiro } from '@/lib/dinheiro';

export function Cartao({
  titulo,
  children,
  acao,
}: {
  titulo?: string;
  children: React.ReactNode;
  acao?: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-borda bg-painel p-4">
      {(titulo || acao) && (
        <header className="mb-3 flex items-center justify-between gap-3">
          {titulo && (
            <h2 className="text-xs font-semibold uppercase tracking-wider text-suave">
              {titulo}
            </h2>
          )}
          {acao}
        </header>
      )}
      {children}
    </section>
  );
}

/**
 * Dinheiro na tela. `sinal` colore positivo e negativo; sem ele o valor sai
 * neutro, que e o certo para um total que nao tem lado bom.
 */
export function Dinheiro({
  centavos,
  sinal = false,
  grande = false,
  className = '',
}: {
  centavos: number;
  sinal?: boolean;
  grande?: boolean;
  className?: string;
}) {
  const cor = !sinal ? '' : centavos > 0 ? 'text-verde' : centavos < 0 ? 'text-vermelho' : 'text-suave';
  return (
    <span className={`tabular ${grande ? 'text-2xl font-semibold' : ''} ${cor} ${className}`}>
      {formatarDinheiro(centavos)}
    </span>
  );
}

export function Vazio({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-center text-sm text-suave">{children}</p>;
}

export function Etiqueta({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded bg-borda px-1.5 py-0.5 text-[11px] text-suave">
      {children}
    </span>
  );
}

export const campo =
  'w-full rounded border border-borda bg-fundo px-2.5 py-1.5 text-sm text-texto '
  + 'outline-none focus:border-azul';

export const rotulo = 'mb-1 block text-xs text-suave';

export const botao =
  'rounded bg-azul px-3 py-1.5 text-sm font-medium text-fundo '
  + 'transition-opacity hover:opacity-90 disabled:opacity-50';

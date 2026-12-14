import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import { resumoDoPeriodo, tetoDaSemana } from '@/lib/consultas';
import { hoje, semanaDe } from '@/lib/datas';
import { AvisoDoTeto } from '@/components/AvisoDoTeto';

// O layout le o banco para o aviso do teto: sem isto o build congelaria o
// gasto do dia da compilacao nas paginas estaticas.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Finanças',
  description: 'Controle financeiro pessoal',
};

const ABAS = [
  { href: '/', rotulo: 'Resumo' },
  { href: '/semana', rotulo: 'Semana' },
  { href: '/lancamentos', rotulo: 'Lançamentos' },
  { href: '/confirmar', rotulo: 'A confirmar' },
  { href: '/contas-fixas', rotulo: 'Contas fixas' },
  { href: '/aulas', rotulo: 'Aulas' },
  { href: '/dividas', rotulo: 'Dívidas' },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const { inicio, fim } = semanaDe(hoje());

  return (
    <html lang="pt-BR">
      <body className="min-h-screen">
        <header className="border-b border-borda bg-painel">
          <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-4 py-3">
            <span className="mr-4 text-sm font-semibold tracking-wide text-suave">
              FINANÇAS
            </span>
            {ABAS.map((aba) => (
              <Link
                key={aba.href}
                href={aba.href}
                className="rounded px-3 py-1.5 text-sm text-suave transition-colors hover:bg-borda hover:text-texto"
              >
                {aba.rotulo}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
        <AvisoDoTeto teto={tetoDaSemana(inicio)?.centavos ?? null} gasto={resumoDoPeriodo(inicio, fim).supermercadoCentavos} />
      </body>
    </html>
  );
}

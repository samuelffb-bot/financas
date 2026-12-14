import { contasFixas, sugestoesDeContaFixa, pessoas } from '@/lib/consultas';
import { FORMAS, CATEGORIAS, CATEGORIAS_INTERNAS } from '@/lib/dominio';
import { mesDeHoje } from '@/lib/datas';
import { CadastroContasFixas } from '@/components/CadastroContasFixas';

export const dynamic = 'force-dynamic';

export default function CadastroDeContasFixas() {
  return (
    <CadastroContasFixas
      contas={contasFixas()}
      sugestoes={sugestoesDeContaFixa()}
      formas={FORMAS.filter((f) => f.tipo === 'conta' || f.tipo === 'cartao')}
      categorias={CATEGORIAS.filter((c) => !CATEGORIAS_INTERNAS.has(c.codigo))}
      pessoas={pessoas().map((p) => p.nome)}
      mes={mesDeHoje()}
    />
  );
}

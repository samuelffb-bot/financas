'use client';

import { useState, useEffect } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { receberAula, type Resultado } from '@/app/acoes';
import { campo, rotulo, botao } from '@/components/ui';
import { CampoAluno, type OpcaoAluno } from '@/components/CampoAluno';
import { formatarDinheiro, lerDinheiro } from '@/lib/dinheiro';
import type { Forma } from '@/lib/dominio';

const INICIAL: Resultado = {};

export interface AlunoParaPagar {
  id: number;
  nome: string;
  aReceberCentavos: number;
}

function Enviar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={botao}>
      {pending ? 'Salvando' : 'Registrar pagamento'}
    </button>
  );
}

const porNome = (a: AlunoParaPagar, b: AlunoParaPagar) => a.nome.localeCompare(b.nome, 'pt-BR');

/**
 * O aluno e escolhido da lista do autopreenchimento, pelo ID. Digitar o nome
 * e o que, na planilha, mandava o pagamento para um homonimo ou para um nome
 * com uma letra trocada, e a divida do aluno de verdade nunca baixava.
 */
export function FormularioPagamentoAula({
  alunos,
  contas,
  hoje,
}: {
  alunos: AlunoParaPagar[];
  contas: Forma[];
  hoje: string;
}) {
  const [estado, acao] = useFormState(receberAula, INICIAL);
  const [alunoId, setAlunoId] = useState('');
  const [valor, setValor] = useState('');
  // O valor que o app sugeriu. Se o campo ainda tem ele, trocar de aluno troca
  // a sugestao; se foi digitado a mao, fica como esta.
  const [sugerido, setSugerido] = useState('');
  // Trocar a key do campo de aluno e o jeito de limpar o texto digitado nele.
  const [envios, setEnvios] = useState(0);

  // Limpa aluno e valor, mas mantem data e conta: um fim de mes e uma fila de
  // pagamentos no mesmo dia e na mesma conta.
  useEffect(() => {
    if (!estado.ok) return;
    setAlunoId('');
    setValor('');
    setSugerido('');
    setEnvios((n) => n + 1);
  }, [estado]);

  const devendo = alunos.filter((a) => a.aReceberCentavos > 0).sort(porNome);
  const resto = alunos.filter((a) => a.aReceberCentavos <= 0).sort(porNome);
  const escolhido = alunos.find((a) => String(a.id) === alunoId);

  function escolher(id: string) {
    setAlunoId(id);
    const a = alunos.find((x) => String(x.id) === id);
    const novo = a && a.aReceberCentavos > 0 ? formatarDinheiro(a.aReceberCentavos, false) : '';
    if (valor === '' || valor === sugerido) setValor(novo);
    setSugerido(novo);
  }

  const pago = lerDinheiro(valor);
  const depois = escolhido && pago !== null ? escolhido.aReceberCentavos - pago : null;

  // Quem deve primeiro, depois quem esta em dia: com o campo vazio, a lista
  // abre na ordem de quem mais provavelmente esta pagando.
  const opcoes: OpcaoAluno[] = [...devendo, ...resto].map((a) => ({
    id: a.id,
    nome: a.nome,
    detalhe: a.aReceberCentavos > 0 ? `deve ${formatarDinheiro(a.aReceberCentavos)}`
      : a.aReceberCentavos < 0 ? `crédito de ${formatarDinheiro(-a.aReceberCentavos)}`
      : undefined,
    destaque: a.aReceberCentavos > 0,
  }));

  return (
    <form action={acao} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor="palunoId">Aluno</label>
          <CampoAluno
            key={envios} id="palunoId" nome="alunoId"
            opcoes={opcoes} valor={alunoId} onEscolher={escolher}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor="pvalor">Valor</label>
          <input
            id="pvalor" name="valor" inputMode="decimal" placeholder="0,00"
            className={campo} autoComplete="off"
            value={valor} onChange={(e) => setValor(e.target.value)}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor="pdata">Data</label>
          <input id="pdata" name="data" type="date" defaultValue={hoje} className={campo} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="pforma">Entrou em</label>
          <select id="pforma" name="forma" defaultValue="Int" className={campo}>
            {contas.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Enviar />
        {(estado.erro || estado.ok) && (
          <p className={`text-sm ${estado.erro ? 'text-vermelho' : 'text-verde'}`}>
            {estado.erro ?? estado.ok}
          </p>
        )}
      </div>

      {depois !== null && pago !== null && pago > 0 && (
        <p className="text-xs text-suave">
          {depois === 0
            ? `Com este pagamento, ${escolhido!.nome} fica em dia.`
            : depois > 0
              ? `Com este pagamento, ${escolhido!.nome} ainda fica devendo ${formatarDinheiro(depois)}.`
              : `Com este pagamento, ${escolhido!.nome} fica com ${formatarDinheiro(-depois)} de crédito para as próximas aulas.`}
        </p>
      )}
    </form>
  );
}

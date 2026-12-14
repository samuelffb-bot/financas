/**
 * Leitura da Pluggy (Open Finance, pelo conector MeuPluggy). So le.
 *
 * A Pluggy entrega a ULTIMA sincronizacao, nao o saldo do instante: a conexao
 * atualiza uma vez por dia, ou na mao pelo meu.pluggy.ai.
 */

const API = 'https://api.pluggy.ai';

export interface MovimentoDoBanco {
  id: string;
  tipo: 'pagamento' | 'recebimento';
  data: string;
  momento: string;
  descricao: string;
  contraparte: string;
  centavos: number;
  /** So na compra parcelada do cartao. */
  parcela: number | null;
  parcelas: number | null;
}

/** Compra que o cartao ainda nao efetivou. Nao entra na fila: so explica a
 *  diferenca na conferencia. */
export interface PendenteDoBanco {
  data: string;
  descricao: string;
  /** Com o sinal do numero do app: compra positiva, estorno negativo. */
  centavos: number;
}

export interface ContaDoBanco {
  /** Na conta, o saldo. No cartao, o limite usado: o total devido, com as
   *  parcelas que ainda vao cair. */
  saldoCentavos: number;
  atualizadoEm: string;
  movimentos: MovimentoDoBanco[];
  /** So no cartao. */
  pendentes: PendenteDoBanco[];
}

/** O que a busca trouxe de cada lado. Um lado com erro nao derruba o outro. */
export type LeituraDoBanco = Record<'conta' | 'cartao', ContaDoBanco | { erro: string }>;

interface Transacao {
  id: string;
  date: string;
  description: string | null;
  amount: number;
  status: string;
  paymentData?: { payer?: { name?: string } | null; receiver?: { name?: string } | null } | null;
  creditCardMetadata?: {
    installmentNumber?: number | null;
    totalInstallments?: number | null;
    purchaseDate?: string | null;
  } | null;
}

interface ContaPluggy { id: string; type: string; subtype: string; balance: number; updatedAt: string }

async function chamar<T>(caminho: string, opcoes: RequestInit): Promise<T> {
  const resposta = await fetch(`${API}${caminho}`, {
    ...opcoes,
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  });
  // O corpo do erro nao vai para a tela: pode ser uma pagina HTML inteira.
  if (!resposta.ok) throw new Error(`A Pluggy respondeu com o erro ${resposta.status}.`);
  return resposta.json() as Promise<T>;
}

/** O instante vem em UTC; o dia que vale e o de Brasilia. Meia-noite UTC
 *  cravada e data sem horario, e converter a jogaria para a vespera. */
export function diaEmBrasilia(iso: string): string {
  if (/T00:00:00(\.000)?Z$/.test(iso)) return iso.slice(0, 10);
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

/**
 * A conta corrente e o cartao de credito da Pluggy, cada um com os movimentos
 * desde a sua data. Sem data, o lado nao e buscado.
 */
export async function lerDoBanco(desde: { conta: string; cartao: string }): Promise<LeituraDoBanco> {
  const { PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, PLUGGY_ITEM_IDS } = process.env;
  if (!PLUGGY_CLIENT_ID || !PLUGGY_CLIENT_SECRET || !PLUGGY_ITEM_IDS) {
    throw new Error('Faltam as credenciais da Pluggy no .env.local.');
  }

  const { apiKey } = await chamar<{ apiKey: string }>('/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: PLUGGY_CLIENT_ID, clientSecret: PLUGGY_CLIENT_SECRET }),
  });
  const auth = { headers: { 'X-API-KEY': apiKey } };

  const contas: ContaPluggy[] = [];
  for (const item of PLUGGY_ITEM_IDS.split(',').map((i) => i.trim()).filter(Boolean)) {
    const { results } = await chamar<{ results: ContaPluggy[] }>(
      `/accounts?itemId=${encodeURIComponent(item)}`, auth,
    );
    contas.push(...results);
  }

  async function transacoes(conta: ContaPluggy, de: string): Promise<Transacao[]> {
    const todas: Transacao[] = [];
    let consulta: string | null = `?accountId=${conta.id}&dateFrom=${de}`;
    while (consulta) {
      const pagina: { results: Transacao[]; next: string | null } = await chamar(
        `/v2/transactions${consulta}`, auth,
      );
      todas.push(...pagina.results);
      consulta = pagina.next;
    }
    return todas.filter((t) => Math.round(t.amount * 100) !== 0);
  }
  // Na conta, pendente ainda nao mexeu no saldo. No cartao ela ja esta no
  // limite usado, e por isso vai a parte, em `pendentes`.
  const efetivada = (t: Transacao) => t.status === 'POSTED';

  // Com duas do mesmo tipo, adivinhar qual e a do app misturaria os saldos.
  const unica = (subtipo: string, nome: string) => {
    const achadas = contas.filter((c) => c.subtype === subtipo);
    if (achadas.length !== 1) {
      throw new Error(`Esperava ${nome} só na Pluggy e achei ${achadas.length}.`);
    }
    return achadas[0];
  };

  async function lado(ler: () => Promise<ContaDoBanco>): Promise<ContaDoBanco | { erro: string }> {
    try {
      return await ler();
    } catch (e) {
      return { erro: e instanceof Error ? e.message : 'Não consegui ler.' };
    }
  }

  return {
    conta: await lado(async () => {
      const conta = unica('CHECKING_ACCOUNT', 'uma conta corrente');
      return {
        saldoCentavos: Math.round(conta.balance * 100),
        atualizadoEm: conta.updatedAt,
        pendentes: [],
        movimentos: (await transacoes(conta, desde.conta)).filter(efetivada).map((t): MovimentoDoBanco => {
          const entrou = t.amount > 0;
          const outro = entrou ? t.paymentData?.payer : t.paymentData?.receiver;
          return {
            id: t.id,
            tipo: entrou ? 'recebimento' : 'pagamento',
            data: diaEmBrasilia(t.date),
            momento: t.date,
            descricao: t.description ?? '',
            contraparte: outro?.name ?? '',
            centavos: Math.abs(Math.round(t.amount * 100)),
            parcela: null,
            parcelas: null,
          };
        }),
      };
    }),
    cartao: await lado(async () => {
      const cartao = unica('CREDIT_CARD', 'um cartão de crédito');
      const todas = await transacoes(cartao, desde.cartao);
      // No cartao o sinal e o contrario da conta: compra vem positiva, e o
      // pagamento da fatura (ou um estorno) vem negativo.
      const movimento = (t: Transacao): MovimentoDoBanco => {
        const md = t.creditCardMetadata;
        const parcelado = (md?.totalInstallments ?? 0) > 1 && (md?.installmentNumber ?? 0) >= 1;
        const parcela = parcelado ? md!.installmentNumber! : null;
        // A parcela 1 e a compra inteira, e o dia que vale e o da compra.
        const momento = parcela === 1 && md?.purchaseDate ? md.purchaseDate : t.date;
        return {
          id: t.id,
          tipo: t.amount > 0 ? 'pagamento' : 'recebimento',
          data: diaEmBrasilia(momento),
          momento,
          // O banco alinha o nome da loja com espacos ate a cidade.
          descricao: (t.description ?? '').replace(/\s+/g, ' ').trim(),
          contraparte: '',
          centavos: Math.abs(Math.round(t.amount * 100)),
          parcela,
          parcelas: parcelado ? md!.totalInstallments! : null,
        };
      };
      return {
        saldoCentavos: Math.round(cartao.balance * 100),
        atualizadoEm: cartao.updatedAt,
        movimentos: todas.filter(efetivada).map(movimento),
        // Mesma regra da fila para a parcelada: inteira na parcela 1.
        pendentes: todas.filter((t) => t.status === 'PENDING').map(movimento)
          .filter((m) => m.parcela === null || m.parcela === 1)
          .map((m): PendenteDoBanco => ({
            data: m.data,
            descricao: m.descricao,
            centavos: (m.tipo === 'pagamento' ? 1 : -1) * m.centavos * (m.parcelas ?? 1),
          })),
      };
    }),
  };
}

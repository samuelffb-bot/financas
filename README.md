# Finanças

App pessoal de controle financeiro, feito para rodar só no próprio computador:
sem login, sem nuvem, sem deploy. Next.js 14 (App Router) + SQLite local
(`better-sqlite3`) + Tailwind.

O que ele tem de mais interessante é a fila **A confirmar** (`/confirmar`):
ela puxa os movimentos da conta corrente e do cartão de crédito pelo **Open
Finance**, via [Pluggy](https://pluggy.ai), e você decide o que cada um vira
no app. O banco propõe, você confirma.

> Este repositório não tem nenhum dado pessoal: o banco de dados, as
> credenciais e a planilha de origem ficam fora do git (veja o `.gitignore`).
> Ao rodar pela primeira vez, o app cria um banco vazio.

## Antes de tudo: este app foi feito para a MINHA vida financeira

Eu sou professor particular. Por isso o app tem aulas por aluno, extrato de
aulas para mandar no WhatsApp, leitura da agenda do Google e categorias como
"Aulas". Se a sua realidade é outra (por exemplo, autônomo prestando serviço
para clientes), boa parte disso não vai servir do jeito que está.

**A ideia não é usar o app pronto, e sim aproveitar o que é genérico e
adaptar o resto com o Claude** (Claude Code). O que provavelmente interessa
mais é a parte do **Open Finance**, e ela não depende de nada das aulas:

| Arquivo | O que faz | Dá para levar como está? |
|---|---|---|
| `src/lib/pluggy.ts` | Autentica na Pluggy e lê saldo e movimentos da conta corrente e do cartão | Sim, é independente do resto |
| `scripts/testar_pluggy.js` | Testa as credenciais e mostra as contas | Sim |
| `src/lib/fila.ts`, `src/lib/fila-regras.ts` | A fila "A confirmar": ponto de partida, o que já foi confirmado, conferência com o saldo do banco | A lógica sim; as categorias e formas são as minhas |
| `src/app/confirmar/`, `src/components/MovimentoDaFila.tsx` | A tela da fila | Sim, com ajustes nas opções |
| `src/lib/consultas.ts` | Saldos, faturas e resumos, todos calculados dos lançamentos | Como modelo |

Sugestões para adaptar:

- **Comece pela Pluggy** (seção abaixo) e rode `node scripts/testar_pluggy.js`.
  Se ele mostrar as suas contas, a parte difícil já foi.
- **Troque as categorias e formas** em `src/lib/catalogo.json` pelas suas.
  Para um autônomo faz sentido ter, por exemplo, uma categoria de receita por
  tipo de serviço, e talvez um cadastro de clientes no lugar dos alunos.
- **Peça ao Claude para ler o código antes de mudar.** Um bom primeiro
  pedido: "leia o README e o src/lib, e me explique como funciona a fila do
  Open Finance". Depois, peça as mudanças uma de cada vez.
- O que não for útil (aulas, agenda, migração da planilha) pode ser apagado.
  Peça ao Claude para tirar com cuidado, porque algumas telas usam as mesmas
  consultas.

## Rodando

Precisa de Node.js 18 ou mais novo.

```bash
npm install
cp .env.example .env.local   # e preencha (veja abaixo)
npm run dev                  # http://localhost:3000
```

O banco é criado sozinho em `dados/financas.db`. Backup é copiar esse arquivo.

No Windows, `Abrir Financas.cmd` sobe o app compilado na porta 3456 e abre o
navegador (lógica em `scripts/abrir.ps1`).

Outros comandos:

```bash
npm run build    # valida tipos e compila
npm run lint     # ESLint
```

## Conectando o banco pelo Open Finance (Pluggy)

A Pluggy é um agregador de Open Finance. Para uso pessoal existe o
**MeuPluggy**: você conecta os seus próprios bancos lá, e a sua aplicação lê
esses dados pela API da Pluggy com o conector MeuPluggy.

### 1. Criar a aplicação na Pluggy

1. Crie uma conta em [dashboard.pluggy.ai](https://dashboard.pluggy.ai).
2. Crie uma aplicação. Na página dela ficam o **Client ID** e o **Client
   Secret**.
3. O Client Secret vence (pela documentação da Pluggy, 180 dias a partir da
   criação; a data aparece no dashboard). Quando vencer, gere outro e troque
   no `.env.local`.

### 2. Pedir acesso aos dados reais (o contato pelo WhatsApp)

Uma aplicação nova só enxerga os conectores de teste (sandbox). Para ler um
banco de verdade é preciso pedir à Pluggy o acesso a dados reais.

No meu caso, depois de fazer o pedido, **a própria Pluggy me procurou pelo
WhatsApp**. Respondi com uma mensagem padrão, curta, e o acesso foi liberado.
Algo nesta linha basta:

> Olá! Sou desenvolvedor e estou fazendo um app de finanças pessoais, só para
> uso próprio, rodando no meu computador. Quero usar o MeuPluggy para ler as
> minhas próprias contas (conta corrente e cartão de crédito). Não é um
> produto e não terá outros usuários.

Se ninguém entrar em contato, procure o suporte da Pluggy pelo dashboard.

### 3. Conectar os seus bancos no MeuPluggy

1. Crie uma conta em [meu.pluggy.ai](https://meu.pluggy.ai).
2. Adicione os seus bancos. A autorização é a do Open Finance: o MeuPluggy
   manda você para o app do banco, você autoriza lá, e volta.

### 4. Ligar o MeuPluggy à sua aplicação e pegar o Item ID

1. Na sua aplicação da Pluggy, abra uma conexão com o widget da Pluggy
   (Pluggy Connect; o dashboard tem uma forma de testar a conexão) e escolha
   o conector **MeuPluggy**.
2. Entre com a sua conta do meu.pluggy.ai e autorize o compartilhamento.
3. Isso cria um **Item**. O id dele é o `PLUGGY_ITEM_IDS`. Com mais de um
   item, separe por vírgula.

### 5. Preencher o `.env.local` e testar

```
PLUGGY_CLIENT_ID=...
PLUGGY_CLIENT_SECRET=...
PLUGGY_ITEM_IDS=...
```

Antes de abrir o app, teste a conexão:

```bash
node scripts/testar_pluggy.js
```

Ele só lê e imprime as contas de cada item com o saldo e a data da última
atualização. Não toca no banco do app.

### 6. Usar a fila no app

1. **O app precisa começar igual ao banco.** A primeira busca de cada lado é
   o ponto de partida, e tudo o que veio nela fica como "anterior". Então,
   antes, lance o saldo atual da conta (e o em aberto do cartão) em
   Lançamentos, aba Acerto, digitando o valor que o banco mostra.
2. Em `/confirmar`, clique em **Buscar no banco**.
3. Cada movimento novo aparece para você confirmar: escolher categoria,
   rachar, ligar a uma conta fixa, ou dizer "Já lancei" para ligá-lo a um
   lançamento que você já tinha feito.
4. A tela mostra o saldo do Banco, o do App e o que está Na fila, e avisa
   quando a conta não fecha.

### O que saber sobre a Pluggy

- **Não é tempo real.** A Pluggy entrega a última sincronização, que é
  diária. Dá para forçar uma atualização manual no meu.pluggy.ai.
- **Só entram movimentos efetivados** (`POSTED`). Pendente ainda não mexeu no
  saldo.
- O valor vem em reais com decimais, e a data em UTC. O app converte para
  centavos e para o dia de Brasília (`src/lib/pluggy.ts`).
- **No cartão o sinal é o contrário da conta:** compra vem positiva, pagamento
  de fatura ou estorno vem negativo. E o saldo do cartão é o limite usado,
  com as parcelas futuras.
- **O app espera exatamente uma conta corrente e um cartão de crédito** entre
  os itens. Com dois do mesmo tipo ele recusa, em vez de adivinhar qual é.
- Na fila, a conta corrente é a forma `Int` e o cartão é a `Cre` do
  `src/lib/catalogo.json`. Para usar outro banco, mude o **nome** da forma no
  catálogo; o código (`Int`, `Cre`) fica.

## Como o código é organizado

- **Uma tabela de fato.** `lancamentos` é a fonte da verdade sobre dinheiro.
  Saldo de conta, fatura de cartão e quem deve a quem são calculados na
  leitura, em `src/lib/consultas.ts`. Não há coluna de saldo.
- **Dinheiro é inteiro em centavos**, e data é string `'YYYY-MM-DD'`.
- **Forma tem tipo**: `conta` move saldo, `cartao` acumula fatura, `virtual`
  nunca move saldo. O catálogo de formas e categorias é um arquivo só,
  `src/lib/catalogo.json`.
- A fila do banco: `src/lib/pluggy.ts` (leitura da API), `src/lib/fila.ts`
  (regras) e `src/app/confirmar/page.tsx` (tela).

## Partes que você provavelmente não vai usar

- `scripts/exportar_planilha.py` e `scripts/importar.js` migraram a minha
  planilha antiga do Excel para o banco. Servem de exemplo, mas dependem do
  formato daquela planilha.
- `/aulas` lê aulas de uma agenda do Google pelo endereço iCal
  (`AGENDA_AULAS_ICAL`). É opcional: sem a variável, o resto do app funciona.

-- =====================================================================
-- Financas - schema
--
-- A regra que a planilha ja seguia e que este banco leva a serio:
-- SO EXISTE UMA TABELA DE FATO (lancamentos). Saldo de conta, fatura do
-- cartao, quanto um aluno deve: tudo isso e DERIVADO na leitura. Nenhum
-- contador incremental, porque contador nas pontas nao se autocorrige.
--
-- Dinheiro e INTEIRO EM CENTAVOS. A planilha carrega 3718.4200000000164 e
-- uma "Verificacao" que da -4.2e-11; centavos matam isso na raiz.
-- =====================================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- Formas: onde o dinheiro esta, ou por onde ele passou.
--
-- O `tipo` e a peca central do modelo, e sai da leitura da planilha:
--   conta   -> move saldo (Inter, BB, Carteira, ...)
--   cartao  -> NAO move saldo; acumula fatura ate ser quitado
--   virtual -> NUNCA move saldo. E o "Rac" (gasto rachado, que so alimenta
--              o orcamento e o controle de quem te deve) e o "Div" (alguem
--              pagou por voce).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS formas (
  codigo TEXT PRIMARY KEY,
  nome   TEXT NOT NULL,
  tipo   TEXT NOT NULL CHECK (tipo IN ('conta', 'cartao', 'virtual')),
  ordem  INTEGER NOT NULL DEFAULT 0,
  ativa  INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS categorias (
  codigo TEXT PRIMARY KEY,
  nome   TEXT NOT NULL,
  ordem  INTEGER NOT NULL DEFAULT 0,
  ativa  INTEGER NOT NULL DEFAULT 1
);

-- ---------------------------------------------------------------------
-- Pessoas: o "quem" de um lancamento, com ID.
--
-- Na planilha isso e texto solto, e por isso aluno e devedor se casam por
-- NOME. Dois homonimos viram um so, e a mesma armadilha ja mordeu no
-- SportsFinder (equipe x inscricao). Aqui e id.
--
-- Nem toda pessoa e gente: "Academia", "Aula Volei", "Champs" e
-- "Supermercados" tambem sao rotulos de lancamento. E uma tabela de
-- rotulos, e as flags dizem quais deles tem significado proprio.
--
-- ano_escolar e escola vivem AQUI, nao na aula: na planilha a coluna da
-- aula e um INDEX/MATCH que copia do primeiro registro daquele aluno, ou
-- seja, ja era atributo do aluno disfarcado de atributo da aula.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pessoas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nome        TEXT NOT NULL UNIQUE,
  eh_aluno    INTEGER NOT NULL DEFAULT 0,
  eh_devedor  INTEGER NOT NULL DEFAULT 0,
  ano_escolar INTEGER,
  escola      TEXT,
  -- Para o extrato de aulas no WhatsApp. `responsavel` e quem recebe a
  -- mensagem quando o aluno e crianca; o telefone e o dele, nesse caso.
  telefone    TEXT,
  responsavel TEXT,
  arquivada   INTEGER NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------
-- Contas fixas: o CADASTRO do que se paga todo mes (Unimed, Claro, aluguel).
--
-- Nao guarda se a conta esta paga. "Paga no mes" e DERIVADO: existe um
-- lancamento com `conta_fixa_id` apontando para ela, `competencia` igual ao
-- mes e `parcial = 0`. Enquanto so houver parciais, falta o previsto menos o
-- que ja foi pago. Um campo "paga" seria o contador nas pontas de novo: apagar o
-- lancamento deixaria a conta marcada como paga, sem dinheiro nenhum saindo.
--
-- `valor_centavos` e o valor PREVISTO, so a sugestao na hora de pagar. O
-- valor de verdade e o do lancamento, porque conta fixa varia (a Unimed
-- subiu em julho, a terapia muda com o numero de sessoes).
--
-- Fatura de cartao NAO e conta fixa. Na planilha o pagamento dela caia na
-- categoria "Contas fixas" por gambiarra; aqui ele e um lancamento com
-- `quita_cartao`, e o gasto ja foi contado na compra.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contas_fixas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nome           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pessoa_id      INTEGER NOT NULL REFERENCES pessoas(id),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  dia_vencimento INTEGER NOT NULL CHECK (dia_vencimento BETWEEN 1 AND 31),
  forma          TEXT NOT NULL REFERENCES formas(codigo),
  categoria      TEXT NOT NULL DEFAULT 'Cont' REFERENCES categorias(codigo),
  desde         TEXT NOT NULL,               -- 'YYYY-MM': antes disso ela nao cobra
  ativa          INTEGER NOT NULL DEFAULT 1,
  criado_em      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- Lancamentos: a unica tabela de fato.
--
-- `quita_cartao` existe para matar a string magica. Na planilha, o que
-- abate a fatura e a descricao ser literalmente "Pagamento Fatura" - um
-- typo fazia o valor sumir da conta sem erro nenhum. Aqui e uma FK.
--
-- `transferencia_id` amarra o par de linhas de uma transferencia (sai de
-- uma conta, entra na outra), para que apagar uma apague a outra.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lancamentos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo             TEXT NOT NULL CHECK (tipo IN ('pagamento', 'recebimento')),
  data             TEXT NOT NULL,              -- 'YYYY-MM-DD', string: comparacao sem fuso
  pessoa_id        INTEGER REFERENCES pessoas(id),
  descricao        TEXT NOT NULL DEFAULT '',
  valor_centavos   INTEGER NOT NULL CHECK (valor_centavos >= 0),
  forma            TEXT NOT NULL REFERENCES formas(codigo),
  categoria        TEXT NOT NULL REFERENCES categorias(codigo),
  quita_cartao     TEXT REFERENCES formas(codigo),
  transferencia_id TEXT,
  -- Pagamento de conta fixa, e o mes a que ele se refere. A competencia nao
  -- e o mes da data: a Unimed de agosto paga em 02/09 e de agosto. O indice
  -- mora em db.ts, `migrar()`, pelo mesmo motivo do `evento_agenda`.
  conta_fixa_id    INTEGER REFERENCES contas_fixas(id),
  competencia      TEXT,                       -- 'YYYY-MM', so com conta_fixa_id
  -- 1 = pagou so uma parte, e a conta continua em aberto. Nao da para
  -- deduzir do valor: o plano de saude de um mes veio um pouco abaixo do
  -- previsto, e estava quitado.
  parcial          INTEGER NOT NULL DEFAULT 0,
  criado_em        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_lanc_data      ON lancamentos(data);
CREATE INDEX IF NOT EXISTS idx_lanc_forma     ON lancamentos(forma, data);
CREATE INDEX IF NOT EXISTS idx_lanc_categoria ON lancamentos(categoria, data);
CREATE INDEX IF NOT EXISTS idx_lanc_pessoa    ON lancamentos(pessoa_id, data);
CREATE INDEX IF NOT EXISTS idx_lanc_transf    ON lancamentos(transferencia_id);

-- ---------------------------------------------------------------------
-- Aulas: o fato que gera a receita.
--
-- Na planilha, "Realizado" do mes soma AULAS DADAS, nao dinheiro entrado -
-- e o "a receber" e a diferenca. O tempo e INTEIRO EM MINUTOS pelo mesmo
-- motivo do centavo: 0,5h vira 30, e nao 0.49999999.
-- O valor/hora nao e coluna: e derivado de valor e tempo.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aulas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  data           TEXT NOT NULL,
  aluno_id       INTEGER NOT NULL REFERENCES pessoas(id),
  tempo_min      INTEGER NOT NULL CHECK (tempo_min > 0),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos >= 0),
  observacao     TEXT NOT NULL DEFAULT '',
  -- Id do evento no Google Agenda de onde a aula veio (uid, e para evento
  -- recorrente uid@ocorrencia). Nulo na aula digitada ou migrada. O indice
  -- UNIQUE dele mora em db.ts, `migrar()`: num banco antigo a coluna ainda nao
  -- existe quando este arquivo roda.
  evento_agenda  TEXT,
  -- 'HH:MM' de inicio, so para ordenar o dia. Vem da agenda; nulo na aula
  -- migrada ou digitada sem horario.
  hora           TEXT,
  criado_em      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_aulas_data  ON aulas(data);
CREATE INDEX IF NOT EXISTS idx_aulas_aluno ON aulas(aluno_id, data);

-- ---------------------------------------------------------------------
-- Importacao da agenda.
--
-- O titulo do evento e texto digitado ("Aula Joao Sila", "Aula Ana
-- Luiza"), e casar isso com o aluno por nome e o erro que ja mordeu a
-- planilha. Quem casa e voce, uma vez, na revisao; o app lembra a escolha
-- pelo titulo NORMALIZADO (sem acento, minusculo, sem o "Aula").
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS apelidos_agenda (
  titulo   TEXT PRIMARY KEY,
  aluno_id INTEGER NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE
);

-- Evento "Aula ..." que nao virou aula (desmarcada e esquecida na agenda).
-- Guardado para nao voltar a aparecer como pendente a cada revisao.
CREATE TABLE IF NOT EXISTS eventos_ignorados (
  evento      TEXT PRIMARY KEY,
  ignorado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- Ajustes: o que o usuario escolhe e nao sai de lancamento nenhum. Hoje
-- vazia: o teto semanal, que morava aqui ('teto_semanal_centavos'), passou
-- para tetos_semanais em 10/12/2026 (o migrar() move).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ajustes (
  chave TEXT PRIMARY KEY,
  valor INTEGER NOT NULL
);

-- ---------------------------------------------------------------------
-- Teto semanal do supermercado, por semana (a segunda-feira, 'YYYY-MM-DD').
-- Uma semana sem linha herda o da semana anterior mais proxima que tem. Quanto
-- ainda pode gastar NAO mora aqui: e teto menos supermercado, na leitura.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tetos_semanais (
  semana TEXT PRIMARY KEY,
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0)
);

-- ---------------------------------------------------------------------
-- Metas: migradas da aba Metas. Sem tela na v1, mas o dado nao se perde.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS metas (
  mes                        TEXT PRIMARY KEY,   -- 'YYYY-MM'
  previsao_receita_centavos  INTEGER NOT NULL DEFAULT 0,
  orcamento_gastos_centavos  INTEGER NOT NULL DEFAULT 0,
  contas_fixas_centavos      INTEGER NOT NULL DEFAULT 0,
  aluguel_centavos           INTEGER NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------
-- A confirmar: o que o banco mostrou, em espera.
--
-- NAO e tabela de fato: nada daqui entra em saldo, gasto ou divida. Cada
-- parte confirmada vira um lancamento com `banco_id` apontando para ca. A
-- quitacao de fatura aparece nos DOIS lados (conta e cartao) e e um lancamento
-- so: `banco_id` liga ao movimento da conta, `banco_quita_id` ao do cartao.
-- "Resolvido" e DERIVADO: a soma dos lancamentos ligados fecha com o valor
-- do movimento. Apagar todos devolve o movimento para a fila.
--
-- `situacao` guarda so o que nao da para derivar:
--   anterior -> ja estava no banco quando a fila comecou (ja lancado a mao)
--   ignorado -> voce tirou da fila sem lancar
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS banco_movimentos (
  id             TEXT PRIMARY KEY,           -- id da Pluggy
  forma          TEXT NOT NULL REFERENCES formas(codigo),
  tipo           TEXT NOT NULL CHECK (tipo IN ('pagamento', 'recebimento')),
  data           TEXT NOT NULL,              -- 'YYYY-MM-DD' em Brasilia
  momento        TEXT NOT NULL,              -- como veio, so para ordenar
  descricao      TEXT NOT NULL DEFAULT '',
  contraparte    TEXT NOT NULL DEFAULT '',   -- quem pagou ou recebeu, se veio
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  -- Compra parcelada no cartao (NULL no resto). O limite usado do banco ja
  -- conta a compra inteira: a parcela 1 pede o total, as outras nao pedem nada.
  parcela        INTEGER,
  parcelas       INTEGER,
  situacao       TEXT CHECK (situacao IN ('anterior', 'ignorado')),
  -- 1 = veio numa busca e deixou de vir. O banco as vezes apaga e recria um
  -- movimento com outro id.
  sumiu          INTEGER NOT NULL DEFAULT 0,
  visto_em       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A ultima busca de cada forma. `desde` e fixado no inicio da fila: buscar
-- com uma janela que anda faria movimento antigo aparecer como novo.
CREATE TABLE IF NOT EXISTS banco_buscas (
  forma          TEXT PRIMARY KEY REFERENCES formas(codigo),
  desde          TEXT NOT NULL,
  saldo_centavos INTEGER NOT NULL,
  atualizado_em  TEXT NOT NULL,              -- ISO, o que a Pluggy informou
  buscado_em     TEXT NOT NULL,              -- ISO, quando o app buscou
  -- JSON das compras pendentes no cartao, trocado a cada busca.
  pendentes      TEXT NOT NULL DEFAULT '[]'
);

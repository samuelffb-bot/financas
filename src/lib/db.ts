import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import catalogo from './catalogo.json';
import { hoje, semanaDe } from './datas';

/**
 * Conexao unica com o SQLite. Em dev o Next recarrega os modulos a cada
 * edicao, e uma conexao nova por recarga vaza handles e trava o arquivo no
 * Windows. Por isso ela mora no globalThis.
 */

export const CAMINHO_BANCO =
  process.env.FINANCAS_DB ?? path.join(process.cwd(), 'dados', 'financas.db');

const cache = globalThis as unknown as { __db?: Database.Database };

// Por MODULO, e nao no globalThis: quando o Next recarrega este arquivo, ele
// volta a false e o schema e reaplicado na conexao que sobreviveu. Sem isso,
// uma tabela nova so existiria depois de reiniciar o `npm run dev`, e a tela
// que a usa quebraria com "no such table". Tudo abaixo e idempotente.
let preparado = false;

export function db(): Database.Database {
  if (cache.__db && preparado) return cache.__db;

  let conexao = cache.__db;
  if (!conexao) {
    fs.mkdirSync(path.dirname(CAMINHO_BANCO), { recursive: true });
    conexao = new Database(CAMINHO_BANCO);
    conexao.pragma('journal_mode = WAL');
    conexao.pragma('foreign_keys = ON');
  }

  const schema = fs.readFileSync(
    path.join(process.cwd(), 'src', 'lib', 'schema.sql'),
    'utf8',
  );
  conexao.exec(schema);
  migrar(conexao);
  semear(conexao);

  cache.__db = conexao;
  preparado = true;
  return conexao;
}

/**
 * O que o `CREATE TABLE IF NOT EXISTS` nao alcanca: coluna nova em tabela que
 * ja existe. Cada passo confere antes de mexer, entao rodar de novo nao faz
 * nada.
 */
function migrar(conexao: Database.Database) {
  const colunas = conexao.prepare('PRAGMA table_info(aulas)').all() as { name: string }[];
  if (!colunas.some((c) => c.name === 'evento_agenda')) {
    conexao.exec('ALTER TABLE aulas ADD COLUMN evento_agenda TEXT');
  }
  if (!colunas.some((c) => c.name === 'hora')) {
    conexao.exec('ALTER TABLE aulas ADD COLUMN hora TEXT');
  }
  const pes = conexao.prepare('PRAGMA table_info(pessoas)').all() as { name: string }[];
  if (!pes.some((c) => c.name === 'telefone')) {
    conexao.exec('ALTER TABLE pessoas ADD COLUMN telefone TEXT');
  }
  if (!pes.some((c) => c.name === 'responsavel')) {
    conexao.exec('ALTER TABLE pessoas ADD COLUMN responsavel TEXT');
  }
  // UNIQUE e a ultima barreira contra importar o mesmo evento duas vezes.
  // Varios NULL nao colidem no SQLite, entao a aula digitada nao e afetada.
  conexao.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_aulas_evento ON aulas(evento_agenda)',
  );

  const lanc = conexao.prepare('PRAGMA table_info(lancamentos)').all() as { name: string }[];
  if (!lanc.some((c) => c.name === 'conta_fixa_id')) {
    conexao.exec('ALTER TABLE lancamentos ADD COLUMN conta_fixa_id INTEGER REFERENCES contas_fixas(id)');
  }
  if (!lanc.some((c) => c.name === 'competencia')) {
    conexao.exec('ALTER TABLE lancamentos ADD COLUMN competencia TEXT');
  }
  if (!lanc.some((c) => c.name === 'parcial')) {
    conexao.exec('ALTER TABLE lancamentos ADD COLUMN parcial INTEGER NOT NULL DEFAULT 0');
  }
  conexao.exec(
    'CREATE INDEX IF NOT EXISTS idx_lanc_conta_fixa ON lancamentos(conta_fixa_id, competencia)',
  );
  // De qual movimento do banco o lancamento veio (ou ao qual foi ligado).
  if (!lanc.some((c) => c.name === 'banco_id')) {
    conexao.exec('ALTER TABLE lancamentos ADD COLUMN banco_id TEXT REFERENCES banco_movimentos(id)');
  }
  conexao.exec('CREATE INDEX IF NOT EXISTS idx_lanc_banco ON lancamentos(banco_id)');
  // A quitacao de fatura liga tambem ao movimento do CARTAO (o da conta vai em
  // `banco_id`): um lancamento so explica os dois lados.
  if (!lanc.some((c) => c.name === 'banco_quita_id')) {
    conexao.exec('ALTER TABLE lancamentos ADD COLUMN banco_quita_id TEXT REFERENCES banco_movimentos(id)');
  }
  conexao.exec('CREATE INDEX IF NOT EXISTS idx_lanc_banco_quita ON lancamentos(banco_quita_id)');
  const mov = conexao.prepare('PRAGMA table_info(banco_movimentos)').all() as { name: string }[];
  if (!mov.some((c) => c.name === 'parcela')) {
    conexao.exec('ALTER TABLE banco_movimentos ADD COLUMN parcela INTEGER');
    conexao.exec('ALTER TABLE banco_movimentos ADD COLUMN parcelas INTEGER');
  }

  const buscas = conexao.prepare('PRAGMA table_info(banco_buscas)').all() as { name: string }[];
  if (!buscas.some((c) => c.name === 'pendentes')) {
    conexao.exec("ALTER TABLE banco_buscas ADD COLUMN pendentes TEXT NOT NULL DEFAULT '[]'");
  }

  // O teto unico de `ajustes` vira o teto da semana em que a mudanca entrou
  // (10/12/2026), e segue valendo para as proximas por heranca.
  const antigo = conexao.prepare(
    "SELECT valor FROM ajustes WHERE chave = 'teto_semanal_centavos'",
  ).get() as { valor: number } | undefined;
  if (antigo) {
    conexao.transaction(() => {
      conexao.prepare(`
        INSERT INTO tetos_semanais (semana, valor_centavos) VALUES (?, ?)
        ON CONFLICT(semana) DO NOTHING
      `).run(semanaDe(hoje()).inicio, antigo.valor);
      conexao.prepare("DELETE FROM ajustes WHERE chave = 'teto_semanal_centavos'").run();
    })();
  }
}

/**
 * Semeia formas e categorias a partir do catalogo.json.
 *
 * E `INSERT ... ON CONFLICT DO UPDATE` do nome e da ordem, mas NUNCA do
 * codigo: renomear "Ostentacao" no catalogo tem que renomear na tela sem
 * orfanar os lancamentos que apontam para `Ost`.
 */
function semear(conexao: Database.Database) {
  const forma = conexao.prepare(`
    INSERT INTO formas (codigo, nome, tipo, ordem, ativa) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(codigo) DO UPDATE SET nome = excluded.nome,
                                      tipo = excluded.tipo,
                                      ordem = excluded.ordem,
                                      ativa = excluded.ativa
  `);
  const categoria = conexao.prepare(`
    INSERT INTO categorias (codigo, nome, ordem) VALUES (?, ?, ?)
    ON CONFLICT(codigo) DO UPDATE SET nome = excluded.nome,
                                      ordem = excluded.ordem
  `);
  conexao.transaction(() => {
    for (const f of catalogo.formas as { codigo: string; nome: string; tipo: string; ordem: number; ativa?: boolean }[]) {
      forma.run(f.codigo, f.nome, f.tipo, f.ordem, f.ativa === false ? 0 : 1);
    }
    for (const c of catalogo.categorias) categoria.run(c.codigo, c.nome, c.ordem);

    // Toda quitacao de cartao e "Pagamento de fatura". Na planilha ela caia
    // em "Contas fixas" (ou onde calhasse), e contava como gasto uma segunda
    // vez: a compra ja tinha contado. Roda depois de semear a categoria (a FK
    // exige que ela exista) e, como o resto daqui, nao faz nada na segunda vez.
    conexao.prepare(`
      UPDATE lancamentos SET categoria = 'Fat'
       WHERE quita_cartao IS NOT NULL AND categoria <> 'Fat'
    `).run();
  })();
}

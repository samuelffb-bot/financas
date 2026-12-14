/** @type {import('next').NextConfig} */
const nextConfig = {
  // Sem `output: 'export'` de proposito: o app le e escreve um SQLite no
  // servidor, via Server Actions. Ele nao vira HTML estatico.
  reactStrictMode: true,
  // O atalho "Abrir Financas.cmd" compila numa pasta propria. `next dev` e
  // `next build` dividem a .next e um apaga o que o outro gerou.
  distDir: process.env.FINANCAS_DIST || '.next',
  webpack: (config) => {
    // better-sqlite3 e nativo; o bundler nao deve tentar empacota-lo.
    config.externals = [...(config.externals || []), 'better-sqlite3'];
    return config;
  },
};
module.exports = nextConfig;

import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        fundo: '#0f1115',
        painel: '#171a21',
        borda: '#262b36',
        texto: '#e6e8ec',
        suave: '#9aa3b2',
        verde: '#3fb950',
        vermelho: '#f85149',
        azul: '#4d9fff',
        amarelo: '#d9a441',
      },
    },
  },
  plugins: [],
};
export default config;

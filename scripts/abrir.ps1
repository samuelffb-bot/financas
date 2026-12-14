# Abre o app sem terminal: chamado pelo "Abrir Financas.cmd" da raiz.
#
# - Servidor ja no ar e codigo sem mudanca: so abre o navegador.
# - Codigo mudou desde a ultima compilacao: derruba o servidor, compila de
#   novo e sobe. Assim o atalho nunca abre uma versao velha do app.
# - O servidor roda numa janela minimizada "Financas". Fechar a janela desliga.
#
# Porta propria (3456) e pasta propria (.next-app): convive com `npm run dev`
# na 3000 sem um estragar a compilacao do outro. So escuta em 127.0.0.1, entao
# nao aparece para outros aparelhos da rede.

# -Pagina escolhe a tela que abre. O atalho de inicializacao do Windows usa
# "semana". Vai sem a barra na frente: o endereco ja e montado com ela.
param([string]$Pagina = '')

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

$porta = 3456
$endereco = "http://127.0.0.1:$porta"
$env:FINANCAS_DIST = '.next-app'
$next = Join-Path $raiz 'node_modules\.bin\next.cmd'
$marcaDeBuild = Join-Path $raiz '.next-app\BUILD_ID'

function Servidor-NoAr {
  $cliente = New-Object System.Net.Sockets.TcpClient
  try {
    $tentativa = $cliente.BeginConnect('127.0.0.1', $porta, $null, $null)
    return ($tentativa.AsyncWaitHandle.WaitOne(300) -and $cliente.Connected)
  } catch {
    return $false
  } finally {
    $cliente.Close()
  }
}

function Parar-Servidor {
  $escutando = Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue
  foreach ($processo in ($escutando | Select-Object -ExpandProperty OwningProcess -Unique)) {
    Stop-Process -Id $processo -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Milliseconds 500
}

function Compilacao-Desatualizada {
  if (-not (Test-Path $marcaDeBuild)) { return $true }
  $compilado = (Get-Item $marcaDeBuild).LastWriteTime
  $fontes = @(Get-ChildItem -Path (Join-Path $raiz 'src') -Recurse -File)
  foreach ($nome in 'package.json', 'package-lock.json', 'next.config.js',
                    'tailwind.config.ts', 'postcss.config.js', 'tsconfig.json', '.env.local') {
    $arquivo = Join-Path $raiz $nome
    if (Test-Path $arquivo) { $fontes += Get-Item $arquivo }
  }
  $maisNovo = $fontes | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  return ($maisNovo.LastWriteTime -gt $compilado)
}

if (-not (Test-Path $next)) {
  Write-Host 'Faltam as dependencias. Rode "npm install" nesta pasta uma vez.'
  Read-Host 'Enter para fechar'
  exit 1
}

if (Compilacao-Desatualizada) {
  # Sem perguntar antes se esta no ar: a pergunta so espera 300 ms, e um
  # servidor velho que sobreviva a compilacao continua respondendo.
  Parar-Servidor
  Write-Host 'O codigo mudou desde a ultima abertura. Compilando, leva um minuto...'
  Write-Host ''
  & $next build
  if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host 'A compilacao falhou (erro acima). O app nao foi aberto.'
    Read-Host 'Enter para fechar'
    exit 1
  }
}

if (-not (Servidor-NoAr)) {
  Write-Host 'Ligando o app...'
  Start-Process -FilePath 'cmd.exe' -WorkingDirectory $raiz -WindowStyle Minimized `
    -ArgumentList '/c', "title Financas (feche esta janela para desligar) & `"$next`" start -p $porta -H 127.0.0.1"

  $limite = (Get-Date).AddSeconds(60)
  while (-not (Servidor-NoAr)) {
    if ((Get-Date) -gt $limite) {
      Write-Host 'O app nao respondeu em 60 segundos. Veja a janela "Financas" na barra de tarefas.'
      Read-Host 'Enter para fechar'
      exit 1
    }
    Start-Sleep -Milliseconds 300
  }
}

Start-Process "$endereco/$Pagina"

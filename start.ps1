<#
  Запуск стенда одной командой (Windows). Проще всего — двойной клик по start.cmd.
    .\start.ps1                    спросит, включать ли ИИ-помощника
    .\start.ps1 -Ai no             без ИИ (помощник на правилах)
    .\start.ps1 -Ai yes            с ИИ: сам выберет модель под этот компьютер
    .\start.ps1 -Model qwen2.5:7b  конкретная модель
  Если PowerShell не даёт запустить скрипт:  powershell -ExecutionPolicy Bypass -File .\start.ps1
  Что делает: создаёт .env, выбирает вариант ИИ (Ollama на компьютере → видеокарта NVIDIA → процессор),
  собирает и запускает контейнеры, скачивает и прогревает модель, замеряет скорость ответа.
#>
param(
  [ValidateSet('', 'yes', 'no')] [string]$Ai = '',
  [string]$Model = ''
)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $OutputEncoding = [Text.Encoding]::UTF8 } catch { }
Set-Location -LiteralPath $PSScriptRoot

$DryRun = [bool]$env:DRY_RUN   # DRY_RUN=1 — только показать команды (для проверки скрипта)
$Url = 'http://localhost:8080'
if ($env:STAND_URL) { $Url = $env:STAND_URL }
$Light = 'qwen2.5:1.5b'
$Full = 'qwen2.5:7b'
$SlowS = 20   # дольше — на показе неудобно, предлагаем модель полегче
$EnvPath = Join-Path $PSScriptRoot '.env'

function Say([string]$m) { Write-Host $m }
function Step([string]$m) { Write-Host ''; Write-Host ('> ' + $m) -ForegroundColor Cyan }
function Warn([string]$m) { Write-Host ('! ' + $m) -ForegroundColor Yellow }
function Die([string]$m) { Write-Host ('x ' + $m) -ForegroundColor Red; exit 1 }

# Вывод команды идёт прямо в консоль (с полосами прогресса), код завершения — в $script:Rc
$script:Rc = 0
function Run([string[]]$cmd) {
  if ($DryRun) { Say ('  [команда] ' + ($cmd -join ' ')); $script:Rc = 0; return }
  $exe = $cmd[0]; $rest = @(); if ($cmd.Count -gt 1) { $rest = $cmd[1..($cmd.Count - 1)] }
  # Start-Process -NoNewWindow — команда пишет прямо в это окно, поэтому видны полосы прогресса docker и ollama
  $p = Start-Process -FilePath $exe -ArgumentList $rest -NoNewWindow -Wait -PassThru
  $script:Rc = $p.ExitCode
}

function Ask-YesNo([string]$q, [bool]$def) {
  if (-not [Environment]::UserInteractive -or [Console]::IsInputRedirected) { return $def }
  $a = (Read-Host $q).Trim().ToLower()
  if ($a -eq '') { return $def }
  return @('y', 'yes', 'д', 'да') -contains $a
}

# --- .env: ключ=значение (заменяет и раскомментированную, и закомментированную строку, остальное не трогает)
function Read-EnvLines { if (Test-Path $EnvPath) { return @([IO.File]::ReadAllLines($EnvPath)) } else { return @() } }
function Write-EnvLines($lines) { [IO.File]::WriteAllLines($EnvPath, [string[]]$lines, (New-Object Text.UTF8Encoding $false)) }
function Set-EnvVar([string]$key, [string]$val) {
  $out = New-Object System.Collections.Generic.List[string]; $done = $false
  foreach ($l in (Read-EnvLines)) {
    if ($l -match ('^[#\s]*' + [regex]::Escape($key) + '=')) {
      if (-not $done) { $out.Add("$key=$val"); $done = $true }
    } else { $out.Add($l) }
  }
  if (-not $done) { $out.Add("$key=$val") }
  Write-EnvLines $out
}
function Remove-EnvVar([string]$key) {
  Write-EnvLines @((Read-EnvLines) | Where-Object { $_ -notmatch ('^' + [regex]::Escape($key) + '=') })
}

function Test-Url([string]$u, [int]$sec) {
  try { Invoke-WebRequest -UseBasicParsing -TimeoutSec $sec -Uri $u | Out-Null; return $true } catch { return $false }
}
function Wait-Url([string]$u) {
  if ($DryRun) { return $true }
  for ($i = 0; $i -lt 90; $i++) { if (Test-Url $u 3) { return $true }; Start-Sleep -Seconds 2 }
  return $false
}

# ------------------------------------------------------------------ проверки
Step 'Проверяем Docker'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Die 'Docker не найден. Установите Docker Desktop: https://www.docker.com/products/docker-desktop/' }
if (-not $DryRun) {
  & docker info *> $null
  if ($LASTEXITCODE -ne 0) { Die 'Docker не запущен. Откройте Docker Desktop, дождитесь «Engine running» и повторите.' }
}
& docker compose version *> $null
if ($LASTEXITCODE -ne 0) { Die 'Нужен Docker Compose v2 (команда «docker compose»).' }
Say 'Docker работает.'

if (-not (Test-Path $EnvPath)) { Copy-Item (Join-Path $PSScriptRoot '.env.example') $EnvPath; Say 'Создан файл .env из .env.example.' }

# --- свой случайный секрет подписи входов: учебный из .env.example одинаков у всех, по нему можно подделать вход
$curSecret = ((Read-EnvLines) | Where-Object { $_ -match '^JWT_SECRET=' } | Select-Object -Last 1)
if ($curSecret) { $curSecret = $curSecret.Substring('JWT_SECRET='.Length) }
if (-not $curSecret -or @('local-dev-secret-please-change-0123456789abcdef', 'change-me-to-a-long-random-string-at-least-32-chars') -contains $curSecret) {
  $bytes = New-Object byte[] 32
  $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
  $rng.GetBytes($bytes); $rng.Dispose()
  Set-EnvVar 'JWT_SECRET' (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
  Say 'Создан случайный секрет подписи входов (JWT_SECRET в .env).'
}

if ($Ai -eq '') {
  Say ''
  Say 'ИИ-помощник необязателен: без него помощник отвечает по правилам, всё остальное работает так же.'
  Say 'С ИИ ответы формулирует модель с открытыми весами (Qwen2.5, Apache-2.0); скачивается один раз, 1–5 ГБ.'
  if (Ask-YesNo 'Включить ИИ-помощника? [Д/н]' $true) { $Ai = 'yes' } else { $Ai = 'no' }
}

# ------------------------------------------------------------------ без ИИ
if ($Ai -eq 'no') {
  Set-EnvVar 'ASSISTANT_LLM_BASE_URL' ''
  Remove-EnvVar 'COMPOSE_PROFILES'; Remove-EnvVar 'COMPOSE_FILE'
  Step 'Собираем и запускаем стенд (первый раз — несколько минут)'
  Run @('docker', 'compose', 'up', '-d', '--build')
  if ($script:Rc -ne 0) { Die 'Не удалось запустить контейнеры — см. сообщения выше.' }
  if (-not (Wait-Url $Url)) { Die 'Стенд не ответил за 3 минуты: docker compose ps, docker compose logs backend' }
  Step 'Готово'
  Say "Откройте $Url — помощник работает на правилах (пометка «базовый режим»)."
  Say 'Остановить: docker compose down   ·   Включить ИИ позже: .\start.ps1 -Ai yes'
  exit 0
}

# ------------------------------------------------------------------ с ИИ: выбираем вариант
Step 'Выбираем вариант ИИ под этот компьютер'
$RamGb = 0
try { $RamGb = [int]((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB) } catch { }
$VramMb = 0
if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
  try {
    $v = (& nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
    if ($v -match '(\d+)') { $VramMb = [int]$Matches[1] }
  } catch { }
}
$HostOllama = Test-Url 'http://localhost:11434/api/tags' 2

if ($HostOllama) {
  $Where = 'host'
  if ($VramMb -ge 5800) { $Def = $Full } else { $Def = $Light }
  Say 'Найден Ollama на этом компьютере — используем его (он сам задействует видеокарту).'
} elseif ($VramMb -ge 5800) {
  $Where = 'gpu'; $Def = $Full
  Say "Найдена видеокарта NVIDIA ($VramMb МБ) — Ollama в Docker с видеокартой."
} else {
  $Where = 'cpu'; $Def = $Light
  Say 'Видеокарта NVIDIA с 6 ГБ не найдена — Ollama в Docker на процессоре, лёгкая модель.'
}
if ($Model -eq '') { $Model = $Def }
Say "Модель: $Model  (память: $RamGb ГБ, видеопамять NVIDIA: $VramMb МБ)"

function Configure([string]$where, [string]$model) {
  if ($where -eq 'host') { Set-EnvVar 'ASSISTANT_LLM_BASE_URL' 'http://host.docker.internal:11434/v1' }
  else { Set-EnvVar 'ASSISTANT_LLM_BASE_URL' 'http://ollama:11434/v1' }
  Set-EnvVar 'ASSISTANT_LLM_MODEL' $model
  Set-EnvVar 'COMPOSE_PATH_SEPARATOR' ','
  if ($where -eq 'host') { Remove-EnvVar 'COMPOSE_PROFILES' } else { Set-EnvVar 'COMPOSE_PROFILES' 'llm' }
  if ($where -eq 'gpu') { Set-EnvVar 'COMPOSE_FILE' 'docker-compose.yml,docker-compose.gpu.yml' } else { Remove-EnvVar 'COMPOSE_FILE' }
}

function Pull([string]$model) {   # скачиваем с видимым прогрессом
  if ($Where -eq 'host') {
    if (Get-Command ollama -ErrorAction SilentlyContinue) { Run @('ollama', 'pull', $model) }
    elseif ($DryRun) { Say "  [команда] POST http://localhost:11434/api/pull $model" }
    else {
      Say 'Скачиваем через Ollama на компьютере (прогресс — в его окне или в трее)…'
      try { Invoke-RestMethod -Method Post -Uri 'http://localhost:11434/api/pull' -TimeoutSec 3600 -Body (@{ model = $model; stream = $false } | ConvertTo-Json) | Out-Null }
      catch { Warn "Не удалось скачать модель: $($_.Exception.Message)" }
    }
  } else {
    Run @('docker', 'compose', 'exec', 'ollama', 'ollama', 'pull', $model)
  }
}

$script:CheckOk = $false; $script:AnswerS = $null
function Check {
  if ($DryRun) { Say '  [команда] docker compose exec -T backend python -m app.llm_check'; $script:CheckOk = $true; $script:AnswerS = 5; return }
  $res = $null
  & docker compose exec -T backend python -m app.llm_check 2>&1 | ForEach-Object {
    $line = "$_"
    if ($line.StartsWith('RESULT ')) { $res = $line.Substring(7) } else { Say $line }
  }
  $script:CheckOk = $false; $script:AnswerS = $null
  if ($res) {
    $j = $res | ConvertFrom-Json
    $script:CheckOk = [bool]$j.ok
    if ($j.PSObject.Properties.Name -contains 'answerSeconds') { $script:AnswerS = [double]$j.answerSeconds }
  }
}

Configure $Where $Model
Step 'Собираем и запускаем стенд (первый раз — несколько минут)'
Run @('docker', 'compose', 'up', '-d', '--build')
if ($script:Rc -ne 0) {
  if ($Where -eq 'gpu') {
    Warn 'Docker не дал контейнеру видеокарту (нужен свежий драйвер NVIDIA и Docker Desktop с WSL 2). Запускаем на процессоре.'
    $Where = 'cpu'; $Model = $Light; Configure $Where $Model
    Run @('docker', 'compose', 'up', '-d', '--build')
    if ($script:Rc -ne 0) { Die 'Не удалось запустить контейнеры — см. сообщения выше.' }
  } else { Die 'Не удалось запустить контейнеры — см. сообщения выше.' }
}
if (-not (Wait-Url $Url)) { Die 'Стенд не ответил за 3 минуты: docker compose ps, docker compose logs backend' }

Step "Скачиваем модель $Model (один раз; дальше — из кэша)"
Pull $Model
Step 'Прогреваем модель и замеряем ответ помощника'
Check

$slow = (-not $script:CheckOk) -or ($null -ne $script:AnswerS -and $script:AnswerS -gt $SlowS)
if ($slow -and $Model -ne $Light) {
  if ($script:CheckOk) { Warn "Модель $Model на этом компьютере отвечает слишком медленно для показа (~$($script:AnswerS) с, удобно — до $SlowS с)." }
  else { Warn "Модель $Model на этом компьютере не успевает ответить (помощник ждёт её до 60 с) или недоступна." }
  if (Ask-YesNo "Переключиться на лёгкую модель $Light? [Д/н]" $true) {
    $Model = $Light; Configure $Where $Model
    Run @('docker', 'compose', 'up', '-d')
    Pull $Model; Check
  }
}

if ($Where -eq 'gpu' -and -not $DryRun) {
  $proc = (& docker compose exec -T ollama ollama ps 2>$null | Select-Object -Skip 1 -First 1)
  if ("$proc" -match 'GPU') { Say "Видеокарта задействована: $proc" } else { Warn "Модель считается не на видеокарте: $proc" }
}

Step 'Готово'
Say "Откройте $Url"
if ($script:CheckOk) {
  Say "ИИ-помощник: $Model, ответ ~$(([string]$script:AnswerS).Replace(".", ",")) с. Под ответами в чате — «ответ ИИ · цифры из системы банка»."
} else {
  Warn 'ИИ сейчас не отвечает вовремя — помощник работает на правилах. Подробности: «Демо» → «ИИ-помощник» → «Проверить».'
}
Say 'Состояние ИИ в любой момент: «Демо» → «ИИ-помощник».   Остановить: docker compose down'

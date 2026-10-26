#!/usr/bin/env bash
# Запуск стенда одной командой (Mac, Linux). Windows — start.cmd или start.ps1.
#   ./start.sh                 спросит, включать ли ИИ-помощника
#   ./start.sh --ai no         без ИИ (помощник на правилах)
#   ./start.sh --ai yes        с ИИ: сам выберет модель под этот компьютер
#   ./start.sh --model qwen2.5:7b   конкретная модель
# Что делает: создаёт .env, выбирает вариант ИИ (Ollama на компьютере → видеокарта NVIDIA → процессор),
# собирает и запускает контейнеры, скачивает и прогревает модель, замеряет скорость ответа.
set -euo pipefail
cd "$(dirname "$0")"

AI="${AI:-}"
MODEL="${MODEL:-}"
DRY_RUN="${DRY_RUN:-}"   # DRY_RUN=1 — только показать команды (для проверки скрипта)
URL="${STAND_URL:-http://localhost:8080}"
LIGHT="qwen2.5:1.5b"
FULL="qwen2.5:7b"
SLOW_S=20   # дольше — на показе неудобно, предлагаем модель полегче

while [ $# -gt 0 ]; do
  case "$1" in
    --ai) AI="$2"; shift 2 ;;
    --model) MODEL="$2"; shift 2 ;;
    -h|--help) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Неизвестный параметр: $1 (см. ./start.sh --help)"; exit 2 ;;
  esac
done

say()  { printf '%s\n' "$*"; }
step() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m! %s\033[0m\n' "$*"; }
die()  { printf '\033[31m✗ %s\033[0m\n' "$*"; exit 1; }
run()  { if [ -n "$DRY_RUN" ]; then say "  [команда] $*"; else "$@"; fi; }
yes_no() { # $1 — вопрос, $2 — ответ по умолчанию (y/n); без терминала — ответ по умолчанию
  local a=""
  if [ -t 0 ]; then read -r -p "$1 " a || a=""; fi
  a="$(printf '%s' "${a:-$2}" | tr '[:upper:]' '[:lower:]')"
  case "$a" in y|yes|д|да) return 0 ;; n|no|н|нет) return 1 ;; *) [ "$2" = y ] ;; esac
}

# --- .env: ключ=значение (заменяет и раскомментированную, и закомментированную строку, остальное не трогает)
set_env() {
  local key="$1" val="$2" tmp; tmp="$(mktemp)"
  awk -v k="$key" -v v="$val" '
    BEGIN { done = 0 }
    $0 ~ "^[#[:space:]]*" k "=" { if (!done) { print k "=" v; done = 1 }; next }
    { print }
    END { if (!done) print k "=" v }' .env > "$tmp" && mv "$tmp" .env
}
unset_env() { local key="$1" tmp; tmp="$(mktemp)"; grep -v "^${key}=" .env > "$tmp" || true; mv "$tmp" .env; }

wait_url() {
  [ -n "$DRY_RUN" ] && return 0
  for _ in $(seq 1 90); do curl -fsS -m 3 "$1" >/dev/null 2>&1 && return 0; sleep 2; done; return 1
}

# ------------------------------------------------------------------ проверки
step "Проверяем Docker"
command -v docker >/dev/null 2>&1 || die "Docker не найден. Установите Docker Desktop: https://www.docker.com/products/docker-desktop/"
[ -n "$DRY_RUN" ] || docker info >/dev/null 2>&1 || die "Docker не запущен. Откройте Docker Desktop и повторите."
docker compose version >/dev/null 2>&1 || die "Нужен Docker Compose v2 (команда «docker compose»)."
say "Docker работает."

[ -f .env ] || { cp .env.example .env; say "Создан файл .env из .env.example."; }

# --- свой случайный секрет подписи входов: учебный из .env.example одинаков у всех, по нему можно подделать вход
cur_secret="$(grep -E '^JWT_SECRET=' .env | tail -n1 | cut -d= -f2-)"
case "$cur_secret" in
  ""|local-dev-secret-please-change-0123456789abcdef|change-me-to-a-long-random-string-at-least-32-chars)
    if command -v openssl >/dev/null 2>&1; then new_secret="$(openssl rand -hex 32)"
    else new_secret="$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n')"; fi
    set_env JWT_SECRET "$new_secret"
    say "Создан случайный секрет подписи входов (JWT_SECRET в .env)."
    ;;
esac

if [ -z "$AI" ]; then
  say ""
  say "ИИ-помощник необязателен: без него помощник отвечает по правилам, всё остальное работает так же."
  say "С ИИ ответы формулирует модель с открытыми весами (Qwen2.5, Apache-2.0); скачивается один раз, 1–5 ГБ."
  if yes_no "Включить ИИ-помощника? [Д/н]" y; then AI=yes; else AI=no; fi
fi

# ------------------------------------------------------------------ без ИИ
if [ "$AI" = "no" ]; then
  set_env ASSISTANT_LLM_BASE_URL ""
  unset_env COMPOSE_PROFILES; unset_env COMPOSE_FILE
  step "Собираем и запускаем стенд (первый раз — несколько минут)"
  run docker compose up -d --build
  wait_url "$URL" || die "Стенд не ответил за 3 минуты: docker compose ps, docker compose logs backend"
  step "Готово"
  say "Откройте $URL — помощник работает на правилах (пометка «базовый режим»)."
  say "Остановить: docker compose down   ·   Включить ИИ позже: ./start.sh --ai yes"
  exit 0
fi

# ------------------------------------------------------------------ с ИИ: выбираем вариант
step "Выбираем вариант ИИ под этот компьютер"
OS="$(uname -s)"; ARCH="$(uname -m)"
RAM_GB=0
if [ "$OS" = "Darwin" ]; then RAM_GB=$(( $(sysctl -n hw.memsize) / 1073741824 ))
elif [ -r /proc/meminfo ]; then RAM_GB=$(( $(awk '/MemTotal/ {print $2}' /proc/meminfo) / 1048576 )); fi
VRAM_MB=0
if command -v nvidia-smi >/dev/null 2>&1; then
  VRAM_MB="$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -dc '0-9')"
  VRAM_MB="${VRAM_MB:-0}"
fi
HOST_OLLAMA=""
curl -fsS -m 2 http://localhost:11434/api/tags >/dev/null 2>&1 && HOST_OLLAMA=1

if [ -n "$HOST_OLLAMA" ]; then
  WHERE=host
  if { [ "$OS" = "Darwin" ] && [ "$ARCH" = "arm64" ] && [ "$RAM_GB" -ge 16 ]; } || [ "$VRAM_MB" -ge 5800 ]; then DEF="$FULL"; else DEF="$LIGHT"; fi
  say "Найден Ollama на этом компьютере — используем его (он сам задействует видеокарту / Apple Silicon)."
elif [ "$VRAM_MB" -ge 5800 ]; then
  WHERE=gpu; DEF="$FULL"
  say "Найдена видеокарта NVIDIA (${VRAM_MB} МБ) — Ollama в Docker с видеокартой."
else
  WHERE=cpu; DEF="$LIGHT"
  say "Видеокарта NVIDIA не найдена — Ollama в Docker на процессоре, лёгкая модель."
  if [ "$OS" = "Darwin" ]; then
    warn "На Mac Docker не видит видеокарту Apple. Быстрее: установите Ollama с https://ollama.com, запустите его и повторите ./start.sh"
  fi
fi
MODEL="${MODEL:-$DEF}"
say "Модель: $MODEL  (память: ${RAM_GB} ГБ, видеопамять NVIDIA: ${VRAM_MB} МБ)"

configure() { # $1 — вариант (host|gpu|cpu), $2 — модель
  set_env ASSISTANT_LLM_BASE_URL "$( [ "$1" = host ] && echo "http://host.docker.internal:11434/v1" || echo "http://ollama:11434/v1" )"
  set_env ASSISTANT_LLM_MODEL "$2"
  set_env COMPOSE_PATH_SEPARATOR ","
  if [ "$1" = host ]; then unset_env COMPOSE_PROFILES; else set_env COMPOSE_PROFILES llm; fi
  if [ "$1" = gpu ]; then set_env COMPOSE_FILE "docker-compose.yml,docker-compose.gpu.yml"; else unset_env COMPOSE_FILE; fi
}

pull() { # скачиваем с видимым прогрессом
  local tty=""; [ -t 1 ] || tty="-T"
  if [ "$WHERE" = host ]; then
    if command -v ollama >/dev/null 2>&1; then run ollama pull "$1"
    else run curl -fsS http://localhost:11434/api/pull -d "{\"model\":\"$1\",\"stream\":false}"; fi
  else
    run docker compose exec $tty ollama ollama pull "$1"
  fi
}

CHECK_OK=""; ANSWER_S=""
check() {
  [ -n "$DRY_RUN" ] && { say "  [команда] docker compose exec -T backend python -m app.llm_check"; CHECK_OK=true; ANSWER_S=5; return; }
  local res="" line
  # вывод проверки — сразу на экран (прогрев может идти минуты), строку RESULT — себе
  while IFS= read -r line; do
    case "$line" in RESULT\ *) res="${line#RESULT }" ;; *) say "$line" ;; esac
  done < <(docker compose exec -T backend python -m app.llm_check 2>&1 || true)
  CHECK_OK="$(printf '%s' "$res" | grep -o '"ok": [a-z]*' | awk '{print $2}')"
  ANSWER_S="$(printf '%s' "$res" | grep -o '"answerSeconds": [0-9.]*' | awk '{print $2}')"
}

configure "$WHERE" "$MODEL"
step "Собираем и запускаем стенд (первый раз — несколько минут)"
if ! run docker compose up -d --build; then
  if [ "$WHERE" = gpu ]; then
    warn "Docker не дал контейнеру видеокарту (нужен NVIDIA Container Toolkit / Docker Desktop с WSL 2). Запускаем на процессоре."
    WHERE=cpu; MODEL="$LIGHT"; configure cpu "$MODEL"; run docker compose up -d --build
  else
    die "Не удалось запустить контейнеры — см. сообщения выше."
  fi
fi
wait_url "$URL" || die "Стенд не ответил за 3 минуты: docker compose ps, docker compose logs backend"

step "Скачиваем модель $MODEL (один раз; дальше — из кэша)"
pull "$MODEL"
step "Прогреваем модель и замеряем ответ помощника"
check

slow=""
if [ "$CHECK_OK" != "true" ]; then slow=1
elif [ -n "$ANSWER_S" ] && awk "BEGIN{exit !($ANSWER_S > $SLOW_S)}"; then slow=1; fi
if [ -n "$slow" ] && [ "$MODEL" != "$LIGHT" ]; then
  if [ "$CHECK_OK" = "true" ]; then warn "Модель $MODEL на этом компьютере отвечает слишком медленно для показа (~${ANSWER_S/./,} с, удобно — до ${SLOW_S} с)."
  else warn "Модель $MODEL на этом компьютере не успевает ответить (помощник ждёт её до 60 с) или недоступна."; fi
  if yes_no "Переключиться на лёгкую модель $LIGHT? [Д/н]" y; then
    MODEL="$LIGHT"; configure "$WHERE" "$MODEL"
    run docker compose up -d
    pull "$MODEL"; check
  fi
fi

if [ "$WHERE" = gpu ] && [ -z "$DRY_RUN" ]; then
  proc="$(docker compose exec -T ollama ollama ps 2>/dev/null | awk 'NR==2' || true)"
  case "$proc" in *GPU*) say "Видеокарта задействована: $proc" ;; *) warn "Модель считается не на видеокарте: ${proc:-нет данных}" ;; esac
fi

step "Готово"
say "Откройте $URL"
if [ "$CHECK_OK" = "true" ]; then
  say "ИИ-помощник: $MODEL, ответ ~${ANSWER_S/./,} с. Под ответами в чате — «ответ ИИ · цифры из системы банка»."
else
  warn "ИИ сейчас не отвечает вовремя — помощник работает на правилах. Подробности: «Демо» → «ИИ-помощник» → «Проверить»."
fi
say "Состояние ИИ в любой момент: «Демо» → «ИИ-помощник».   Остановить: docker compose down"

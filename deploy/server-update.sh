#!/usr/bin/env bash
#
# awg-easy (панель управления) — обновление на VPS: pull :edge → пересоздание
# контейнера → проверки → минимальная диагностика. Идемпотентен.
# Данные (wg-easy.db + конфиги /etc/wireguard) — в volume, скрипт их не трогает.
#
# Положить рядом с docker-compose.yml на сервере (или указать каталог):
#   bash server-update.sh
#   AWG_COMPOSE_DIR=/etc/docker/containers/awg-easy bash server-update.sh
#
set -euo pipefail
trap 'printf "[ERROR] %s (строка %s)\n" "$BASH_COMMAND" "$LINENO" >&2' ERR

log()  { printf '\n=== %s\n' "$*"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '[WARN] %s\n' "$*" >&2; }
die()  { printf '[ERROR] %s\n' "$*" >&2; exit 1; }

if [ "$(id -u)" -ne 0 ]; then exec sudo bash "${BASH_SOURCE[0]}" "$@"; fi
command -v docker >/dev/null 2>&1 || die "Docker не найден."
if ! command -v curl >/dev/null 2>&1; then
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq curl >/dev/null 2>&1 || die "Нужен curl для проверок (поставьте вручную)."
fi

# --- Каталог со стеком и compose-файл ---------------------------------------
COMPOSE_FILE=""
for d in "${AWG_COMPOSE_DIR:-}" "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)" /etc/docker/containers/awg-easy; do
  [ -n "$d" ] || continue
  for f in docker-compose.yml compose.yml compose.yaml; do
    if [ -f "$d/$f" ]; then COMPOSE_FILE="$d/$f"; break 2; fi
  done
done
[ -n "$COMPOSE_FILE" ] || die "Не найден docker-compose.yml (положите скрипт рядом или задайте AWG_COMPOSE_DIR)."
cd "$(dirname "$COMPOSE_FILE")"
compose() { docker compose -f "$COMPOSE_FILE" "$@"; }
info "Compose: $COMPOSE_FILE"

# Порт панели из маппинга compose-файла (хост:51821), по умолчанию 51821.
PORT_RAW="$(grep -oE '[^0-9.]+[0-9]+:51821' "$COMPOSE_FILE" 2>/dev/null | head -n1 | tr -cd '0-9' || true)"
PORT="${PORT_RAW%51821}"
PORT="${PORT:-${AWG_PANEL_PORT:-51821}}"

DISK_BEFORE="$(df -h / | awk 'NR==2 {print $4 " свободно (" $5 ")"}')"
IMAGE="$(compose config --images 2>/dev/null | grep awg-easy | head -n1)"
[ -n "$IMAGE" ] || die "В $COMPOSE_FILE не найден образ awg-easy. Проверьте, что используется тег :edge (не :latest — там только релизы)."
DIGEST_BEFORE="$(docker image inspect "$IMAGE" -f '{{index .RepoDigests 0}}' 2>/dev/null || echo '-')"

fail_diag() {
  warn "Диагностика:"
  compose ps >&2 || true
  docker inspect "$(compose ps -aq | head -n1)" -f 'State: {{.State.Status}} ExitCode: {{.State.ExitCode}} OOMKilled: {{.State.OOMKilled}}' >&2 2>/dev/null || true
  compose logs --tail 40 >&2 || true
  die "$*"
}

# --- Шаг 1. Системные пакеты (best-effort) -----------------------------------
log "Шаг 1. Системные пакеты"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get upgrade -y -qq -o DPkg::Lock::Timeout=120 \
  && info "Пакеты обновлены." || warn "apt пропущен (сеть/lock) — не критично."
[ -f /var/run/reboot-required ] && warn "Требуется перезагрузка (/var/run/reboot-required)."

# --- Шаг 2. Образ -------------------------------------------------------------
log "Шаг 2. Pull образа"
compose pull
DIGEST_AFTER="$(docker image inspect "$IMAGE" -f '{{index .RepoDigests 0}}' 2>/dev/null || echo '-')"
if [ "$DIGEST_BEFORE" = "$DIGEST_AFTER" ]; then
  info "Образ уже актуален: ${DIGEST_AFTER##*:}"
else
  info "Digest: ${DIGEST_BEFORE##*:} → ${DIGEST_AFTER##*:}"
fi

# --- Шаг 3. Пересоздание контейнера -------------------------------------------
log "Шаг 3. docker compose up -d"
compose up -d
CID="$(compose ps -q | head -n1)"
[ -n "$CID" ] || fail_diag "Контейнер не поднялся."
for _ in $(seq 1 60); do
  ST="$(docker inspect -f '{{.State.Status}}' "$CID" 2>/dev/null || echo missing)"
  [ "$ST" = "running" ] && break
  { [ "$ST" = "exited" ] || [ "$ST" = "dead" ] || [ "$ST" = "missing" ]; } && fail_diag "Контейнер завершился (status: $ST)."
  sleep 2
done
[ "${ST:-}" = "running" ] || fail_diag "Контейнер не перешёл в running за 120 с."

# --- Шаг 4. Панель отвечает + версия -------------------------------------------
log "Шаг 4. Проверка панели (http://127.0.0.1:$PORT)"
VERSION=""
CODE="000"
for _ in $(seq 1 45); do
  BODY="$(curl -s -m 5 "http://127.0.0.1:$PORT/api/information" 2>/dev/null || true)"
  VERSION="$(printf '%s' "$BODY" | sed -nE 's/.*"currentRelease":"([^"]+)".*/\1/p')"
  [ -n "$VERSION" ] && { CODE=200; break; }
  sleep 2
done
[ "$CODE" = "200" ] || { CODE="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$PORT/" 2>/dev/null || echo 000)"; fail_diag "Панель не отдала /api/information за 90 с (главная страница отвечает HTTP $CODE — сервер жив, но API/БД могут быть не готовы)."; }
info "Панель отвечает, версия панели: ${VERSION:-?}"

# --- Шаг 5. Диагностика (не фатальная) ------------------------------------------
log "Шаг 5. Диагностика"
MIG_ERR="$(docker logs --since 3m "$CID" 2>&1 | grep -Ei 'H3Error|no such table|database is locked|failed to (run|apply).*migration' | head -5 || true)"
if [ -n "$MIG_ERR" ]; then
  printf '%s\n' "$MIG_ERR" | sed 's/^/    /' >&2
  fail_diag "Ошибки БД/миграций в свежих логах — НЕ удаляйте wg-easy.db, пришлите вывод выше."
fi
info "Ошибок БД/миграций в последних 3 мин нет."
if docker exec "$CID" sh -c 'awg show wg0 >/dev/null 2>&1'; then
  info "wg0 поднят."
else
  warn "wg0 ещё не виден — в первые минуты после старта это нормально (userspace-демон поднимается отдельно); проверьте позже: docker exec $CID awg show wg0"
fi

# --- Шаг 6. Уборка ------------------------------------------------------------
log "Шаг 6. Очистка"
docker image prune -f >/dev/null 2>&1 || true   # только dangling: чужие образы не трогаем
apt-get clean 2>/dev/null || true

DISK_AFTER="$(df -h / | awk 'NR==2 {print $4 " свободно (" $5 ")"}')"
log "Готово"
info "Образ:  ${IMAGE} @ ${DIGEST_AFTER##*:}"
info "Панель: версия ${VERSION:-?}, HTTP $CODE, http://<сервер>:$PORT"
info "wg0:    $(docker exec "$CID" sh -c 'awg show wg0 2>/dev/null | head -n1' || echo 'не проверен')"
info "Диск:   $DISK_BEFORE → $DISK_AFTER"
info "Статус: $(compose ps --format '{{.Name}}: {{.Status}}' | tr '\n' ' ')"

#!/usr/bin/env bash
# FeeJBot on Rakazo v0.49.0: rolling release beside the live version, one step per call.
#   release.sh load | preflight | dump | migrate | web | supervisor | api | worker | verify
#   release.sh back    old image again, same rolling way; the database stays as it is
#   release.sh status
# Never touches caddy (it also serves BH54), postgres or bot computers. Prints no settings.
set -Eeuo pipefail; umask 077
W="$(cd "$(dirname "$0")" && pwd)"; R="${RAKAZO_RELEASE_ROOT:-$HOME/rakazo}"; O="${RAKAZO_CONFIG_DIR:-$HOME/.config/rakazo}"; COMPOSE_PROJECT="${COMPOSE_PROJECT:-compose}"; DISK_MIN_MIB="${DISK_MIN_MIB:-12000}"; ARCHIVE_ROOT="${RAKAZO_ARCHIVE_ROOT:-$W}"
NEW_FILE=compose.feej-1230.yml; OLD_FILE=compose.feej-1228.yml; OLD=rakazo/app:feej-7e16c5e58
NEW="$(sed -n 's/^x-img: &img //p' "$W/$NEW_FILE")"; CIMG="$(sed -n 's/^ *RAKAZO_COMPUTER_IMAGE: *//p' "$W/$NEW_FILE")"
IMAGE_IDS_FILE="${IMAGE_IDS_FILE:-$W/IMAGE_IDS}"
FILE=$NEW_FILE; [[ "${1:-}" == back ]] && FILE=$OLD_FILE
log() { echo "[$(date +%FT%T)] $*" | tee -a "$W/release.log" >&2; }
gate() { local a; a="$(awk '/MemAvailable/{print $2}' /proc/meminfo)"; ((a >= $2)) || { log "STOP before $1: ${a} kB available, need $2. Nothing changed."; exit 2; }; }
compose() {
  local limit="$1"; shift
  timeout --kill-after=30s "$limit" docker compose -p "$COMPOSE_PROJECT" --env-file "$R/.env" -f "$R/infra/compose/docker-compose.prod.yml" \
    -f "$R/infra/compose/docker-compose.prod.docker.yml" -f "$O/compose.local.yml" -f "$O/$FILE" "$@"
}
public_ok() { local h scheme; h="${RAKAZO_HOST:-$(sed -n 's/^RAKAZO_HOST=//p' "$R/.env" | tail -n 1 | tr -d '"\r')}"; scheme="${RAKAZO_HOST_SCHEME:-https}"; curl -fsS --max-time 15 "${scheme}://${h}/health" >/dev/null; }
state() { docker inspect --format '{{.RestartCount}} {{.State.Status}}{{if .State.Health}} {{.State.Health.Status}}{{end}}' "$1"; }
healthy() {
  local s="" end=$((SECONDS + 300))
  while ((SECONDS < end)); do
    s="$(state "$1")"
    case "$s" in "0 running healthy" | "0 running") return 0 ;; "0 running starting" | "0 created"*) sleep 2 ;; *) break ;; esac
  done
  log "Container ${1:0:12} is not healthy (${s:-unknown})"; return 1
}
slots() {
  docker ps -aq --no-trunc --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" --filter "label=com.docker.compose.service=$1" --filter label=com.docker.compose.oneoff=False ${2:+--filter "status=$2"}
}
# A draining container still runs but has restart policy "no".
live() {
  local ids; ids="$(slots "$1" running)"
  [[ -z "$ids" ]] || docker inspect --format '{{.Id}} {{.HostConfig.RestartPolicy.Name}}' $ids | awk '$2 != "no" { print $1 }'
}
image_of() { docker inspect --format '{{.Config.Image}}' "$1"; }
want() { [[ "$FILE" == "$NEW_FILE" ]] && echo "$NEW" || echo "$OLD"; }
expected_image_id() { awk -v k="$1" '$1 == k { print $2; found=1 } END { if (!found) exit 1 }' "$IMAGE_IDS_FILE"; }
check_image_names() {
  [[ "$NEW" =~ ^rakazo/app:feej-[0-9a-f]{9}$ ]] || { log "App image must be a commit tag"; return 1; }
  [[ "$CIMG" =~ ^rakazo/computer:feej-[0-9a-f]{9}$ ]] || { log "Computer image must be a commit tag"; return 1; }
}
check_image_ids() {
  [[ -r "$IMAGE_IDS_FILE" ]] || { log "Missing image identity record: $IMAGE_IDS_FILE"; return 1; }
  local app_id computer_id actual
  app_id="$(expected_image_id app)" && computer_id="$(expected_image_id computer)" || { log "Image identity record must contain app and computer"; return 1; }
  [[ "$app_id" =~ ^sha256:[0-9a-f]{64}$ && "$computer_id" =~ ^sha256:[0-9a-f]{64}$ ]] || { log "Image identity record is malformed"; return 1; }
  actual="$(docker image inspect "$NEW" --format '{{.Id}}')"; [[ "$actual" == "$app_id" ]] || { log "App image identity differs from IMAGE_IDS"; return 1; }
  actual="$(docker image inspect "$CIMG" --format '{{.Id}}')"; [[ "$actual" == "$computer_id" ]] || { log "Computer image identity differs from IMAGE_IDS"; return 1; }
}
# Starts one container beside the live one, waits for its health check, prints its id.
beside() {
  local s="$1" all new retained c; all="$(slots "$s")"
  retained="$(for c in $(slots "$s" exited); do
    if [[ "$(docker inspect --format '{{.Config.Image}} {{.HostConfig.RestartPolicy.Name}}' "$c")" == "$(want) no" ]]; then echo "$c"; break; fi
  done)"
  if [[ -n "$retained" ]]; then
    new="$retained"; docker update --restart unless-stopped "$new" >/dev/null
  else
    for c in $all; do
      [[ "$(image_of "$c")" != "$(want)" ]] || { log "STOP: $s ${c:0:12} is not a reusable stopped slot"; return 1; }
    done
    compose 5m up -d --no-deps --no-recreate --no-start --no-build --pull never --scale "$s=$(($(wc -w <<<"$all") + 1))" "$s" >>"$W/compose.log" 2>&1
    # --no-start creates a stopped slot; it must never count as live in verify.
    new="$(slots "$s" created)"
  fi
  [[ "$(wc -w <<<"$new")" == 1 && "$(image_of "$new")" == "$(want)" ]] || { log "Expected one new $s on $(want), got: ${new:-none}"; return 1; }
  log "Starting $s ${new:0:12} beside the live one"
  if ! timeout 5m docker start "$new" >/dev/null || ! healthy "$new" || ! drain_ready "$s" "$new"; then
    docker logs --tail 5 "$new" 2>&1 | cut -c1-300 >>"$W/release.log"
    docker update --restart no "$new" >/dev/null || true; docker stop --time 30 "$new" >/dev/null || true
    log "The new $s failed and was retained stopped; the live one keeps serving"; return 1
  fi
  echo "$new"
}
drain_ready() {
  case "$1" in
    worker) docker exec "$2" node -e 'process.exit(process.env.RUN_DRAIN_ENABLED === "true" ? 0 : 1)' || { log "STOP: worker ${2:0:12} cannot drain active turns"; return 1; } ;;
    api) [[ "$(docker inspect --format '{{index .Config.Labels "org.rakazo.run-drain-signal"}}' "$2")" == SIGUSR2 ]] || { log "STOP: api ${2:0:12} does not advertise SIGUSR2 drain"; return 1; } ;;
  esac
}
drain() { docker update --restart no "$1" >/dev/null; docker kill --signal "$2" "$1" >/dev/null; }
roll() { # service memory-needed
  local s="$1" old new c; gate "$s" "$2"; old="$(live "$s")"
  for c in $old; do
    drain_ready "$s" "$c"
    [[ "$(image_of "$c")" != "$(want)" ]] || { log "$s already runs $(want)"; return 0; }
  done
  new="$(beside "$s")" || exit 1
  public_ok || { log "Public health failed with both $s running; retaining the new one stopped"; docker update --restart no "$new" >/dev/null; docker stop --time 30 "$new" >/dev/null; exit 1; }
  for c in $old; do
    case "$s" in
      # SIGUSR2: takes no new requests, lets its chat turns end, then exits.
      api) drain "$c" SIGUSR2; timeout 360 docker wait "$c" >/dev/null || log "Old api ${c:0:12} still finishes its turns beside the new one" ;;
      # SIGTERM: takes no new jobs and finishes running ones, for up to 50 minutes.
      worker) drain "$c" SIGTERM; log "Old worker ${c:0:12} finishes its jobs, then exits" ;;
      web) docker update --restart no "$c" >/dev/null; docker stop --time 30 "$c" >/dev/null ;;
    esac
  done
  log "$s now runs $(want)"
}
supervisor() {
  gate supervisor 700000; check_image_ids
  local old new c; old="$(live supervisor)"
  for c in $old; do [[ "$(image_of "$c")" != "$(want)" ]] || { log "supervisor already runs $(want)"; return 0; }; done
  new="$(beside supervisor)" || exit 1
  public_ok || { log "Public health failed with both supervisor instances; retaining the new one stopped"; docker update --restart no "$new" >/dev/null; docker stop --time 30 "$new" >/dev/null; exit 1; }
  for c in $old; do docker update --restart no "$c" >/dev/null; docker stop --time 30 "$c" >/dev/null; done
  log "supervisor now runs $(image_of "$new")"
}

case "${1:-status}" in
  preflight)
    cp -n "$W/$NEW_FILE" "$O/$NEW_FILE"; cmp "$W/$NEW_FILE" "$O/$NEW_FILE"; docker image inspect "$OLD" >/dev/null; check_image_names; check_image_ids
    ! grep -qE '^(STRIPE_SECRET_KEY|BILLING_CONFIGURATION|BILLING_EMULATOR[A-Z_]*|EMAIL_COPY_DIR)=.+' "$R/.env" || { log "A billing or mail-copy setting is set: read RELEASE.md, Settings"; exit 1; }
    for s in api worker web supervisor migrate; do i="$(compose 1m config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"][sys.argv[1]]["image"])' "$s")"; [[ "$i" == "$NEW" ]] || { log "$s would run $i"; exit 1; }; done
    (($(df -Pk /var/lib/docker | awk 'NR==2{print int($4/1024)}') >= DISK_MIN_MIB)) || { log "Less than ${DISK_MIN_MIB} MiB free"; exit 1; }
    for s in api worker; do
      ids="$(live "$s")"; [[ -n "$ids" ]] || { log "BAD $s: zero running instances"; exit 1; }
      for c in $ids; do drain_ready "$s" "$c"; done
    done
    public_ok; gate preflight 1100000; log "preflight OK" ;;
  load)
    if [[ -r "$W/SHA256SUMS" ]]; then (cd "$W" && sha256sum -c SHA256SUMS); fi
    for f in app computer; do
      if [[ -r "$ARCHIVE_ROOT/$f.tar.zst" ]]; then zstd -dc "$ARCHIVE_ROOT/$f.tar.zst" | docker load
      elif [[ -r "$ARCHIVE_ROOT/$f.tar" ]]; then docker load -i "$ARCHIVE_ROOT/$f.tar"
      else log "Missing $f image archive in $ARCHIVE_ROOT"; exit 1
      fi
    done
    check_image_ids
    docker run --rm --network none --entrypoint bash "$NEW" infra/compose/check-native-addons.sh >/dev/null; docker image inspect "$CIMG" --format 'computer {{.Id}}'; log "images loaded" ;;
  dump)
    check_image_ids
    pg="$(compose 1m ps -q postgres)"; [[ -n "$pg" ]] || { log "No postgres instance"; exit 1; }
    docker exec "$pg" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' >"$W/prerelease.dump"
    [[ "$(head -c 5 "$W/prerelease.dump")" == PGDMP && $(stat -c %s "$W/prerelease.dump") -ge "${DUMP_MIN_BYTES:-200000000}" ]] || { log "Dump looks wrong"; exit 1; }
    docker exec -i "$pg" pg_restore -l <"$W/prerelease.dump" | grep -c 'TABLE DATA' >/dev/null; (cd "$W" && sha256sum prerelease.dump >prerelease.dump.sha256); log "dump OK, $(du -h "$W/prerelease.dump" | cut -f1)" ;;
  migrate)
    [[ -s "$W/prerelease.dump" ]]; gate migrate 1100000; check_image_ids
    # The old image's own list: anything it did not have and that drops old data stays held, however often this runs.
    list="$(docker run --rm --network none --entrypoint sh "$OLD" -c 'ls /app/packages/db/prisma/migrations | grep -v lock' | paste -sd,)"
    compose 15m run --rm -T --no-deps --pull never -e "RAKAZO_DEPLOYED_MIGRATIONS=$list" migrate >"$W/migrate.log" 2>&1 || { log "MIGRATE FAILED; the live version still serves"; tail -5 "$W/migrate.log" | cut -c1-300; exit 1; }
    grep -E 'Holding|Runtime login|applied' "$W/migrate.log" | cut -c1-600; public_ok; log "migrate OK, old version still healthy" ;;
  api) check_image_ids; roll api 1100000 ;; web) check_image_ids; roll web 500000 ;; worker) check_image_ids; roll worker 1000000 ;; supervisor) supervisor ;;
  verify)
    check_image_ids
    for _ in $(seq "${VERIFY_ROUNDS:-12}"); do
      sleep "${VERIFY_SLEEP:-10}"
      for s in api web worker supervisor; do
        ids="$(live "$s")"; [[ -n "$ids" ]] || { log "BAD $s: zero running instances"; exit 1; }
        for c in $ids; do [[ "$(state "$c")" == "0 running healthy" && "$(image_of "$c")" == "$NEW" ]] || { log "BAD $s ${c:0:12}: $(state "$c") $(image_of "$c")"; exit 1; }; done
      done
      public_ok
    done
    log "two minutes healthy" ;;
  back) check_image_ids; local_order="${RELEASE_BACK_ORDER:-worker api web supervisor}"; for s in $local_order; do if [[ $s == supervisor ]]; then supervisor; else roll "$s" 900000; fi; done; log "back on $OLD" ;;
  status) docker ps -a --filter label=com.docker.compose.project="$COMPOSE_PROJECT" --format '{{.Names}} {{.Image}} {{.Status}}'; docker ps --filter name=rakazo-bot- --format '{{.Names}} {{.Image}} {{.Status}}' ;;
  *) sed -n 2,7p "$0"; exit 64 ;;
esac

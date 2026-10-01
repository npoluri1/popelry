#!/usr/bin/env bash
#
# verify-stages.sh — exercise Stages 0-5 across every surface in one command.
#
#   bash scripts/verify-stages.sh                 # default: stage0 + tests + smoke
#   bash scripts/verify-stages.sh --all           # everything that can run here
#   bash scripts/verify-stages.sh --stage0 --tests
#   bash scripts/verify-stages.sh --docker        # full stack in containers + e2e
#   bash scripts/verify-stages.sh --build         # production builds (web, apk, wear)
#   bash scripts/verify-stages.sh --expo          # React Native / Expo checks
#   bash scripts/verify-stages.sh --emulator      # phone + Wear AVDs, install & launch
#
# Options:
#   --stage0      contracts, i18n, secrets (gitleaks), terraform
#   --tests       every unit suite: backend, ai, web, admin, mobile-rn, flutter,
#                 watch-apple (Swift), watch-wear (Kotlin)
#   --backend     backend suite only (Docker Maven, no local JDK needed)
#   --smoke       start the AI platform standalone and run the intake smoke test
#   --docker      bring up the full stack in Docker, run smoke + backend suite
#   --build       production builds: Next web/admin, Flutter web + release APK,
#                 Wear debug APK
#   --expo        React Native: typecheck, tests, web export
#   --emulator    create/launch Android phone + Wear OS emulators, install and
#                 launch the APKs (add --install-images to download system images)
#   --watch       the two watch suites only (Swift via Docker, Kotlin via Gradle)
#   --all         everything above
#   --keep        (with --docker) leave the stack running when done
#   --install-images  (with --emulator) download Android/Wear system images
#   -h|--help     this text
#
# Exit code is non-zero if any selected check FAILs. Checks whose toolchain is
# absent are reported SKIP, not FAIL, so the script is honest on any machine.

set -uo pipefail   # deliberately no -e: one failing suite must not hide the rest

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

SEL_STAGE0=0; SEL_TESTS=0; SEL_BACKEND=0; SEL_SMOKE=0; SEL_DOCKER=0
SEL_BUILD=0; SEL_EXPO=0; SEL_EMULATOR=0; SEL_WATCH=0
KEEP=0; INSTALL_IMAGES=0
ANY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --stage0)   SEL_STAGE0=1; ANY=1 ;;
    --tests)    SEL_TESTS=1; ANY=1 ;;
    --backend)  SEL_BACKEND=1; ANY=1 ;;
    --smoke)    SEL_SMOKE=1; ANY=1 ;;
    --docker)   SEL_DOCKER=1; ANY=1 ;;
    --build)    SEL_BUILD=1; ANY=1 ;;
    --expo)     SEL_EXPO=1; ANY=1 ;;
    --emulator) SEL_EMULATOR=1; ANY=1 ;;
    --watch)    SEL_WATCH=1; ANY=1 ;;
    --keep)     KEEP=1 ;;
    --install-images) INSTALL_IMAGES=1 ;;
    --all)
      SEL_STAGE0=1; SEL_TESTS=1; SEL_SMOKE=1; SEL_DOCKER=1
      SEL_BUILD=1; SEL_EXPO=1; SEL_EMULATOR=1; SEL_WATCH=1; ANY=1 ;;
    -h|--help)  sed -n '2,40p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done

if [ "$ANY" -eq 0 ]; then
  SEL_STAGE0=1; SEL_TESTS=1; SEL_SMOKE=1
fi

# ---------------------------------------------------------------------------
# Output helpers
# ---------------------------------------------------------------------------
C_RESET=$'\033[0m'; C_CYAN=$'\033[36m'; C_GREEN=$'\033[32m'
C_RED=$'\033[31m'; C_YELLOW=$'\033[33m'; C_BOLD=$'\033[1m'

RESULT_STATUS=(); RESULT_LABEL=()
PASS=0; FAIL=0; SKIP=0

record() { # record <PASS|FAIL|SKIP> <label>
  RESULT_STATUS+=("$1"); RESULT_LABEL+=("$2")
  case "$1" in PASS) PASS=$((PASS+1));; FAIL) FAIL=$((FAIL+1));; SKIP) SKIP=$((SKIP+1));; esac
}

section() { printf '\n%s=== %s ===%s\n' "$C_BOLD" "$1" "$C_RESET"; }

run_sh() { # run_sh <label> <shell command>
  local label="$1" cmd="$2"
  printf '\n%s▶ %s%s\n' "$C_CYAN" "$label" "$C_RESET"
  if bash -c "$cmd"; then
    printf '%s  ✓ PASS%s\n' "$C_GREEN" "$C_RESET"; record PASS "$label"
  else
    printf '%s  ✗ FAIL%s\n' "$C_RED" "$C_RESET"; record FAIL "$label"
  fi
}

skip() { printf '\n%s▶ %s%s\n%s  – SKIP: %s%s\n' "$C_CYAN" "$1" "$C_RESET" "$C_YELLOW" "$2" "$C_RESET"; record SKIP "$1"; }

have() { command -v "$1" >/dev/null 2>&1; }

# Windows path (/d/tools/x) -> Windows form (D:\tools\x) for tools that need it.
to_win() {
  local p="$1"
  case "$p" in
    /[a-zA-Z]/*) p="$(printf '%s' "${p:1:1}" | tr 'a-z' 'A-Z'):${p:2}" ;;
  esac
  printf '%s' "$p" | sed 's#/#\\#g'
}

# ---------------------------------------------------------------------------
# Environment detection (override any of these before running)
# ---------------------------------------------------------------------------
: "${FLUTTER_BIN:=$(command -v flutter 2>/dev/null || true)}"
[ -z "$FLUTTER_BIN" ] && [ -x "/d/tools/flutter/bin/flutter" ] && FLUTTER_BIN="/d/tools/flutter/bin/flutter"
[ -n "$FLUTTER_BIN" ] && export PATH="$(dirname "$FLUTTER_BIN"):$PATH"

if [ -z "${ANDROID_HOME:-}" ]; then
  for c in "/d/tools/android-sdk" "$HOME/AppData/Local/Android/Sdk"; do
    [ -d "$c" ] && ANDROID_HOME="$(to_win "$c")" && break
  done
fi
[ -n "${ANDROID_HOME:-}" ] && export ANDROID_HOME ANDROID_SDK_ROOT="$ANDROID_HOME"

if [ -z "${JAVA_HOME:-}" ]; then
  for c in "/d/tools/jdk-21" /c/Program\ Files/JetBrains/IntelliJ\ IDEA*/jbr; do
    [ -x "$c/bin/java.exe" ] || [ -x "$c/bin/java" ] || continue
    # jlink only ships with a full JDK, which the Android build needs.
    [ -x "$c/bin/jlink.exe" ] || [ -x "$c/bin/jlink" ] || continue
    JAVA_HOME="$(to_win "$c")"; break
  done
fi
export JAVA_HOME="${JAVA_HOME:-}"

ANDROID_DIR="${ANDROID_HOME:+$(printf '%s' "$ANDROID_HOME" | sed 's#\\\\#/#g; s#^\([A-Za-z]\):#/\L\1#')}"
SDKMANAGER="${ANDROID_DIR:+$ANDROID_DIR/cmdline-tools/latest/bin/sdkmanager.bat}"
ADB="${ANDROID_DIR:+$ANDROID_DIR/platform-tools/adb.exe}"
EMULATOR_BIN="${ANDROID_DIR:+$ANDROID_DIR/emulator/emulator.exe}"

printf '%s popelry — Stage 0-5 verification %s\n' "$C_BOLD" "$C_RESET"
printf '  repo      %s\n' "$ROOT"
printf '  flutter   %s\n' "${FLUTTER_BIN:-<not found>}"
printf '  android   %s\n' "${ANDROID_HOME:-<not found>}"
printf '  java      %s\n' "${JAVA_HOME:-<not found>}"
printf '  docker    %s\n' "$(have docker && echo yes || echo no)"

AI_PID_FILE=/tmp/popelry-verify-ai.pid
cleanup() {
  if [ -f "$AI_PID_FILE" ]; then
    kill "$(cat "$AI_PID_FILE")" 2>/dev/null || true
    rm -f "$AI_PID_FILE"
  fi
}
trap cleanup EXIT

wait_for_http() { # wait_for_http <url> <seconds>
  local url="$1" tries="${2:-30}" i
  for i in $(seq 1 "$tries"); do
    if curl -fsS "$url" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}

# ---------------------------------------------------------------------------
# Stage 0 — foundation
# ---------------------------------------------------------------------------
stage0() {
  section "Stage 0 — foundation"

  run_sh "stage0: OpenAPI contract is valid" \
    'uv run --no-project --with "openapi-spec-validator==0.7.1" python -m openapi_spec_validator packages/contracts/openapi/openapi.yaml'

  run_sh "stage0: i18n catalogues are current" \
    'cd apps/web && npm run i18n:check'

  if have docker; then
    run_sh "stage0: secret scan (gitleaks)" \
      'MSYS_NO_PATHCONV=1 docker run --rm -v "'"$ROOT"':/repo" zricethezav/gitleaks:latest detect --source /repo --config /repo/.gitleaks.toml --no-git --no-banner --redact'

    run_sh "stage0: terraform fmt + validate + RDS guard" \
      'MSYS_NO_PATHCONV=1 docker run --rm -v "'"$ROOT"':/repo" -w /repo/infra/terraform hashicorp/terraform:1.9 fmt -check -recursive &&
       MSYS_NO_PATHCONV=1 docker run --rm -v "'"$ROOT"':/repo" -w /repo/infra/terraform hashicorp/terraform:1.9 init -backend=false -input=false >/dev/null &&
       MSYS_NO_PATHCONV=1 docker run --rm -v "'"$ROOT"':/repo" -w /repo/infra/terraform hashicorp/terraform:1.9 validate &&
       ! grep -rnE "publicly_accessible[[:space:]]*=[[:space:]]*true" infra/terraform/ &&
       ! grep -rnE "assign_public_ip[[:space:]]*=[[:space:]]*true" infra/terraform/'
  else
    skip "stage0: secret scan (gitleaks)" "docker not available"
    skip "stage0: terraform" "docker not available"
  fi
}

# ---------------------------------------------------------------------------
# Tests — one suite per client
# ---------------------------------------------------------------------------
tests() {
  section "Tests — Stages 1-5"

  if have docker; then
    run_sh "backend (Java, Docker): unit suite" 'bash scripts/test-backend.sh'
  elif [ -n "${JAVA_HOME:-}" ] && [ -x services/backend/mvnw ]; then
    run_sh "backend (Java, local JDK)" 'cd services/backend && ./mvnw -B test'
  else
    skip "backend (Java)" "needs docker or a local JDK"
  fi

  run_sh "ai-platform (Python): tests, ruff, mypy" \
    'cd services/ai-platform && uv run pytest && uv run ruff check . && uv run mypy app'

  run_sh "web (Next.js): lint, typecheck, tests, build" \
    'cd apps/web && npm run lint && npm run typecheck && npm run test && npm run build'

  run_sh "admin (Next.js): lint, typecheck, tests, build" \
    'cd apps/admin && npm run lint && npm run typecheck && npm run test && npm run build'

  run_sh "mobile-rn (Expo): typecheck, tests" \
    'cd apps/mobile-rn && npm run typecheck && npm run test'

  if [ -n "$FLUTTER_BIN" ]; then
    run_sh "mobile (Flutter): analyze, tests" \
      'cd apps/mobile && flutter analyze && flutter test'
  else
    skip "mobile (Flutter)" "flutter not found (set FLUTTER_BIN)"
  fi

  watch_suites
}

watch_suites() {
  if have docker; then
    run_sh "watch-apple (Swift): tests" \
      'MSYS_NO_PATHCONV=1 docker run --rm -v "'"$ROOT"':/repo" -w /repo/apps/watch-apple swift:6.0 swift test'
  else
    skip "watch-apple (Swift)" "docker not available"
  fi

  if [ -x apps/watch-wear/gradlew ]; then
    run_sh "watch-wear (Kotlin): core tests" \
      'cd apps/watch-wear && ./gradlew :core:test --console=plain'
  else
    skip "watch-wear (Kotlin)" "gradle wrapper missing"
  fi
}

# ---------------------------------------------------------------------------
# End-to-end smoke — standalone AI platform
# ---------------------------------------------------------------------------
smoke_standalone() {
  section "End-to-end smoke — AI platform standalone"

  if wait_for_http "http://localhost:8000/health" 1; then
    printf '  AI platform already running on :8000\n'
  else
    printf '  starting AI platform (standalone, mock provider)…\n'
    ( cd services/ai-platform && CATALOG_SEED_ENABLED=true LLM_PROVIDER=mock ENVIRONMENT=local \
        nohup uv run uvicorn app.main:app --port 8000 >/tmp/popelry-verify-ai.log 2>&1 & echo $! >"$AI_PID_FILE" )
    if ! wait_for_http "http://localhost:8000/health" 40; then
      printf '%s  AI platform did not come up — see /tmp/popelry-verify-ai.log%s\n' "$C_RED" "$C_RESET"
      record FAIL "smoke (standalone)"
      return
    fi
  fi

  run_sh "smoke: intake, safety routing, disclosure" 'bash scripts/smoke.sh'
}

# ---------------------------------------------------------------------------
# Full stack in Docker
# ---------------------------------------------------------------------------
docker_stack() {
  section "Full stack in Docker"
  if ! have docker; then
    skip "docker: full stack" "docker not available"
    return
  fi

  local DC="docker compose -f infra/docker/docker-compose.yml"
  run_sh "docker: infrastructure up (postgres, redis, localstack)" "$DC up -d"
  run_sh "docker: backend + ai-platform built and up" "$DC --profile apps up -d --build"

  if wait_for_http "http://localhost:8080/actuator/health" 60 && \
     wait_for_http "http://localhost:8000/health" 60; then
    run_sh "docker: end-to-end smoke (12 checks incl. backend)" 'bash scripts/smoke.sh'
  else
    printf '%s  services did not become healthy in time%s\n' "$C_RED" "$C_RESET"
    record FAIL "docker: end-to-end smoke (12 checks incl. backend)"
  fi

  if [ "$KEEP" -eq 1 ]; then
    printf '  stack left running (--keep). Stop with: %s --profile apps down\n' "$DC"
  else
    printf '  stopping app containers (infrastructure left up)…\n'
    $DC --profile apps stop backend ai-platform >/dev/null 2>&1 || true
  fi
}

# ---------------------------------------------------------------------------
# Production builds
# ---------------------------------------------------------------------------
builds() {
  section "Production builds"

  run_sh "build: web (next build)"   'cd apps/web && npm run build'
  run_sh "build: admin (next build)" 'cd apps/admin && npm run build'

  if [ -n "$FLUTTER_BIN" ]; then
    run_sh "build: Flutter web" 'cd apps/mobile && flutter build web'
    run_sh "build: Flutter Android release APK" 'cd apps/mobile && flutter build apk --release'
    printf '  APK: apps/mobile/build/app/outputs/flutter-apk/app-release.apk\n'
  else
    skip "build: Flutter web / APK" "flutter not found"
  fi

  if [ -x apps/watch-wear/gradlew ]; then
    run_sh "build: Wear OS debug APK" 'cd apps/watch-wear && ./gradlew :wear:assembleDebug --console=plain'
    printf '  APK: apps/watch-wear/wear/build/outputs/apk/debug/wear-debug.apk\n'
  else
    skip "build: Wear OS APK" "gradle wrapper missing"
  fi
}

# ---------------------------------------------------------------------------
# React Native / Expo
# ---------------------------------------------------------------------------
expo() {
  section "React Native (Expo)"
  run_sh "expo: typecheck + tests" 'cd apps/mobile-rn && npm run typecheck && npm run test'
  run_sh "expo: web bundle exports" \
    'cd apps/mobile-rn && npx --yes expo export --platform web --output-dir /tmp/popelry-expo-web >/dev/null'
  printf '  For an interactive session: cd apps/mobile-rn && npm start   (press w for web)\n'
}

# ---------------------------------------------------------------------------
# Emulators — phone + Wear OS
# ---------------------------------------------------------------------------
AVDMANAGER="${ANDROID_DIR:+$ANDROID_DIR/cmdline-tools/latest/bin/avdmanager.bat}"

# Run sdkmanager with the JDK this script already validated (it checks for jlink).
# The .bat's own version probe misreads some 21.x.x.x version strings, so the
# check is bypassed rather than left to fail the install intermittently.
sdk() { JAVA_HOME="$JAVA_HOME" SKIP_JDK_VERSION_CHECK=1 "$SDKMANAGER" --sdk_root="${ANDROID_HOME:-}" "$@"; }

avd_exists() { "$AVDMANAGER" list avd 2>/dev/null | grep -q "Name: $1"; }

# system-images;android-35;google_apis;x86_64 -> system-images/android-35/google_apis/x86_64
pkg_path() { printf '%s' "$1" | sed 's/;/\//g'; }

ensure_image() { # ensure_image <package>
  local pkg="$1"
  [ -d "$ANDROID_DIR/$(pkg_path "$pkg")" ] && return 0
  [ "$INSTALL_IMAGES" -eq 1 ] || return 1
  printf '  installing %s (large download)…\n' "$pkg"
  yes 2>/dev/null | sdk "$pkg" >/tmp/popelry-sdk-install.log 2>&1
  [ -d "$ANDROID_DIR/$(pkg_path "$pkg")" ]
}

EMU_SERIAL=""

adb_devices() { "$ADB" devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1}'; }

# Boot the named AVD and set EMU_SERIAL to *that* device.
#
# Waiting on `adb wait-for-device` alone is not enough: once a second emulator
# is up it returns immediately and every install lands on whichever device is
# already connected. The serial is found by diffing the device list instead.
start_avd() { # start_avd <name>
  local name="$1" before after serial i
  [ -x "$EMULATOR_BIN" ] || return 1
  before="$(adb_devices)"
  nohup "$EMULATOR_BIN" -avd "$name" -no-snapshot-save -no-boot-anim >/tmp/popelry-emulator-$name.log 2>&1 &
  serial=""
  for i in $(seq 1 90); do
    after="$(adb_devices)"
    serial="$(comm -13 <(printf '%s\n' "$before" | sort -u) <(printf '%s\n' "$after" | sort -u) | grep -v '^$' | head -1)"
    if [ -n "$serial" ] && \
       [ "$("$ADB" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
      EMU_SERIAL="$serial"
      return 0
    fi
    sleep 3
  done
  return 1
}

stop_avd() {
  [ -n "$EMU_SERIAL" ] && "$ADB" -s "$EMU_SERIAL" emu kill >/dev/null 2>&1
  EMU_SERIAL=""
}

install_and_launch() { # install_and_launch <label> <apk> <package>
  run_sh "$1" "\"$ADB\" -s \"$EMU_SERIAL\" install -r \"$2\" && \"$ADB\" -s \"$EMU_SERIAL\" shell monkey -p $3 -c android.intent.category.LAUNCHER 1"
}

prepare_avd() { # prepare_avd <name> <image> <device-profile> -> 0 if the AVD exists or was created
  local name="$1" img="$2" device="$3"
  avd_exists "$name" && return 0
  [ "$INSTALL_IMAGES" -eq 1 ] || return 1
  ensure_image "$img" || return 1
  printf '  creating AVD %s…\n' "$name"
  if [ -n "$device" ]; then
    echo no | "$AVDMANAGER" create avd -n "$name" -k "$img" -d "$device" >/dev/null 2>&1
  else
    echo no | "$AVDMANAGER" create avd -n "$name" -k "$img" >/dev/null 2>&1
  fi
  avd_exists "$name"
}

emulators() {
  section "Emulators — install and launch"
  if [ -z "${ANDROID_HOME:-}" ] || [ ! -x "${ADB:-/nonexistent}" ]; then
    skip "emulator: phone" "Android SDK / adb not found"
    skip "emulator: wear"  "Android SDK / adb not found"
    return
  fi

  # The `emulator` package is separate from the platform tools and is easy to
  # miss on a fresh SDK install.
  if [ ! -x "${EMULATOR_BIN:-/nonexistent}" ] && [ "$INSTALL_IMAGES" -eq 1 ]; then
    printf '  installing emulator package…\n'
    yes 2>/dev/null | sdk "emulator" >/tmp/popelry-sdk-install.log 2>&1
  fi
  if [ ! -x "${EMULATOR_BIN:-/nonexistent}" ]; then
    skip "emulator: phone" "emulator package not installed (re-run with --install-images)"
    skip "emulator: wear"  "emulator package not installed (re-run with --install-images)"
    return
  fi

  local APK_PHONE="apps/mobile/build/app/outputs/flutter-apk/app-release.apk"
  local APK_WEAR="apps/watch-wear/wear/build/outputs/apk/debug/wear-debug.apk"
  local PHONE_AVD="${PHONE_AVD:-popelry_phone}"
  local WEAR_AVD="${WEAR_AVD:-popelry_wear}"
  local PHONE_IMG="${PHONE_IMG:-system-images;android-35;google_apis;x86_64}"
  # Discover an available Wear image rather than hard-coding one.
  local WEAR_IMG="${WEAR_IMG:-$(sdk --list 2>/dev/null | grep -oE 'system-images;android-[0-9]+;[a-z-]*wear[a-z-]*;[a-z0-9_]*' | sort -u | tail -1)}"

  # ---- phone ----
  if [ ! -f "$APK_PHONE" ]; then
    skip "emulator: phone" "APK not built yet — run with --build first ($APK_PHONE)"
  elif prepare_avd "$PHONE_AVD" "$PHONE_IMG" pixel_7; then
    if start_avd "$PHONE_AVD"; then
      install_and_launch "emulator: install + launch Flutter APK on phone" "$APK_PHONE" com.example.popelry
      stop_avd
    else
      skip "emulator: phone" "AVD $PHONE_AVD failed to boot"
    fi
  else
    skip "emulator: phone" "no AVD '$PHONE_AVD'; re-run with --install-images to create one"
    printf '      or: sdkmanager "%s" && avdmanager create avd -n %s -k "%s" -d pixel_7\n' "$PHONE_IMG" "$PHONE_AVD" "$PHONE_IMG"
  fi

  # ---- wear ----
  if [ -z "$WEAR_IMG" ]; then
    skip "emulator: wear" "no Wear OS system image available (sdkmanager --list | grep android-wear)"
  elif [ ! -f "$APK_WEAR" ]; then
    skip "emulator: wear" "Wear APK not built yet — run with --build first ($APK_WEAR)"
  elif prepare_avd "$WEAR_AVD" "$WEAR_IMG" wearos_large_round; then
    if start_avd "$WEAR_AVD"; then
      install_and_launch "emulator: install + launch Wear APK" "$APK_WEAR" com.popelry.watch.wear
      stop_avd
    else
      skip "emulator: wear" "AVD $WEAR_AVD failed to boot"
    fi
  else
    skip "emulator: wear" "no AVD '$WEAR_AVD' (image: $WEAR_IMG); re-run with --install-images"
  fi

  printf '  iPhone: requires macOS + Xcode — run on a Mac: cd apps/mobile && flutter run -d <iphone>\n'
}

# ---------------------------------------------------------------------------
# Run the selected sections
# ---------------------------------------------------------------------------
[ "$SEL_STAGE0" -eq 1 ]   && stage0
[ "$SEL_TESTS" -eq 1 ]    && tests
[ "$SEL_BACKEND" -eq 1 ]  && { section "Backend suite"; run_sh "backend (Java, Docker)" 'bash scripts/test-backend.sh'; }
[ "$SEL_WATCH" -eq 1 ]    && { section "Watch suites"; watch_suites; }
[ "$SEL_SMOKE" -eq 1 ]    && smoke_standalone
[ "$SEL_DOCKER" -eq 1 ]   && docker_stack
[ "$SEL_BUILD" -eq 1 ]    && builds
[ "$SEL_EXPO" -eq 1 ]     && expo
[ "$SEL_EMULATOR" -eq 1 ] && emulators

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
printf '\n%s===================== RESULT =====================%s\n' "$C_BOLD" "$C_RESET"
i=0
while [ "$i" -lt "${#RESULT_STATUS[@]}" ]; do
  st="${RESULT_STATUS[$i]}"; lb="${RESULT_LABEL[$i]}"
  case "$st" in
    PASS) col="$C_GREEN" ;;
    FAIL) col="$C_RED" ;;
    *)    col="$C_YELLOW" ;;
  esac
  printf '  %s%-4s%s  %s\n' "$col" "$st" "$C_RESET" "$lb"
  i=$((i+1))
done
printf '%s-------------------------------------------------%s\n' "$C_BOLD" "$C_RESET"
printf '  %s%d passed%s, %s%d failed%s, %s%d skipped%s\n' \
  "$C_GREEN" "$PASS" "$C_RESET" "$C_RED" "$FAIL" "$C_RESET" "$C_YELLOW" "$SKIP" "$C_RESET"

[ "$FAIL" -eq 0 ]

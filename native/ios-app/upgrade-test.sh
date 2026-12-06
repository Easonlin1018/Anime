#!/usr/bin/env bash
set -euo pipefail

native="$(cd -- "$(dirname -- "$0")" && pwd)"
repo="$(git -C "$native" rev-parse --show-toplevel)"
mkdir -p "$1/upgrade"
evidence="$(cd -- "$1/upgrade" && pwd)"
baseline=a6c04a7af36cc7fc7bb49f3755f45c8267fdd6bc
candidate="$(git -C "$repo" rev-parse HEAD)"
bundle=org.animetracker.ios
derived="$native/.build/simulator"
candidate_app="$derived/Build/Products/Debug-iphonesimulator/AnimeTracker.app"
temporary="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/anime-installed-upgrade.XXXXXX")"
device=
cleanup() {
  if [[ -n "$device" ]]; then
    xcrun simctl shutdown "$device" || true
    xcrun simctl delete "$device" || true
  fi
  if [[ -d "$temporary/baseline" ]]; then
    git -C "$repo" worktree remove --force "$temporary/baseline" || true
  fi
  rmdir "$temporary" 2>/dev/null || true
}
trap cleanup EXIT

[[ -d "$candidate_app" ]]
[[ "$candidate" != "$baseline" ]]
git -C "$repo" cat-file -e "$baseline^{commit}" ||
  git -C "$repo" fetch --no-tags --depth=1 origin "$baseline"
git -C "$repo" worktree add --detach "$temporary/baseline" "$baseline"
prior="$temporary/baseline/native/ios-app"

reference="$(dirname "$evidence")/simulator.json"
if [[ ! -s "$reference" ]]; then
  reference="$evidence/source-simulator.json"
  node "$native/select-simulator.cjs" "$reference"
fi
runtime="$(node -pe 'require(process.argv[1]).runtime' "$reference")"
reference_udid="$(node -pe 'require(process.argv[1]).udid' "$reference")"
device_type="$(xcrun simctl list --json | node -e '
  const inventory = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const reference = inventory.devices[process.argv[1]].find(device => device.udid === process.argv[2]);
  const type = reference.deviceTypeIdentifier ??
    inventory.devicetypes.find(type => type.name === reference.name)?.identifier;
  if (!type) throw Error("Cannot resolve the iPhone Simulator device type");
  process.stdout.write(type);
' "$runtime" "$reference_udid")"
device="$(xcrun simctl create 'Anime Tracker Installed Upgrade QA' "$device_type" "$runtime")"
[[ "$device" =~ ^[0-9A-Fa-f-]{36}$ ]]
printf '%s\n' "$device" > "$evidence/device-udid.txt"
xcrun simctl boot "$device"

(
  cd "$prior"
  npm ci --ignore-scripts
  npm run build
  xcodegen generate --spec Project.yml
  xcodebuild build -project AnimeTracker.xcodeproj -scheme AnimeTracker \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath .build/simulator \
    -clonedSourcePackagesDirPath "$derived/SourcePackages" CODE_SIGNING_ALLOWED=NO
) 2>&1 | tee "$evidence/build-baseline.log"
baseline_app="$prior/.build/simulator/Build/Products/Debug-iphonesimulator/AnimeTracker.app"

xcrun simctl bootstatus "$device" -b
destination="platform=iOS Simulator,id=$device"
runner=( -project "$native/AnimeTracker.xcodeproj" -scheme AnimeTrackerUpgradeQA
  -destination "$destination" -destination-timeout 120 -derivedDataPath "$derived"
  -clonedSourcePackagesDirPath "$derived/SourcePackages" )

record_installed_app() {
  local phase="$1" expected_sha="$2" expected_build="$3" installed info
  installed="$(xcrun simctl get_app_container "$device" "$bundle" app)"
  info="$installed/Info.plist"
  [[ "$(plutil -extract CFBundleIdentifier raw "$info")" == "$bundle" ]]
  [[ "$(plutil -extract CFBundleVersion raw "$info")" == "$expected_build" ]]
  [[ -s "$installed/public/index.html" && -s "$installed/public/app.js" && -s "$installed/capacitor.config.json" ]]
  node -e '
    const build = require(process.argv[1]);
    if (build.sha !== process.argv[2]) throw Error("Unexpected installed build: " + build.sha);
    console.log(JSON.stringify({ ...build, bundleIdentifier: process.argv[3], buildNumber: Number(process.argv[4]) }));
  ' "$installed/public/build.json" "$expected_sha" "$bundle" "$expected_build" |
    tee "$evidence/$phase-app.json"
}

launch_installed_app() {
  if ! xcrun simctl launch "$device" "$bundle" -AppleLanguages '(en)' -AppleLocale en_US 2>&1 |
    tee "$evidence/$1-launch.log"; then
    take_diagnostics "$1" || true
    return 1
  fi
}

take_diagnostics() {
  local phase="$1"
  node -e '
    const { spawnSync } = require("node:child_process");
    const [device, screenshot] = process.argv.slice(1);
    const options = { stdio: "inherit", timeout: 20_000, killSignal: "SIGKILL" };
    for (const command of [
      ["io", device, "screenshot", screenshot],
      ["spawn", device, "log", "show", "--last", "15m", "--style", "compact", "--info",
        "--predicate", "process == \"AnimeTracker\" OR subsystem BEGINSWITH \"com.apple.WebKit\""]
    ]) {
      const result = spawnSync("xcrun", ["simctl", ...command], options);
      if (result.error) console.warn(result.error.message);
    }
  ' "$device" "$evidence/$phase-failure.png" > "$evidence/$phase-runtime.log" 2>&1
}

snapshot_collection() {
  local phase="$1" container database snapshot
  container="$(xcrun simctl get_app_container "$device" "$bundle" data)"
  database="$container/Library/Application Support/AnimeTracker/collection.sqlite"
  [[ -s "$database" ]]
  [[ "$(sqlite3 -readonly "$database" 'PRAGMA quick_check;')" == ok ]]
  [[ "$(sqlite3 -readonly "$database" 'PRAGMA user_version;')" == 2 ]]
  snapshot="$evidence/$phase-collection.json"
  sqlite3 -readonly -json "$database" > "$snapshot" <<'SQL'
    SELECT revision, data, (
      SELECT json_group_array(json_object('id', id, 'createdAt', created_at, 'reason', reason, 'data', data, 'archiveId', archive_id))
      FROM (SELECT id, created_at, reason, data, archive_id FROM restore_point ORDER BY id)
    ) AS restorePoints FROM collection WHERE id = 1;
SQL
  node -e '
    const assert = require("node:assert/strict");
    const [row] = require(process.argv[1]);
    const data = JSON.parse(row.data);
    const anime = data.anime_list_v8_8;
    const history = data.watchHistory;
    assert.equal(row.revision, 2);
    assert.equal(anime.length, 1);
    assert.equal(anime[0].title, "QA Installed Upgrade");
    assert.equal(history.length, 1);
    assert.equal(history[0].animeId, anime[0].id);
    assert.equal(history[0].episode, 1);
    console.log(JSON.stringify({
      schema: 2, revision: row.revision, works: anime.length, history: history.length,
      restorePoints: JSON.parse(row.restorePoints).length,
      payloadSHA256: require("node:crypto").createHash("sha256").update(row.data).digest("hex")
    }));
  ' "$snapshot" | tee "$evidence/$phase-data.json"
}

test_phase() {
  if ! xcodebuild test-without-building "${runner[@]}" -parallel-testing-enabled NO \
    -test-timeouts-enabled YES \
    -only-testing:"AnimeTrackerUpgradeUITests/InstalledUpgradeTests/$2" \
    -resultBundlePath "$evidence/$1.xcresult" CODE_SIGNING_ALLOWED=NO 2>&1 |
    tee "$evidence/$1-ui.log"; then
    take_diagnostics "$1" || true
    return 1
  fi
}

xcrun simctl install "$device" "$baseline_app"
record_installed_app baseline "$baseline" 1
launch_installed_app baseline
xcodebuild build-for-testing "${runner[@]}" CODE_SIGNING_ALLOWED=NO 2>&1 |
  tee "$evidence/build-upgrade-runner.log"
test_phase baseline testSeedOldInstallation
record_installed_app baseline-after-test "$baseline" 1
snapshot_collection baseline

# The test normally stops the old process. Installing without uninstalling preserves its container.
xcrun simctl terminate "$device" "$bundle" 2>/dev/null || true
xcrun simctl install "$device" "$candidate_app"
record_installed_app candidate "$candidate" 2
launch_installed_app candidate
test_phase candidate testUpgradedInstallationRetainsSeed
record_installed_app candidate-after-test "$candidate" 2
snapshot_collection candidate
cmp "$evidence/baseline-collection.json" "$evidence/candidate-collection.json"
printf '%s\n' 'The persisted SQLite collection matched byte-for-byte after the installed update.' |
  tee "$evidence/verified.txt"

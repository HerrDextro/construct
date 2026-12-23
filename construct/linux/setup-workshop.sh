#!/bin/bash
# Sets up what agents need to change Construct: its source code, and the tools to build it. Everything goes into the
# folder that is given, except for Claude Code, which installs itself for the user.
# Started by Construct itself the first time it is needed. Safe to run again if it was interrupted.
# Usage: setup-workshop.sh <profile folder> <version of the app>
set -euo pipefail

profile=$1
release=$2
repo='https://github.com/HerrDextro/construct.git'
source="$profile/source"
tools="$profile/tools"
node_version='v26.15.1'
node_sha256='382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae'
pnpm_version='12.25.1'

fail() {
    echo "$1"
    exit 1
}

# retry <attempts> <command>: for whatever needs the network
retry() {
    local attempts=$1 attempt
    shift
    for ((attempt = 1; ; attempt++)); do
        "$@" && return
        ((attempt < attempts)) || fail "That didn't work. You can start this again from Construct."
        echo "That didn't work. Trying again in $((attempt * 10)) seconds..."
        sleep $((attempt * 10))
    done
}

needed_kb=$((5 * 1024 * 1024))
mkdir -p "$tools"
rm -rf "$tools"/node.???? # what is left of one that was stopped halfway
if [ ! -f "$profile/workshop.txt" ] && [ "$(df --output=avail -k "$profile" | tail -1)" -lt $needed_kb ]; then
    fail "This needs 5 GB of free disk space, and there is less than that."
fi

install_node() {
    local folder archive
    folder=$(mktemp -d "$tools/node.XXXX")
    archive="$folder/node.tar.xz"
    curl --fail --silent --show-error --location --output "$archive" \
        "https://nodejs.org/dist/$node_version/node-$node_version-linux-x64.tar.xz" &&
        echo "$node_sha256  $archive" | sha256sum --check --quiet &&
        tar -xJf "$archive" -C "$folder" --strip-components=1 &&
        rm "$archive" && rm -rf "$tools/node" && mv "$folder" "$tools/node" && return
    rm -rf "$folder"
    return 1
}
if [ "$("$tools/node/bin/node" --version 2>/dev/null)" != "$node_version" ]; then
    echo 'Installing Node.js...'
    retry 3 install_node
fi
export PATH="$tools/node/bin:$tools/pnpm/bin:$PATH"

if [ "$("$tools/pnpm/bin/pnpm" --version 2>/dev/null)" != "$pnpm_version" ]; then
    echo 'Installing pnpm...'
    retry 3 npm install --global --no-fund --no-audit --loglevel=error --no-update-notifier --prefix "$tools/pnpm" "pnpm@$pnpm_version"
fi

if ! command -v claude >/dev/null; then
    echo 'Installing Claude Code...'
    # Only needed for Claude's own models, so the rest goes on without it.
    curl --fail --silent --show-error --location https://claude.ai/install.sh | bash ||
        echo 'Claude Code could not be installed. Agents can still use the other models.'
fi

# Kept apart until it is complete, so that stopping halfway doesn't leave a broken copy.
download_source() {
    rm -rf "$source.partial"
    git clone --quiet "$repo" "$source.partial" && mv "$source.partial" "$source"
}
if [ ! -d "$source/.git" ]; then
    echo 'Downloading the source. This takes a few minutes...'
    retry 4 download_source
fi
cd "$source"
# Everything over base Element is worked out against this branch.
[ -n "$(git branch --list upstream)" ] || git branch --quiet upstream origin/upstream
if ! git config user.email >/dev/null; then
    git config user.name 'Construct'
    git config user.email 'construct@localhost'
fi

# For a copy that could not bring itself up to date. Usually this happens from inside the app.
if [ "$release" != '0.0.0' ]; then
    echo 'Looking for updates...'
    retry 3 git fetch --quiet origin "+refs/tags/v$release:refs/tags/v$release"
    if ! git merge-base --is-ancestor "v$release" HEAD; then
        [ -z "$(git status --porcelain)" ] ||
            fail "There are changes in $source that aren't committed. Commit or discard them first."
        echo "Adding what is new in $release to your copy..."
        if ! git merge --quiet --no-edit "v$release"; then
            git merge --abort
            fail "Your own features clash with version $release. They are safe in $source, and Construct works without them."
        fi
    fi
fi

echo 'Installing dependencies...'
retry 3 pnpm install --frozen-lockfile --reporter=append-only
echo 'Building. This takes a few minutes...'
pnpm construct build
echo "$source" >"$profile/workshop.txt"
echo 'Done.'

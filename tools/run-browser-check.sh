#!/usr/bin/env bash
# Run the headless-browser check.
#
# Playwright and its browser come from the environment when there is one to take:
# `nix develop` exports PLAYWRIGHT_ENTRY and PLAYWRIGHT_BROWSERS_PATH from the pair
# pinned in flake.nix. Where nothing is exported -- a laptop that ran `npm install`
# plus `npx playwright install chromium` -- they stay unset and Playwright resolves
# its own browser out of its own package.
#
# An empty variable is not the same as an absent one downstream: browser-check.mjs
# would read PLAYWRIGHT_ENTRY='' as a module id and import nothing useful, so
# nothing is exported here unless it was actually found, and an inherited value is
# never overwritten. Guessing on top of the flake's pinned Playwright would
# silently swap in whichever browser happened to sort last out of /nix/store.
#
# Asking for --browser and not having a browser is a failure, not a skip: the one
# layer that proves the page paints is the one that must not shrug.
set -euo pipefail

if ! command -v node >/dev/null 2>&1; then
  echo "no node on PATH; run this inside \`nix develop\`" >&2
  exit 1
fi

mkdir -p .tmp/shots

# Which engine, and where its binary lives. CI runs Chromium, which is what the
# committed goldens were painted with. Firefox is offered because a container can
# be allowed to start Firefox and not Chromium, and not being able to *look at the
# page* is a worse trade than knowing the goldens belong to the other engine -- so
# browser-check.mjs names the engine in every failure it reports. The binary is
# located inside the registry the flake pins, never by sorting /nix/store, so the
# executable and the registry cannot disagree.
ENGINE="${BROWSER:-chromium}"
export BROWSER="$ENGINE"

if [ -z "${BROWSER_PATH:-}" ]; then
  case "$ENGINE" in
    chromium) pattern="chromium-*/chrome-linux*/chrome" ;;
    firefox)  pattern="firefox-*/firefox/firefox" ;;
    *)        pattern="" ;;
  esac
  found=""
  if [ -n "$pattern" ] && [ -n "${PLAYWRIGHT_BROWSERS_PATH:-}" ]; then
    found="$(ls -1 "$PLAYWRIGHT_BROWSERS_PATH"/$pattern 2>/dev/null | sort -V | tail -1 || true)"
  fi
  if [ -z "$found" ] && [ -n "$pattern" ]; then
    found="$(ls -1 /nix/store/*playwright-browsers*/$pattern 2>/dev/null | sort -V | tail -1 || true)"
  fi
  if [ -n "$found" ]; then
    export BROWSER_PATH="$found"
    # Adopt the registry this binary came from only when none was exported, so a
    # pinned registry is never silently replaced by a resident one.
    export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$(dirname "$(dirname "$(dirname "$found")")")}"
  elif [ -n "$pattern" ]; then
    # No binary in the registry that was pointed at. Playwright may still know its
    # own download -- a laptop that ran `npx playwright install` -- so this is a
    # note rather than a failure, and browser-check.mjs exits non-zero if that
    # route cannot launch anything either.
    echo "note: no $ENGINE binary under ${PLAYWRIGHT_BROWSERS_PATH:-/nix/store/*playwright-browsers*}; letting Playwright resolve its own" >&2
  fi
fi

# No apostrophe inside a ${VAR:-default}: bash 5.3 treats the quote as opening a new one and
# the whole file fails to parse ("bad substitution: no closing `}'"). The dev shell's bash
# accepts it, so this only bites exactly where it is meant to be convenient -- a shell that
# is not `nix develop`.
echo "engine:      $ENGINE"
echo "playwright:  ${PLAYWRIGHT_ENTRY:-resolved by Playwright itself}"
echo "browser:     ${BROWSER_PATH:-resolved by Playwright itself}"

exec node tools/browser-check.mjs "${1:-.tmp/shots}"

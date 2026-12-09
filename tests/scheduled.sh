#!/bin/sh
# Runs the YouTube check and shows a notification if anything's wrong. For
# running on a schedule from a Mac (see "On your Mac" in README.md), where
# YouTube is less suspicious than it is of GitHub's computers.
cd "$(dirname "$0")" || exit 1
# launchd starts jobs with almost nothing on the PATH
PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$PATH"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh"

npx playwright test > reports-last-run.log 2>&1

verdict=$(node -p "require('./reports/summary.json').verdict" 2>/dev/null || echo "crashed")
case "$verdict" in
  passed*) exit 0 ;;
  broken) message="Something YouTube changed has broken Karaoke Night" ;;
  intermittent) message="Something fails for some visitors: YouTube may be trying out a change" ;;
  blocked) message="YouTube blocked the check, so nothing was checked" ;;
  *) message="The YouTube check couldn't run: see tests/reports-last-run.log" ;;
esac
osascript -e "display notification \"$message. Run: pnpm test:youtube:report\" with title \"Karaoke Night YouTube check\" sound name \"Basso\""
exit 1

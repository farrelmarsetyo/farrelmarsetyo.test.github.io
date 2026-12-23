#!/usr/bin/env bash
# Writes the plain-language report of a publishing run on GitHub: the page
# Farrel reads under the Actions tab (click the newest run, scroll down).
#
# Called by .github/workflows/publish.yml after the build, whether it passed
# or failed:   bash tools/build/publish-report.sh
#
# It reads (all set by the workflow):
#   FILES, NODE, PAGES, INSTALL, BUILD, UPLOAD   how each step ended: success, failure, skipped or cancelled
#                    (UPLOAD is the step that hands the finished site to GitHub Pages)
#   CONTENT_REPORT   the file with the build's own report about my-site/ (mistakes, warnings, TODO list)
#   BUILD_LOG        the file with everything the build printed
#   GITHUB_STEP_SUMMARY   the file GitHub shows as the run's summary
#
# The verdict always comes first: "The build passed" or "The site was NOT
# updated", and in the second case what to fix.
set -u

summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
content_report="${CONTENT_REPORT:-}"
build_log="${BUILD_LOG:-}"

say() { printf '%s\n' "$@" >> "$summary"; }

has_content_report() { [ -n "$content_report" ] && [ -s "$content_report" ]; }

# The build's own report. "without-heading": minus its first heading, which only repeats the verdict.
content() {
  has_content_report || return 0
  if [ "${1:-}" = "without-heading" ]; then
    sed '1{/^## The site was not updated$/d;}' "$content_report" >> "$summary"
  else
    cat "$content_report" >> "$summary"
  fi
}

# The last lines the build printed, safe to show: no colour codes, no GitHub commands, no code fences.
log_tail() {
  [ -n "$build_log" ] && [ -s "$build_log" ] || return 0
  say '' 'The last lines the build printed:' '' '```text'
  sed -e 's/\x1b\[[0-9;]*[A-Za-z]//g' -e '/^::/d' -e 's/```/` ` `/g' "$build_log" | grep -v '^[[:space:]]*$' | tail -n 40 >> "$summary"
  say '```'
}

# A re-run publishes the files as they were when that run started, so it has to be the newest run.
rerun='Do this on the newest run (the top line under the **Actions** tab): click its title, press **Re-run jobs** (top right), choose **Re-run all jobs**, then press the green **Re-run jobs** button in the small window that opens.'

upload="${UPLOAD:-success}"

if [ "${BUILD:-}" = "success" ] && { [ "$upload" = "success" ] || [ "$upload" = "skipped" ]; }; then
  say '## The build passed' '' 'Your change is on its way online. It takes about a minute. When **Put it online** on this page has a green tick, and the line "The site was updated" appears further down, the new version is there. Then reload the site in your browser.' ''
  content
  exit 0
fi

say '## The site was NOT updated' ''

if [ "${PAGES:-success}" = "failure" ]; then
  # Often the very first run: nothing has ever been online, so "the last version is still online" would be wrong.
  say 'Nothing was put online this time. If the site was online before, visitors still see that version. If this is the first time, there is no site yet: one setting on github.com is missing.' ''
else
  say 'The last working version is still online. Visitors see no difference.' ''
fi

if [ "${BUILD:-}" = "success" ]; then
  # The site was built, but the step that hands it to GitHub Pages failed or was stopped.
  say "**What to fix:** nothing in your files. The site was built without mistakes, but GitHub could not take the finished site, which is usually a hiccup on its side. $rerun" ''
  content
elif [ "${BUILD:-}" = "cancelled" ] || [ "${INSTALL:-}" = "cancelled" ]; then
  say "**What to fix:** nothing. This run was stopped before it finished (by hand, or because it took too long). $rerun"
elif [ "${FILES:-success}" = "failure" ] || [ "${NODE:-success}" = "failure" ]; then
  say "**What to fix:** nothing in your files. GitHub could not get the files or the tools ready, which is usually a hiccup on its side. $rerun"
elif [ "${PAGES:-success}" = "failure" ]; then
  say '**What to fix:** GitHub Pages is not switched on for this repository yet, or it is not set to publish from GitHub Actions. On github.com open the repository, then **Settings**, then **Pages**. Under *Build and deployment* set **Source** to **GitHub Actions**.' '' 'If that page offers no **Source** to choose and talks about upgrading instead, the repository is private, and a free GitHub account can only publish a public one. Make it public: **Settings**, then **General**, scroll to the very bottom (*Danger Zone*), **Change visibility**, **Change to public**, then the confirmations (the last button says **Make this repository public**). Everything in the repository, including earlier versions of every file, can then be read by anyone, so first make sure nothing private was ever typed into it.' '' "Then: $rerun"
elif [ "${INSTALL:-success}" = "failure" ]; then
  say "**What to fix:** probably nothing in your files. The tools the site is built with could not be downloaded. First try again: $rerun" '' 'If it fails a second time, paste this into Claude Code: *"npm ci fails in the Publish the site workflow. Find out why and fix it."*'
elif has_content_report && grep -q '^### Mistakes to fix' "$content_report"; then
  say '**What to fix:** the mistakes listed below. Each line names the file, the line and how to fix it. Open that file on github.com, press the pencil, correct it and press **Commit changes**. The site then builds again by itself.' '' 'If you would rather go back to how it was, START-HERE.md explains how to undo a change.' ''
  content without-heading
else
  say '**What to fix:** this was not caused by a typing mistake in the my-site folder. Something in the programming of the site stopped the build.' '' '- If your last change was to a file outside my-site, undo that change (START-HERE.md explains how to undo).' '- Otherwise paste the lines below into Claude Code and ask it to fix the build.'
  log_tail
  say ''
  content without-heading
fi
exit 0

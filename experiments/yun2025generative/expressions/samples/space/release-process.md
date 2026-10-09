# Release Process

We release the web app twice a week, on Tuesday and Thursday, through the release train. The release captain for the week cuts a release branch at 10:00 and runs the full regression suite.

A release is blocked if any P1 bug is open against the release branch or if the regression suite has more than 2% flaky failures. Flaky tests have been the most common cause of delayed releases this quarter: 5 of the last 12 releases were delayed by at least half a day.

Hotfixes bypass the train but require approval from the engineering manager and a follow-up postmortem if the fix touched payments.

Mobile releases follow a separate two-week cycle because of App Store review times. The mobile team has asked to move to weekly releases once automated screenshot testing is in place.

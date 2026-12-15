# Security reporting

Please report suspected exposure of attendance records, reusable passes, unauthorized staff access or leaked credentials privately.

Use the repository Security tab and select **Report a vulnerability** if available. Otherwise ask the repository owner for a private channel without posting incident details publicly.

Include the affected revision, expected access level, observed impact and minimal steps using synthetic data in an isolated environment. Omit real passes, student identifiers, cookies, access tokens and connection strings.

If you encounter live records, stop testing and avoid copying them. Share only the location and approximate time privately.

## Maintainer response

Restrict access to incident details. Identify affected revisions and systems. Coordinate any credential replacement with the deployment owner, verify service continuity and review exposure in historical commits and build artifacts. Validate fixes with synthetic regression tests before publication.

## Deployment boundaries

Keep local mode restricted to loopback. Never expose the development mailbox or forward local ports publicly. Restrict administrative database credentials to maintenance jobs. Treat QR tickets, exported rosters and certificate links as private. Keep secrets out of client bundles, CI logs, screenshots and sample configuration.

The current review snapshot has no published support window. Confirm a private reporting channel before publication.

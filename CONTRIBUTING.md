# Contributing

Keep each change focused on one workflow. Describe the affected role, expected behavior and observed result using fictional data. Follow [SECURITY.md](SECURITY.md) for security concerns.

## Before review

1. Work on a branch with isolated storage and outbound email disabled or captured locally.
2. Test the successful path and a denied or duplicate request. For check-in changes, verify that two simultaneous scans cannot count one attendee twice.
3. Describe any schema changes, migration risks and rollback steps. Test migrations on disposable data.
4. Review the staged diff and file list. Remove attendee exports, QR images, credentials, logs and deployment metadata. Inspect screenshots for names and browser autofill.
5. List tests performed and any gaps. Identify the origin and permissions of added code, fonts and artwork.

Keep production deployments and database operations separate from pull requests.

## Local checks

Run `npm test`, `npm run check`, `npm run build` and `npm run test:local` in order. Include both interface languages when reviewing changes to forms. For changes to certificate placement, inspect a synthetic Arabic name, a long Latin name and a mixed-direction name. Keep generated PDFs out of the repository.

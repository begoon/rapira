# Releasing

`rapira` is published to npm by GitHub Actions. Pushing a `v*` tag starts
[`publish.yml`](./.github/workflows/publish.yml), which checks the tag against
`package.json`, runs the typecheck and tests, builds `dist/rapira.js` and runs
`npm publish`. There is no npm token: npm trusts the workflow itself
([trusted publishing](https://docs.npmjs.com/trusted-publishers)).

## Release steps

1. Be on an up-to-date `main` with nothing uncommitted:

   ```sh
   git switch main && git pull && git status
   ```

2. Check that `CHANGELOG.md` describes the release under "Unreleased". The
   release gives that section its version and date, and stops if it is empty.

3. Optionally, preview the package contents:

   ```sh
   bun run cli:build && just pack
   ```

4. Release with one of:

   ```sh
   just publish         # 0.1.2 → 0.1.3
   just publish-minor   # 0.1.2 → 0.2.0
   just publish-major   # 0.1.2 → 1.0.0
   ```

   This runs the tests and typecheck, bumps `package.json`, dates the changelog, commits
   `chore: release vX.Y.Z`, tags it, and pushes the commit and tag. The push to
   `main` also redeploys the playground.

5. Watch the workflow:

   ```sh
   gh run list --workflow publish.yml --limit 1
   gh run watch
   ```

6. Check the published version:

   ```sh
   npm view rapira version
   npx rapira@latest examples/hello.rap
   ```

## If the workflow fails

Look at the log with `gh run view --log-failed`.

- **Temporary failure, or npm settings were wrong:** fix the cause, then
  `gh run rerun --failed`. The tag stays as it is.
- **The code needs a fix:** commit the fix and release the next patch version.
  Leave the failed tag alone.
- **`ENEEDAUTH` or "Unable to authenticate":** the trusted publisher doesn't
  match, or has expired. See below.

A version that reached npm can't be published again, so correct a bad release
by publishing a new one.

## Trusted publisher setup

This is needed once, and again if `publish.yml` or the repository is renamed.
It requires npm 11.15 or later and two-factor authentication on the account.

```sh
npm login
npm trust github rapira --file publish.yml --repo begoon/rapira --allow-publish
npm trust list rapira
```

- npm doesn't validate the settings until the first publish.
- A new registration expires unless it is used for a successful publish within
  2 days.
- To change it, remove the old one with `npm trust revoke rapira --id=<id>` and
  register again.
- `repository.url` in `package.json` must match the GitHub repository.

After the first successful release, open the package's Settings → Publishing
access on npmjs.com and choose "Require two-factor authentication and disallow
tokens". Trusted publishing keeps working.

# Security and privacy

## Reporting a concern

Please avoid putting secrets, personal photos, account details or instructions for exploiting a live instance in a public issue. Use GitHub’s private vulnerability reporting option if enabled. Otherwise, ask the maintainer for a private channel without including sensitive details.

## Working with the demo

Use only synthetic sample data. The local demo has no sign-in and stores saved looks in the current browser. To remove them, open **My profile** and choose **Clear my data on this device**.

## Running a private instance

- Keep credentials out of the repository, browser bundle, screenshots, logs and issue attachments. Variables prefixed with `VITE_` are client configuration.
- Use your own deployment resources. Copy `wrangler.example.jsonc` to the ignored `wrangler.jsonc` only when preparing a separate private instance. Provision `MUSE_SECRET` through the Worker secret store.
- The server secret is also used to derive recovery credentials and browser encryption keys. Plan a migration before rotating it. Keep recovery credentials outside source control.
- Keep the Worker in front of every asset and API route. Use HTTPS and test signed-out access before adding data. Do not publish the build directory directly.
- Restrict the storage role to the required private objects. Keep public access disabled. Both authorized users can see the shared wardrobe and portraits.
- Review service terms and obtain permission before sending any photos to AI providers. Only enable provider keys in a private deployment.
- If a real credential enters a commit, revoke or rotate it with its issuer and investigate where it may have been copied. Deleting the visible line leaves earlier commits intact.

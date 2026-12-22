# Security policy

## Supported versions

1billion-web is pre-release (`v0.x`). Only the latest release gets security fixes.

## Report a problem

Please do not open a public issue for a security problem.

Use [GitHub private vulnerability reporting](https://github.com/clowk-in/1billion-web/security/advisories/new) for this repository. Say what you found, how to reproduce it, and which version you used.

You can expect an answer in a few days. We fix the problem, publish a release, and then say what happened. We credit you if you want.

A problem in the 1billion service itself (the API, the console, delivery) goes to the same place: we move it to the right team.

## Know before you use it

- **The API key never goes in a page.** This SDK does not take it: your backend registers the token.
- **The public key is not a secret.** The private part stays in 1billion, encrypted.
- **A token is personal data.** Who has it and your API key can send to that browser. Do not log it.
- A tap opens only an address of your own site.

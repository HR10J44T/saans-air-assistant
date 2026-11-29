# Contributing

Thanks for helping families breathe easier!

## Setup

```bash
nvm use            # Node 22 (see .nvmrc)
npm ci             # pinned dev tooling only: ESLint, Prettier, TypeScript
npm start          # http://localhost:8080
```

## Before you open a pull request

```bash
npm run ci         # static checks, lint, formatting, type check, tests
npm run format     # auto-format with Prettier
```

## Conventions

- **Domain logic stays pure.** `src/domain/` must not do I/O. It is shared with the browser build, so it must stay browser-safe (no `node:` imports).
- **Every number shown to users comes from the domain layer** and needs a unit test. The AI layer may only rephrase grounded numbers.
- **Validate all untrusted input** in `src/domain/validation.js`, and never render untrusted text with `innerHTML`.
- Document new assumptions (constants, models) in the README's *Assumptions* section.
- Keep the UI accessible: label every control, keep keyboard focus visible, and don't rely on colour alone. `test/accessibility.test.js` enforces the basics.

## Commit messages

Use the imperative mood ("Add purifier sizing"), and keep the subject line under 72 characters.

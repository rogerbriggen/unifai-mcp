# Instructions for agents

## README.md

- Read [README.md](README.md) before you start. Its section *Specification* says what this project has to do.
- Always update it. A change which makes a part of it wrong or incomplete is not finished until the README is right again, in the same pull request.
- If a request contradicts the specification, say so, and change the specification together with the code.

## Review before a task is finished

Every task needs a review by **Astra 6.3** with **medium** reasoning effort before it is finished:

```sh
codex review --uncommitted -c model=gpt-6.3-astra -c review_model=gpt-6.3-astra -c model_reasoning_effort=medium -c sandbox_mode=read-only
```

For changes which are committed already, use `--base main` instead of `--uncommitted`.

- **The reviewer does not run tests**, and does not build either. It only reads. If you are the reviewer, this is for you. Whoever wrote the change runs the tests before the review.
- Fix what the review finds, or say why it is not a problem. Review again after a fix which is more than trivial.
- If the review cannot run, the task is not finished. Say so instead of skipping it.

## Rules for the code

- The server only reads. Requests go through `get` in `src/console.blood`, and no other method may be added as long as the specification says read-only.
- Never write the API key, the token of `MCP_TOKEN`, a password or a voucher code to a log, an error message, a test or a commit. The one exception is requirement 6 of the
  specification: an error of the console may repeat the filter to the caller who sent it.
- `src/endpoints.blood` is generated. Change `tools/endpoints.mjs` and run it.
- The language is [Blood](https://github.com/anomalyco/blood), which changes a lot. Look things up with `blood guide` and `blood show --docs` instead of guessing.
- `blood check`, `blood lint` and `blood test` have to pass.

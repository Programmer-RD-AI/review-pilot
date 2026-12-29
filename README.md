# review-pilot

`review-pilot` is a GitHub Action that reviews pull requests using [OpenCode](https://opencode.ai) and posts structured line-level feedback on the diff. It defaults to OpenCode's free-tier models with no API key required, and also accepts OpenCode Console, OpenCode Go, or bring-your-own-provider keys.

## Quick start

Add a workflow file such as `.github/workflows/review.yml`:

```yaml
name: PR Review
on:
  pull_request:
    types: [opened, synchronize]

jobs:
  review:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: actions/checkout@v4
      - name: Run review-pilot
        uses: prdai/review-pilot@v2
        with:
          token: ${{ secrets.GITHUB_TOKEN }}
          level: 'MID'
```

By default, `review-pilot` uses `opencode/big-pickle` through the OpenCode CLI (`@opencode/cli`) without requiring an API key.

## Configuration

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `token` | Yes | - | GitHub token (`secrets.GITHUB_TOKEN`) with `contents: read` and `pull-requests: write`. |
| `model` | No | `opencode/big-pickle` | Model in OpenCode `provider/model` format. |
| `apiKey` | No | `''` | Optional OpenCode Console or Go API key (`OPENCODE_API_KEY`). Omit to use OpenCode free-tier models. |
| `opencodeVersion` | No | `2.7.0` | Version of `@opencode/cli` to install when `opencode` is not already on `PATH`. |
| `level` | No | `HIGH` | Review depth: `LOW`, `MID`, or `HIGH`. |
| `maxChanges` | No | `1000` | Skip files with more than this many changed lines. Set `-1` for no limit. |
| `customInstructionUri` | No | `''` | Extra review rules: inline text, a checked-out file path, or an `http(s)` URL. |

### Models and authentication

OpenCode's free-tier chat models require running through OpenCode itself rather than calling the inference HTTP API directly. `review-pilot` invokes `opencode run --standalone --archived --format json` with all agent tools disabled (`permission: { "*": "deny" }`) so untrusted PR diffs cannot run shell commands or modify runner state.

- **Free tier (no key):** Leave `apiKey` unset and choose a free model such as `opencode/big-pickle`, `opencode/deepseek-v4.1-flash-free`, or `opencode/nemotron-3.5-lightning-free`.
- **OpenCode Console or Go:** Pass `apiKey: ${{ secrets.OPENCODE_API_KEY }}` (or set `OPENCODE_API_KEY` in `env`) for higher rate limits and Console/Go models.
- **Other providers (BYOK):** Set the provider's environment variable (for example `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, or `OPENROUTER_API_KEY`) in the step `env:` and set `model` to `<provider>/<model>`.

```yaml
- name: Run review-pilot
  uses: prdai/review-pilot@v2
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    apiKey: ${{ secrets.OPENCODE_API_KEY }}
    model: 'opencode/deepseek-v4.1-flash-free'
    level: 'HIGH'
    maxChanges: '1000'
    customInstructionUri: './review-guide.txt'
```

### Review levels

- `LOW`: Critical issues only (security vulnerabilities, guaranteed crashes, data loss, broken core logic; capped at 5 inline comments).
- `MID`: Critical issues plus logic bugs, missing error handling, and clear performance regressions.
- `HIGH`: Comprehensive review covering security, correctness, performance, resource leaks, maintainability, and missing test coverage.

### Custom instructions

Pass inline text, a local repository file (requires `actions/checkout` before the action), or an `http(s)` URL with a supported text extension:

```txt
This service handles payment webhooks on PostgreSQL 16.
Flag any unauthenticated endpoints, unparameterized SQL, or missing idempotency checks.
```

## How it works

1. Fetches all changed PR files (paginated), skips excluded build/lock files and files over `maxChanges`, and annotates each diff hunk with exact 1-based new-file line numbers (`L<n> | + ...`).
2. Loads existing PR reviews and comments so repeated feedback is avoided.
3. Sends the prompt to `opencode run` with all tools denied and validates the JSON response with Zod.
4. Drops any comment whose path or line is outside the reviewed diff, then submits the review via GitHub's REST `pulls.createReview` API pinned to the PR head commit.
5. If the model returns `APPROVE` on a repository where GitHub Actions is not allowed to approve PRs, the action falls back to `COMMENT` and logs a warning.

## Limitations and prerequisites

- **Free-tier rate limits:** Unauthenticated OpenCode free-tier requests are subject to dynamic rate limits and may return `429 FreeUsageLimitError` on shared GitHub Actions runner IPs. Supply `OPENCODE_API_KEY` or another provider key if you hit free-tier limits.
- **Pull request approvals:** Submitting `APPROVE` reviews with `GITHUB_TOKEN` requires enabling "Allow GitHub Actions to create and approve pull requests" in repository Actions settings. Otherwise `review-pilot` falls back to `COMMENT`.
- **Runtime:** Runs on GitHub Actions `node24`.

## Development

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

Apache-2.0. See [LICENSE](LICENSE).

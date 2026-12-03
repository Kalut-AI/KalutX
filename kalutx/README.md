# KalutX

KalutX adds one command to the bundled Codex CLI. `kalutx review-mr` runs a policy-governed review in CI. All other invocations execute the pinned upstream CLI, including its interactive terminal, built-in `review` command, and desktop launcher.

## Install

On macOS or Linux, install KalutX with Homebrew.

```sh
brew tap kalut-ai/kalutx https://github.com/Kalut-AI/KalutX.git
brew install kalut-ai/kalutx/kalutx
```

With npm and Node.js 22.15 or newer, install the CLI from the public release.

```sh
npm install --global https://github.com/Kalut-AI/KalutX/releases/download/v1.0.3/kalutx-1.0.3.tgz
```

Both installers include the pinned upstream Codex for your platform. Check the installed versions with these commands.

```sh
kalutx --version
kalutx review-mr --help
```

## Code in Desktop

1. In Kalut, publish the team's policies and assign them to the project alongside its project-specific policies.
2. Add the `mcp_servers.kalut` settings from [the native config example](examples/codex.toml) to the trusted project's `.codex/config.toml` or your user Codex config. Supply the project credential to the desktop process through the named environment variable. Use separate project-scoped configuration for repositories belonging to different Kalut projects.
3. Append [the governance instructions](examples/AGENTS.md) to the project's existing `AGENTS.md`. On a supported device, start `kalutx app`, open that repository and ask the agent to identify its project, published policy version and a relevant coding rule before making the change. The existing desktop application supplies the UI.

## Review pull requests

### GitHub Actions

Save this workflow as `.github/workflows/kalutx.yml` and set the two repository secrets it references. The default model provider is OpenAI.

```yaml
name: KalutX
on: [pull_request]
permissions:
  contents: read
  pull-requests: write
jobs:
  review:
    uses: Kalut-AI/KalutX/.github/workflows/kalutx-review.yml@71443ca80b3f369bbf95a8707bca21d47535aea8
    secrets:
      KALUT_PROJECT_SECRET: ${{ secrets.KALUT_PROJECT_SECRET }}
      MODEL_API_KEY: ${{ secrets.MODEL_API_KEY }}
```

For a private deployment, select a dedicated Linux x86-64 runner with Docker, network access to your MCP endpoint and model provider, and access to the KalutX release assets. Give that runner a unique label, such as `kalut-review`. Add this block to the calling `review` job, alongside `uses` and `secrets`. Omitting `runner_label` selects `ubuntu-latest`.

```yaml
    with:
      runner_label: kalut-review
      kalut_mcp_url: https://kalut.example.com/mcp
```

### GitLab CI/CD

Add this include to `.gitlab-ci.yml`. Use a Linux x86-64 runner with Node.js 22.15+, Git and Docker Engine. Set the CI/CD variables `KALUT_PROJECT_SECRET` and `MODEL_API_KEY`. To post comments, also set `GITLAB_TOKEN` to a project access token that can edit merge request notes. Without it, KalutX still sends the findings to Kalut and returns the merge decision. [GitLab CI template](../templates/kalutx-review.yml)

```yaml
include:
  - remote: 'https://raw.githubusercontent.com/Kalut-AI/KalutX/v1.0.3/templates/kalutx-review.yml'
```

The workflows run for trusted same-project branches with CI secrets. For external contributions use a trusted integration pipeline that controls the workflow and credentials. The reviewed branch supplies source data only. Repositories can follow the GitHub `v1` channel or pin the workflow to a release commit. Make the CI check required in the repository to block merges when it reports changes requested.

## Configure roles and endpoints

Set `model` and `model_reasoning_effort` independently in `[agents.reviewer1.codex]`, `[agents.reviewer2.codex]`, and `[agents.reviewer3.codex]` in `.kalutx/review.toml`. The same keys work for `[agents.orchestrator.codex]` and `[agents.judge.codex]`. CI reads `.codex/config.toml` and `.kalutx/review.toml` from the target revision. Each role (`reviewer1`, `reviewer2`, `reviewer3`, `orchestrator`, `judge`) accepts a replacement `instructions_file` and a `codex` table with native Codex options. Paths for replacement instructions are relative to the trusted target revision. [Review overrides](examples/review.toml) · [Bundled role files](agents)

The order is packaged defaults, user native config, trusted project native config, optional `--codex-config FILE`, shared `[codex]` review settings, role settings, then repeatable `-c key=TOML_VALUE`. Use `model_providers.<id>.base_url` for a model gateway and `mcp_servers.kalut.url` or `KALUT_MCP_URL` for a Kalut deployment. Models and reasoning effort must be supported by the selected provider. Workers receive only the selected model credential, no supervisor credential or shared MCP tools. Keep native config free of inline secrets. Company sandbox/managed requirements that need host files must also be provided in the company's worker image.

## Review lifecycle

GitHub reviews use the pull request author's numeric user ID and GitHub host for linked-account attribution. The actor who triggers or reruns the workflow is independent of the author.

One attempt freezes the branch diff, policy and schema. Three private, disposable containers inspect the same read-only source. A model groups all candidates and a stronger judge verifies them, including single-reviewer findings. A final editorial pass produces a comment per accepted issue. At each stage the CLI checks that the model used every supplied ID exactly once. A mismatch gets one correction attempt in that stage. A second mismatch stops the review before submission. KalutX validates the output against the job schema, submits once logically, verifies the receipt, and updates comments by finding fingerprint. The source, diff and transcripts stay within the company's runner and approved model environment.

A worker failure retries only that role after five and then fifteen seconds, within the overall deadline. Each retry may incur model charges. Cancellation, a worker timeout, exhausted credits, access denial, a rejected request or a context limit stop retries. Logs distinguish execution, missing output, JSON and schema failures without printing model responses. The worker accepts a single JSON document, optionally enclosed in a Markdown code fence, and validates it before returning it.

Run `kalutx review-mr` in the CI event environment. Supply `--prepared FILE` to reuse the full JSON result of a trusted MCP preparation. The file contains the job's private correlation key. Use `--no-comments` for a Kalut-only result. Exit codes are 0 for a completed non-blocking review, 2 for changes requested and 1 for an operational failure. High and critical accepted findings request changes. Each role has an eight-minute timeout with one retry inside a 24-minute review budget. A diff exceeding 4 MiB fails explicitly. Reuse the same CI attempt metadata for transient retries.

The published release includes a Docker worker image archive and its content-addressed image ID. CI verifies the archive and passes the ID via `--image`. The CLI resolves the release manifest, pulls by digest or loads the verified public archive, and runs the exact image ID. Docker access is needed only for the orchestrated review. Docker's read-only root, private temporary filesystem and read-only snapshot isolate each agent. Only the supervisor can access Docker. Grant the supervisor a trusted daemon.

## Growth evidence

The supervisor checks the schema frozen when each review was prepared. New runs can report an issue type, underlying cause and reusable practice. An `introduced` finding needs a concrete explanation of how the change introduced it. Use `pre_existing` or `uncertain` when appropriate. The editor can change the title, description and recommendation only.

The judge reconciles the three reviewers' coverage and independently verifies positive observations. Each positive cites a file and line range and stays separate from issue counts and risk. Empty lists are valid. The supervisor includes only evidence explicitly selected by the judge from members of the accepted group. A reviewer evidence reference uses a candidate ID and a zero-based index. Custom role instructions must respect the supplied schema, including empty arrays where applicable.

Deploy Core before updating the CLI. Older prepared runs omit unsupported fields. The fingerprint remains specific to a finding. Matching topics across reviews belongs to Core.

## Development

From `kalutx/`, run `npm ci` and `npm test`. Run `sh check-upstream.sh` in a checkout that contains the pinned upstream commit. The release workflow also builds the worker image and tests it with a fixture model gateway. The upstream revision is in [upstream.json](upstream.json). KalutX distributions retain the [Apache license](LICENSE) and [upstream notices](NOTICE).

## Package distribution

KalutX keeps Codex on an official stable release. Publication of the CLI, worker image, npm package and Homebrew formula is on hold for Codex 0.172.0. Pull requests report its four known RustSec findings. A new finding fails the check. To resume publication, update the runtime pin and npm shrinkwrap to a patched stable release and pass the RustSec audit. Manual npm and Homebrew retries check the runtime inside the selected release tarball.

The release workflow updates the [Homebrew formula](../Formula/kalutx.rb) in this repository after the CLI passes its release checks. It tests the formula on macOS and Linux before publishing an update. Run **KalutX Homebrew** to retry. Users can upgrade with `brew update && brew upgrade kalutx`.

For npm, a maintainer must publish the first `kalutx` version from the GitHub release tarball and register `Kalut-AI/KalutX` with workflow filename `kalutx-npm.yml` as a trusted publisher with direct publishing enabled. Subsequent promoted releases use GitHub Actions authentication. To retry a release, run **Publish KalutX to npm** with its exact version tag. The workflow checks the release checksum and verifies the installed package. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

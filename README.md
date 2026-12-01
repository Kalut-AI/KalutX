# KalutX

KalutX reuses OpenAI’s Codex CLI unchanged. You can code in the terminal or desktop app as usual and use the Kalut MCP server to bring your team and project policies into the session.

KalutX adds one command, `kalutx review-mr`, for GitHub pull requests and GitLab merge requests. Three isolated agents review the same changes independently. An orchestrator groups duplicate findings, a judge checks each issue against the code and published policies, and the orchestrator writes one comment per confirmed issue.

## Install

On macOS or Linux, install with Homebrew.

```sh
brew tap kalut-ai/kalutx https://github.com/Kalut-AI/KalutX.git
brew install kalut-ai/kalutx/kalutx
```

To install with npm, use Node.js 22.15 or newer.

```sh
npm install -g https://github.com/Kalut-AI/KalutX/releases/download/v1.0.3/kalutx-1.0.3.tgz
```

## Code with Kalut policies

Set `KALUT_PROJECT_SECRET` in the environment of your terminal or desktop app. Add the Kalut server to `.codex/config.toml` in your trusted project.

```toml
[mcp_servers.kalut]
url = "https://api.kalut.tech/mcp"
bearer_token_env_var = "KALUT_PROJECT_SECRET"
required = true
```

For self-hosted Kalut, use the URL shown on your own dashboard’s Integration page, for example `https://kalut.example.com/mcp`, and a secret issued by that installation.

Append the policy instructions to your project’s `AGENTS.md` so Codex fetches the published rules before editing. From the project directory, run `kalutx` for the terminal or `kalutx app .` for the desktop app. [Policy instructions](kalutx/examples/AGENTS.md)

## Review changes in CI

Set `KALUT_PROJECT_SECRET` and `MODEL_API_KEY` as CI secrets. Add the workflow for your provider once. It runs `kalutx review-mr` when a pull or merge request comes from a branch in the same repository.

- [GitHub Actions setup](kalutx/README.md#github-actions)
- [GitLab CI/CD setup](kalutx/README.md#gitlab-cicd)
- [Customize models, endpoints, reasoning effort and reviewer instructions](kalutx/README.md#configure-roles-and-endpoints)

[Apache 2.0 license](LICENSE) · [Upstream notices](kalutx/NOTICE)

## Coding with Kalut project policy

Before changing code, call the Kalut MCP tool `kalut_status` and verify the project. Call `get_project_context` with the scope of the task and apply the returned `agents_md` and published policies to the implementation. Use `search_policy_knowledge` for a specific rule, exception or source. If the project or context is unavailable, report the issue before making governed changes. Keep source code and diffs in the development environment.

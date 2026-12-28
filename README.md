# Prompt Master

Rewrites a rough prompt into a clearer one, and shows it to you before anything is sent.

- **In the Claude app:** tap **✨ Prompt Master** (it shows *Armed*), then send your rough prompt. It is held, not sent; the rewrite appears above the prompt box.
- **In a terminal:** type your draft and press **✨ Prompt Master**; the rewrite appears above the box and your draft stays put.
- In the review row: edit the improved text if you like, then **Send improved**, **Send original**, or **Cancel** (nothing is sent). If the rewrite fails, **Try again** or **Send original**.
- `/prompt-master <rough text>` rewrites the text and holds it for review the same way.

The rewrite keeps your intent, names, code and constraints and adds structure only where your draft implies it. Each rewrite is one Sonnet call at low effort, counted in the session's cost. If the mod itself ever fails, your prompt goes through unchanged rather than being lost.

## Install

At the prompt of a Claude Code session:

```
/plugin install prompt-master --marketplace lolgoldenglue-cyber/prompt-master
```

Answer `y` to add the marketplace, then pick a scope. From a shell instead:

```bash
claude plugin install prompt-master --marketplace lolgoldenglue-cyber/prompt-master
```

The repository is private, so installing needs GitHub access to it on that computer.

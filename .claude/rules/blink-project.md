When you work on something that uses Blink Cloud (@blinkdotnew/sdk, the blink CLI, a `.blink` folder or Blink's MCP tools):

- Look at the project first. Then load the guide of each topic you touch before you write code or run a command: `blink skills get <topic>` (`npx -y @blinkdotnew/cli@latest skills get <topic>` when it isn't installed), or the MCP tool `blink_guide`. Start with the topic `blink`. The guides match the version you use; what you remember may be out of date.
- When a call fails, do what the error's `hint` says. When an answer has a link for a person, give it to the user and wait.
- Ask the user before you go live, spend money or delete data.
- A project's secret key and a workspace's API key never go into browser code, git or a chat.
